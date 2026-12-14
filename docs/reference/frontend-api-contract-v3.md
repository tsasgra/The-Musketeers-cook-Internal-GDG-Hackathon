# Hướng dẫn Tích hợp Frontend FinGuard (`README-FRONTEND-v3.md`)

Tài liệu này hướng dẫn đội ngũ Frontend (Next.js / React) **3 phần trọng tâm**:
1. Cách tích hợp với Backend (danh sách API, dữ liệu gửi đi và nhận về).
2. Toàn bộ các **Review Card** cần thiết kế (kèm logic bắt lỗi `screenType` và `parseExpenseOcr`).
3. Chi tiết **Màn hình sau khi kiểm tra khoản BNPL** gồm những gì và giải thích ý nghĩa từng thông tin hiển thị.

---

## Phần 1: Cách Tích hợp với Backend

Frontend giao tiếp với Backend qua các API Route (cùng nằm trong dự án Next.js nên chỉ cần gọi bằng `fetch("/api/...")`).

### 1.1. Bảng Hợp đồng API (Request & Response)

| Mục đích | Method & URL | Dữ liệu Frontend gửi lên (`Body` / `Query`) | Dữ liệu Backend trả về |
| :--- | :--- | :--- | :--- |
| **Quét ảnh OCR** | `POST /api/ocr/extract` | `FormData` gồm:<br>• `file`: File ảnh<br>• `mode`: `"bnpl" \| "expense" \| "income"` | `{ mode, data, parseCheck? }`<br>*(riêng `mode="expense"` có thêm `parseCheck`)* |
| **Phân tích đơn BNPL** | `POST /api/bnpl/analyze` | JSON:<br>`{ userId, newBnpl, savingDays? }` | `{ cashflow, health, nudgeMessage }` |
| **Chốt quyết định BNPL** | `POST /api/bnpl/confirm` | JSON:<br>`{ userId, plan, decision, savingJarOptions? }` | `{ ok: true, bnplCart, goal }` |
| **Lưu chi tiêu** | `POST /api/transactions/expense` | JSON:<br>`{ userId, ocrJson, linkedBnplCartId? }` | `{ ok: true, expense }`<br>*(hoặc lỗi `400 { ok: false, reason }` / `409`)* |
| **Lưu thu nhập** | `POST /api/transactions/income` | JSON:<br>`{ userId, incomeJson }` | `{ ok: true, income }` |
| **Nạp tiền vào Hũ** | `POST /api/goals/deposit` | JSON:<br>`{ userId, goalId, amount }` | `{ ok: true, goalId, savedAmount, targetAmount, remainingAmount, isCompleted }` |
| **Tạo Hũ tích lũy** | `POST /api/goals` | JSON:<br>`{ userId, name, targetAmount, days }` | `{ ok: true, goal }` |
| **Bỏ Hũ tích lũy** | `DELETE /api/goals?goalId=...&userId=...` | Query params: `goalId`, `userId` | `{ ok: true, goalId }` *(lưu trữ hũ, giữ lịch sử nạp)* |
| **Khóa Hũ sau khi mua** | `PATCH /api/goals?goalId=...&userId=...` | Query params: `goalId`, `userId` | `{ ok: true, goalId, isClosed: true }` *(giữ hũ trong danh sách, khóa nạp thêm)* |
| **Tải Trang chủ Dashboard** | `GET /api/dashboard?userId=...` | Query param: `userId` | `{ profile, cashflow, health, activeDebts, pending48hList, savingJars }` |

### 1.2. Code mẫu gọi 2 API quan trọng nhất

```typescript
// 1. Upload ảnh sang OCR (lưu ý: KHÔNG tự set header Content-Type khi gửi FormData)
export async function uploadOcrImage(file: File, mode: "bnpl" | "expense" | "income") {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("mode", mode);

  const res = await fetch("/api/ocr/extract", {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Không thể trích xuất ảnh.");
  return res.json(); // -> { mode, data, parseCheck? }
}

// 2. Gửi dữ liệu đã sửa trên Review Card để phân tích rủi ro BNPL
export async function analyzeBnplPlan(userId: string, newBnpl: any, savingDays?: number) {
  const res = await fetch("/api/bnpl/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, newBnpl, savingDays }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Lỗi phân tích BNPL.");
  return json; // -> { cashflow, health, nudgeMessage }
}
```

> **Lưu ý khi tích hợp:**
> * Luôn dùng đúng nguyên tên biến tiếng Anh trong JSON trả về (ví dụ `totalPayable`, `amountPerTerm`, `dueDayOfMonth`, `baselineBalance`), không tự đặt tên khác.
> * Khi gọi `/api/ocr/extract`, ảnh **chưa được lưu vào Database**. Chỉ khi user bấm xác nhận trên Review Card hoặc màn hình kết quả thì dữ liệu mới được gửi sang `/confirm` hoặc `/transactions/*` để lưu.

---

## Phần 2: Những Review Card Cần Làm (3 Loại)

Sau khi người dùng chọn 1 trong 3 tab quét ảnh (`BNPL` / `Chi tiêu` / `Thu nhập`) và Backend trả kết quả OCR về, giao diện **luôn hiện Review Card** (gồm ảnh thu nhỏ ở trên + form chỉnh sửa ở dưới) để người dùng kiểm tra trước khi chạy phân tích hoặc lưu DB.

### 2.1. Review Card 1: Kiểm tra Đơn BNPL (`mode === "bnpl"`)

**Các trường hiển thị từ `data` (`bnplCartSchema`):**
* `provider`: Hãng BNPL (`SPAYLATER`, `MOMO_TRA_SAU`, `TIKTOK_PAYLATER`, `HOME_PAYLATER`, `KREDIVO`, `FUNDIIN`, `OTHER`).
* `itemName`: Tên sản phẩm.
* `itemPrice` *(cho phép nhập thêm)*: Giá mua thẳng nếu ảnh trả góp không ghi rõ (dùng làm mục tiêu Hũ tích lũy).
* `totalPayable`: Tổng tiền phải trả khi trả góp (VNĐ).
* `selectedTerm`: Số kỳ trả góp — làm dãy nút bấm chọn nhanh `1`, `2`, `3`, `6`, `12`.
* `amountPerTerm`: Số tiền phải trả mỗi kỳ (VNĐ).
* `dueDayOfMonth`: Ngày đóng tiền hàng tháng (`1` đến `31`).
* `isZeroInterest`: Nhãn thông báo có 0% lãi suất hay không (chỉ hiển thị thông tin).

**Logic bắt buộc xử lý theo `data.screenType`:**
1. **`screenType === "other"`:**
   * Ảnh không phải màn hình mua sắm/trả góp.
   * **Hành động:** Hiện khung báo lỗi đỏ *"Ảnh không phải màn hình giỏ hàng hoặc bảng chọn kỳ hạn. Vui lòng chụp lại."* và **khóa nút Phân tích**.
2. **`screenType` là `"cart"`, `"checkout"`, hoặc `"term_selection"`:**
   * User đang cân nhắc chưa chốt đơn.
   * **Hành động:** Kiểm tra 4 trường bắt buộc (`totalPayable`, `selectedTerm`, `amountPerTerm`, `dueDayOfMonth`). Trường nào đang bị `null` hoặc không hợp lệ thì **tô viền cam/đỏ** để nhắc user điền/chọn đủ trước khi mở khóa nút **"Phân tích an toàn ví"** (gọi `POST /api/bnpl/analyze`).
3. **`screenType === "order_confirmation"`:**
   * Ảnh là đơn đã chốt xong hoặc màn hình quản lý nợ có sẵn.
   * **Hành động:** Vẫn cho xem lại số liệu, hiển thị thêm nút **"Lưu thẳng vào Sổ nợ đang trả"** (gọi `POST /api/bnpl/confirm` với `decision: "active"`).

---

### 2.2. Review Card 2: Ghi nhận Chi tiêu (`mode === "expense"`)

**Các trường hiển thị từ `data` (`expenseSchema`):**
* `amount`: Số tiền bị trừ (VNĐ).
* `category`: Dropdown chọn 1 trong 12 danh mục chuẩn (`"Ăn uống"`, `"Cà phê"`, `"Mua sắm"`, `"Di chuyển / Xăng xe"`, `"Nhà ở / Điện nước"`, `"Internet / Điện thoại"`, `"Giải trí"`, `"Y tế"`, `"Giáo dục"`, `"Chuyển tiền"`, `"Trả nợ / Trả góp"`, `"Khác"`).
* `paymentMethod`: Nguồn tiền (`"MOMO"`, `"ZALOPAY"`, `"BANK"`, `"CARD"`, `"CASH"`, `"SPAYLATER"`, `"MOMO_TRA_SAU"`, `"OTHER"`).
* `transactionDate`: Ngày giao dịch (`YYYY-MM-DD`).
* `transactionTime` & `transactionId`: Giờ giao dịch và mã tham chiếu (chỉ hiện để user đối chiếu, không bắt buộc sửa).

**Logic bắt lỗi từ `parseCheck` (do Backend chạy `parseExpenseOcr` trả về):**
* Nếu `parseCheck.ok === false`, hiện thanh cảnh báo ngay đầu Review Card theo `parseCheck.reason`:
  * `NOT_A_DEDUCTION`: Báo đỏ *"Ảnh này không phải giao dịch trừ tiền (có thể là tiền vào hoặc đơn BNPL chưa bị trừ tiền)."* -> **Khóa nút Lưu**.
  * `MISSING_AMOUNT`: Tô đỏ ô `amount` -> nhắc user tự nhập số tiền.
  * `MISSING_DATE` / `INVALID_DATE` / `FUTURE_DATE`: Tô đỏ ô `transactionDate` -> nhắc user chọn lại ngày hợp lệ.
* **Trường hợp đặc biệt khi `category === "Trả nợ / Trả góp"`:** Hiện thêm 1 dropdown lấy từ danh sách `activeDebts` để user chọn xem hóa đơn này trả cho món nợ BNPL nào (`linkedBnplCartId`), giúp Backend tự trừ số kỳ còn lại (`remainingTerms`).

---

### 2.3. Review Card 3: Ghi nhận Thu nhập (`mode === "income"`)

**Các trường hiển thị từ `data` (`incomeSchema`):**
* `amount`: Số tiền nhận được (VNĐ).
* `sender`: Tên người gửi / đơn vị chuyển tiền.
* `incomeCategory`: Dropdown chọn 1 trong 5 nguồn thu (`"Lương / Làm thêm"`, `"Gia đình trợ cấp"`, `"Học bổng / Thưởng"`, `"Thu nợ / Hoàn tiền"`, `"Khác"`).
* `transactionDate`: Ngày nhận tiền (`YYYY-MM-DD`).
* `transactionId`: Mã tham chiếu (dùng để lọc trùng).

**Logic bắt lỗi:**
* Nếu `data.isIncome === false`: Báo đỏ *"Ảnh này không phải giao dịch cộng tiền vào tài khoản."* và **khóa nút Lưu**.
* Nếu `amount` bị `null` hoặc `<= 0`: Tô đỏ ô `amount` yêu cầu nhập tay trước khi gọi `POST /api/transactions/income`.

### 2.4. Code mẫu Logic Kiểm tra Review Card (BNPL & Chi tiêu)

```tsx
// Kiểm tra trạng thái Review Card BNPL trước khi cho bấm "Phân tích an toàn ví"
export function getBnplReviewState(data: any) {
  if (data?.screenType === "other") {
    return {
      isInvalidScreen: true,
      isOrderConfirmation: false,
      missingFields: [] as string[],
      canAnalyze: false,
      errorMsg: "Ảnh không phải màn hình giỏ hàng hoặc trả góp. Vui lòng chụp lại.",
    };
  }

  const missingFields: string[] = [];
  if (!data?.totalPayable || data.totalPayable <= 0) missingFields.push("totalPayable");
  if (!data?.selectedTerm || data.selectedTerm < 1) missingFields.push("selectedTerm");
  if (!data?.amountPerTerm || data.amountPerTerm <= 0) missingFields.push("amountPerTerm");
  if (!data?.dueDayOfMonth || data.dueDayOfMonth < 1 || data.dueDayOfMonth > 31) {
    missingFields.push("dueDayOfMonth");
  }

  return {
    isInvalidScreen: false,
    isOrderConfirmation: data?.screenType === "order_confirmation",
    missingFields, // Dùng mảng này để tô viền cam các ô đang thiếu/null
    canAnalyze: missingFields.length === 0,
    errorMsg: null,
  };
}

// Ánh xạ mã lỗi parseExpenseOcr sang câu thông báo tiếng Việt trên Review Card Chi tiêu
export const EXPENSE_ERROR_MESSAGES: Record<string, string> = {
  NOT_A_DEDUCTION: "Ảnh này không phải giao dịch trừ tiền (có thể là tiền vào hoặc đơn BNPL chưa trừ).",
  MISSING_AMOUNT: "Không đọc được số tiền. Vui lòng nhập số tiền bị trừ.",
  MISSING_DATE: "Hóa đơn thiếu ngày giao dịch. Vui lòng chọn ngày.",
  INVALID_DATE: "Ngày giao dịch không hợp lệ. Vui lòng kiểm tra lại.",
  FUTURE_DATE: "Ngày giao dịch đang ở tương lai. Vui lòng chỉnh lại cho đúng.",
};
```

---

## Phần 3: Màn hình Sau Khi Kiểm tra Khoản BNPL Gồm Những Gì?

Khi người dùng bấm **"Phân tích an toàn ví"** ở Review Card, Backend trả về `{ cashflow, health, nudgeMessage }`. Màn hình Kết quả BNPL trình bày theo **4 khối dọc từ trên xuống dưới** (tối ưu cho màn hình điện thoại).

### Khối 1: Banner Kết luận, Điểm Sức khỏe & Lời khuyên (Gemini Nudge)

Đây là phần đập vào mắt người dùng đầu tiên để chốt trạng thái **An toàn** hay **Rủi ro**.

| Thông tin hiển thị | Biến lấy từ JSON | Giải thích ý nghĩa hiển thị cho User |
| :--- | :--- | :--- |
| **Màu nền & Nhãn trạng thái** | `health.severity` và `cashflow.status` | • `"OK"` / `"INFO"` (và `cashflow.status === "SAFE"`): Nền **Xanh lá** — *Ví an toàn*.<br>• `"WARNING"`: Nền **Vàng/Cam** — *Cần cân nhắc*.<br>• `"DANGER"` (hoặc `cashflow.status === "DANGER"`): Nền **Đỏ** — *Rủi ro thủng ví*. |
| **Điểm sức khỏe tài chính** | `health.healthScore` | Số nguyên từ `0` đến `100` (hiển thị dạng `65/100`), phản ánh sức khỏe tổng thể của ví nếu chốt thêm đơn này. |
| **Nguyên nhân gốc dòng tiền** | `cashflow.cause` | Cho biết tại sao an toàn hoặc thiếu tiền:<br>• `"NONE"`: Không bị thủng ngưỡng an toàn trong 60 ngày tới.<br>• `"NEW_BNPL"`: Nếu không mua thì an toàn, **chính đơn BNPL này làm thủng ví**.<br>• `"ALREADY_SHORT"`: Ví **vốn đã thiếu** trước khi mua (đơn mới có thể làm thiếu nặng thêm). |
| **Lời khuyên tâm lý (Nudge)** | `nudgeMessage` | Đoạn văn 2–3 câu tự nhiên do Gemini viết dựa trên tình huống thực tế (nhấn mạnh hệ quả xót tiền nếu chốt đơn, hoặc báo an toàn từ `cashflow.warningMessage`). |

---

### Khối 2: Biểu đồ Dòng tiền 60 Ngày (Recharts)

Giúp người dùng **nhìn thấy trực quan** số tiền trong ví trồi sụt thế nào trong 60 ngày tới nếu mua so với nếu không mua.

| Thành phần trên biểu đồ | Biến lấy từ JSON | Giải thích ý nghĩa hiển thị cho User |
| :--- | :--- | :--- |
| **Dữ liệu trục thời gian** | `cashflow.timeline` | Mảng 60 phần tử (60 ngày tính từ hôm nay), trục X hiển thị `date` (định dạng `DD/MM`). |
| **Đường 1 (Nét đứt xám)** | `baselineBalance` | **Nếu KHÔNG mua:** Số dư cuối mỗi ngày của ví khi chỉ tính thu nhập, chi cố định và các khoản nợ BNPL cũ. |
| **Đường 2 (Nét liền đỏ/xanh)** | `balance` | **Nếu CHỐT ĐƠN này:** Số dư thực tế sẽ bị kéo xuống thấp hơn đường nét đứt tại các ngày đến kỳ trả góp. |
| **Đường gạch ngang cố định** | `minLivingBudget` | **Ngưỡng đệm an toàn tối thiểu:** Vạch ranh giới sinh hoạt tối thiểu. Nếu đường `balance` chìm xuống dưới vạch này là bị thâm hụt. |
| **Mốc thủng ví đầu tiên** | `cashflow.firstDeficit` | Nếu khác `null`, vẽ đường dọc cảnh báo ngay tại `firstDeficit.date`, hiện nhãn **thiếu `firstDeficit.deficitAmount`đ** và liệt kê nguyên nhân từ `firstDeficit.causes` (vd: *"Đơn mới SPayLater + Tiền trọ"*). |
| **Điểm đáy & Thiệt hại thêm** | `cashflow.minBalancePoint` & `cashflow.maxExtraDeficit` | Hiện chú thích nhỏ dưới biểu đồ: ngày chạm đáy (`minBalancePoint.date` còn `minBalancePoint.balance`đ), và nếu bị thâm hụt thêm thì nhấn mạnh đơn mới làm thiếu nặng thêm tối đa `maxExtraDeficit`đ. |
| **Tooltip khi chạm từng ngày** | `newDebtImpact` & `events` | Khi user di chuột/chạm vào 1 ngày: hiện số tiền chênh lệch do đơn mới gây ra tính đến ngày đó (`newDebtImpact`) và danh sách các khoản thu/chi/trả nợ phát sinh đúng ngày hôm đó (`events`: `label` + `amount`). |

---

### Khối 3: Thẻ Can thiệp Hành vi (3 Nút Quyết định)

Đây là nơi chuyển hóa cảnh báo thành hành động cụ thể, gắn trực tiếp với `POST /api/bnpl/confirm`.

1. **Nút 1 (Ưu tiên cao nhất): "Hoãn mua 48 giờ"**
   * **Ý nghĩa:** Cho người dùng thời gian "làm nguội" cơn mua sắm bốc đồng.
   * **Hành động:** Gọi `POST /api/bnpl/confirm` với `decision: "pending_48h"`. Hệ thống khóa đếm ngược 48 giờ (`cooldownUntil`), chưa tính món này vào nợ.

2. **Nút 2 (Đề xuất thay thế): "Tạo Hũ tích lũy mua thẳng"**
   * Đọc dữ liệu từ **`cashflow.savingJarPlan`**:
     * `targetAmount`: Tổng số tiền cần gom để mua thẳng (ưu tiên `itemPrice`, nếu không có thì lấy `totalPayable`).
     * `initialCapital`: Số tiền hiện đang dư chắc chắn trên ngưỡng an toàn có thể trích ngay cho hũ.
     * `remainingAmount`: Số tiền còn thiếu phải tiếp tục gom thêm (`targetAmount - initialCapital`).
     * `canBuyNow`: Nếu `true` (`remainingAmount === 0`), hiện thông báo *"Bạn đang có sẵn `initialCapital`đ tiền dư, đủ mua thẳng ngay không cần vay trả góp!"*.
     * `daysToSave` & `dailySavingAmount`: Số ngày gợi ý và số tiền cần để dành mỗi ngày.
     * `isAffordable`: Cho biết mức để dành mỗi ngày có nằm trong sức dư của ví không (nếu `false`, nhắc nhẹ user kéo tăng số ngày lên).
   * **Tương tác thêm trên Frontend:**
     * Gắn một **thanh trượt (slider)** cho phép user kéo chọn lại số ngày (từ `1` đến `365` ngày) -> Frontend tự tính lại ngay: `Math.ceil(savingJarPlan.remainingAmount / days)`.
     * **Hiển thị tiền tiết kiệm được:** Nếu `newBnpl.totalPayable > savingJarPlan.targetAmount`, in nổi bật: *"Tiết kiệm được `(newBnpl.totalPayable - savingJarPlan.targetAmount)`đ tiền lãi/phí trả góp"*.
   * **Hành động:** Bấm tạo hũ -> gọi `POST /api/bnpl/confirm` với `decision: "saving_jar"` kèm `savingJarOptions`.

3. **Nút 3 (Phụ / Cảnh báo kèm điều kiện): "Vẫn chốt đơn"**
   * Đọc dữ liệu từ **`cashflow.compensationStatus`** và **`cashflow.compensationPlan`**:
     * Nếu `compensationStatus === "AVAILABLE"` và `compensationPlan !== null`: Hiện dòng nhắc điều kiện ngay trên/dưới nút: *"Để không thủng ví trước mốc căng nhất (`compensationPlan.bindingDate`), bạn phải cắt giảm chi tiêu ít nhất **`compensationPlan.weeklyCutTarget`đ/tuần** trong **`compensationPlan.weeksCount` tuần** tới."*
     * Nếu `compensationPlan.bindingDays < 7` (mốc thiếu ở rất gần, quy ra mức/tuần sẽ phóng đại): thay bằng *"Để không thủng ví, bạn cần bù ít nhất **`compensationPlan.bindingAmount`đ** trước ngày `compensationPlan.bindingDate`"*, thêm *", tổng cộng **`cashflow.maxExtraDeficit`đ** trước ngày `compensationPlan.peakDate`"* khi `maxExtraDeficit > bindingAmount`.
     * Nếu `compensationStatus === "NO_TIME"`: Cảnh báo *"Ví đã thủng ngay hôm nay, không còn đủ thời gian cắt giảm chi tiêu để bù đắp."*
   * **Hành động:** Gọi `POST /api/bnpl/confirm` với `decision: "active"`.

---

### Khối 4: Chi tiết Bằng chứng Bất thường (Khối thu gọn / Accordion)

Mặc định **thu gọn** dưới dạng nút *"Xem chi tiết phân tích rủi ro (`health.alerts.length` cảnh báo)"* để màn hình chính gọn gàng. Khi bấm mở ra, hiển thị 2 nhóm thông tin từ `health`:

1. **So sánh Áp lực Trả nợ (`health.metrics`):**
   * Hiển thị rõ chỉ số DSR trước và sau khi chốt đơn: từ `health.metrics.dsr` (vd `22%`) tăng lên `health.metrics.dsrAfterNewBnpl` (vd `38%` thu nhập tháng). *(Nếu `null` thì ẩn hoặc ghi "Chưa có thu nhập").*
   * Tổng số khoản nợ nếu chốt thêm: `health.metrics.activeDebtCount` khoản, tổng dư nợ `health.metrics.remainingDebtTotal`.
2. **Danh sách Cảnh báo Chi tiết (`health.alerts`):**
   * Mảng này đã được Backend sắp xếp sẵn theo thứ tự từ nặng đến nhẹ (`DANGER` -> `WARNING` -> `INFO`).
   * Mỗi thẻ cảnh báo lặp qua mảng và hiển thị:
     * `severity`: Màu viền/nhãn của thẻ.
     * `title`: Tiêu đề ngắn gọn (vd: *"Nhiều kỳ nợ dồn vào cùng một tuần"*, *"Chi tiêu nhóm Mua sắm đang vượt thói quen"*).
     * `message`: Câu giải thích tiếng Việt đầy đủ con số chứng minh từ `anomaly.ts`.

---

### Code mẫu Component Màn hình Kết quả BNPL (`BnplResultScreen.tsx`)

```tsx
"use client";
import { useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
} from "recharts";

const fmtVnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")}đ`;

export function BnplResultScreen({
  userId,
  newBnpl,
  result,
  onConfirmed,
}: {
  userId: string;
  newBnpl: any;
  result: { cashflow: any; health: any; nudgeMessage: string };
  onConfirmed: () => void;
}) {
  const { cashflow, health, nudgeMessage } = result;
  const jar = cashflow.savingJarPlan;

  // Cho phép user kéo slider điều chỉnh số ngày tích lũy ngay trên UI
  const [customDays, setCustomDays] = useState<number>(jar.daysToSave || 30);
  const [showAlerts, setShowAlerts] = useState(false);

  const customDailySaving = jar.canBuyNow ? 0 : Math.ceil(jar.remainingAmount / customDays);
  const feeSaved = Math.max(0, newBnpl.totalPayable - jar.targetAmount);

  const handleConfirm = async (decision: "pending_48h" | "saving_jar" | "active") => {
    await fetch("/api/bnpl/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        plan: newBnpl,
        decision,
        savingJarOptions:
          decision === "saving_jar"
            ? {
                targetAmount: jar.targetAmount,
                dailySavingAmount: customDailySaving,
                initialCapital: jar.initialCapital,
              }
            : undefined,
      }),
    });
    onConfirmed();
  };

  const bannerColor =
    health.severity === "DANGER" || cashflow.status === "DANGER"
      ? "bg-red-50 border-red-300 text-red-900"
      : health.severity === "WARNING"
      ? "bg-amber-50 border-amber-300 text-amber-900"
      : "bg-emerald-50 border-emerald-300 text-emerald-900";

  return (
    <div className="space-y-4">
      {/* KHỐI 1: Banner Kết luận + Điểm Sức khỏe + Gemini Nudge */}
      <div className={`rounded-xl border p-4 ${bannerColor}`}>
        <div className="flex items-center justify-between mb-2">
          <span className="font-bold">
            {cashflow.isSafe ? "Dòng tiền An toàn" : "Cảnh báo Thâm hụt Ví"}
          </span>
          <span className="font-bold">Điểm ví: {health.healthScore}/100</span>
        </div>
        <p className="text-sm">{nudgeMessage}</p>
      </div>

      {/* KHỐI 2: Biểu đồ Dòng tiền 60 ngày (Recharts) */}
      <div className="rounded-xl border bg-white p-4">
        <h3 className="font-semibold mb-2">Mô phỏng số dư 60 ngày tới</h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={cashflow.timeline}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} fontSize={11} />
              <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} fontSize={11} width={52} />
              <Tooltip
                formatter={(val: any, name: string) => [
                  fmtVnd(Number(val)),
                  name === "baselineBalance" ? "Nếu không mua" : "Nếu chốt đơn",
                ]}
              />
              <ReferenceLine
                y={cashflow.timeline[0]?.minLivingBudget ?? 0}
                stroke="#f59e0b"
                strokeDasharray="4 4"
              />
              {cashflow.firstDeficit && (
                <ReferenceLine x={cashflow.firstDeficit.date} stroke="#ef4444" strokeDasharray="2 2" />
              )}
              <Line
                type="monotone"
                dataKey="baselineBalance"
                stroke="#9ca3af"
                strokeDasharray="5 5"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="balance"
                stroke={cashflow.isSafe ? "#10b981" : "#ef4444"}
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {cashflow.firstDeficit && (
          <p className="mt-2 text-xs text-red-600">
            Thủng ngưỡng lần đầu ngày {cashflow.firstDeficit.date} (thiếu{" "}
            {fmtVnd(cashflow.firstDeficit.deficitAmount)}) do:{" "}
            {cashflow.firstDeficit.causes.join(", ")}.
          </p>
        )}
      </div>

      {/* KHỐI 3: Thẻ Can thiệp (3 nút quyết định) */}
      <div className="rounded-xl border bg-white p-4 space-y-3">
        <button
          onClick={() => handleConfirm("pending_48h")}
          className="w-full rounded-lg bg-blue-600 py-2.5 text-white font-semibold"
        >
          Hoãn mua 48 giờ (Làm nguội quyết định)
        </button>

        <div className="rounded-lg border p-3 space-y-2">
          {jar.canBuyNow ? (
            <p className="text-sm text-emerald-700 font-medium">
              Bạn đang có sẵn {fmtVnd(jar.initialCapital)} tiền dư — đủ mua thẳng ngay!
            </p>
          ) : (
            <>
              <p className="text-sm font-medium">
                Hũ tích lũy: {fmtVnd(customDailySaving)}/ngày trong {customDays} ngày
                {feeSaved > 0 && ` (tiết kiệm ${fmtVnd(feeSaved)} phí/lãi)`}
              </p>
              <input
                type="range"
                min={7}
                max={90}
                value={customDays}
                onChange={(e) => setCustomDays(Number(e.target.value))}
                className="w-full"
              />
            </>
          )}
          <button
            onClick={() => handleConfirm("saving_jar")}
            className="w-full rounded-lg bg-emerald-600 py-2 text-white font-medium"
          >
            Tạo Hũ tích lũy mua thẳng
          </button>
        </div>

        <button
          onClick={() => handleConfirm("active")}
          className="w-full rounded-lg border py-2 text-sm text-gray-700"
        >
          Vẫn chốt đơn trả góp
        </button>
        {cashflow.compensationStatus === "AVAILABLE" && cashflow.compensationPlan && (
          <p className="text-xs text-amber-700">
            Nếu vẫn mua, bạn cần cắt chi tiêu tối thiểu{" "}
            {fmtVnd(cashflow.compensationPlan.weeklyCutTarget)}/tuần trong{" "}
            {cashflow.compensationPlan.weeksCount} tuần tới (trước ngày{" "}
            {cashflow.compensationPlan.bindingDate}).
          </p>
        )}
      </div>

      {/* KHỐI 4: Khối thu gọn Chi tiết Cảnh báo Bất thường */}
      <div className="rounded-xl border bg-white p-4">
        <button
          onClick={() => setShowAlerts(!showAlerts)}
          className="w-full text-left font-medium text-sm flex justify-between"
        >
          <span>Xem chi tiết phân tích rủi ro ({health.alerts.length} cảnh báo)</span>
          <span>{showAlerts ? "▲" : "▼"}</span>
        </button>
        {showAlerts && (
          <div className="mt-3 space-y-2">
            {health.alerts.map((a: any, idx: number) => (
              <div key={idx} className="rounded-lg border p-2.5 text-sm">
                <div className="font-semibold">
                  [{a.severity}] {a.title}
                </div>
                <p className="text-gray-600 text-xs mt-0.5">{a.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
```
