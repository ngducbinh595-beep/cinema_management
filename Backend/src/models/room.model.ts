import { pool } from "../config/db.js";
import type { RowDataPacket, ResultSetHeader } from "mysql2";

export type SeatType = "regular" | "vip" | "sweetbox" | "disabled";

export interface RoomSeatItem {
  id?: number;
  room_id: number;
  row_label: string;
  col_number: number;
  seat_type: SeatType;
}

export interface RoomRow {
  id: number;
  cinema_id: number;
  cinema_name: string;
  name: string;
  total_seats: number;
  regular_count: number;
  vip_count: number;
  sweetbox_count: number;
  format: string;
  audio: string;
  rows_count: number;
  cols_count: number;
  vip_rows: string | null;
  sweetbox_rows: string | null;
  status: "active" | "maintenance";
  active_showtimes: number;
}

export interface RoomInput {
  cinemaId?: number;
  name?: string;
  totalSeats?: number;
  regularCount?: number;
  vipCount?: number;
  sweetboxCount?: number;
  format?: string;
  audio?: string;
  rowsCount?: number;
  colsCount?: number;
  vipRows?: string;
  sweetboxRows?: string;
  status?: "active" | "maintenance";
}

/** Đảm bảo schema DB hỗ trợ sweetbox_count trên rooms và disabled trên seats */
export async function initRoomSeatCustomization(): Promise<void> {
  try {
    const [colRows] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'rooms'
         AND COLUMN_NAME = 'sweetbox_count'`
    );
    if (colRows.length === 0) {
      await pool.query(
        "ALTER TABLE rooms ADD COLUMN sweetbox_count SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER vip_count"
      );
    }

    const [sbRowsCol] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'rooms'
         AND COLUMN_NAME = 'sweetbox_rows'`
    );
    if (sbRowsCol.length === 0) {
      await pool.query(
        "ALTER TABLE rooms ADD COLUMN sweetbox_rows VARCHAR(50) DEFAULT NULL AFTER vip_rows"
      );
    }

    const [stSbCol] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'showtimes'
         AND COLUMN_NAME = 'price_sweetbox'`
    );
    if (stSbCol.length === 0) {
      await pool.query(
        "ALTER TABLE showtimes ADD COLUMN price_sweetbox DECIMAL(10,0) NOT NULL DEFAULT 140000 AFTER price_vip"
      );
      await pool.query("UPDATE showtimes SET price_sweetbox = price_vip + 40000 WHERE price_sweetbox = 140000");
    }

    const [ptSbCol] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'pricing_tiers'
         AND COLUMN_NAME = 'sweetbox_price'`
    );
    if (ptSbCol.length === 0) {
      await pool.query(
        "ALTER TABLE pricing_tiers ADD COLUMN sweetbox_price DECIMAL(10,0) NOT NULL DEFAULT 140000 AFTER vip_price"
      );
      await pool.query("UPDATE pricing_tiers SET sweetbox_price = vip_price + 40000 WHERE sweetbox_price = 140000");
    }

    const [seatColRows] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_TYPE
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'seats'
         AND COLUMN_NAME = 'seat_type'`
    );
    const columnType = String(seatColRows[0]?.COLUMN_TYPE || "");
    if (columnType && !columnType.includes("'disabled'")) {
      await pool.query(
        "ALTER TABLE seats MODIFY COLUMN seat_type ENUM('regular','vip','sweetbox','disabled') NOT NULL DEFAULT 'regular'"
      );
    }

    await normalizeAllRoomsSeatStructure();
  } catch (error) {
    console.error("Lỗi khởi tạo cấu hình ghế tùy chỉnh:", error);
  }
}

/** Chuẩn hóa cấu trúc hàng VIP/Sweetbox và tổng số ghế cho toàn bộ phòng chiếu */
export async function normalizeAllRoomsSeatStructure(): Promise<void> {
  const [rooms] = await pool.query<RowDataPacket[]>(
    "SELECT id, rows_count, cols_count, vip_rows, sweetbox_rows, total_seats, regular_count, vip_count, sweetbox_count FROM rooms"
  );

  for (const room of rooms) {
    const roomId = Number(room.id);
    const rowsCount = Math.max(1, Number(room.rows_count) || 8);
    const colsCount = Math.max(1, Number(room.cols_count) || 14);
    const validRowLabels = Array.from({ length: rowsCount }, (_, i) => String.fromCharCode(65 + i));
    const validRowSet = new Set(validRowLabels);
    const lastRowChar = validRowLabels[validRowLabels.length - 1];

    const [seatRows] = await pool.query<RowDataPacket[]>(
      "SELECT row_label, col_number, seat_type FROM seats WHERE room_id = ?",
      [roomId]
    );
    const dbSeatMap = new Map<string, SeatType>();
    for (const sr of seatRows) {
      dbSeatMap.set(
        `${String(sr.row_label).trim().toUpperCase()}${Number(sr.col_number)}`,
        String(sr.seat_type) as SeatType
      );
    }

    const rawSbRows = String(room.sweetbox_rows || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => validRowSet.has(s));

    const isFullyCustomized = dbSeatMap.size >= rowsCount * colsCount;
    const sbRowSet = new Set<string>(rawSbRows);
    if (!isFullyCustomized && sbRowSet.size === 0 && rowsCount >= 8) {
      sbRowSet.add(lastRowChar);
    }

    const rawVipRows = String(room.vip_rows || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => validRowSet.has(s) && !sbRowSet.has(s));
    const vipRowSet = new Set<string>(rawVipRows);

    let regular = 0;
    let vip = 0;
    let sweetbox = 0;
    const derivedVipRows = new Set<string>();
    const derivedSbRows = new Set<string>();

    for (const rowLabel of validRowLabels) {
      let rowVip = 0;
      let rowSb = 0;
      for (let c = 1; c <= colsCount; c++) {
        const key = `${rowLabel}${c}`;
        let t: SeatType;
        if (isFullyCustomized && dbSeatMap.has(key)) {
          t = dbSeatMap.get(key)!;
        } else if (sbRowSet.has(rowLabel)) {
          t = "sweetbox";
        } else if (vipRowSet.has(rowLabel)) {
          t = "vip";
        } else if (dbSeatMap.has(key)) {
          t = dbSeatMap.get(key)!;
        } else {
          t = "regular";
        }

        if (t === "regular") regular++;
        else if (t === "vip") {
          vip++;
          rowVip++;
        } else if (t === "sweetbox") {
          sweetbox++;
          rowSb++;
        }
      }
      if (rowSb > 0) {
        derivedSbRows.add(rowLabel);
      } else if (rowVip > 0 && rowVip >= Math.ceil(colsCount / 2)) {
        derivedVipRows.add(rowLabel);
      }
    }

    const total = regular + vip + sweetbox;
    const nextVipRows = Array.from(derivedVipRows).join(",");
    const nextSbRows = Array.from(derivedSbRows).join(",") || null;

    const changed =
      Number(room.total_seats) !== total ||
      Number(room.regular_count) !== regular ||
      Number(room.vip_count) !== vip ||
      Number(room.sweetbox_count) !== sweetbox ||
      String(room.vip_rows || "") !== nextVipRows ||
      (room.sweetbox_rows || null) !== nextSbRows;

    if (changed) {
      await pool.query(
        `UPDATE rooms
         SET total_seats = ?, regular_count = ?, vip_count = ?, sweetbox_count = ?, vip_rows = ?, sweetbox_rows = ?
         WHERE id = ?`,
        [total, regular, vip, sweetbox, nextVipRows, nextSbRows, roomId]
      );
    }
  }
}

/** Danh sách phòng (kèm tên rạp + số suất chiếu chưa hủy) */
export async function getRooms(cinemaId?: number): Promise<RoomRow[]> {
  let query = `
    SELECT r.id, r.cinema_id, c.name AS cinema_name, r.name,
           r.total_seats, r.regular_count, r.vip_count, r.sweetbox_count,
           r.format, r.audio, r.rows_count, r.cols_count, r.vip_rows, r.sweetbox_rows, r.status,
           (SELECT COUNT(*) FROM showtimes s
             WHERE s.room_id = r.id AND s.status <> 'cancelled') AS active_showtimes
    FROM rooms r
    JOIN cinemas c ON c.id = r.cinema_id
  `;
  const params: unknown[] = [];

  if (cinemaId) {
    query += " WHERE r.cinema_id = ?";
    params.push(cinemaId);
  }
  query += " ORDER BY r.id ASC";

  const [rows] = await pool.query<RowDataPacket[]>(query, params);
  return rows as RoomRow[];
}

export async function findRoomById(id: number): Promise<RoomRow | null> {
  const rooms = await getRooms();
  return rooms.find((room) => room.id === id) || null;
}

async function hasRoomName(
  name: string,
  cinemaId: number,
  excludeId?: number
): Promise<boolean> {
  let query = "SELECT id FROM rooms WHERE name = ? AND cinema_id = ?";
  const params: unknown[] = [name, cinemaId];
  if (excludeId) {
    query += " AND id <> ?";
    params.push(excludeId);
  }
  query += " LIMIT 1";
  const [rows] = await pool.query<RowDataPacket[]>(query, params);
  return rows.length > 0;
}

/** Thêm phòng chiếu mới */
export async function createRoom(
  input: Required<Pick<RoomInput, "name" | "cinemaId">> & RoomInput
): Promise<{ id?: number; duplicate?: boolean }> {
  if (await hasRoomName(input.name!, input.cinemaId)) {
    return { duplicate: true };
  }

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO rooms
       (cinema_id, name, total_seats, regular_count, vip_count, sweetbox_count,
        format, audio, rows_count, cols_count, vip_rows, sweetbox_rows, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    [
      input.cinemaId,
      input.name,
      input.totalSeats ?? 120,
      input.regularCount ?? 80,
      input.vipCount ?? 40,
      input.sweetboxCount ?? 0,
      input.format || "2D",
      input.audio || "Dolby Atmos",
      input.rowsCount ?? 8,
      input.colsCount ?? 14,
      input.vipRows ?? "F,G",
      input.sweetboxRows ?? null,
    ]
  );

  return { id: result.insertId };
}

/** Cập nhật cấu hình phòng (partial) */
export async function updateRoomById(id: number, input: RoomInput): Promise<boolean> {
  const fields: string[] = [];
  const params: unknown[] = [];

  if (input.name !== undefined) {
    fields.push("name = ?");
    params.push(input.name);
  }
  if (input.totalSeats !== undefined) {
    fields.push("total_seats = ?");
    params.push(input.totalSeats);
  }
  if (input.regularCount !== undefined) {
    fields.push("regular_count = ?");
    params.push(input.regularCount);
  }
  if (input.vipCount !== undefined) {
    fields.push("vip_count = ?");
    params.push(input.vipCount);
  }
  if (input.sweetboxCount !== undefined) {
    fields.push("sweetbox_count = ?");
    params.push(input.sweetboxCount);
  }
  if (input.format !== undefined) {
    fields.push("format = ?");
    params.push(input.format);
  }
  if (input.audio !== undefined) {
    fields.push("audio = ?");
    params.push(input.audio);
  }
  if (input.rowsCount !== undefined) {
    fields.push("rows_count = ?");
    params.push(input.rowsCount);
  }
  if (input.colsCount !== undefined) {
    fields.push("cols_count = ?");
    params.push(input.colsCount);
  }
  if (input.vipRows !== undefined) {
    fields.push("vip_rows = ?");
    params.push(input.vipRows);
  }
  if (input.sweetboxRows !== undefined) {
    fields.push("sweetbox_rows = ?");
    params.push(input.sweetboxRows || null);
  }

  if (fields.length === 0) return false;

  params.push(id);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE rooms SET ${fields.join(", ")} WHERE id = ?`,
    params
  );
  return result.affectedRows > 0;
}

/**
 * Đổi trạng thái phòng.
 * Khi chuyển sang 'maintenance': hủy các suất chiếu TƯƠNG LAI của phòng
 * (start_time >= NOW()) để không bán vé cho phòng đã ngừng.
 */
export async function setRoomStatus(
  id: number,
  status: "active" | "maintenance"
): Promise<{ ok: boolean; cancelledShowtimes: number }> {
  const conn = await pool.getConnection();
  let cancelled = 0;

  try {
    await conn.beginTransaction();

    const [result] = await conn.query<ResultSetHeader>(
      "UPDATE rooms SET status = ? WHERE id = ?",
      [status, id]
    );

    if (status === "maintenance") {
      const [cancel] = await conn.query<ResultSetHeader>(
        `UPDATE showtimes
         SET status = 'cancelled'
         WHERE room_id = ? AND status <> 'cancelled' AND start_time >= NOW()`,
        [id]
      );
      cancelled = cancel.affectedRows;
    }

    await conn.commit();
    return { ok: result.affectedRows > 0, cancelledShowtimes: cancelled };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/** Kiểm tra trùng tên phòng khi đổi tên */
export async function isRoomNameTaken(
  name: string,
  cinemaId: number,
  excludeId: number
): Promise<boolean> {
  return hasRoomName(name, cinemaId, excludeId);
}

function defaultSeatTypeForCoord(
  rowLabel: string,
  rowsCount: number,
  vipRowsStr: string | null | undefined,
  sweetboxRowsStr?: string | null
): SeatType {
  const sbSet = new Set(
    (sweetboxRowsStr || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
  if (sbSet.has(rowLabel)) {
    return "sweetbox";
  }
  const lastRowChar = String.fromCharCode(65 + Math.max(0, rowsCount - 1));
  if (sbSet.size === 0 && rowsCount >= 8 && rowLabel === lastRowChar) {
    return "sweetbox";
  }
  const vipSet = new Set(
    (vipRowsStr || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
  if (vipSet.has(rowLabel)) {
    return "vip";
  }
  return "regular";
}

/** Lấy danh sách toàn bộ ghế theo lưới rows_count x cols_count của phòng */
export async function getRoomSeats(roomId: number): Promise<{
  room: RoomRow;
  seats: RoomSeatItem[];
} | null> {
  const room = await findRoomById(roomId);
  if (!room) return null;

  const [existingRows] = await pool.query<RowDataPacket[]>(
    "SELECT id, room_id, row_label, col_number, seat_type FROM seats WHERE room_id = ?",
    [roomId]
  );

  const seatMap = new Map<string, RoomSeatItem>();
  for (const row of existingRows) {
    const rowLabel = String(row.row_label).trim().toUpperCase();
    const colNumber = Number(row.col_number);
    seatMap.set(`${rowLabel}${colNumber}`, {
      id: Number(row.id),
      room_id: roomId,
      row_label: rowLabel,
      col_number: colNumber,
      seat_type: String(row.seat_type) as SeatType,
    });
  }

  const seats: RoomSeatItem[] = [];
  const rowsCount = Math.max(1, Number(room.rows_count) || 8);
  const colsCount = Math.max(1, Number(room.cols_count) || 14);

  for (let r = 0; r < rowsCount; r++) {
    const rowLabel = String.fromCharCode(65 + r);
    for (let c = 1; c <= colsCount; c++) {
      const existing = seatMap.get(`${rowLabel}${c}`);
      if (existing) {
        seats.push(existing);
      } else {
        seats.push({
          room_id: roomId,
          row_label: rowLabel,
          col_number: c,
          seat_type: defaultSeatTypeForCoord(rowLabel, rowsCount, room.vip_rows, room.sweetbox_rows),
        });
      }
    }
  }

  return { room, seats };
}

/** Lưu tùy chỉnh sơ đồ ghế cho phòng và tự động cập nhật lại tổng số ghế theo từng loại */
export async function saveRoomSeats(
  roomId: number,
  seatsInput: Array<{ rowLabel: string; colNumber: number; seatType: SeatType }>
): Promise<{
  room: RoomRow;
  seats: RoomSeatItem[];
  counts: { regular: number; vip: number; sweetbox: number; disabled: number; total: number };
} | null> {
  const room = await findRoomById(roomId);
  if (!room) return null;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    if (seatsInput.length > 0) {
      const values = seatsInput.map((s) => [
        roomId,
        s.rowLabel.trim().toUpperCase(),
        s.colNumber,
        s.seatType,
      ]);

      await conn.query(
        `INSERT INTO seats (room_id, row_label, col_number, seat_type)
         VALUES ?
         ON DUPLICATE KEY UPDATE seat_type = VALUES(seat_type)`,
        [values]
      );
    }

    // Dọn ghế dư ngoài lưới hiện tại (nếu chưa từng phát sinh đơn đặt vé)
    await conn.query(
      `DELETE FROM seats
       WHERE room_id = ?
         AND (ASCII(row_label) - 65 >= ? OR col_number > ?)
         AND id NOT IN (SELECT seat_id FROM booking_seats)`,
      [roomId, room.rows_count, room.cols_count]
    );

    // Đếm lại số ghế trong phạm vi lưới hiện tại
    let regular = 0;
    let vip = 0;
    let sweetbox = 0;
    let disabled = 0;

    const inputMap = new Map<string, SeatType>();
    for (const s of seatsInput) {
      inputMap.set(`${s.rowLabel.trim().toUpperCase()}${s.colNumber}`, s.seatType);
    }

    const [dbRows] = await conn.query<RowDataPacket[]>(
      "SELECT row_label, col_number, seat_type FROM seats WHERE room_id = ?",
      [roomId]
    );
    const dbMap = new Map<string, SeatType>();
    for (const r of dbRows) {
      dbMap.set(`${String(r.row_label).trim().toUpperCase()}${Number(r.col_number)}`, String(r.seat_type) as SeatType);
    }

    const vipRowSet = new Set<string>();
    const sweetboxRowSet = new Set<string>();
    for (let r = 0; r < room.rows_count; r++) {
      const rowLabel = String.fromCharCode(65 + r);
      let rowVipCount = 0;
      let rowSweetboxCount = 0;
      for (let c = 1; c <= room.cols_count; c++) {
        const key = `${rowLabel}${c}`;
        const t =
          inputMap.get(key) ||
          dbMap.get(key) ||
          defaultSeatTypeForCoord(rowLabel, room.rows_count, room.vip_rows, room.sweetbox_rows);
        if (t === "regular") regular++;
        else if (t === "vip") {
          vip++;
          rowVipCount++;
        } else if (t === "sweetbox") {
          sweetbox++;
          rowSweetboxCount++;
        } else if (t === "disabled") disabled++;
      }
      if (rowSweetboxCount > 0) {
        sweetboxRowSet.add(rowLabel);
      } else if (rowVipCount > 0 && rowVipCount >= Math.ceil(room.cols_count / 2)) {
        vipRowSet.add(rowLabel);
      }
    }

    const total = regular + vip + sweetbox;
    const vipRowsStr = Array.from(vipRowSet).join(",");
    const sweetboxRowsStr = Array.from(sweetboxRowSet).join(",") || null;

    await conn.query(
      `UPDATE rooms
       SET total_seats = ?, regular_count = ?, vip_count = ?, sweetbox_count = ?, vip_rows = ?, sweetbox_rows = ?
       WHERE id = ?`,
      [total, regular, vip, sweetbox, vipRowsStr, sweetboxRowsStr, roomId]
    );

    await conn.commit();

    const refreshed = await getRoomSeats(roomId);
    if (!refreshed) return null;

    return {
      room: refreshed.room,
      seats: refreshed.seats,
      counts: { regular, vip, sweetbox, disabled, total },
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
