import { apiRequest, type ApiResponse } from "./api";

export interface UserProfile {
  id?: number;
  name: string;
  email: string;
  phone?: string;
  date_of_birth?: string | null;
  role: "admin" | "manager" | "customer";
  points?: number;
  tickets_watched?: number;
  last_login?: string | null;
  avatar_url?: string;
}

export interface LoginParams {
  account: string;  // Email hoặc Số điện thoại
  password: string;
}

export interface RegisterParams {
  name: string;
  email: string;
  phone: string;
  password: string;
}

interface JwtTokenPayload {
  id?: number;
  email?: string;
  role?: "admin" | "manager" | "customer";
  exp?: number;
}

function decodeTokenPayload(token: string): JwtTokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const json = decodeURIComponent(
      atob(padded)
        .split("")
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
        .join("")
    );
    const payload = JSON.parse(json) as JwtTokenPayload;
    if (payload.exp && payload.exp * 1000 < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// Service quản lý các kết nối API xác thực (Đăng nhập / Đăng ký / Phiên làm việc)
export const authService = {
  // Gửi thông tin Đăng nhập sang Backend (/api/auth/login)
  async login(params: LoginParams): Promise<ApiResponse<UserProfile>> {
    const res = await apiRequest<UserProfile>("/auth/login", {
      method: "POST",
      body: JSON.stringify(params),
    });

    // Nếu đăng nhập thành công từ Backend, lưu thông tin và token vào localStorage
    if (res.success && res.user) {
      if (res.token) {
        localStorage.setItem("token", res.token);
      }
      authService.saveUser(res.user);
    }

    return res;
  },

  // 2. Gửi thông tin Đăng ký sang Backend (/api/auth/register)
  async register(params: RegisterParams): Promise<ApiResponse<UserProfile>> {
    const res = await apiRequest<UserProfile>("/auth/register", {
      method: "POST",
      body: JSON.stringify(params),
    });

    if (res.success) {
      if (res.token) {
        localStorage.setItem("token", res.token);
      }
      if (res.user) {
        authService.saveUser(res.user);
      }
    }

    return res;
  },

  // 3. Lưu thông tin người dùng vào localStorage
  saveUser(user: UserProfile) {
    localStorage.setItem("user", JSON.stringify(user));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("auth-changed"));
    }
  },

  // Lấy thông tin người dùng đang đăng nhập từ localStorage (tự khôi phục id/role từ JWT nếu thiếu)
  getCurrentUser(): UserProfile | null {
    try {
      const saved = localStorage.getItem("user");
      if (!saved) return null;

      const parsed = JSON.parse(saved) as UserProfile | null;
      if (!parsed) return null;

      if (!parsed.id || !parsed.role) {
        const token = localStorage.getItem("token");
        const payload = token ? decodeTokenPayload(token) : null;
        if (payload?.id) {
          const repaired: UserProfile = {
            ...parsed,
            id: parsed.id ?? payload.id,
            role: parsed.role || payload.role || "customer",
            email: parsed.email || payload.email || "",
          };
          localStorage.setItem("user", JSON.stringify(repaired));
          return repaired;
        }
      }

      return parsed;
    } catch {
      return null;
    }
  },

  // 5. Lấy JWT Token từ localStorage
  getToken(): string | null {
    return localStorage.getItem("token");
  },

  // 6. Đăng xuất: xóa phiên làm việc và token khỏi localStorage
  logout() {
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("auth-changed"));
    }
  },
};
