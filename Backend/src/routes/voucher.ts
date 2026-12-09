import { Router } from "express";
import {
  getAllVouchers,
  getActivePublicVouchers,
  findVoucherById,
  isVoucherCodeTaken,
  createVoucher,
  updateVoucher,
  toggleVoucherActive,
  deleteVoucher,
  type VoucherDiscountType,
  type VoucherInput,
} from "../models/voucher.model.js";
import { authenticateToken, requireManagerOrAdmin } from "./auth.js";

const voucherRouter = Router();

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function validateVoucherPayload(body: Record<string, unknown>): {
  data?: VoucherInput;
  error?: string;
} {
  const code = String(body.code || "").trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{3,30}$/.test(code)) {
    return {
      error: "Mã giảm giá phải từ 3–30 ký tự, chỉ gồm chữ không dấu, số, '-' hoặc '_'!",
    };
  }

  const discountType = String(body.discountType || "fixed") as VoucherDiscountType;
  if (discountType !== "fixed" && discountType !== "percent") {
    return { error: "Loại giảm giá chỉ nhận 'fixed' hoặc 'percent'!" };
  }

  const discountValue = Number(body.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { error: "Giá trị giảm phải lớn hơn 0!" };
  }
  if (discountType === "percent" && (discountValue < 1 || discountValue > 100)) {
    return { error: "Phần trăm giảm giá phải từ 1% đến 100%!" };
  }
  if (discountType === "fixed" && discountValue < 1000) {
    return { error: "Số tiền giảm cố định tối thiểu là 1.000 đ!" };
  }

  let maxDiscount = discountValue;
  if (discountType === "percent") {
    const rawMax = Number(body.maxDiscount);
    if (!Number.isFinite(rawMax) || rawMax < 1000) {
      return { error: "Mức giảm tối đa cho voucher phần trăm tối thiểu là 1.000 đ!" };
    }
    maxDiscount = rawMax;
  }

  const minOrderValue = Number(body.minOrderValue ?? 0);
  if (!Number.isFinite(minOrderValue) || minOrderValue < 0) {
    return { error: "Đơn tối thiểu không được âm!" };
  }

  const usageLimit = Number(body.usageLimit ?? 100);
  if (!Number.isInteger(usageLimit) || usageLimit < 1) {
    return { error: "Giới hạn lượt sử dụng phải là số nguyên >= 1!" };
  }

  const validFrom = String(body.validFrom || "").trim();
  const validTo = String(body.validTo || "").trim();
  const fromMs = Date.parse(validFrom);
  const toMs = Date.parse(validTo);
  if (!validFrom || !validTo || Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return { error: "Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc hợp lệ!" };
  }
  if (toMs < fromMs) {
    return { error: "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu!" };
  }

  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  return {
    data: {
      code,
      discountType,
      discountValue,
      maxDiscount,
      minOrderValue,
      validFrom,
      validTo,
      usageLimit,
      isActive,
    },
  };
}

// GET /api/vouchers/public - Danh sách voucher khả dụng cho khách hàng chọn nhanh ở Checkout
voucherRouter.get("/public", async (_req, res) => {
  try {
    const vouchers = await getActivePublicVouchers();
    return res.json({ success: true, data: vouchers });
  } catch (error) {
    console.error("Lỗi tải danh sách voucher công khai:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi tải danh sách ưu đãi!",
    });
  }
});

// GET /api/vouchers - Admin/Manager: danh sách tất cả voucher + thống kê
voucherRouter.get("/", authenticateToken, requireManagerOrAdmin, async (_req, res) => {
  try {
    const vouchers = await getAllVouchers();
    const now = Date.now();
    let active = 0;
    let inactive = 0;
    let expired = 0;
    let totalUsed = 0;

    for (const v of vouchers) {
      totalUsed += v.usage_count;
      const isExpiredOrOut = new Date(v.valid_to).getTime() < now || v.usage_count >= v.usage_limit;
      if (!v.is_active) inactive++;
      else if (isExpiredOrOut) expired++;
      else active++;
    }

    return res.json({
      success: true,
      data: {
        vouchers,
        stats: {
          total: vouchers.length,
          active,
          inactive,
          expired,
          totalUsed,
        },
      },
    });
  } catch (error) {
    console.error("Lỗi tải danh sách voucher:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi tải danh sách voucher!",
    });
  }
});

// POST /api/vouchers - Admin/Manager: tạo voucher mới
voucherRouter.post("/", authenticateToken, requireManagerOrAdmin, async (req, res) => {
  try {
    const { data, error } = validateVoucherPayload(req.body || {});
    if (error || !data) {
      return res.status(400).json({ success: false, message: error || "Dữ liệu không hợp lệ!" });
    }

    if (await isVoucherCodeTaken(data.code)) {
      return res.status(409).json({
        success: false,
        message: `Mã giảm giá "${data.code}" đã tồn tại!`,
      });
    }

    const created = await createVoucher(data);
    const voucher = await findVoucherById(created.id);

    return res.status(201).json({
      success: true,
      message: `Đã tạo mã giảm giá "${data.code}"!`,
      data: { voucher },
    });
  } catch (error) {
    console.error("Lỗi tạo voucher:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi tạo mã giảm giá!",
    });
  }
});

// PUT /api/vouchers/:id - Admin/Manager: cập nhật thông tin voucher
voucherRouter.put("/:id", authenticateToken, requireManagerOrAdmin, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "ID voucher không hợp lệ!" });

    const existing = await findVoucherById(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Không tìm thấy mã giảm giá!" });
    }

    const { data, error } = validateVoucherPayload(req.body || {});
    if (error || !data) {
      return res.status(400).json({ success: false, message: error || "Dữ liệu không hợp lệ!" });
    }

    if (await isVoucherCodeTaken(data.code, id)) {
      return res.status(409).json({
        success: false,
        message: `Mã giảm giá "${data.code}" đã tồn tại!`,
      });
    }

    await updateVoucher(id, data);
    const voucher = await findVoucherById(id);

    return res.json({
      success: true,
      message: `Đã cập nhật mã giảm giá "${data.code}"!`,
      data: { voucher },
    });
  } catch (error) {
    console.error("Lỗi cập nhật voucher:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi cập nhật mã giảm giá!",
    });
  }
});

// PATCH /api/vouchers/:id/toggle - Admin/Manager: bật / tạm khóa nhanh voucher
voucherRouter.patch("/:id/toggle", authenticateToken, requireManagerOrAdmin, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "ID voucher không hợp lệ!" });

    const isActive =
      req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined;
    const updated = await toggleVoucherActive(id, isActive);
    if (!updated) {
      return res.status(404).json({ success: false, message: "Không tìm thấy mã giảm giá!" });
    }

    return res.json({
      success: true,
      message: updated.is_active
        ? `Đã kích hoạt mã "${updated.code}".`
        : `Đã tạm khóa mã "${updated.code}".`,
      data: { voucher: updated },
    });
  } catch (error) {
    console.error("Lỗi đổi trạng thái voucher:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi đổi trạng thái mã giảm giá!",
    });
  }
});

// DELETE /api/vouchers/:id - Admin/Manager: xóa voucher
voucherRouter.delete("/:id", authenticateToken, requireManagerOrAdmin, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: "ID voucher không hợp lệ!" });

    const existing = await findVoucherById(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Không tìm thấy mã giảm giá!" });
    }

    await deleteVoucher(id);
    return res.json({
      success: true,
      message: `Đã xóa mã giảm giá "${existing.code}".`,
    });
  } catch (error) {
    console.error("Lỗi xóa voucher:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi xóa mã giảm giá!",
    });
  }
});

export default voucherRouter;
