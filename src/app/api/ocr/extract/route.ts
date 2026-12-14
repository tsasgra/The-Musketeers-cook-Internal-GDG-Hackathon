import { NextRequest, NextResponse } from "next/server";
import { extractImageToJson, GeminiError, getTodayISO } from "@/lib/finguard/backend-helpers";
import { parseExpenseOcr } from "@/lib/finguard/anomaly";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const entry = formData.get("file");
    const file = entry instanceof Blob ? entry : null; // trường "file" là chữ thì không phải tệp
    const mode = formData.get("mode") as "bnpl" | "expense" | "income" | null;

    if (!file || !mode || !["bnpl", "expense", "income"].includes(mode)) {
      return NextResponse.json(
        { error: "Thiếu file ảnh hoặc mode không hợp lệ (bnpl | expense | income)." },
        { status: 400 }
      );
    }
    // Chỉ gửi ảnh cho Gemini (Frontend đã thu nhỏ ảnh trước khi gửi); loại trống thì coi là JPEG như cũ
    if (file.type && !file.type.startsWith("image/")) {
      return NextResponse.json({ error: "Chỉ đọc được tệp ảnh (JPG, PNG, WebP…)." }, { status: 400 });
    }
    if (file.size > 8 * 1024 * 1024) {
      return NextResponse.json({ error: "Ảnh lớn hơn 8 MB. Hãy chụp lại hoặc cắt bớt ảnh." }, { status: 413 });
    }

    // Chuyển File sang Base64 để gửi cho Gemini
    const arrayBuffer = await file.arrayBuffer();
    const base64Image = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = file.type || "image/jpeg";
    const todayISO = getTodayISO();

    // Gọi Gemini OCR
    const data = await extractImageToJson(base64Image, mimeType, mode, todayISO);

    // Nếu là luồng chi tiêu, chạy kiểm duyệt thử bằng parseExpenseOcr để Frontend gắn cảnh báo lên Review Card
    if (mode === "expense") {
      const parseCheck = parseExpenseOcr(data, { maxDate: todayISO });
      return NextResponse.json({ mode, data, parseCheck });
    }

    return NextResponse.json({ mode, data });
  } catch (error: any) {
    console.error("OCR Extract Error:", error);
    if (error instanceof GeminiError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: error.message || "Lỗi trích xuất ảnh từ Gemini." },
      { status: 500 }
    );
  }
}