import { pool } from "../config/db.js";
import type { RowDataPacket, ResultSetHeader } from "mysql2";

export type VoucherDiscountType = "fixed" | "percent";

export interface VoucherRow {
  id: number;
  code: string;
  discount_type: VoucherDiscountType;
  discount_value: number;
  max_discount: number;
  min_order_value: number;
  valid_from: string;
  valid_to: string;
  usage_limit: number;
  usage_count: number;
  is_active: boolean;
  created_at: string;
}

export interface VoucherInput {
  code: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscount: number;
  minOrderValue: number;
  validFrom: string;
  validTo: string;
  usageLimit: number;
  isActive?: boolean;
}

function mapVoucherRow(row: RowDataPacket): VoucherRow {
  return {
    id: Number(row.id),
    code: String(row.code),
    discount_type: String(row.discount_type) as VoucherDiscountType,
    discount_value: Number(row.discount_value),
    max_discount: Number(row.max_discount),
    min_order_value: Number(row.min_order_value),
    valid_from: new Date(row.valid_from).toISOString(),
    valid_to: new Date(row.valid_to).toISOString(),
    usage_limit: Number(row.usage_limit),
    usage_count: Number(row.usage_count),
    is_active: Number(row.is_active) === 1,
    created_at: new Date(row.created_at).toISOString(),
  };
}

function toSqlStartDateTime(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 00:00:00`;
  return trimmed.slice(0, 19).replace("T", " ");
}

function toSqlEndDateTime(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 23:59:59`;
  return trimmed.slice(0, 19).replace("T", " ");
}

/** Danh sách toàn bộ voucher (Admin / Manager) */
export async function getAllVouchers(): Promise<VoucherRow[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM vouchers ORDER BY created_at DESC, id DESC"
  );
  return rows.map(mapVoucherRow);
}

/** Danh sách voucher đang hoạt động, còn hạn và còn lượt dùng (công khai cho trang Thanh toán) */
export async function getActivePublicVouchers(): Promise<VoucherRow[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM vouchers
     WHERE is_active = 1
       AND valid_from <= NOW()
       AND valid_to >= NOW()
       AND usage_count < usage_limit
     ORDER BY discount_value DESC, id DESC`
  );
  return rows.map(mapVoucherRow);
}

export async function findVoucherById(id: number): Promise<VoucherRow | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM vouchers WHERE id = ? LIMIT 1",
    [id]
  );
  return rows[0] ? mapVoucherRow(rows[0]) : null;
}

export async function isVoucherCodeTaken(
  code: string,
  excludeId?: number
): Promise<boolean> {
  let query = "SELECT id FROM vouchers WHERE code = ?";
  const params: unknown[] = [code.trim().toUpperCase()];
  if (excludeId) {
    query += " AND id <> ?";
    params.push(excludeId);
  }
  query += " LIMIT 1";
  const [rows] = await pool.query<RowDataPacket[]>(query, params);
  return rows.length > 0;
}

export async function createVoucher(input: VoucherInput): Promise<{ id: number }> {
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO vouchers
       (code, discount_type, discount_value, max_discount, min_order_value,
        valid_from, valid_to, usage_limit, usage_count, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      input.code.trim().toUpperCase(),
      input.discountType,
      input.discountValue,
      input.maxDiscount,
      input.minOrderValue,
      toSqlStartDateTime(input.validFrom),
      toSqlEndDateTime(input.validTo),
      input.usageLimit,
      input.isActive === false ? 0 : 1,
    ]
  );
  return { id: result.insertId };
}

export async function updateVoucher(
  id: number,
  input: Partial<VoucherInput>
): Promise<boolean> {
  const fields: string[] = [];
  const params: unknown[] = [];

  if (input.code !== undefined) {
    fields.push("code = ?");
    params.push(input.code.trim().toUpperCase());
  }
  if (input.discountType !== undefined) {
    fields.push("discount_type = ?");
    params.push(input.discountType);
  }
  if (input.discountValue !== undefined) {
    fields.push("discount_value = ?");
    params.push(input.discountValue);
  }
  if (input.maxDiscount !== undefined) {
    fields.push("max_discount = ?");
    params.push(input.maxDiscount);
  }
  if (input.minOrderValue !== undefined) {
    fields.push("min_order_value = ?");
    params.push(input.minOrderValue);
  }
  if (input.validFrom !== undefined) {
    fields.push("valid_from = ?");
    params.push(toSqlStartDateTime(input.validFrom));
  }
  if (input.validTo !== undefined) {
    fields.push("valid_to = ?");
    params.push(toSqlEndDateTime(input.validTo));
  }
  if (input.usageLimit !== undefined) {
    fields.push("usage_limit = ?");
    params.push(input.usageLimit);
  }
  if (input.isActive !== undefined) {
    fields.push("is_active = ?");
    params.push(input.isActive ? 1 : 0);
  }

  if (fields.length === 0) return false;
  params.push(id);

  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE vouchers SET ${fields.join(", ")} WHERE id = ?`,
    params
  );
  return result.affectedRows > 0;
}

export async function toggleVoucherActive(
  id: number,
  isActive?: boolean
): Promise<VoucherRow | null> {
  const existing = await findVoucherById(id);
  if (!existing) return null;

  const nextActive = isActive !== undefined ? isActive : !existing.is_active;
  await pool.query("UPDATE vouchers SET is_active = ? WHERE id = ?", [
    nextActive ? 1 : 0,
    id,
  ]);
  return findVoucherById(id);
}

export async function deleteVoucher(id: number): Promise<boolean> {
  const [result] = await pool.query<ResultSetHeader>(
    "DELETE FROM vouchers WHERE id = ?",
    [id]
  );
  return result.affectedRows > 0;
}
