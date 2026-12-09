import { apiRequest, type ApiResponse } from "./api";

export type VoucherDiscountType = "fixed" | "percent";

export interface VoucherItem {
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

export interface VoucherStats {
  total: number;
  active: number;
  inactive: number;
  expired: number;
  totalUsed: number;
}

export interface VoucherListData {
  vouchers: VoucherItem[];
  stats: VoucherStats;
}

export interface VoucherPayload {
  code: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  validFrom: string;
  validTo: string;
  usageLimit: number;
  isActive?: boolean;
}

export const voucherService = {
  /** Danh sách mã giảm giá đang hoạt động cho khách chọn nhanh ở Checkout */
  async getPublic(): Promise<ApiResponse<VoucherItem[]>> {
    return apiRequest<VoucherItem[]>("/vouchers/public");
  },

  /** Admin/Manager: danh sách tất cả voucher + thống kê */
  async getAll(): Promise<ApiResponse<VoucherListData>> {
    return apiRequest<VoucherListData>("/vouchers");
  },

  /** Admin/Manager: tạo voucher mới */
  async create(payload: VoucherPayload): Promise<ApiResponse<{ voucher: VoucherItem }>> {
    return apiRequest<{ voucher: VoucherItem }>("/vouchers", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Admin/Manager: cập nhật voucher */
  async update(id: number, payload: VoucherPayload): Promise<ApiResponse<{ voucher: VoucherItem }>> {
    return apiRequest<{ voucher: VoucherItem }>(`/vouchers/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  /** Admin/Manager: bật / tạm khóa voucher */
  async toggle(id: number, isActive?: boolean): Promise<ApiResponse<{ voucher: VoucherItem }>> {
    return apiRequest<{ voucher: VoucherItem }>(`/vouchers/${id}/toggle`, {
      method: "PATCH",
      body: JSON.stringify(isActive !== undefined ? { isActive } : {}),
    });
  },

  /** Admin/Manager: xóa voucher */
  async remove(id: number): Promise<ApiResponse<null>> {
    return apiRequest<null>(`/vouchers/${id}`, {
      method: "DELETE",
    });
  },
};
