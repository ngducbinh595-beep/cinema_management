import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Plus,
  Search,
  TicketPercent,
  Copy,
  Check,
  Pencil,
  Trash2,
  Power,
  Sparkles,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  voucherService,
  type VoucherDiscountType,
  type VoucherItem,
  type VoucherStats,
} from "@/services/voucher.service"

type FilterTab = "all" | "active" | "inactive" | "expired"

function formatVND(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} đ`
}

function toLocalInputDate(date: Date): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const dd = String(date.getDate()).padStart(2, "0")
  return `${yyyy}-${mm}-${dd}`
}

function toInputDate(iso: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : toLocalInputDate(d)
}

function formatDateVN(iso: string): string {
  return new Date(iso).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

function generateRandomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let suffix = ""
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)]
  }
  return `CM${suffix}`
}

function getVoucherStatus(v: VoucherItem): {
  key: "active" | "inactive" | "expired" | "upcoming" | "exhausted"
  label: string
  cls: string
} {
  if (!v.is_active) {
    return {
      key: "inactive",
      label: "Tạm khóa",
      cls: "border-[#5c3e1e] bg-[#2d1e10] text-[#ffbd7a]",
    }
  }
  const now = Date.now()
  const from = new Date(v.valid_from).getTime()
  const to = new Date(v.valid_to).getTime()
  if (now < from) {
    return {
      key: "upcoming",
      label: "Sắp diễn ra",
      cls: "border-[#243b55] bg-[#132235] text-[#7dd3fc]",
    }
  }
  if (now > to) {
    return {
      key: "expired",
      label: "Hết hạn",
      cls: "border-[#682424] bg-[#2d1515] text-[#ffb4b4]",
    }
  }
  if (v.usage_count >= v.usage_limit) {
    return {
      key: "exhausted",
      label: "Hết lượt",
      cls: "border-[#682424] bg-[#2d1515] text-[#ffb4b4]",
    }
  }
  return {
    key: "active",
    label: "Đang hoạt động",
    cls: "border-[#2a3c25] bg-[#162518] text-[#caef6b]",
  }
}

export const AdminVouchersPage = () => {
  const [vouchers, setVouchers] = useState<VoucherItem[]>([])
  const [stats, setStats] = useState<VoucherStats>({
    total: 0,
    active: 0,
    inactive: 0,
    expired: 0,
    totalUsed: 0,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [search, setSearch] = useState("")
  const [filterTab, setFilterTab] = useState<FilterTab>("all")
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [togglingId, setTogglingId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VoucherItem | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingVoucher, setEditingVoucher] = useState<VoucherItem | null>(null)
  const [formCode, setFormCode] = useState("")
  const [formType, setFormType] = useState<VoucherDiscountType>("fixed")
  const [formValue, setFormValue] = useState("30000")
  const [formMaxDiscount, setFormMaxDiscount] = useState("50000")
  const [formMinOrder, setFormMinOrder] = useState("100000")
  const [formUsageLimit, setFormUsageLimit] = useState("100")
  const [formValidFrom, setFormValidFrom] = useState(() => toLocalInputDate(new Date()))
  const [formValidTo, setFormValidTo] = useState(() => {
    const d = new Date()
    d.setMonth(d.getMonth() + 1)
    return toLocalInputDate(d)
  })
  const [formIsActive, setFormIsActive] = useState(true)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const loadVouchers = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    const res = await voucherService.getAll()
    if (res.success && res.data) {
      setVouchers(res.data.vouchers || [])
      setStats(res.data.stats)
    } else {
      setError(res.message || "Không tải được danh sách mã giảm giá.")
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    void loadVouchers()
  }, [loadVouchers])

  const openCreateModal = () => {
    const today = toLocalInputDate(new Date())
    const nextMonth = new Date()
    nextMonth.setMonth(nextMonth.getMonth() + 1)
    setEditingVoucher(null)
    setFormCode("")
    setFormType("fixed")
    setFormValue("30000")
    setFormMaxDiscount("50000")
    setFormMinOrder("100000")
    setFormUsageLimit("100")
    setFormValidFrom(today)
    setFormValidTo(toLocalInputDate(nextMonth))
    setFormIsActive(true)
    setFormError(null)
    setIsModalOpen(true)
  }

  const openEditModal = (v: VoucherItem) => {
    setEditingVoucher(v)
    setFormCode(v.code)
    setFormType(v.discount_type)
    setFormValue(String(v.discount_value))
    setFormMaxDiscount(String(v.max_discount))
    setFormMinOrder(String(v.min_order_value))
    setFormUsageLimit(String(v.usage_limit))
    setFormValidFrom(toInputDate(v.valid_from))
    setFormValidTo(toInputDate(v.valid_to))
    setFormIsActive(v.is_active)
    setFormError(null)
    setIsModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const code = formCode.trim().toUpperCase()
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
      setFormError("Mã giảm giá phải từ 3–30 ký tự, chỉ gồm chữ không dấu, số, '-' hoặc '_'.")
      return
    }
    const valueNum = Number(formValue)
    if (!Number.isFinite(valueNum) || valueNum <= 0) {
      setFormError("Giá trị giảm phải lớn hơn 0.")
      return
    }
    if (formType === "percent" && (valueNum < 1 || valueNum > 100)) {
      setFormError("Phần trăm giảm giá phải từ 1% đến 100%.")
      return
    }
    if (formType === "fixed" && valueNum < 1000) {
      setFormError("Số tiền giảm cố định tối thiểu là 1.000 đ.")
      return
    }
    const maxNum = formType === "percent" ? Number(formMaxDiscount) : valueNum
    if (formType === "percent" && (!Number.isFinite(maxNum) || maxNum < 1000)) {
      setFormError("Mức giảm tối đa cho voucher % tối thiểu là 1.000 đ.")
      return
    }
    const minOrderNum = Number(formMinOrder || 0)
    if (!Number.isFinite(minOrderNum) || minOrderNum < 0) {
      setFormError("Đơn tối thiểu không được âm.")
      return
    }
    const limitNum = Number(formUsageLimit)
    if (!Number.isInteger(limitNum) || limitNum < 1) {
      setFormError("Giới hạn lượt dùng phải là số nguyên >= 1.")
      return
    }
    if (!formValidFrom || !formValidTo || formValidTo < formValidFrom) {
      setFormError("Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.")
      return
    }

    setIsSaving(true)
    setFormError(null)
    setNotice(null)

    const payload = {
      code,
      discountType: formType,
      discountValue: valueNum,
      maxDiscount: maxNum,
      minOrderValue: minOrderNum,
      validFrom: formValidFrom,
      validTo: formValidTo,
      usageLimit: limitNum,
      isActive: formIsActive,
    }

    const res = editingVoucher
      ? await voucherService.update(editingVoucher.id, payload)
      : await voucherService.create(payload)

    setIsSaving(false)
    if (res.success) {
      setIsModalOpen(false)
      await loadVouchers()
      setNotice(
        res.message ||
          (editingVoucher ? `Đã cập nhật mã "${code}".` : `Đã tạo mã giảm giá "${code}".`)
      )
    } else {
      setFormError(res.message || "Không thể lưu mã giảm giá.")
    }
  }

  const handleToggle = async (v: VoucherItem) => {
    setTogglingId(v.id)
    setError(null)
    setNotice(null)
    const res = await voucherService.toggle(v.id)
    setTogglingId(null)
    if (res.success) {
      await loadVouchers()
      setNotice(res.message || "Đã cập nhật trạng thái mã giảm giá.")
    } else {
      setError(res.message || "Không thể đổi trạng thái mã giảm giá.")
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    setError(null)
    setNotice(null)
    const res = await voucherService.remove(deleteTarget.id)
    setIsDeleting(false)
    if (res.success) {
      const removedCode = deleteTarget.code
      setDeleteTarget(null)
      await loadVouchers()
      setNotice(res.message || `Đã xóa mã "${removedCode}".`)
    } else {
      setDeleteTarget(null)
      setError(res.message || "Không thể xóa mã giảm giá.")
    }
  }

  const handleCopyCode = async (v: VoucherItem) => {
    try {
      await navigator.clipboard.writeText(v.code)
      setCopiedId(v.id)
      setTimeout(() => setCopiedId((prev) => (prev === v.id ? null : prev)), 1500)
    } catch {
      // ignore clipboard errors
    }
  }

  const filteredVouchers = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return vouchers.filter((v) => {
      if (kw && !v.code.toLowerCase().includes(kw)) return false
      const st = getVoucherStatus(v).key
      if (filterTab === "active") return st === "active" || st === "upcoming"
      if (filterTab === "inactive") return st === "inactive"
      if (filterTab === "expired") return st === "expired" || st === "exhausted"
      return true
    })
  }, [vouchers, search, filterTab])

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#caef6b]">
            KHUYẾN MÃI & ƯU ĐÃI
          </span>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-white">
            Quản lý mã giảm giá (Voucher)
          </h1>
          <p className="mt-1 text-xs text-[#9ba9ba]">
            Tạo, chỉnh sửa và kiểm soát mã ưu đãi cho khách hàng áp dụng khi thanh toán vé.
          </p>
        </div>

        <Button
          onClick={openCreateModal}
          className="rounded-xl bg-[#caef6b] px-4 py-2 text-xs font-bold text-[#090d14] hover:bg-[#b8df5b]"
        >
          <Plus className="mr-1.5 size-4" />
          Tạo mã giảm giá
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[#682424] bg-[#2d1515] px-4 py-3 text-xs text-[#ffb4b4]">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-[#2a3c25] bg-[#121f15] px-4 py-3 text-xs text-[#caef6b]">
          {notice}
        </div>
      )}

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9ba9ba]">
            Tổng số mã
          </p>
          <p className="mt-2 text-2xl font-black text-white">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-[#2a3c25] bg-[#121923] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#caef6b]">
            Đang hoạt động
          </p>
          <p className="mt-2 text-2xl font-black text-[#caef6b]">{stats.active}</p>
        </div>
        <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#ffbd7a]">
            Tạm khóa / Hết hạn
          </p>
          <p className="mt-2 text-2xl font-black text-white">
            {stats.inactive + stats.expired}
          </p>
        </div>
        <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9ba9ba]">
            Lượt đã sử dụng
          </p>
          <p className="mt-2 text-2xl font-black text-white">{stats.totalUsed}</p>
        </div>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#1f2c3d] bg-[#121923] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "all", label: "Tất cả" },
              { id: "active", label: "Đang hoạt động" },
              { id: "inactive", label: "Tạm khóa" },
              { id: "expired", label: "Hết hạn / Hết lượt" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                filterTab === tab.id
                  ? "bg-[#caef6b] text-[#090d14]"
                  : "border border-[#243041] bg-[#0c121a] text-[#9ba9ba] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9ba9ba]" />
          <Input
            placeholder="Tìm mã voucher..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-9 text-xs"
          />
        </div>
      </div>

      {/* Voucher Table */}
      <div className="overflow-hidden rounded-3xl border border-[#1f2c3d] bg-[#121923] shadow-xl">
        {isLoading ? (
          <div className="flex min-h-[220px] items-center justify-center gap-2 text-xs text-[#9ba9ba]">
            <Loader2 className="size-5 animate-spin text-[#caef6b]" />
            <span>Đang tải danh sách mã giảm giá...</span>
          </div>
        ) : filteredVouchers.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 p-8 text-center">
            <TicketPercent className="size-8 text-[#384c66]" />
            <p className="text-sm font-semibold text-white">Chưa có mã giảm giá phù hợp</p>
            <p className="text-xs text-[#9ba9ba]">
              Bấm “Tạo mã giảm giá” để phát hành ưu đãi mới cho khách hàng.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1f2c3d] bg-[#0c121a] text-[10px] font-bold uppercase tracking-wider text-[#9ba9ba]">
                  <th className="px-5 py-3.5">Mã ưu đãi</th>
                  <th className="px-4 py-3.5">Mức giảm</th>
                  <th className="px-4 py-3.5">Đơn tối thiểu</th>
                  <th className="px-4 py-3.5">Lượt dùng</th>
                  <th className="px-4 py-3.5">Thời hạn</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f2c3d]">
                {filteredVouchers.map((v) => {
                  const status = getVoucherStatus(v)
                  const pct = Math.min(
                    100,
                    Math.round((v.usage_count / Math.max(1, v.usage_limit)) * 100)
                  )
                  return (
                    <tr key={v.id} className="transition-colors hover:bg-[#16202c]/70">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg border border-[#2a3c25] bg-[#162518] px-2.5 py-1 font-mono text-xs font-black tracking-wider text-[#caef6b]">
                            {v.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(v)}
                            title="Sao chép mã"
                            className="rounded-lg p-1 text-[#9ba9ba] hover:bg-[#1f2c3d] hover:text-white"
                          >
                            {copiedId === v.id ? (
                              <Check className="size-3.5 text-[#caef6b]" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        {v.discount_type === "percent" ? (
                          <div>
                            <span className="font-bold text-white">Giảm {v.discount_value}%</span>
                            <p className="text-[10px] text-[#9ba9ba]">
                              Tối đa {formatVND(v.max_discount)}
                            </p>
                          </div>
                        ) : (
                          <span className="font-bold text-white">
                            Giảm {formatVND(v.discount_value)}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-4 text-[#9ba9ba]">
                        {v.min_order_value > 0 ? formatVND(v.min_order_value) : "Không giới hạn"}
                      </td>

                      <td className="px-4 py-4">
                        <div className="w-28 space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="font-semibold text-white">{v.usage_count}</span>
                            <span className="text-[#9ba9ba]">/ {v.usage_limit}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-[#1a2431]">
                            <div
                              className="h-full rounded-full bg-[#caef6b]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 text-[11px] text-[#9ba9ba]">
                        <div>{formatDateVN(v.valid_from)}</div>
                        <div>→ {formatDateVN(v.valid_to)}</div>
                      </td>

                      <td className="px-4 py-4">
                        <Badge className={`text-[10px] ${status.cls}`}>{status.label}</Badge>
                      </td>

                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleToggle(v)}
                            disabled={togglingId === v.id}
                            title={v.is_active ? "Tạm khóa mã" : "Kích hoạt lại mã"}
                            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                              v.is_active
                                ? "border-[#5c3e1e] bg-[#2d1e10] text-[#ffbd7a] hover:bg-[#3b2613]"
                                : "border-[#2a3c25] bg-[#162518] text-[#caef6b] hover:bg-[#1e3120]"
                            }`}
                          >
                            {togglingId === v.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Power className="size-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(v)}
                            title="Chỉnh sửa"
                            className="rounded-lg border border-[#243041] bg-[#16202c] p-1.5 text-[#9ba9ba] transition-colors hover:border-[#caef6b] hover:text-white"
                          >
                            <Pencil className="size-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(v)}
                            title="Xóa mã"
                            className="rounded-lg border border-[#682424] bg-[#2d1515] p-1.5 text-[#ff8e8e] transition-colors hover:bg-[#3a1a1a]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!isSaving) setIsModalOpen(false)
          }}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-[#2a3c25] bg-[#0b1310] p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#1f2c3d] pb-4">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-[#caef6b]/15 text-[#caef6b]">
                  <TicketPercent className="size-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {editingVoucher ? `Chỉnh sửa mã ${editingVoucher.code}` : "Tạo mã giảm giá mới"}
                  </h2>
                  <p className="text-[11px] text-[#9ba9ba]">
                    Khách hàng có thể áp dụng ngay tại bước thanh toán.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
                className="rounded-lg p-1.5 text-[#9ba9ba] hover:bg-[#16202c] hover:text-white"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="v-code">Mã giảm giá *</Label>
                <div className="flex gap-2">
                  <Input
                    id="v-code"
                    placeholder="VD: SALE2026, CMVIP30"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    required
                    className="font-mono uppercase tracking-wider"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFormCode(generateRandomCode())}
                    className="shrink-0 border-[#2a3c25] bg-[#162518] text-xs text-[#caef6b] hover:bg-[#1f3421]"
                  >
                    <Sparkles className="mr-1.5 size-3.5" />
                    Tạo ngẫu nhiên
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Loại ưu đãi</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormType("fixed")
                      if (Number(formValue) <= 100) setFormValue("30000")
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                      formType === "fixed"
                        ? "border-[#caef6b] bg-[#162518] text-[#caef6b]"
                        : "border-[#243041] bg-[#121923] text-[#9ba9ba] hover:text-white"
                    }`}
                  >
                    Giảm số tiền (VNĐ)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormType("percent")
                      if (Number(formValue) > 100) setFormValue("20")
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                      formType === "percent"
                        ? "border-[#caef6b] bg-[#162518] text-[#caef6b]"
                        : "border-[#243041] bg-[#121923] text-[#9ba9ba] hover:text-white"
                    }`}
                  >
                    Giảm theo phần trăm (%)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="v-value">
                    {formType === "percent" ? "Phần trăm giảm (%) *" : "Số tiền giảm (VNĐ) *"}
                  </Label>
                  <Input
                    id="v-value"
                    type="number"
                    min={1}
                    max={formType === "percent" ? 100 : undefined}
                    value={formValue}
                    onChange={(e) => setFormValue(e.target.value)}
                    required
                  />
                </div>

                {formType === "percent" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="v-max">Giảm tối đa (VNĐ) *</Label>
                    <Input
                      id="v-max"
                      type="number"
                      min={1000}
                      value={formMaxDiscount}
                      onChange={(e) => setFormMaxDiscount(e.target.value)}
                      required
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="v-min">Đơn tối thiểu (VNĐ)</Label>
                    <Input
                      id="v-min"
                      type="number"
                      min={0}
                      value={formMinOrder}
                      onChange={(e) => setFormMinOrder(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                {formType === "percent" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="v-min-pct">Đơn tối thiểu (VNĐ)</Label>
                    <Input
                      id="v-min-pct"
                      type="number"
                      min={0}
                      value={formMinOrder}
                      onChange={(e) => setFormMinOrder(e.target.value)}
                    />
                  </div>
                )}
                <div className={`space-y-1.5 ${formType === "fixed" ? "col-span-2" : ""}`}>
                  <Label htmlFor="v-limit">Giới hạn lượt sử dụng *</Label>
                  <Input
                    id="v-limit"
                    type="number"
                    min={1}
                    value={formUsageLimit}
                    onChange={(e) => setFormUsageLimit(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="v-from">Áp dụng từ ngày *</Label>
                  <Input
                    id="v-from"
                    type="date"
                    value={formValidFrom}
                    onChange={(e) => setFormValidFrom(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="v-to">Đến hết ngày *</Label>
                  <Input
                    id="v-to"
                    type="date"
                    value={formValidTo}
                    onChange={(e) => setFormValidTo(e.target.value)}
                    required
                  />
                </div>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#682424] bg-[#2d1515] px-3 py-2.5 text-[11px] text-[#ffb4b4]">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-[#1f2c3d] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="rounded-xl border border-[#243041] px-4 py-2.5 text-xs font-semibold text-[#9ba9ba] hover:text-white"
                >
                  Hủy
                </button>
                <Button
                  type="submit"
                  disabled={isSaving}
                  className="h-10 rounded-xl bg-[#caef6b] px-5 text-xs font-bold text-[#090d14] hover:bg-[#b8df5b] disabled:opacity-60"
                >
                  {isSaving ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="size-4 animate-spin" />
                      Đang lưu...
                    </span>
                  ) : editingVoucher ? (
                    "Lưu thay đổi"
                  ) : (
                    "Tạo mã giảm giá"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!isDeleting) setDeleteTarget(null)
          }}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-[#682424] bg-[#140d0e] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-white">Xác nhận xóa mã giảm giá</h3>
            <p className="mt-2 text-xs text-[#9ba9ba]">
              Bạn có chắc muốn xóa mã <strong className="text-white">{deleteTarget.code}</strong>?
              {deleteTarget.usage_count > 0 && (
                <span className="mt-1 block text-[#ffbd7a]">
                  Mã này đã có {deleteTarget.usage_count} lượt dùng — bạn cũng có thể Tạm khóa thay vì xóa.
                </span>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="rounded-xl border border-[#243041] px-4 py-2 text-xs font-semibold text-[#9ba9ba] hover:text-white"
              >
                Hủy
              </button>
              <Button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={isDeleting}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500"
              >
                {isDeleting ? "Đang xóa..." : "Xóa mã"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
