import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  attachSessionCookie,
  createSessionToken,
  emailLikePattern,
  sanitizeUserRow,
  verifyPassword,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, password } = body as {
      email?: string;
      password?: string;
    };

    // Thân JSON do client gửi: email / mật khẩu không phải chuỗi thì báo thiếu thay vì lỗi 500
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!normalizedEmail || typeof password !== "string" || !password) {
      return NextResponse.json(
        { error: "Vui lòng nhập email và mật khẩu." },
        { status: 400 }
      );
    }

    const emailPattern = emailLikePattern(normalizedEmail);
    if (!emailPattern) {
      return NextResponse.json({ error: "Email hoặc mật khẩu không đúng." }, { status: 401 });
    }

    const { data: userRow, error } = await supabaseAdmin
      .from("users")
      .select("*")
      .ilike("email", emailPattern)
      .maybeSingle();

    if (error) throw error;

    if (!userRow || !userRow.passwordHash) {
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không đúng." },
        { status: 401 }
      );
    }

    const valid = verifyPassword(password, String(userRow.passwordHash));
    if (!valid) {
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không đúng." },
        { status: 401 }
      );
    }

    const token = createSessionToken({
      userId: String(userRow.id),
      email: String(userRow.email),
      name: String(userRow.name),
    });

    const res = NextResponse.json({
      ok: true,
      user: sanitizeUserRow(userRow as Record<string, unknown>),
    });
    attachSessionCookie(res, token);
    return res;
  } catch (error: unknown) {
    console.error("Login Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lỗi đăng nhập." },
      { status: 500 }
    );
  }
}
