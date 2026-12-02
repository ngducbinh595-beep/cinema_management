import { useState, useEffect } from "react"
import { Sparkles, Eye, EyeOff, Lock, Loader2 } from "lucide-react"
import { DatePicker } from "@/components/ui/date-picker"
import { userService } from "@/services/user.service"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { useOutletContext } from "react-router-dom"
import type { MainLayoutContextType } from "@/layouts/MainLayout"

function getMembershipTier(points: number = 0) {
    if (points >= 600) return { name: "Thành viên Kim Cương", badge: "border-[#059669] bg-[#064e3b] text-[#6ee7b7]" }
    if (points >= 300) return { name: "Thành viên Vàng", badge: "border-[#d97706] bg-[#78350f] text-[#fde047]" }
    if (points >= 100) return { name: "Thành viên Bạc", badge: "border-[#64748b] bg-[#1e293b] text-[#cbd5e1]" }
    return { name: "Thành viên Đồng", badge: "border-[#b45309] bg-[#451a03] text-[#fdba74]" }
}

const FULL_NAME_REGEX = /^[\p{L}\s]+$/u
const PHONE_REGEX = /^0[0-9]{9}$/

function parseDateValue(value: string): Date | null {
    const trimmed = value.trim()
    if (!trimmed) return null

    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
    if (isoMatch) {
        const y = Number(isoMatch[1])
        const m = Number(isoMatch[2])
        const d = Number(isoMatch[3])
        const date = new Date(y, m - 1, d)
        return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null
    }

    const vnMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed)
    if (vnMatch) {
        const d = Number(vnMatch[1])
        const m = Number(vnMatch[2])
        const y = Number(vnMatch[3])
        const date = new Date(y, m - 1, d)
        return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null
    }

    const parsed = new Date(trimmed)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}

function toIsoDateString(date: Date): string {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, "0")
    const d = String(date.getDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

function validateProfileFields(fields: {
    fullName: string
    phoneNumber: string
    email: string
    dob: string
}) {
    const errors: {
        fullName?: string
        phoneNumber?: string
        email?: string
        dob?: string
    } = {}

    const trimmedName = fields.fullName.trim()
    if (!trimmedName) {
        errors.fullName = "Họ và tên không được để trống!"
    } else if (!FULL_NAME_REGEX.test(trimmedName)) {
        errors.fullName = "Họ và tên phải là chữ (không chứa số hoặc ký tự đặc biệt)!"
    }

    const trimmedPhone = fields.phoneNumber.trim()
    if (!trimmedPhone) {
        errors.phoneNumber = "Số điện thoại không được để trống!"
    } else if (!PHONE_REGEX.test(trimmedPhone)) {
        errors.phoneNumber = "Số điện thoại phải là số từ 0-9 gồm đúng 10 chữ số và bắt đầu từ số 0!"
    }

    const trimmedEmail = fields.email.trim()
    if (!trimmedEmail) {
        errors.email = "Email không được để trống!"
    } else if (!/^\S+@\S+\.\S+$/.test(trimmedEmail)) {
        errors.email = "Email không đúng định dạng!"
    }

    if (fields.dob.trim()) {
        const parsedDob = parseDateValue(fields.dob)
        if (!parsedDob) {
            errors.dob = "Ngày sinh không hợp lệ!"
        } else if (parsedDob.getTime() > Date.now()) {
            errors.dob = "Ngày sinh không được vượt quá thời gian ngày giờ hiện tại!"
        }
    }

    return errors
}

export const AccountPage = () => {
    const { showToast } = useOutletContext<MainLayoutContextType>()

    const savedUserStr = localStorage.getItem("user")
    let savedUser: any = null
    try {
        savedUser = savedUserStr ? JSON.parse(savedUserStr) : null
    } catch {
        savedUser = null
    }

    // Form states
    const [fullName, setFullName] = useState(savedUser?.name || "Người dùng")
    const [phoneNumber, setPhoneNumber] = useState(savedUser?.phone || "0912345678")
    const [email, setEmail] = useState(savedUser?.email || "user@email.com")
    const [dob, setDob] = useState(savedUser?.date_of_birth ? String(savedUser.date_of_birth).slice(0, 10) : "2001-06-15")
    const [gender, setGender] = useState("female")
    const [favoriteCinema, setFavoriteCinema] = useState("Cinema Nguyễn Du")
    const [formErrors, setFormErrors] = useState<{
        fullName?: string
        phoneNumber?: string
        email?: string
        dob?: string
    }>({})

    // Password states
    const [currentPassword, setCurrentPassword] = useState("")
    const [newPassword, setNewPassword] = useState("")
    const [confirmPassword, setConfirmPassword] = useState("")
    const [showCurrentPassword, setShowCurrentPassword] = useState(false)
    const [showNewPassword, setShowNewPassword] = useState(false)

    // AI Privacy toggle
    const [aiEnabled, setAiEnabled] = useState(true)

    // Loading states
    const [isSavingInfo, setIsSavingInfo] = useState(false)
    const [isUpdatingPassword, setIsUpdatingPassword] = useState(false)
    const [points, setPoints] = useState<number>(Number(savedUser?.points ?? 0))
    const [ticketsWatched, setTicketsWatched] = useState<number>(Number(savedUser?.tickets_watched ?? 0))
    const membership = getMembershipTier(points)

    // Tải thông tin mới nhất (điểm tích lũy & số vé đã xem) trực tiếp từ Database
    useEffect(() => {
        if (!savedUser?.id) return
        let cancelled = false

        userService
            .getProfile(Number(savedUser.id))
            .then((res) => {
                if (cancelled || !res.success || !res.user) return
                const fresh = res.user
                setFullName(fresh.name || "")
                setEmail(fresh.email || "")
                setPhoneNumber(fresh.phone || "")
                if (fresh.date_of_birth) {
                    setDob(String(fresh.date_of_birth).slice(0, 10))
                }
                const freshPoints = Number(fresh.points ?? 0)
                const freshTickets = Number(fresh.tickets_watched ?? 0)
                setPoints(freshPoints)
                setTicketsWatched(freshTickets)

                const syncedUser = {
                    ...savedUser,
                    name: fresh.name,
                    email: fresh.email,
                    phone: fresh.phone,
                    date_of_birth: fresh.date_of_birth,
                    points: freshPoints,
                    tickets_watched: freshTickets,
                }
                localStorage.setItem("user", JSON.stringify(syncedUser))
            })
            .catch(() => {})

        return () => {
            cancelled = true
        }
    }, [savedUser?.id])

    const handleSaveInfo = async (e: React.FormEvent) => {
        e.preventDefault()

        const validationErrors = validateProfileFields({
            fullName,
            phoneNumber,
            email,
            dob,
        })
        setFormErrors(validationErrors)

        const firstError =
            validationErrors.fullName ||
            validationErrors.phoneNumber ||
            validationErrors.email ||
            validationErrors.dob
        if (firstError) {
            showToast(firstError)
            return
        }

        if (!savedUser?.id) {
            showToast("Vui lòng đăng nhập lại để cập nhật thông tin!")
            return
        }

        const parsedDob = dob.trim() ? parseDateValue(dob) : null
        const normalizedDob = parsedDob ? toIsoDateString(parsedDob) : undefined

        setIsSavingInfo(true)
        try {
            const res = await userService.updateProfile({
                userId: savedUser.id,
                name: fullName.trim(),
                email: email.trim(),
                phone: phoneNumber.trim(),
                date_of_birth: normalizedDob,
            })

            if (res.success && res.user) {
                const freshPoints = Number(res.user.points ?? points)
                const freshTickets = Number(res.user.tickets_watched ?? ticketsWatched)
                setPoints(freshPoints)
                setTicketsWatched(freshTickets)
                const updatedUser = {
                    ...savedUser,
                    name: res.user.name,
                    email: res.user.email,
                    phone: res.user.phone,
                    date_of_birth: res.user.date_of_birth || normalizedDob,
                    points: freshPoints,
                    tickets_watched: freshTickets,
                }
                localStorage.setItem("user", JSON.stringify(updatedUser))
                window.dispatchEvent(new Event("auth-changed"))
                setFormErrors({})
                showToast(res.message || "Đã lưu thông tin tài khoản thành công!")
            } else {
                showToast(res.message || "Cập nhật thông tin thất bại!")
            }
        } catch {
            showToast("Không thể kết nối đến máy chủ Backend!")
        } finally {
            setIsSavingInfo(false)
        }
    }

    const handleUpdatePassword = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!currentPassword || !newPassword) {
            showToast("Vui lòng nhập đầy đủ thông tin mật khẩu!")
            return
        }
        if (newPassword.length < 6) {
            showToast("Mật khẩu mới phải có ít nhất 6 ký tự!")
            return
        }
        if (newPassword !== confirmPassword) {
            showToast("Mật khẩu xác nhận không trùng khớp!")
            return
        }

        if (!savedUser?.id) {
            showToast("Vui lòng đăng nhập lại để thực hiện đổi mật khẩu!")
            return
        }

        setIsUpdatingPassword(true)
        try {
            const res = await userService.changePassword({
                userId: savedUser.id,
                currentPassword,
                newPassword,
            })

            if (res.success) {
                showToast(res.message || "Đã đổi mật khẩu thành công!")
                setCurrentPassword("")
                setNewPassword("")
                setConfirmPassword("")
            } else {
                showToast(res.message || "Đổi mật khẩu thất bại!")
            }
        } catch {
            showToast("Không thể kết nối đến máy chủ Backend!")
        } finally {
            setIsUpdatingPassword(false)
        }
    }

    return (
        <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 lg:px-12 lg:py-12">
            {/* 1. Header */}
            <div className="mb-8">
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#caef6b]">
                    Không gian của tôi
                </span>
                <h1 className="mt-1 text-3xl font-black tracking-tight text-white sm:text-4xl">
                    Chào {fullName}, đây là không gian của bạn.
                </h1>
                <p className="mt-2 text-sm text-[#9ba9ba]">
                    Cập nhật thông tin cá nhân và quản lý bảo mật tài khoản.
                </p>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                {/* Left Column: Profile Info + Privacy */}
                <div className="space-y-6 lg:col-span-8">
                    {/* Profile Badge Card */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5 rounded-2xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl">
                        <Avatar className="size-20 border-2 border-[#caef6b]/50">
                            <AvatarFallback className="bg-[#1f2c3d] text-2xl font-black text-[#caef6b]">
                                {fullName ? fullName.trim().split(" ").slice(-1)[0]?.slice(0, 2).toUpperCase() : "U"}
                            </AvatarFallback>
                        </Avatar>
                        <div className="space-y-1">
                            <div className="flex items-center gap-2.5">
                                <h2 className="text-xl font-bold text-white">{fullName}</h2>
                                <Badge className={`px-2.5 py-0.5 text-xs font-bold border ${savedUser?.role === "admin" ? "border-[#2a3c25] bg-[#162518] text-[#caef6b]" : savedUser?.role === "manager" ? "border-[#3b3a60] bg-[#1f1d38] text-[#a78bfa]" : membership.badge}`}>
                                    {savedUser?.role === "admin"
                                        ? "Quản trị viên"
                                        : savedUser?.role === "manager"
                                            ? "Quản lý rạp"
                                            : membership.name}
                                </Badge>
                            </div>
                            <p className="text-xs text-[#9ba9ba]">
                                {email} · {phoneNumber}
                            </p>
                            <div className="pt-1 flex items-center gap-4 text-xs font-semibold text-white">
                                <span>
                                    <strong className="text-[#caef6b]">{ticketsWatched}</strong> vé đã xem
                                </span>
                                <span>•</span>
                                <span>
                                    <strong className="text-[#caef6b]">{points}</strong> điểm tích lũy
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Personal Info Form */}
                    <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl">
                        <h3 className="mb-5 text-base font-bold text-white">Thông tin cá nhân</h3>
                        <form onSubmit={handleSaveInfo} noValidate className="space-y-5">
                            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="fullname">Họ và tên *</Label>
                                    <Input
                                        id="fullname"
                                        value={fullName}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            setFullName(val)
                                            if (formErrors.fullName) {
                                                const nextErr = validateProfileFields({
                                                    fullName: val,
                                                    phoneNumber,
                                                    email,
                                                    dob,
                                                }).fullName
                                                setFormErrors((prev) => ({ ...prev, fullName: nextErr }))
                                            }
                                        }}
                                        className={formErrors.fullName ? "border-red-500 focus-visible:ring-red-500" : ""}
                                        required
                                    />
                                    {formErrors.fullName && (
                                        <p className="text-xs font-medium text-red-400">{formErrors.fullName}</p>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="phone">Số điện thoại *</Label>
                                    <Input
                                        id="phone"
                                        value={phoneNumber}
                                        onChange={(e) => {
                                            const val = e.target.value
                                            setPhoneNumber(val)
                                            if (formErrors.phoneNumber) {
                                                const nextErr = validateProfileFields({
                                                    fullName,
                                                    phoneNumber: val,
                                                    email,
                                                    dob,
                                                }).phoneNumber
                                                setFormErrors((prev) => ({ ...prev, phoneNumber: nextErr }))
                                            }
                                        }}
                                        placeholder="Ví dụ: 0912345678"
                                        className={formErrors.phoneNumber ? "border-red-500 focus-visible:ring-red-500" : ""}
                                        required
                                    />
                                    {formErrors.phoneNumber && (
                                        <p className="text-xs font-medium text-red-400">{formErrors.phoneNumber}</p>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="email">Email *</Label>
                                <Input
                                    id="email"
                                    type="email"
                                    value={email}
                                    onChange={(e) => {
                                        const val = e.target.value
                                        setEmail(val)
                                        if (formErrors.email) {
                                            const nextErr = validateProfileFields({
                                                fullName,
                                                phoneNumber,
                                                email: val,
                                                dob,
                                            }).email
                                            setFormErrors((prev) => ({ ...prev, email: nextErr }))
                                        }
                                    }}
                                    className={formErrors.email ? "border-red-500 focus-visible:ring-red-500" : ""}
                                    required
                                />
                                {formErrors.email && (
                                    <p className="text-xs font-medium text-red-400">{formErrors.email}</p>
                                )}
                            </div>

                            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="dob">Ngày sinh</Label>
                                    <DatePicker
                                        value={dob}
                                        onChange={(selectedDate) => {
                                            const nextDob = toIsoDateString(selectedDate)
                                            setDob(nextDob)
                                            const nextErr = validateProfileFields({
                                                fullName,
                                                phoneNumber,
                                                email,
                                                dob: nextDob,
                                            }).dob
                                            setFormErrors((prev) => ({ ...prev, dob: nextErr }))
                                        }}
                                        placeholder="Chọn ngày sinh"
                                        minDate={null}
                                        showQuickChips={false}
                                        className={`h-10 bg-[#1a2431] ${formErrors.dob ? "border-red-500" : ""}`}
                                    />
                                    {formErrors.dob && (
                                        <p className="text-xs font-medium text-red-400">{formErrors.dob}</p>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="gender">Giới tính</Label>
                                    <select
                                        id="gender"
                                        value={gender}
                                        onChange={(e) => setGender(e.target.value)}
                                        className="flex h-10 w-full rounded-xl border border-[#243041] bg-[#1a2431] px-3.5 py-2 text-sm text-[#f4f6f7] transition-all focus:border-[#caef6b] focus:outline-none focus:ring-1 focus:ring-[#caef6b]"
                                    >
                                        <option value="female">Nữ</option>
                                        <option value="male">Nam</option>
                                        <option value="other">Khác</option>
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="cinema">Rạp yêu thích</Label>
                                <select
                                    id="cinema"
                                    value={favoriteCinema}
                                    onChange={(e) => setFavoriteCinema(e.target.value)}
                                    className="flex h-10 w-full rounded-xl border border-[#243041] bg-[#1a2431] px-3.5 py-2 text-sm text-[#f4f6f7] transition-all focus:border-[#caef6b] focus:outline-none focus:ring-1 focus:ring-[#caef6b]"
                                >
                                    <option value="Cinema Nguyễn Du">Cinema Nguyễn Du (Quận 1, TP.HCM)</option>
                                    <option value="Cinema Thảo Điền">Cinema Thảo Điền (TP. Thủ Đức)</option>
                                    <option value="Cinema Landmark 81">Cinema Landmark 81 (Bình Thạnh)</option>
                                    <option value="Cinema Ba Tháng Hai">Cinema Ba Tháng Hai (Quận 10)</option>
                                </select>
                            </div>

                            <div className="flex justify-end pt-2">
                                <Button
                                    type="submit"
                                    disabled={isSavingInfo}
                                    className="rounded-xl bg-[#caef6b] px-6 font-bold text-[#090d14] hover:bg-[#b8df5b] flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                                >
                                    {isSavingInfo && <Loader2 className="size-4 animate-spin" />}
                                    {isSavingInfo ? "Đang lưu..." : "Lưu thay đổi"}
                                </Button>
                            </div>
                        </form>
                    </div>

                    {/* AI Privacy & Preferences */}
                    <div className="rounded-2xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl">
                        <div className="flex items-center justify-between">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <Sparkles className="size-4 text-[#caef6b]" />
                                    <h3 className="text-base font-bold text-white">
                                        Ưu đãi điện ảnh & quyền riêng tư AI
                                    </h3>
                                </div>
                                <p className="text-xs text-[#9ba9ba]">
                                    Cho phép hệ thống phân tích sở thích xem phim để đưa ra gợi ý thông minh nhất.
                                </p>
                            </div>
                            <Switch
                                checked={aiEnabled}
                                onCheckedChange={(checked) => {
                                    setAiEnabled(checked)
                                    showToast(checked ? "Đã bật gợi ý phim bằng AI!" : "Đã tắt gợi ý AI.")
                                }}
                            />
                        </div>
                    </div>
                </div>

                {/* Right Column: Change Password */}
                <div className="lg:col-span-4">
                    <div className="sticky top-28 rounded-2xl border border-[#1f2c3d] bg-[#121923] p-6 shadow-xl">
                        <div className="flex items-center gap-2 border-b border-[#1f2c3d] pb-4">
                            <Lock className="size-5 text-[#caef6b]" />
                            <h2 className="text-base font-bold text-white">Đổi mật khẩu</h2>
                        </div>

                        <form onSubmit={handleUpdatePassword} className="mt-5 space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="curr-pass">Mật khẩu hiện tại</Label>
                                <div className="relative">
                                    <Input
                                        id="curr-pass"
                                        type={showCurrentPassword ? "text" : "password"}
                                        placeholder="••••••••"
                                        value={currentPassword}
                                        onChange={(e) => setCurrentPassword(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                                        className="absolute right-3 top-2.5 text-[#9ba9ba] hover:text-white"
                                    >
                                        {showCurrentPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="new-pass">Mật khẩu mới</Label>
                                <div className="relative">
                                    <Input
                                        id="new-pass"
                                        type={showNewPassword ? "text" : "password"}
                                        placeholder="Tối thiểu 8 ký tự"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowNewPassword(!showNewPassword)}
                                        className="absolute right-3 top-2.5 text-[#9ba9ba] hover:text-white"
                                    >
                                        {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="confirm-pass">Xác nhận mật khẩu mới</Label>
                                <Input
                                    id="confirm-pass"
                                    type="password"
                                    placeholder="Nhập lại mật khẩu mới"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                />
                            </div>

                            <Button
                                type="submit"
                                disabled={isUpdatingPassword}
                                className="w-full rounded-xl bg-[#caef6b] font-bold text-[#090d14] hover:bg-[#b8df5b] flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                            >
                                {isUpdatingPassword && <Loader2 className="size-4 animate-spin" />}
                                {isUpdatingPassword ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
                            </Button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    )
}
