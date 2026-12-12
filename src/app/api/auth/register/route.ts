import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  attachSessionCookie,
  createSessionToken,
  emailLikePattern,
  hashPassword,
  sanitizeUserRow,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      name,
      username,
      email,
      phone_number,
      password,
      balance = 0,
      minLivingBudget = 0,
      expectedIncome = 0,
      fixedExpenses = 0,
    } = body as {
      name?: string;
      username?: string;
      email?: string;
      phone_number?: string | null;
      password?: string;
      balance?: number;
      minLivingBudget?: number;
      expectedIncome?: number;
      fixedExpenses?: number;
    };

    // Thân JSON do client gửi: trường không phải chuỗi thì coi như thiếu (trước đây .trim() ném lỗi -> 500)
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const trimmedName = str(name ?? username);
    const normalizedEmail = str(email).toLowerCase();

    if (!trimmedName || !normalizedEmail || typeof password !== "string" || !password) {
      return NextResponse.json(
        { error: "Vui lòng nhập đầy đủ username, email và mật khẩu." },
        { status: 400 }
      );
    }

    const emailPattern = emailLikePattern(normalizedEmail);
    if (!emailPattern || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json({ error: "Email không hợp lệ." }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Mật khẩu phải có ít nhất 6 ký tự." },
        { status: 400 }
      );
    }

    const { data: existing, error: findError } = await supabaseAdmin
      .from("users")
      .select("id")
      .ilike("email", emailPattern)
      .maybeSingle();
    if (findError) throw findError;

    if (existing) {
      return NextResponse.json(
        { error: "Email này đã được đăng ký trước đó." },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(password);

    const { data: createdUser, error: insertError } = await supabaseAdmin
      .from("users")
      .insert({
        name: trimmedName,
        email: normalizedEmail,
        phone_number: (typeof phone_number === "string" && phone_number.trim()) || null,
        passwordHash,
        onboarded: false,
        balance: Math.max(0, Math.round(Number(balance) || 0)),
        minLivingBudget: Math.max(0, Math.round(Number(minLivingBudget) || 0)),
        estimatedDailySpend: 0,
        save: 0,
        expectedIncome: Math.max(0, Math.round(Number(expectedIncome) || 0)),
        fixedExpenses: Math.max(0, Math.round(Number(fixedExpenses) || 0)),
        expectedIncomes: [],
        fixedExpenseItems: [],
      })
      .select()
      .single();

    if (insertError || !createdUser) {
      throw insertError || new Error("Không thể tạo tài khoản người dùng.");
    }

    const token = createSessionToken({
      userId: String(createdUser.id),
      email: String(createdUser.email),
      name: String(createdUser.name),
    });

    const res = NextResponse.json(
      { ok: true, user: sanitizeUserRow(createdUser as Record<string, unknown>) },
      { status: 201 }
    );
    attachSessionCookie(res, token);
    return res;
  } catch (error: unknown) {
    console.error("Register Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lỗi đăng ký tài khoản." },
      { status: 500 }
    );
  }
}
