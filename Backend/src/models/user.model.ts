import { pool } from "../config/db.js";
import type { RowDataPacket, ResultSetHeader } from "mysql2";

// Regex kiểm tra dữ liệu người dùng
export const FULL_NAME_REGEX = /^[\p{L}\s]+$/u;
export const PHONE_REGEX = /^0[0-9]{9}$/;

/** Kiểm tra họ và tên: bắt buộc là chữ (hỗ trợ tiếng Việt có dấu) và khoảng trắng */
export function validateFullName(name: unknown): string | null {
  if (typeof name !== "string" || !name.trim()) {
    return "Họ và tên không được để trống!";
  }
  if (!FULL_NAME_REGEX.test(name.trim())) {
    return "Họ và tên chỉ được chứa chữ cái và khoảng trắng!";
  }
  return null;
}

/** Kiểm tra số điện thoại: chỉ gồm 10 chữ số từ 0-9 và bắt đầu bằng số 0 */
export function validatePhoneNumber(phone: unknown, required = false): string | null {
  const value = typeof phone === "string" ? phone.trim() : "";
  if (!value) {
    return required ? "Số điện thoại không được để trống!" : null;
  }
  if (!PHONE_REGEX.test(value)) {
    return "Số điện thoại phải là số từ 0-9 gồm đúng 10 chữ số và bắt đầu từ số 0!";
  }
  return null;
}

/** Phân tích và kiểm tra ngày sinh: hợp lệ và không được vượt quá ngày giờ hiện tại */
export function parseAndValidateDateOfBirth(
  dob: unknown
): { normalized: string | null; error: string | null } {
  if (dob === undefined || dob === null || String(dob).trim() === "") {
    return { normalized: null, error: null };
  }

  const raw = String(dob).trim();
  let parsedDate: Date | null = null;
  let normalized: string | null = null;

  // Hỗ trợ định dạng YYYY-MM-DD
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  // Hỗ trợ định dạng DD/MM/YYYY
  const vnDateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);

  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]);
    const day = Number(isoDateMatch[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      parsedDate = d;
      normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  } else if (vnDateMatch) {
    const day = Number(vnDateMatch[1]);
    const month = Number(vnDateMatch[2]);
    const year = Number(vnDateMatch[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      parsedDate = d;
      normalized = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  } else {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      parsedDate = d;
      normalized = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
    }
  }

  if (!parsedDate || !normalized) {
    return { normalized: null, error: "Ngày sinh không hợp lệ!" };
  }

  if (parsedDate.getTime() > Date.now()) {
    return {
      normalized: null,
      error: "Ngày sinh không được vượt quá thời gian ngày giờ hiện tại!",
    };
  }

  return { normalized, error: null };
}

export class UserValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserValidationError";
  }
}

// Định nghĩa kiểu dữ liệu cho User tương ứng với bảng 'users' trong MySQL
export interface User {
  id?: number;
  name: string;
  email: string;
  phone?: string;
  date_of_birth?: string | null;
  password?: string;
  role?: "customer" | "manager" | "admin";
  status?: "active" | "locked" | "unverified";
  avatar_url?: string;
  points?: number;
  /** Tổng số vé (ghế) đã thanh toán và không bị hủy của người dùng */
  tickets_watched?: number;
  last_login?: Date | null;
  created_at?: Date;
  updated_at?: Date;
  /** Số đơn đặt vé (chỉ dùng cho trang admin) */
  booking_count?: number;
}

// 1. Tìm người dùng theo Email hoặc Số điện thoại (dùng cho Đăng nhập)
export async function findUserByEmailOrPhone(identifier: string): Promise<User | null> {
  const query = "SELECT * FROM users WHERE email = ? OR phone = ? LIMIT 1";
  const [rows] = await pool.query<RowDataPacket[]>(query, [identifier, identifier]);

  if (rows.length === 0) return null;
  return rows[0] as User;
}

//2. Tìm người dùng theo ID (kèm số vé đã xem và điểm tích lũy thực tế từ Database)
export async function findUserById(id: number): Promise<User | null> {
  const query = `
    SELECT
      u.id,
      u.name,
      u.email,
      u.phone,
      u.date_of_birth,
      u.role,
      u.status,
      u.points,
      u.last_login,
      u.created_at,
      COALESCE((
        SELECT COUNT(*)
        FROM booking_seats bs
        INNER JOIN bookings b ON b.id = bs.booking_id
        WHERE b.user_id = u.id
          AND b.payment_status = 'paid'
          AND b.status <> 'cancelled'
      ), 0) AS tickets_watched
    FROM users u
    WHERE u.id = ?
    LIMIT 1
  `;
  const [rows] = await pool.query<RowDataPacket[]>(query, [id]);

  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    ...(row as User),
    points: Number(row.points ?? 0),
    tickets_watched: Number(row.tickets_watched ?? 0),
  };
}

// 3. Thêm tài khoản mới vào Database (dùng cho Đăng ký)
export async function createUser(userData: {
  name: string;
  email: string;
  phone: string;
  password: string;
  date_of_birth?: string;
}): Promise<number> {
  const nameErr = validateFullName(userData.name);
  if (nameErr) throw new UserValidationError(nameErr);

  const phoneErr = validatePhoneNumber(userData.phone, true);
  if (phoneErr) throw new UserValidationError(phoneErr);

  const { normalized: normalizedDob, error: dobErr } = parseAndValidateDateOfBirth(
    userData.date_of_birth
  );
  if (dobErr) throw new UserValidationError(dobErr);

  const query = `
    INSERT INTO users (name, email, phone, password, date_of_birth, role, status, points)
    VALUES (?, ?, ?, ?, ?, 'customer', 'active', 0)
  `;
  const [result] = await pool.query<ResultSetHeader>(query, [
    userData.name.trim(),
    userData.email.trim().toLowerCase(),
    userData.phone.trim(),
    userData.password,
    normalizedDob,
  ]);

  return result.insertId;
}

// 4. Cập nhật thông tin cá nhân (Họ tên, SĐT, Email, Ngày sinh)
export async function updateUserProfile(
  id: number,
  data: { name: string; phone?: string; email?: string; date_of_birth?: string }
): Promise<boolean> {
  const nameErr = validateFullName(data.name);
  if (nameErr) throw new UserValidationError(nameErr);

  const phoneErr = validatePhoneNumber(data.phone, false);
  if (phoneErr) throw new UserValidationError(phoneErr);

  const { normalized: normalizedDob, error: dobErr } = parseAndValidateDateOfBirth(
    data.date_of_birth
  );
  if (dobErr) throw new UserValidationError(dobErr);

  const query = `
    UPDATE users 
    SET name = ?, phone = ?, email = ?, date_of_birth = ?
    WHERE id = ?
  `;
  const [result] = await pool.query<ResultSetHeader>(query, [
    data.name.trim(),
    data.phone ? data.phone.trim() : null,
    data.email ? data.email.trim().toLowerCase() : data.email,
    normalizedDob,
    id,
  ]);
  return result.affectedRows > 0;
}

// 4.1 Cập nhật thời điểm đăng nhập cuối cùng
export async function updateUserLastLogin(id: number): Promise<void> {
  try {
    await pool.query("UPDATE users SET last_login = NOW() WHERE id = ?", [id]);
  } catch (error) {
    console.error("Lỗi cập nhật last_login:", error);
  }
}

//5. Cập nhật mật khẩu mới
export async function updateUserPassword(id: number, newPassword: string): Promise<boolean> {
  const query = "UPDATE users SET password = ? WHERE id = ?";
  const [result] = await pool.query<ResultSetHeader>(query, [newPassword, id]);
  return result.affectedRows > 0;
}


// ADMIN: danh sách + thống kê + cập nhật vai trò/trạng thái
export interface UserStats {
  total: number;
  customer: number;
  manager: number;
  admin: number;
  active: number;
  locked: number;
  unverified: number;
}

/** Toàn bộ tài khoản (không kèm mật khẩu) */
export async function getAllUsers(): Promise<User[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.name, u.email, u.phone, u.date_of_birth, u.role, u.status, u.points,
            u.last_login, u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id) AS booking_count
     FROM users u
     ORDER BY u.id ASC`
  );
  return rows as User[];
}

/** Đếm theo vai trò + trạng thái cho các tab "Tất cả / Khách hàng / Quản lý / Quản trị viên" */
export async function getUserStats(): Promise<UserStats> {
  const stats: UserStats = {
    total: 0,
    customer: 0,
    manager: 0,
    admin: 0,
    active: 0,
    locked: 0,
    unverified: 0,
  };

  const [roleRows] = await pool.query<RowDataPacket[]>(
    "SELECT role, COUNT(*) AS total FROM users GROUP BY role"
  );
  for (const row of roleRows) {
    const role = String(row.role) as "customer" | "manager" | "admin";
    const total = Number(row.total) || 0;
    if (role === "customer" || role === "manager" || role === "admin") stats[role] = total;
    stats.total += total;
  }

  const [statusRows] = await pool.query<RowDataPacket[]>(
    "SELECT status, COUNT(*) AS total FROM users GROUP BY status"
  );
  for (const row of statusRows) {
    const status = String(row.status) as "active" | "locked" | "unverified";
    const total = Number(row.total) || 0;
    if (status in stats) stats[status] = total;
  }

  return stats;
}

/** Admin cập nhật hồ sơ + vai trò + trạng thái tài khoản */
export async function adminUpdateUser(
  id: number,
  data: {
    name?: string;
    email?: string;
    phone?: string;
    date_of_birth?: string;
    role?: "customer" | "manager" | "admin";
    status?: "active" | "locked" | "unverified";
  }
): Promise<boolean> {
  const fields: string[] = [];
  const params: unknown[] = [];

  if (data.name !== undefined) {
    const nameErr = validateFullName(data.name);
    if (nameErr) throw new UserValidationError(nameErr);
    fields.push("name = ?");
    params.push(data.name.trim());
  }
  if (data.email !== undefined) {
    fields.push("email = ?");
    params.push(data.email.trim().toLowerCase());
  }
  if (data.phone !== undefined) {
    const phoneErr = validatePhoneNumber(data.phone, false);
    if (phoneErr) throw new UserValidationError(phoneErr);
    fields.push("phone = ?");
    params.push(data.phone.trim() || null);
  }
  if (data.date_of_birth !== undefined) {
    const { normalized: normalizedDob, error: dobErr } = parseAndValidateDateOfBirth(
      data.date_of_birth
    );
    if (dobErr) throw new UserValidationError(dobErr);
    fields.push("date_of_birth = ?");
    params.push(normalizedDob);
  }
  if (data.role !== undefined) {
    fields.push("role = ?");
    params.push(data.role);
  }
  if (data.status !== undefined) {
    fields.push("status = ?");
    params.push(data.status);
  }

  if (fields.length === 0) return false;

  params.push(id);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE users SET ${fields.join(", ")} WHERE id = ?`,
    params
  );
  return result.affectedRows > 0;
}

/** Đếm số quản trị viên (để chặn xóa admin cuối cùng) */
export async function countAdmins(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'admin'"
  );
  return Number(rows[0]?.total || 0);
}


export async function countBookingsByUser(id: number): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS total FROM bookings WHERE user_id = ?",
    [id]
  );
  return Number(rows[0]?.total || 0);
}


export async function deleteUserById(id: number, force = false): Promise<void> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (force) {
      await conn.query("DELETE FROM bookings WHERE user_id = ?", [id]);
    }
    await conn.query("DELETE FROM favorites WHERE user_id = ?", [id]);
    await conn.query("DELETE FROM users WHERE id = ?", [id]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
