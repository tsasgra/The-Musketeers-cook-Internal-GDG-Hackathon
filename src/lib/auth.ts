import crypto from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "finguard_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 ngày

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  exp: number;
}

function getAuthSecret(): string {
  // Ưu tiên AUTH_SECRET; fallback sang SUPABASE_SERVICE_ROLE_KEY cho môi trường dev/hackathon
  const secret =
    process.env.AUTH_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "finguard-dev-secret-change-me";
  return secret;
}

/**
 * Mẫu ILIKE khớp đúng một email, không phân biệt hoa thường (chỉ mục duy nhất trên LOWER(email)).
 * Thoát \ % _ để chúng không thành ký tự đại diện, nếu không `john%` dò được email người khác.
 * PostgREST coi * là % mà không thoát được, nên email có * trả về null (coi như không hợp lệ).
 */
export function emailLikePattern(email: string): string | null {
  if (email.includes("*")) return null;
  return email.replace(/[\\%_]/g, (ch) => "\\" + ch);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function createSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const data = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const data = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!data || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(data)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Lấy userId từ session cookie. Chỉ khi chạy dev (next dev, API test bằng ?userId=) mới
 * fallback sang fallbackUserId truyền từ query/body; bản production bắt buộc đăng nhập,
 * nếu không ai biết userId cũng đọc/sửa/xóa được dữ liệu của người khác.
 */
export function resolveUserId(
  req: NextRequest,
  fallbackUserId?: string | number | null
): string | null {
  const session = getSessionFromRequest(req);
  if (session?.userId) return session.userId;
  if (process.env.NODE_ENV === "production") return null;
  if (fallbackUserId != null && String(fallbackUserId).trim() !== "") {
    return String(fallbackUserId).trim();
  }
  return null;
}

export function attachSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function sanitizeUserRow(userRow: Record<string, unknown>) {
  const { passwordHash: _removed, ...safeUser } = userRow;
  void _removed;
  return safeUser;
}
