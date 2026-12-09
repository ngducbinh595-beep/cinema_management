import { useCallback, useEffect, useState } from "react"
import {
    Plus,
    Settings2,
    Loader2,
    AlertCircle,
    AlertTriangle,
    Power,
    X,
    Armchair,
    Crown,
    Heart,
    Ban,
    Save,
    RotateCcw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { AddRoomModal } from "@/components/admin/AddRoomModal"
import { roomService, type AdminRoom, type SeatType } from "@/services/room.service"

/** Chia đều và căn giữa `targetCount` ghế Sweetbox trên danh sách hàng `sbRows` */
function distributeSweetboxSeats(
    sbRows: string[],
    cols: number,
    targetCount: number
): Map<string, Set<number>> {
    const result = new Map<string, Set<number>>()
    if (sbRows.length === 0 || cols <= 0) return result

    const clamped = Math.max(0, Math.min(targetCount, sbRows.length * cols))
    const base = Math.floor(clamped / sbRows.length)
    const rem = clamped % sbRows.length

    sbRows.forEach((row, idx) => {
        const countForRow = Math.min(cols, base + (idx < rem ? 1 : 0))
        const colSet = new Set<number>()
        if (countForRow > 0) {
            const startCol = Math.floor((cols - countForRow) / 2) + 1
            for (let c = startCol; c < startCol + countForRow; c++) {
                colSet.add(c)
            }
        }
        result.set(row, colSet)
    })

    return result
}

const PRICING_TIERS = [
    {
        id: "p1",
        timeSlot: "Ngày thường (Trước 17:00)",
        regularPrice: "70.000 đ",
        vipPrice: "100.000 đ",
        applyDays: "Thứ Hai - Thứ Sáu",
    },
    {
        id: "p2",
        timeSlot: "Ngày thường (Từ 17:00)",
        regularPrice: "90.000 đ",
        vipPrice: "120.000 đ",
        applyDays: "Thứ Hai - Thứ Sáu",
    },
    {
        id: "p3",
        timeSlot: "Cuối tuần (Cả ngày)",
        regularPrice: "90.000 đ",
        vipPrice: "120.000 đ",
        applyDays: "Thứ Bảy, Chủ Nhật & Ngày lễ",
    },
]

export const AdminRoomsPage = () => {
    const [rooms, setRooms] = useState<AdminRoom[]>([])
    const [selectedId, setSelectedId] = useState<number | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const [isAddOpen, setIsAddOpen] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    const [statusTarget, setStatusTarget] = useState<AdminRoom | null>(null)
    const [isStatusUpdating, setIsStatusUpdating] = useState(false)

    // Form cấu hình
    const [roomName, setRoomName] = useState("")
    const [formRows, setFormRows] = useState("8")
    const [formCols, setFormCols] = useState("14")
    const [formFormat, setFormFormat] = useState("2D")
    const [formAudio, setFormAudio] = useState("Dolby Atmos")
    const [formVipRows, setFormVipRows] = useState("F,G")
    const [formSweetboxRows, setFormSweetboxRows] = useState("")
    const [formTotalSeats, setFormTotalSeats] = useState("120")
    const [formRegularCount, setFormRegularCount] = useState("80")
    const [formVipCount, setFormVipCount] = useState("40")
    const [formSweetboxCount, setFormSweetboxCount] = useState("0")

    // State chỉnh sửa sơ đồ ghế tùy chỉnh
    const [seatMap, setSeatMap] = useState<Record<string, SeatType>>({})
    const [activeBrush, setActiveBrush] = useState<SeatType>("sweetbox")
    const [isLoadingSeats, setIsLoadingSeats] = useState(false)
    const [isSavingSeats, setIsSavingSeats] = useState(false)
    const [hasSeatChanges, setHasSeatChanges] = useState(false)

    const loadSeatMap = useCallback(async (roomId: number) => {
        setIsLoadingSeats(true)
        const res = await roomService.getRoomSeats(roomId)
        if (res.success && res.data?.seats) {
            const nextMap: Record<string, SeatType> = {}
            const sweetboxRowSet = new Set<string>()
            let sbCount = 0
            for (const s of res.data.seats) {
                const rLabel = s.row_label.toUpperCase()
                nextMap[`${rLabel}${s.col_number}`] = s.seat_type
                if (s.seat_type === "sweetbox") {
                    sweetboxRowSet.add(rLabel)
                    sbCount++
                }
            }
            setSeatMap(nextMap)
            setFormSweetboxRows(Array.from(sweetboxRowSet).sort().join(","))
            setFormSweetboxCount(String(sbCount))
            setHasSeatChanges(false)
        }
        setIsLoadingSeats(false)
    }, [])

    const applyRoomToForm = (room: AdminRoom) => {
        setSelectedId(room.id)
        setRoomName(room.name)
        setFormRows(String(room.rows_count))
        setFormCols(String(room.cols_count))
        setFormFormat(room.format)
        setFormAudio(room.audio)
        setFormVipRows(room.vip_rows || "")
        setFormSweetboxRows(room.sweetbox_rows || "")
        setFormTotalSeats(String(room.total_seats))
        setFormRegularCount(String(room.regular_count))
        setFormVipCount(String(room.vip_count))
        setFormSweetboxCount(String(room.sweetbox_count || 0))
        setNotice(null)
        void loadSeatMap(room.id)
    }

    const loadRooms = useCallback(async (keepId?: number | null) => {
        setIsLoading(true)
        setError(null)

        const res = await roomService.getRooms(1)
        if (res.success && res.data) {
            setRooms(res.data)
            const target =
                (keepId ? res.data.find((room) => room.id === keepId) : undefined) ||
                res.data[0]
            if (target) applyRoomToForm(target)
        } else {
            setError(res.message || "Không tải được danh sách phòng từ database.")
        }

        setIsLoading(false)
    }, [])

    useEffect(() => {
        void loadRooms(null)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const selectedRoom = rooms.find((room) => room.id === selectedId) || null

    const handleSaveConfig = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!selectedId) return

        if (!roomName.trim()) {
            setError("Tên phòng không được để trống.")
            return
        }

        const parsedRows = Math.min(Math.max(Number(formRows) || 8, 1), 20)
        const parsedCols = Math.min(Math.max(Number(formCols) || 14, 1), 20)
        const lastRowChar = String.fromCharCode(65 + parsedRows - 1)
        const parseRowInput = (raw: string) => {
            const cleaned = raw.trim().toUpperCase()
            if (!cleaned) return { rows: [] as string[], hasInvalidChar: false }
            const hasInvalidChar = /[^A-Z,;\s]/.test(cleaned)
            const rows = Array.from(new Set(cleaned.match(/[A-Z]/g) || []))
            return { rows, hasInvalidChar }
        }
        const parsedVip = parseRowInput(formVipRows)
        const parsedSb = parseRowInput(formSweetboxRows)
        if (parsedVip.hasInvalidChar || parsedSb.hasInvalidChar) {
            setError("Ký hiệu hàng ghế chỉ được nhập chữ cái (VD: F,G hoặc FG).")
            return
        }
        const vipList = parsedVip.rows
        const sbList = parsedSb.rows
        const isValidRowToken = (t: string) => {
            const idx = t.charCodeAt(0) - 65
            return idx >= 0 && idx < parsedRows
        }

        const invalidVip = vipList.filter((t) => !isValidRowToken(t))
        if (invalidVip.length > 0) {
            setError(`Hàng ghế VIP [${invalidVip.join(", ")}] vượt quá số hàng của phòng (A–${lastRowChar}).`)
            return
        }
        const invalidSb = sbList.filter((t) => !isValidRowToken(t))
        if (invalidSb.length > 0) {
            setError(`Hàng ghế Sweetbox [${invalidSb.join(", ")}] vượt quá số hàng của phòng (A–${lastRowChar}).`)
            return
        }
        const overlapRows = vipList.filter((t) => sbList.includes(t))
        if (overlapRows.length > 0) {
            setError(`Hàng [${overlapRows.join(", ")}] không thể vừa là ghế VIP vừa là Sweetbox.`)
            return
        }

        const maxSbCapacity = sbList.length * parsedCols
        const requestedSb = Number(formSweetboxCount)
        if (sbList.length > 0 && (!Number.isInteger(requestedSb) || requestedSb < 0)) {
            setError("Số ghế Sweetbox không hợp lệ.")
            return
        }
        if (sbList.length > 0 && requestedSb > maxSbCapacity) {
            setError(
                `Số ghế Sweetbox (${requestedSb}) vượt quá sức chứa của ${sbList.length} hàng Sweetbox (tối đa ${maxSbCapacity} ghế).`
            )
            return
        }
        const targetSbCount = sbList.length > 0 ? (requestedSb > 0 ? requestedSb : maxSbCapacity) : 0
        const sbColsByRow = distributeSweetboxSeats(sbList, parsedCols, targetSbCount)

        setIsSaving(true)
        setError(null)
        setNotice(null)

        const nextRowLabels = Array.from({ length: parsedRows }, (_, index) =>
            String.fromCharCode(65 + index)
        )
        const nextVipSet = new Set(vipList)
        const nextSweetboxSet = new Set(sbList)

        // Đồng bộ sơ đồ ghế theo hàng VIP / Sweetbox (Sweetbox căn giữa theo số lượng tùy chỉnh)
        const seatsPayload: Array<{ rowLabel: string; colNumber: number; seatType: SeatType }> = []
        let calcRegular = 0
        let calcVip = 0
        let calcSweetbox = 0

        for (const r of nextRowLabels) {
            for (let c = 1; c <= parsedCols; c++) {
                const key = `${r}${c}`
                let st: SeatType
                if (nextSweetboxSet.has(r)) {
                    st = sbColsByRow.get(r)?.has(c) ? "sweetbox" : "disabled"
                } else if (seatMap[key] === "disabled") {
                    st = "disabled"
                } else if (nextVipSet.has(r)) {
                    st = "vip"
                } else {
                    st = "regular"
                }
                if (st === "regular") calcRegular++
                else if (st === "vip") calcVip++
                else if (st === "sweetbox") calcSweetbox++

                seatsPayload.push({ rowLabel: r, colNumber: c, seatType: st })
            }
        }

        const res = await roomService.updateRoom(selectedId, {
            name: roomName.trim(),
            rowsCount: parsedRows,
            colsCount: parsedCols,
            format: formFormat.trim() || "2D",
            audio: formAudio.trim() || "Dolby Atmos",
            vipRows: vipList.join(","),
            sweetboxRows: sbList.join(","),
            totalSeats: calcRegular + calcVip + calcSweetbox,
            regularCount: calcRegular,
            vipCount: calcVip,
            sweetboxCount: calcSweetbox,
        })

        if (res.success) {
            await roomService.updateRoomSeats(selectedId, seatsPayload)
            setIsSaving(false)
            await loadRooms(selectedId)
            setNotice(res.message || "Đã lưu cấu hình phòng và sơ đồ ghế!")
        } else {
            setIsSaving(false)
            setError(res.message || "Không thể lưu cấu hình phòng.")
        }
    }

    const handleChangeStatus = async (room: AdminRoom, status: "active" | "maintenance") => {
        setIsStatusUpdating(true)
        setError(null)
        setNotice(null)

        const res = await roomService.setStatus(room.id, status)
        setIsStatusUpdating(false)

        if (res.success) {
            setStatusTarget(null)
            await loadRooms(room.id)
            setNotice(res.message || "Đã cập nhật trạng thái phòng.")
        } else {
            setError(res.message || "Không thể đổi trạng thái phòng.")
            setStatusTarget(null)
        }
    }

    const totalSeats = rooms.reduce((sum, room) => sum + room.total_seats, 0)
    const totalRegular = rooms.reduce((sum, room) => sum + room.regular_count, 0)
    const totalVip = rooms.reduce((sum, room) => sum + room.vip_count, 0)
    const totalSweetbox = rooms.reduce((sum, room) => sum + (room.sweetbox_count || 0), 0)

    const rowsCount = Math.min(Number(formRows) || 8, 20)
    const colsCount = Math.min(Number(formCols) || 14, 20)
    const vipRowLetters = Array.from(new Set(formVipRows.toUpperCase().match(/[A-Z]/g) || []))
    const sweetboxRowLetters = Array.from(new Set(formSweetboxRows.toUpperCase().match(/[A-Z]/g) || []))
    const rowLabels = Array.from({ length: rowsCount }, (_, index) =>
        String.fromCharCode(65 + index)
    )

    const getEffectiveSeatType = (rowLabel: string, col: number): SeatType => {
        const key = `${rowLabel}${col}`
        if (seatMap[key]) return seatMap[key]
        if (sweetboxRowLetters.includes(rowLabel)) return "sweetbox"
        const lastRow = rowLabels[rowLabels.length - 1]
        if (sweetboxRowLetters.length === 0 && rowsCount >= 8 && rowLabel === lastRow) return "sweetbox"
        if (vipRowLetters.includes(rowLabel)) return "vip"
        return "regular"
    }

    const syncFormFromSeats = (nextMap: Record<string, SeatType>, rCount: number, cCount: number) => {
        let reg = 0
        let vip = 0
        let sb = 0
        const derivedVipRows: string[] = []
        const derivedSbRows: string[] = []

        for (let r = 0; r < rCount; r++) {
            const rowLabel = String.fromCharCode(65 + r)
            let rowVip = 0
            let rowSb = 0
            for (let c = 1; c <= cCount; c++) {
                const t = nextMap[`${rowLabel}${c}`] || getEffectiveSeatType(rowLabel, c)
                if (t === "regular") reg++
                else if (t === "vip") {
                    vip++
                    rowVip++
                } else if (t === "sweetbox") {
                    sb++
                    rowSb++
                }
            }
            if (rowSb > 0) {
                derivedSbRows.push(rowLabel)
            } else if (rowVip > 0 && rowVip >= Math.ceil(cCount / 2)) {
                derivedVipRows.push(rowLabel)
            }
        }

        setFormTotalSeats(String(reg + vip + sb))
        setFormRegularCount(String(reg))
        setFormVipCount(String(vip))
        setFormSweetboxCount(String(sb))
        setFormVipRows(derivedVipRows.join(","))
        setFormSweetboxRows(derivedSbRows.join(","))
    }

    const seatStats = rowLabels.reduce(
        (acc, row) => {
            for (let col = 1; col <= colsCount; col++) {
                const t = getEffectiveSeatType(row, col)
                acc[t]++
            }
            return acc
        },
        { regular: 0, vip: 0, sweetbox: 0, disabled: 0 }
    )

    const buildFullSeatMap = (): Record<string, SeatType> => {
        const full: Record<string, SeatType> = {}
        for (const row of rowLabels) {
            for (let col = 1; col <= colsCount; col++) {
                full[`${row}${col}`] = getEffectiveSeatType(row, col)
            }
        }
        return full
    }

    const handlePaintSeat = (rowLabel: string, col: number) => {
        const nextMap = buildFullSeatMap()
        nextMap[`${rowLabel}${col}`] = activeBrush
        setSeatMap(nextMap)
        syncFormFromSeats(nextMap, rowsCount, colsCount)
        setHasSeatChanges(true)
        setNotice(null)
    }

    const handlePaintRow = (rowLabel: string) => {
        const nextMap = buildFullSeatMap()
        for (let col = 1; col <= colsCount; col++) {
            nextMap[`${rowLabel}${col}`] = activeBrush
        }
        setSeatMap(nextMap)
        syncFormFromSeats(nextMap, rowsCount, colsCount)
        setHasSeatChanges(true)
        setNotice(null)
    }

    const handleResetDefaultSeats = () => {
        const next: Record<string, SeatType> = {}
        const lastRow = rowLabels[rowLabels.length - 1]
        for (const row of rowLabels) {
            const isDefaultSb =
                sweetboxRowLetters.includes(row) ||
                (sweetboxRowLetters.length === 0 && rowsCount >= 8 && row === lastRow)
            const defaultType: SeatType = isDefaultSb
                ? "sweetbox"
                : vipRowLetters.includes(row)
                    ? "vip"
                    : "regular"
            for (let col = 1; col <= colsCount; col++) {
                next[`${row}${col}`] = defaultType
            }
        }
        setSeatMap(next)
        syncFormFromSeats(next, rowsCount, colsCount)
        setHasSeatChanges(true)
        setNotice(null)
    }

    const handleSaveSeats = async () => {
        if (!selectedId) return
        setIsSavingSeats(true)
        setError(null)
        setNotice(null)

        const payload: Array<{ rowLabel: string; colNumber: number; seatType: SeatType }> = []
        for (const row of rowLabels) {
            for (let col = 1; col <= colsCount; col++) {
                payload.push({
                    rowLabel: row,
                    colNumber: col,
                    seatType: getEffectiveSeatType(row, col),
                })
            }
        }

        const res = await roomService.updateRoomSeats(selectedId, payload)
        setIsSavingSeats(false)

        if (res.success) {
            setHasSeatChanges(false)
            await loadRooms(selectedId)
            setNotice(res.message || "Đã lưu sơ đồ ghế tùy chỉnh!")
        } else {
            setError(res.message || "Không thể lưu sơ đồ ghế tùy chỉnh.")
        }
    }

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <span className="text-[11px] font-bold uppercase tracking-widest text-[#caef6b]">
                        HẠ TẦNG & CHÍNH SÁCH VÉ
                    </span>
                    <h1 className="mt-1 text-3xl font-black tracking-tight text-white">
                        Phòng chiếu, ghế ngồi & giá vé
                    </h1>
                    <p className="mt-1 text-xs text-[#9ba9ba]">
                        {rooms.length} phòng · {totalSeats} ghế · {totalRegular} ghế thường ·{" "}
                        {totalVip} ghế VIP{totalSweetbox > 0 ? ` · ${totalSweetbox} Sweetbox` : ""}
                    </p>
                </div>

                <Button
                    onClick={() => setIsAddOpen(true)}
                    className="rounded-xl bg-[#caef6b] px-4 py-2 text-xs font-bold text-[#090d14] hover:bg-[#b8df5b]"
                >
                    <Plus className="mr-1.5 size-4" />
                    Thêm phòng chiếu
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

            {/* Three columns */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Room list */}
                <div className="space-y-3 lg:col-span-3">
                    <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#9ba9ba]">
                        Danh sách phòng
                    </h2>

                    {isLoading && rooms.length === 0 && (
                        <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-6 text-center text-xs text-[#9ba9ba]">
                            <Loader2 className="mx-auto mb-2 size-4 animate-spin text-[#caef6b]" />
                            Đang tải phòng...
                        </div>
                    )}

                    {rooms.map((room) => {
                        const isSelected = room.id === selectedId
                        const isMaintenance = room.status === "maintenance"
                        return (
                            <div
                                key={room.id}
                                onClick={() => applyRoomToForm(room)}
                                className={`cursor-pointer rounded-2xl border p-4 transition-all ${isSelected
                                    ? "border-[#caef6b] bg-[#162518] shadow-md shadow-[#caef6b]/10"
                                    : "border-[#1f2c3d] bg-[#121923] hover:border-[#2f4057]"
                                    } ${isMaintenance ? "opacity-70" : ""}`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-bold text-white">{room.name}</span>
                                    <div className="flex items-center gap-1">
                                        <Badge className="border-[#2a3c25] bg-[#090d14] text-[9px] text-[#caef6b]">
                                            {room.format}
                                        </Badge>
                                        {isMaintenance && (
                                            <Badge className="border-[#5c3e1e] bg-[#2d1e10] text-[9px] text-[#ffbd7a]">
                                                Bảo trì
                                            </Badge>
                                        )}
                                    </div>
                                </div>
                                <div className="mt-1 text-[11px] text-[#9ba9ba]">
                                    {room.total_seats} ghế · {room.audio}
                                </div>
                                <div className="mt-1 text-[10px] text-[#9ba9ba]">
                                    {room.active_showtimes} suất chiếu · ID #{room.id}
                                </div>
                            </div>
                        )
                    })}
                </div>

                {/* Seat map */}
                <div className="rounded-3xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl lg:col-span-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1f2c3d] pb-4">
                        <div>
                            <h3 className="text-sm font-bold text-white">
                                Tùy chỉnh sơ đồ ghế — {selectedRoom?.name || "—"}
                            </h3>
                            <p className="mt-0.5 text-[11px] text-[#9ba9ba]">
                                Chọn loại ghế bên dưới rồi click vào ghế hoặc chữ cái hàng để đổi nhanh
                            </p>
                        </div>
                        <span className="text-[11px] font-semibold text-[#caef6b]">
                            {seatStats.regular + seatStats.vip + seatStats.sweetbox} ghế phục vụ
                        </span>
                    </div>

                    {/* Brush selector */}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                        {(
                            [
                                {
                                    type: "regular" as SeatType,
                                    label: "Thường",
                                    count: seatStats.regular,
                                    icon: Armchair,
                                    activeCls: "border-white bg-[#1e293b] text-white",
                                    idleCls: "border-[#243041] bg-[#0c121a] text-[#9ba9ba] hover:border-[#3b4d63]",
                                },
                                {
                                    type: "vip" as SeatType,
                                    label: "VIP",
                                    count: seatStats.vip,
                                    icon: Crown,
                                    activeCls: "border-[#caef6b] bg-[#1a2f1c] text-[#caef6b]",
                                    idleCls: "border-[#2a3c25] bg-[#0c121a] text-[#9ba9ba] hover:border-[#caef6b]/60",
                                },
                                {
                                    type: "sweetbox" as SeatType,
                                    label: "Sweetbox",
                                    count: seatStats.sweetbox,
                                    icon: Heart,
                                    activeCls: "border-[#c084fc] bg-[#2e1065] text-[#e9d5ff]",
                                    idleCls: "border-[#581c87] bg-[#0c121a] text-[#c084fc]/80 hover:border-[#c084fc]",
                                },
                                {
                                    type: "disabled" as SeatType,
                                    label: "Bỏ trống",
                                    count: seatStats.disabled,
                                    icon: Ban,
                                    activeCls: "border-[#f87171] bg-[#2d1515] text-[#fca5a5]",
                                    idleCls: "border-[#3f1d1d] bg-[#0c121a] text-[#9ba9ba] hover:border-[#f87171]/60",
                                },
                            ] as const
                        ).map((tool) => {
                            const Icon = tool.icon
                            const isActive = activeBrush === tool.type
                            return (
                                <button
                                    key={tool.type}
                                    type="button"
                                    onClick={() => setActiveBrush(tool.type)}
                                    className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-all ${
                                        isActive ? `${tool.activeCls} shadow-sm` : tool.idleCls
                                    }`}
                                >
                                    <Icon className="size-3.5" />
                                    <span>{tool.label}</span>
                                    <span className="rounded bg-black/30 px-1 text-[10px] opacity-80">
                                        {tool.count}
                                    </span>
                                </button>
                            )
                        })}
                    </div>

                    <div className="mx-auto my-6 max-w-sm text-center">
                        <div className="relative h-3 w-full overflow-hidden">
                            <div className="h-8 w-full rounded-[100%] border-t-2 border-[#caef6b]" />
                        </div>
                        <span className="text-[9px] font-bold uppercase tracking-[0.25em] text-[#9ba9ba]">
                            MÀN HÌNH
                        </span>
                    </div>

                    {isLoadingSeats ? (
                        <div className="flex min-h-[220px] items-center justify-center gap-2 text-xs text-[#9ba9ba]">
                            <Loader2 className="size-4 animate-spin text-[#caef6b]" />
                            <span>Đang tải sơ đồ ghế...</span>
                        </div>
                    ) : (
                        <div className="overflow-x-auto pb-4">
                            <div className="flex min-w-[340px] flex-col items-center gap-1.5">
                                {rowLabels.map((row) => (
                                    <div key={row} className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => handlePaintRow(row)}
                                            title={`Áp dụng cho cả hàng ${row}`}
                                            className="w-5 rounded py-0.5 text-center text-[10px] font-bold text-[#9ba9ba] transition-colors hover:bg-[#1f2c3d] hover:text-white"
                                        >
                                            {row}
                                        </button>
                                        <div className="flex items-center gap-1">
                                            {Array.from({ length: colsCount }, (_, i) => i + 1).map((col) => {
                                                const isAisle = col === 4 || col === 10
                                                const type = getEffectiveSeatType(row, col)
                                                return (
                                                    <button
                                                        key={col}
                                                        type="button"
                                                        onClick={() => handlePaintSeat(row, col)}
                                                        title={`${row}${col} — ${
                                                            type === "sweetbox"
                                                                ? "Sweetbox"
                                                                : type === "vip"
                                                                  ? "VIP"
                                                                  : type === "disabled"
                                                                    ? "Bỏ trống / Lối đi"
                                                                    : "Thường"
                                                        } (Click để đổi)`}
                                                        className={`flex size-5 items-center justify-center rounded text-[8px] font-bold transition-all sm:size-6 ${
                                                            isAisle ? "mr-1.5" : ""
                                                        } ${
                                                            type === "sweetbox"
                                                                ? "border border-[#7c3aed] bg-[#2e1065] text-[#e9d5ff] hover:border-[#c084fc]"
                                                                : type === "vip"
                                                                  ? "border border-[#2a3c25] bg-[#1a2f1c] text-[#caef6b] hover:border-[#caef6b]"
                                                                  : type === "disabled"
                                                                    ? "border border-dashed border-[#334155] bg-[#0b1017] text-[#475569] hover:border-[#f87171]"
                                                                    : "border border-[#243041] bg-[#16202c] text-[#9ba9ba] hover:border-white hover:text-white"
                                                        }`}
                                                    >
                                                        {type === "disabled" ? "×" : col}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Action bar lưu sơ đồ ghế */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#1f2c3d] pt-4">
                        <button
                            type="button"
                            onClick={handleResetDefaultSeats}
                            disabled={isSavingSeats || !selectedRoom}
                            className="flex items-center gap-1.5 rounded-xl border border-[#243041] bg-[#0c121a] px-3 py-2 text-[11px] font-semibold text-[#9ba9ba] transition-colors hover:border-[#3b4d63] hover:text-white disabled:opacity-50"
                        >
                            <RotateCcw className="size-3.5" />
                            Đặt lại mặc định
                        </button>

                        <Button
                            type="button"
                            onClick={handleSaveSeats}
                            disabled={isSavingSeats || !selectedRoom}
                            className={`rounded-xl px-4 py-2 text-xs font-bold ${
                                hasSeatChanges
                                    ? "bg-[#caef6b] text-[#090d14] hover:bg-[#b8df5b]"
                                    : "bg-[#1e293b] text-white hover:bg-[#2a384f]"
                            }`}
                        >
                            {isSavingSeats ? (
                                <span className="flex items-center gap-1.5">
                                    <Loader2 className="size-3.5 animate-spin" />
                                    Đang lưu...
                                </span>
                            ) : (
                                <span className="flex items-center gap-1.5">
                                    <Save className="size-3.5" />
                                    {hasSeatChanges ? "Lưu sơ đồ ghế *" : "Lưu sơ đồ ghế"}
                                </span>
                            )}
                        </Button>
                    </div>
                </div>

                {/* Config form */}
                <div className="rounded-3xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl lg:col-span-4">
                    <div className="flex items-center gap-2 border-b border-[#1f2c3d] pb-4">
                        <Settings2 className="size-4 text-[#caef6b]" />
                        <h3 className="text-base font-bold text-white">Cấu hình phòng</h3>
                    </div>

                    {selectedRoom ? (
                        <form onSubmit={handleSaveConfig} className="mt-5 space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="r-name">Tên phòng *</Label>
                                <Input
                                    id="r-name"
                                    value={roomName}
                                    onChange={(e) => setRoomName(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-rows">Số hàng</Label>
                                    <Input
                                        id="r-rows"
                                        type="number"
                                        min={1}
                                        value={formRows}
                                        onChange={(e) => setFormRows(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-cols">Ghế/hàng</Label>
                                    <Input
                                        id="r-cols"
                                        type="number"
                                        min={1}
                                        value={formCols}
                                        onChange={(e) => setFormCols(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-format">Định dạng</Label>
                                    <Input
                                        id="r-format"
                                        value={formFormat}
                                        onChange={(e) => setFormFormat(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-audio">Âm thanh</Label>
                                    <Input
                                        id="r-audio"
                                        value={formAudio}
                                        onChange={(e) => setFormAudio(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-total">Tổng ghế</Label>
                                    <Input
                                        id="r-total"
                                        type="number"
                                        value={formTotalSeats}
                                        onChange={(e) => setFormTotalSeats(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-regular">Thường</Label>
                                    <Input
                                        id="r-regular"
                                        type="number"
                                        value={formRegularCount}
                                        onChange={(e) => setFormRegularCount(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-vip-count">VIP</Label>
                                    <Input
                                        id="r-vip-count"
                                        type="number"
                                        value={formVipCount}
                                        onChange={(e) => setFormVipCount(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-sweetbox-count" className="text-[#c084fc]">
                                        Sweetbox
                                    </Label>
                                    <Input
                                        id="r-sweetbox-count"
                                        type="number"
                                        min={0}
                                        max={sweetboxRowLetters.length > 0 ? sweetboxRowLetters.length * colsCount : undefined}
                                        value={formSweetboxCount}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            setFormSweetboxCount(val)
                                            const num = Number(val)
                                            if (
                                                sweetboxRowLetters.length > 0 &&
                                                Number.isInteger(num) &&
                                                num >= 1 &&
                                                num <= sweetboxRowLetters.length * colsCount
                                            ) {
                                                const dist = distributeSweetboxSeats(
                                                    sweetboxRowLetters,
                                                    colsCount,
                                                    num
                                                )
                                                const nextMap = buildFullSeatMap()
                                                for (const sbRow of sweetboxRowLetters) {
                                                    const activeCols = dist.get(sbRow)
                                                    for (let c = 1; c <= colsCount; c++) {
                                                        nextMap[`${sbRow}${c}`] = activeCols?.has(c)
                                                            ? "sweetbox"
                                                            : "disabled"
                                                    }
                                                }
                                                setSeatMap(nextMap)
                                                let reg = 0
                                                let vip = 0
                                                let sb = 0
                                                for (const r of rowLabels) {
                                                    for (let c = 1; c <= colsCount; c++) {
                                                        const t = nextMap[`${r}${c}`]
                                                        if (t === "regular") reg++
                                                        else if (t === "vip") vip++
                                                        else if (t === "sweetbox") sb++
                                                    }
                                                }
                                                setFormTotalSeats(String(reg + vip + sb))
                                                setFormRegularCount(String(reg))
                                                setFormVipCount(String(vip))
                                                setHasSeatChanges(true)
                                                setNotice(null)
                                            }
                                        }}
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-vip">Hàng ghế VIP</Label>
                                    <Input
                                        id="r-vip"
                                        placeholder="VD: E,F"
                                        value={formVipRows}
                                        onChange={(e) => setFormVipRows(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="r-sweetbox-rows" className="text-[#c084fc]">
                                        Hàng ghế Sweetbox
                                    </Label>
                                    <Input
                                        id="r-sweetbox-rows"
                                        placeholder="VD: G hoặc H"
                                        value={formSweetboxRows}
                                        onChange={(e) => setFormSweetboxRows(e.target.value)}
                                    />
                                </div>
                            </div>

                            <Button
                                type="submit"
                                disabled={isSaving}
                                className="mt-4 w-full rounded-xl bg-[#caef6b] font-bold text-[#090d14] hover:bg-[#b8df5b] disabled:opacity-60"
                            >
                                {isSaving ? (
                                    <span className="flex items-center gap-2">
                                        <Loader2 className="size-4 animate-spin" />
                                        Đang lưu...
                                    </span>
                                ) : (
                                    "Lưu cấu hình"
                                )}
                            </Button>

                            {selectedRoom.status === "maintenance" ? (
                                <button
                                    type="button"
                                    onClick={() => void handleChangeStatus(selectedRoom, "active")}
                                    disabled={isStatusUpdating}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#2a3c25] bg-[#162518] px-4 py-2.5 text-xs font-bold text-[#caef6b] transition-colors hover:bg-[#1c301f] disabled:opacity-50"
                                >
                                    <Power className="size-4" />
                                    Mở lại phòng chiếu
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setStatusTarget(selectedRoom)}
                                    disabled={isStatusUpdating}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#682424] bg-[#2d1515] px-4 py-2.5 text-xs font-bold text-[#ff8e8e] transition-colors hover:bg-[#3a1a1a] disabled:opacity-50"
                                >
                                    <Power className="size-4" />
                                    Ngừng phòng chiếu
                                </button>
                            )}
                            <p className="text-center text-[10px] text-[#9ba9ba]">
                                Ngừng phòng sẽ hủy các suất chiếu tương lai của phòng này.
                            </p>
                        </form>
                    ) : (
                        <p className="mt-6 text-xs text-[#9ba9ba]">Chọn một phòng để cấu hình.</p>
                    )}
                </div>
            </div>

            {/* Pricing table */}
            <div className="rounded-3xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl">
                <div className="flex items-center justify-between border-b border-[#1f2c3d] pb-4">
                    <div>
                        <h3 className="text-base font-bold text-white">Bảng giá vé áp dụng</h3>
                        <p className="text-xs text-[#9ba9ba]">
                            Áp dụng từ 01/10/2026 · Đơn vị tiền tệ: VNĐ
                        </p>
                    </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#1f2c3d] text-[11px] font-bold uppercase text-[#9ba9ba]">
                            <tr>
                                <th className="px-4 py-3">Khung giờ</th>
                                <th className="px-4 py-3">Thường 2D</th>
                                <th className="px-4 py-3">VIP 2D</th>
                                <th className="px-4 py-3">Áp dụng</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1f2c3d]/60">
                            {PRICING_TIERS.map((tier) => (
                                <tr key={tier.id} className="hover:bg-[#16202c]">
                                    <td className="px-4 py-3.5 font-semibold text-white">{tier.timeSlot}</td>
                                    <td className="px-4 py-3.5 font-mono text-[#caef6b]">{tier.regularPrice}</td>
                                    <td className="px-4 py-3.5 font-mono text-[#caef6b]">{tier.vipPrice}</td>
                                    <td className="px-4 py-3.5 text-[#9ba9ba]">{tier.applyDays}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modal thêm phòng */}
            {isAddOpen && (
                <AddRoomModal
                    onClose={() => setIsAddOpen(false)}
                    onCreated={async (room) => {
                        setIsAddOpen(false)
                        await loadRooms(room.id)
                        setNotice(`Đã thêm ${room.name} vào database.`)
                    }}
                />
            )}

            {/* Modal xác nhận ngừng phòng */}
            {statusTarget && (
                <div
                    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Xác nhận ngừng phòng chiếu"
                    onClick={() => {
                        if (!isStatusUpdating) setStatusTarget(null)
                    }}
                >
                    <div
                        className="w-full max-w-md rounded-3xl border border-[#682424] bg-[#0b1310] p-5 shadow-2xl sm:p-6"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-3 border-b border-[#1f2c3d] pb-4">
                            <div className="flex items-center gap-3">
                                <div className="flex size-10 items-center justify-center rounded-xl bg-[#2d1515] text-[#ff8e8e]">
                                    <AlertTriangle className="size-5" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-white">Ngừng phòng chiếu?</h2>
                                    <p className="text-[11px] text-[#9ba9ba]">
                                        {statusTarget.name} sẽ chuyển sang trạng thái Bảo trì.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setStatusTarget(null)}
                                disabled={isStatusUpdating}
                                aria-label="Đóng"
                                className="rounded-lg p-1.5 text-[#9ba9ba] transition-colors hover:bg-[#16202c] hover:text-white disabled:opacity-40"
                            >
                                <X className="size-5" />
                            </button>
                        </div>

                        <p className="mt-4 text-[11px] leading-relaxed text-[#ffbd7a]">
                            Các suất chiếu <b>tương lai</b> của phòng sẽ bị hủy tự động. Lịch sử vé và
                            doanh thu đã ghi nhận vẫn được giữ nguyên.
                        </p>

                        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-[#1f2c3d] pt-4 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                onClick={() => setStatusTarget(null)}
                                disabled={isStatusUpdating}
                                className="rounded-xl border border-[#243041] px-4 py-2.5 text-xs font-semibold text-[#9ba9ba] transition-colors hover:text-white disabled:opacity-40"
                            >
                                Hủy
                            </button>
                            <Button
                                onClick={() => void handleChangeStatus(statusTarget, "maintenance")}
                                disabled={isStatusUpdating}
                                className="h-10 rounded-xl bg-[#d9534f] px-5 text-xs font-bold text-white hover:bg-[#c9302c] disabled:opacity-60"
                            >
                                {isStatusUpdating ? (
                                    <span className="flex items-center gap-2">
                                        <Loader2 className="size-4 animate-spin" />
                                        Đang cập nhật...
                                    </span>
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <Power className="size-4" />
                                        Ngừng phòng
                                    </span>
                                )}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
