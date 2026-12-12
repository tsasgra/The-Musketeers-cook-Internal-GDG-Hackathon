// Tiện ích dùng chung: icon, danh mục, định dạng tiền/ngày, dòng sổ, hoa văn tờ tiền, khung điều hướng, toast, hộp xác nhận.
window.FG = window.FG || {};
(function (FG) {
  // ---------- Icon (nét 24px) ----------
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="2.6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    shield: '<path d="M12 3 5 6v5.5c0 4.3 3 8 7 9.5 4-1.5 7-5.2 7-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M10.7 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20"/>',
    backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/><path d="m18 9-6 6M12 9l6 6"/>',
    jar: '<path d="M8 3h8M9 3v2.5C6.5 6.6 5 8.8 5 11.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7.5c0-2.7-1.5-4.9-4-6V3"/><path d="M5 13h14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M4 12h16"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
    spark: '<path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7z"/><path d="M19 3v4M17 5h4"/>',
    arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.7-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.7 4.3L20 15.5M20 20v-4.5h-4.5"/>',
    installment: '<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 10h19M6.5 14.5h3M12.5 14.5h1.5"/>',
    pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
    cart: '<path d="M3 4h2.5l2.2 11h10.6L20.5 7H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
    // danh mục
    food: '<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17.5 21V3c-2.2 1-3.5 3.6-3.5 7.5V13h3.5"/>',
    transport: '<rect x="4" y="3.5" width="16" height="13" rx="2.5"/><path d="M4 10.5h16M8 16.5V20M16 16.5V20M8 13.5h.01M16 13.5h.01"/>',
    shopping: '<path d="M5 8h14l-1.2 12.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
    bills: '<path d="M13 2.5 4.5 14H11l-1 7.5L19.5 10H13z"/>',
    housing: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9M10 20v-5h4v5"/>',
    entertainment: '<rect x="2.5" y="7" width="19" height="11" rx="4"/><path d="M7.5 10.5v4M5.5 12.5h4M15 11.5h.01M17.5 13.5h.01" />',
    health: '<path d="M20.4 8.6a4.8 4.8 0 0 0-8.4-3.2 4.8 4.8 0 0 0-8.4 3.2C3.6 14 12 20 12 20s8.4-6 8.4-11.4z"/>',
    education: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v5c1.5 1.4 3.4 2 5.5 2s4-.6 5.5-2v-5"/>',
    other: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
    salary: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
    bonus: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
    freelance: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 20h20"/>',
    gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8.5h14V12M12 8v12.5M12 8C10.5 4 7 4 7 6s2.5 2 5 2zm0 0c1.5-4 5-4 5-2s-2.5 2-5 2z"/>',
    interest: '<path d="M18.5 5.5 5.5 18.5"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
    // biểu tượng cho danh mục tự tạo
    car: '<path d="M5.5 12 7.2 7.3A2 2 0 0 1 9.1 6h5.8a2 2 0 0 1 1.9 1.3L18.5 12"/><rect x="3.5" y="12" width="17" height="5.5" rx="1.6"/><path d="M6.5 17.5V20M17.5 17.5V20M7.5 14.8h.01M16.5 14.8h.01"/>',
    bike: '<circle cx="5.5" cy="16.5" r="3"/><circle cx="18.5" cy="16.5" r="3"/><path d="M5.5 16.5 9 10h6l3.5 6.5M15 10l-1.5-3.5H16M9 10l3 6.5h1.5"/>',
    plane: '<path d="M10.5 4.5c0-1 .7-1.5 1.5-1.5s1.5.5 1.5 1.5V10l7 4v2l-7-2v4l2 1.5V21L12 20l-3.5 1v-1.5l2-1.5v-4l-7 2v-2l7-4z"/>',
    suitcase: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2M3.5 12.5h17"/>',
    parking: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.5 17V7H13a3 3 0 0 1 0 6H9.5"/>',
    coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v2.5M12 3.5v2.5"/>',
    milktea: '<path d="M6.5 8.5h11l-1.3 11.7a1 1 0 0 1-1 .8H8.8a1 1 0 0 1-1-.8z"/><path d="M5 8.5h14M13 8.5l2-5.5"/><circle cx="10" cy="17" r=".8"/><circle cx="13.5" cy="16" r=".8"/>',
    burger: '<path d="M4 10.5C4 7 7.6 4.5 12 4.5s8 2.5 8 6z"/><path d="M3 14h18M5 17.5h14v.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/>',
    cake: '<path d="M4 20.5h16V13a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 15.5c1.3 0 1.3 1 2.7 1s1.3-1 2.6-1 1.4 1 2.7 1 1.3-1 2.6-1 1.4 1 2.7 1 1.4-1 2.7-1M12 11V7.5M12 3.5c.8.9.8 1.9 0 2.5-.8-.6-.8-1.6 0-2.5z"/>',
    shirt: '<path d="M8.5 3.5 4 5.5 2.5 10l3 1.2v9.3h13v-9.3l3-1.2L20 5.5l-4.5-2c-.6 1.5-1.9 2.3-3.5 2.3S9.1 5 8.5 3.5z"/>',
    lipstick: '<path d="M9 21h6v-8H9zM9.5 13V9h5v4M10.5 9V5.5l3-2V9"/>',
    book: '<path d="M4 19.5v-14a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13v-4"/>',
    wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01" stroke-width="2.6"/>',
    wrench: '<path d="M15 4.5a4.5 4.5 0 0 0-4.3 5.8L4 17a2.1 2.1 0 0 0 3 3l6.7-6.7A4.5 4.5 0 0 0 19.5 9l-2.8 2.8-2.9-.7-.7-2.9z"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
    music: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2A4.5 4.5 0 0 1 21 18.5"/>',
    paw: '<circle cx="6.5" cy="10.5" r="1.7"/><circle cx="10" cy="6" r="1.7"/><circle cx="14.5" cy="6" r="1.7"/><circle cx="18" cy="10.5" r="1.7"/><path d="M12 12c-3 0-5.5 3.3-5.5 5.6 0 1.5 1.2 2.4 2.7 2.4.9 0 1.7-.5 2.8-.5s1.9.5 2.8.5c1.5 0 2.7-.9 2.7-2.4C17.5 15.3 15 12 12 12z"/>',
    plant: '<path d="M12 21v-9M12 12c0-4 2.5-7 7-7 0 4.5-3 7-7 7zM12 14.5C12 11 9.8 9 6 9c0 3.5 2.2 5.5 6 5.5z"/>',
    cash: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
    bank: '<path d="M3 9.5h18L12 4z"/><path d="M5.5 9.5v8M10 9.5v8M14 9.5v8M18.5 9.5v8M3 20.5h18"/>',
    ewallet: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18h2"/>',
  };
  FG.icon = (name, size) =>
    `<svg class="ic" width="${size || 20}" height="${size || 20}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.other}</svg>`;

  // ---------- Danh mục ----------
  // Tên danh mục = đúng giá trị enum của schema.ts (12 khoản chi, 5 khoản thu) để gửi thẳng lên Backend.
  // id giữ như cũ để giao dịch đã lưu trên máy vẫn hiện đúng.
  FG.CATEGORIES = {
    expense: [
      { id: 'food', name: 'Ăn uống', icon: 'food', color: '#F2707F' },
      { id: 'coffee', name: 'Cà phê', icon: 'coffee', color: '#E0A93E' },
      { id: 'shopping', name: 'Mua sắm', icon: 'shopping', color: '#B88BE6' },
      { id: 'transport', name: 'Di chuyển / Xăng xe', icon: 'transport', color: '#6FA2DD' },
      { id: 'housing', name: 'Nhà ở / Điện nước', icon: 'housing', color: '#E6D6B8' },
      { id: 'bills', name: 'Internet / Điện thoại', icon: 'wifi', color: '#D6A56E' },
      { id: 'entertainment', name: 'Giải trí', icon: 'entertainment', color: '#5CCBC4' },
      { id: 'health', name: 'Y tế', icon: 'health', color: '#EE9A7C' },
      { id: 'education', name: 'Giáo dục', icon: 'education', color: '#A3CB5E' },
      { id: 'transfer', name: 'Chuyển tiền', icon: 'people', color: '#6F8FF0' },
      { id: 'installment', name: 'Trả nợ / Trả góp', icon: 'installment', color: '#EDB548' },
      { id: 'other-expense', name: 'Khác', icon: 'other', color: '#9A9FA8' },
    ],
    income: [
      { id: 'salary', name: 'Lương / Làm thêm', icon: 'salary', color: '#4FC493' },
      { id: 'gift', name: 'Gia đình trợ cấp', icon: 'gift', color: '#F57DB2' },
      { id: 'bonus', name: 'Học bổng / Thưởng', icon: 'bonus', color: '#F2C94C' },
      { id: 'refund', name: 'Thu nợ / Hoàn tiền', icon: 'refresh', color: '#3EC3D6' },
      { id: 'other-income', name: 'Khác', icon: 'other', color: '#9A9FA8' },
    ],
  };
  // Danh mục của bản cũ: không còn trong danh sách chọn, chỉ để giao dịch cũ hiện đúng tên
  const LEGACY = [
    { id: 'freelance', name: 'Lương / Làm thêm', icon: 'freelance', color: '#6FA2DD', type: 'income' },
    { id: 'interest', name: 'Khác', icon: 'interest', color: '#9F82FA', type: 'income' },
  ];
  // Biểu tượng và màu cho danh mục tự tạo (trang Ghi thu chi)
  FG.CAT_ICONS = ['cart', 'food', 'coffee', 'milktea', 'burger', 'cake', 'shopping', 'shirt',
    'lipstick', 'car', 'bike', 'transport', 'parking', 'plane', 'suitcase', 'housing',
    'bills', 'wifi', 'ewallet', 'wrench', 'education', 'book', 'health', 'dumbbell',
    'entertainment', 'film', 'music', 'people', 'gift', 'paw', 'plant', 'bonus',
    'salary', 'freelance', 'interest', 'bank'];
  FG.CAT_COLORS = ['#F2707F', '#F59A4F', '#F2C94C', '#E0A93E', '#A3CB5E', '#4FC493', '#3EC3D6', '#6FA2DD',
    '#6F8FF0', '#9F82FA', '#B88BE6', '#F57DB2', '#E8653F', '#EE5A5A', '#3DD674', '#9A9FA8'];
  // Bảng màu cũ (nhạt) -> bảng màu mới (đậm hơn): danh mục tự tạo đã lưu màu cũ vẫn hiện màu mới
  const OLD_COLORS = { '#F08A97': '#F2707F', '#8FB3D9': '#6FA2DD', '#C9A7E8': '#B88BE6', '#D9C7A8': '#D6A56E', '#E9E2D6': '#E6D6B8', '#9FD3D0': '#5CCBC4', '#E8B4A0': '#EE9A7C', '#B8CF8E': '#A3CB5E', '#E0BE74': '#EDB548', '#7FC8A9': '#4FC493', '#E9C46A': '#F2C94C', '#F49AC2': '#F57DB2', '#A78BFA': '#9F82FA', '#F4A261': '#F59A4F', '#E6C47E': '#E0A93E', '#5CC8D6': '#3EC3D6', '#7B9CF0': '#6F8FF0', '#E76F51': '#E8653F', '#EF6B6B': '#EE5A5A', '#4ADE80': '#3DD674' };

  // Danh sách chọn = danh mục chuẩn + danh mục tự tạo (đứng trước "Khác"). Danh mục đã xóa vẫn tra được tên.
  const BUILTIN = { expense: FG.CATEGORIES.expense.slice(), income: FG.CATEGORIES.income.slice() };
  let catIndex = {};
  FG.customCategories = [];
  FG.setCustomCategories = (list) => {
    FG.customCategories = (Array.isArray(list) ? list : []).map((c) => (OLD_COLORS[c.color] ? Object.assign({}, c, { color: OLD_COLORS[c.color] }) : c));
    ['expense', 'income'].forEach((type) => {
      const base = BUILTIN[type];
      const mine = FG.customCategories.filter((c) => c.type === type && !c.hidden);
      // danh mục tự tạo chen trước "Khác"
      FG.CATEGORIES[type].splice(0, Infinity, ...base.slice(0, -1), ...mine, base[base.length - 1]);
    });
    catIndex = {};
    [...LEGACY, ...BUILTIN.expense, ...BUILTIN.income, ...FG.customCategories].forEach((c) => (catIndex[c.id] = c));
  };
  FG.setCustomCategories([]);
  FG.cat = (id) => catIndex[id] || { id, name: 'Khác', icon: 'other', color: '#9A9FA8' };

  // Danh mục trên máy <-> giá trị "category" / "incomeCategory" của Backend (danh mục tự tạo gửi lên là "Khác")
  FG.schemaCategory = (id) => {
    const c = FG.cat(id);
    return c.custom ? 'Khác' : c.name;
  };
  FG.catIdBySchema = (type, name) => (BUILTIN[type].find((c) => c.name === name) || BUILTIN[type][BUILTIN[type].length - 1]).id;

  // Ví mua trước trả sau: mã enum "provider" của bnplCartSchema <-> tên hiển thị
  FG.PROVIDERS = [
    { code: 'SPAYLATER', name: 'SPayLater' },
    { code: 'MOMO_TRA_SAU', name: 'MoMo Trả sau' },
    { code: 'TIKTOK_PAYLATER', name: 'TikTok PayLater' },
    { code: 'HOME_PAYLATER', name: 'Home PayLater' },
    { code: 'KREDIVO', name: 'Kredivo' },
    { code: 'FUNDIIN', name: 'Fundiin' },
    { code: 'OTHER', name: 'Khác' },
  ];
  FG.PLATFORMS = FG.PROVIDERS.map((p) => p.name);
  FG.provider = (code) => (FG.PROVIDERS.find((p) => p.code === code) || FG.PROVIDERS[FG.PROVIDERS.length - 1]).name;
  FG.providerCode = (name) => (FG.PROVIDERS.find((p) => p.name === name || p.code === name) || FG.PROVIDERS[FG.PROVIDERS.length - 1]).code;

  FG.statusPill = (status, text) => {
    const s = (FG.STATUS && FG.STATUS[status]) || { label: status, cls: '' };
    return `<span class="pill ${s.cls}"><i aria-hidden="true"></i>${FG.esc(text || s.label)}</span>`;
  };

  // Mức độ của anomaly.ts (health.severity) -> nhãn, màu
  FG.SEVERITY = {
    OK: { label: 'Ví an toàn', cls: 'is-safe' },
    INFO: { label: 'Ví an toàn', cls: 'is-safe' },
    WARNING: { label: 'Cần cân nhắc', cls: 'is-warn' },
    DANGER: { label: 'Rủi ro thủng ví', cls: 'is-danger' },
  };

  // ---------- Ảnh: nén trước khi gửi lên AI (cạnh dài tối đa 1280px, JPEG chất lượng 0,82) ----------
  FG.image = {
    compress(file, max, quality) {
      max = max || 1280;
      return new Promise((resolve, reject) => {
        if (!file || !/^image\//.test(file.type)) return reject(new Error('Tệp này không phải ảnh. Chọn ảnh PNG, JPG hoặc chụp màn hình.'));
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k);
          c.height = Math.round(img.naturalHeight * k);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          c.toBlob((blob) => {
            URL.revokeObjectURL(url);
            if (!blob) return reject(new Error('Không xử lý được ảnh này.'));
            resolve({ blob, url: URL.createObjectURL(blob), width: c.width, height: c.height, size: blob.size });
          }, 'image/jpeg', quality || 0.82);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Không mở được ảnh này. Thử ảnh khác.'));
        };
        img.src = url;
      });
    },
  };

  // Vùng thả ảnh: bấm để chọn, kéo thả, hoặc dán (Ctrl+V) ở bất kỳ đâu trên trang
  FG.dropzone = (el, onFile, opts) => {
    opts = opts || {};
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    if (opts.multiple) input.multiple = true;
    el.appendChild(input);
    const give = (files) => {
      const list = Array.from(files || []).filter((f) => /^image\//.test(f.type));
      if (!list.length) return onFile(null, new Error('Chỉ nhận ảnh (PNG, JPG). Thử chụp màn hình rồi dán vào đây.'));
      (opts.multiple ? list : list.slice(0, 1)).forEach((f) => onFile(f));
    };
    el.addEventListener('click', (e) => {
      if (e.target.closest('button,a') && !e.target.closest('[data-pick]')) return;
      input.click();
    });
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === el) {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => {
      give(input.files);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach((t) =>
      el.addEventListener(t, (e) => {
        e.preventDefault();
        el.classList.add('is-over');
      })
    );
    ['dragleave', 'drop'].forEach((t) => el.addEventListener(t, () => el.classList.remove('is-over')));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      give(e.dataTransfer.files);
    });
    const onPaste = (e) => {
      if (opts.enabled && !opts.enabled()) return;
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
      if (!files.length) return;
      e.preventDefault();
      give(files);
    };
    document.addEventListener('paste', onPaste);
    // Nút "Dán ảnh" một chạm (Clipboard API): điện thoại không có Ctrl+V. Trình duyệt không hỗ trợ thì ẩn nút.
    const btn = opts.pasteBtn;
    if (btn) {
      if (!(navigator.clipboard && navigator.clipboard.read)) btn.hidden = true;
      else {
        btn.innerHTML = FG.icon('image', 16) + 'Dán ảnh';
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (opts.enabled && !opts.enabled()) return;
          let items;
          try {
            items = await navigator.clipboard.read();
          } catch (_) {
            return onFile(null, new Error('Trình duyệt chưa cho đọc ảnh đã sao chép. Cho phép quyền dán, hoặc chọn ảnh từ máy.'));
          }
          const files = [];
          for (const it of items) {
            const type = it.types.find((t) => /^image\//.test(t));
            if (type) files.push(new File([await it.getType(type)], 'anh-dan.' + type.split('/')[1], { type }));
          }
          if (!files.length) return onFile(null, new Error('Chưa có ảnh nào được sao chép. Chụp màn hình, bấm Sao chép rồi quay lại bấm Dán ảnh.'));
          give(files);
        });
      }
    }
    return { pick: () => input.click() };
  };

  // Thông báo trình duyệt cho lời nhắc nợ / món hết 48 giờ. Chỉ bắn khi người dùng mở app;
  // shortcut: không có push từ server nên app đóng thì không nhắc, cần Backend + Web Push khi làm Giai đoạn 2.
  FG.notify = {
    supported: () => 'Notification' in window,
    granted: () => 'Notification' in window && Notification.permission === 'granted',
    // Gọi ngay trong sự kiện bấm (chưa await gì) để trình duyệt chịu hiện hộp xin quyền
    ask: () => (FG.notify.supported() && Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(FG.notify.supported() && Notification.permission)),
    // Mỗi lời nhắc (key) chỉ bắn một lần mỗi ngày
    async show(key, title, body) {
      if (!FG.notify.granted()) return;
      const store = 'fg_notified_' + FG.date.today();
      const sent = JSON.parse(localStorage.getItem(store) || '[]');
      if (sent.includes(key)) return;
      sent.push(key);
      localStorage.setItem(store, JSON.stringify(sent));
      const opts = { body, tag: key, icon: 'img/icon-192.png', badge: 'img/icon-192.png', data: { url: 'index.html' } };
      try {
        // Android Chrome chỉ cho hiện thông báo qua service worker
        const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
        if (reg) return reg.showNotification(title, opts);
        new Notification(title, opts);
      } catch (_) {}
    },
  };

  // ---------- Định dạng ----------
  const nf = new Intl.NumberFormat('vi-VN');
  FG.fmt = {
    num: (n) => nf.format(Math.round(n)),
    money: (n) => nf.format(Math.round(n)) + ' đ',
    signed: (n, type) => (type === 'income' ? '+' : '−') + nf.format(Math.round(Math.abs(n))) + ' đ',
    // 18.000.000 -> "18tr", 450.000 -> "450k"
    short(n) {
      const a = Math.abs(n);
      const sign = n < 0 ? '−' : '';
      if (a >= 1e6) return sign + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',').replace(',0', '') + 'tr';
      if (a >= 1e3) return sign + Math.round(a / 1e3) + 'k';
      return sign + a;
    },
  };
  // Ô nhập tiền: tự thêm dấu chấm phân cách hàng nghìn khi gõ
  FG.money = {
    parse: (s) => Number(String(s == null ? '' : s).replace(/\D/g, '')) || 0,
    set(input, v) {
      input.value = v ? nf.format(Math.round(v)) : '';
    },
    bind(input, onChange) {
      input.addEventListener('input', () => {
        const v = FG.money.parse(input.value.slice(0, 16));
        const pos = input.value.length - input.selectionStart;
        FG.money.set(input, v);
        const p = Math.max(0, input.value.length - pos);
        try {
          input.setSelectionRange(p, p);
        } catch (e) {}
        onChange && onChange(v);
      });
    },
  };
  FG.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Ngày tháng (dạng YYYY-MM-DD theo giờ máy) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  FG.date = {
    iso: (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
    parse: (s) => {
      const [y, m, d] = s.split('-').map(Number);
      return new Date(y, m - 1, d);
    },
    // ngày hôm nay theo giờ Việt Nam, giống Backend (getTodayISO) và engine.js: máy ở múi giờ khác không bị FUTURE_DATE
    today: () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
    addDays: (s, n) => {
      const d = FG.date.parse(s);
      d.setDate(d.getDate() + n);
      return FG.date.iso(d);
    },
    short: (s) => {
      const d = FG.date.parse(s);
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
    },
    weekday: (s) => WEEKDAYS[FG.date.parse(s).getDay()],
    // "Hôm nay", "Hôm qua", "Thứ Hai, 30/11"
    label(s) {
      const t = FG.date.today();
      if (s === t) return 'Hôm nay';
      if (s === FG.date.addDays(t, -1)) return 'Hôm qua';
      const d = FG.date.parse(s);
      const yr = d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : '';
      return WEEKDAYS[d.getDay()] + ', ' + FG.date.short(s) + yr;
    },
    long(s) {
      const d = FG.date.parse(s);
      return WEEKDAYS[d.getDay()] + ', ' + d.getDate() + ' tháng ' + (d.getMonth() + 1);
    },
  };
  FG.month = {
    current: () => FG.date.today().slice(0, 7),
    shift(ym, n) {
      const [y, m] = ym.split('-').map(Number);
      const d = new Date(y, m - 1 + n, 1);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1);
    },
    label(ym) {
      const [y, m] = ym.split('-').map(Number);
      return 'Tháng ' + m + '/' + y;
    },
  };

  // ---------- Dòng sổ dùng chung ----------
  // opts: actions (nút sửa/xóa), link (bấm cả dòng để sửa), date (thêm ngày vào dòng phụ),
  //       isNew (nháy sáng), editing (đang sửa), mark (hàm tô từ khóa, trả về HTML đã escape)
  FG.txRow = (t, opts) => {
    opts = opts || {};
    const c = FG.cat(t.category);
    const inc = t.type === 'income';
    const mk = opts.mark || FG.esc;
    const name = t.note || c.name;
    const meta = [mk(c.name)];
    if (opts.date) meta.push(FG.esc(FG.date.label(t.date)));
    const cls = ['row', opts.actions && 'has-actions', opts.link && 'is-link', opts.isNew && 'is-new', opts.editing && 'is-editing']
      .filter(Boolean)
      .join(' ');
    const actions = opts.actions
      ? `<span class="row-act">
           <a class="icon-btn" href="record.html?id=${encodeURIComponent(t.id)}" aria-label="Sửa ${FG.esc(name)}">${FG.icon('edit', 16)}</a>
           <button class="icon-btn danger" type="button" data-del="${FG.esc(t.id)}" aria-label="Xóa ${FG.esc(name)}">${FG.icon('trash', 16)}</button>
         </span>`
      : '';
    return `<li class="${cls}" data-id="${FG.esc(t.id)}">
      <span class="cat-dot" style="color:${c.color}">${FG.icon(c.icon, 18)}</span>
      <div class="row-main"><div class="row-line"><span class="row-name">${mk(name)}</span><span class="leader" aria-hidden="true"></span></div>
        <div class="row-meta">${meta.join(', ')}</div></div>
      <span class="row-amt num${inc ? ' is-income' : ''}">${inc ? '+' : '−'}${FG.fmt.num(Math.abs(t.amount))}</span>
      ${actions}
    </li>`;
  };

  // ---------- Hoa văn tờ tiền: hoa thị guilloche + sóng ----------
  FG.guilloche = (svg, o) => {
    o = o || {};
    const w = svg.clientWidth;
    const h = svg.clientHeight;
    if (!w || !h) return;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const cx = o.cx ? o.cx(w, h) : w - 210;
    const cy = o.cy ? o.cy(w, h) : h * 0.42;
    const s = o.scale || 1;
    const ring = (R, A, n, copies, op) => {
      let out = '';
      for (let k = 0; k < copies; k++) {
        const rot = ((k / copies) * Math.PI * 2) / n;
        let d = '';
        for (let i = 0; i <= 240; i++) {
          const a = (i / 240) * Math.PI * 2;
          const r = R + A * Math.sin(n * a + rot * n) * Math.cos(a * 2 + k * 0.08);
          d += (i ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1);
        }
        out += `<path d="${d}Z" style="opacity:${op};stroke-width:.7"/>`;
      }
      return out;
    };
    let waves = '';
    const y0 = o.waveY ? o.waveY(w, h) : h * 0.62;
    const lines = o.waves == null ? 16 : o.waves;
    for (let i = 0; i < lines; i++) {
      let d = '';
      for (let x = 0; x <= w; x += 8) {
        const y = y0 + i * 3.2 + 14 * Math.sin(x / 90 + i * 0.22) + 6 * Math.sin(x / 31 - i * 0.4);
        d += (x ? 'L' : 'M') + x + ' ' + y.toFixed(1);
      }
      waves += `<path d="${d}" style="opacity:${0.05 + (i % 4 === 0 ? 0.06 : 0)};stroke-width:.8"/>`;
    }
    svg.innerHTML = `${waves}${ring(150 * s, 22 * s, 9, 28, 0.16)}${ring(96 * s, 14 * s, 7, 22, 0.22)}${ring(44 * s, 8 * s, 5, 14, 0.3)}`;
  };
  // Chạy fn khi phông chữ tải xong và mỗi lần đổi cỡ cửa sổ (vẽ lại hoa văn, biểu đồ)
  FG.onLayout = (fn) => {
    let t;
    addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(fn, 120);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fn);
    else fn();
  };
  FG.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Khung trang: thanh trên + thanh tab di động ----------
  // Chưa đăng nhập -> trang đăng nhập; chưa thiết lập tài chính -> trang Thiết lập
  FG.requireAuth = (opts) => {
    FG.seed && FG.seed.ensureDemo();
    const u = FG.auth.currentUser();
    if (!u) {
      location.replace('auth.html');
      return null;
    }
    if (u.onboarded === false && !(opts && opts.onboarding)) {
      location.replace('onboarding.html');
      return null;
    }
    return u;
  };

  const initials = (name) => {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return ((parts.length > 1 ? parts[parts.length - 2][0] : '') + parts[parts.length - 1][0]).toUpperCase();
  };
  FG.firstName = (name) => String(name || '').trim().split(/\s+/).pop() || 'bạn';

  // active: dashboard | record | transactions | goals | guard | onboarding
  // opts.quickAdd: trang có ngăn nhập nhanh riêng (tự xử lý phím N)
  FG.mountShell = (active, user, opts) => {
    opts = opts || {};
    const nav = [
      { id: 'dashboard', href: 'index.html', label: 'Tổng quan', icon: 'home' },
      { id: 'record', href: 'record.html', label: 'Ghi thu chi', icon: 'plus' },
      { id: 'transactions', href: 'transactions.html', label: 'Sổ giao dịch', icon: 'list' },
      { id: 'goals', href: 'goals.html', label: 'Mục tiêu', icon: 'jar' },
    ];
    const cur = (id) => (id === active ? ' aria-current="page"' : '');
    const top = document.getElementById('topbar');
      const isDemo = String(user.id) === 'demo' && !FG.backend.isRemote();
    top.innerHTML = `<div class="topbar-in">
      <a class="brand" href="index.html" aria-label="FinGuard, trang tổng quan"><span class="brand-mark">${FG.icon('shield', 17)}</span>FinGuard</a>
      <nav class="nav" aria-label="Điều hướng chính">${nav.map((n) => `<a href="${n.href}"${cur(n.id)}>${n.label}</a>`).join('')}</nav>
      <div class="topbar-end">
        <a class="btn btn-ghost guard-btn" href="guard.html"${cur('guard')} aria-label="Kiểm tra trước khi mua" title="Kiểm tra trước khi mua">${FG.icon('shield', 18)}<span>Kiểm tra trước khi mua</span></a>
        <div class="me">
          <button class="avatar" type="button" id="meBtn" aria-haspopup="true" aria-expanded="false" aria-controls="meMenu" aria-label="Tài khoản ${FG.esc(user.name)}">${FG.esc(initials(user.name))}</button>
          <div class="me-menu" id="meMenu" hidden>
            <div class="me-who"><b>${FG.esc(user.guest ? 'Tài khoản khách' : user.name)}</b><span>${user.guest ? 'Dữ liệu chỉ lưu trên trình duyệt này' : FG.esc(user.email)}</span></div>
            <a href="onboarding.html">${FG.icon('sliders', 18)}Thiết lập tài chính</a>
            ${isDemo ? `<button type="button" id="resetDemoBtn">${FG.icon('refresh', 18)}Làm mới dữ liệu demo</button>` : ''}
            <button type="button" id="logoutBtn">${FG.icon('logout', 18)}Đăng xuất</button>
          </div>
        </div>
      </div></div>`;
    if (isDemo)
      top.querySelector('#resetDemoBtn').addEventListener('click', async () => {
        const yes = await FG.confirm({ title: 'Làm mới dữ liệu demo?', body: 'Mọi giao dịch, danh mục tự tạo, khoản trả góp, hũ và hàng chờ của tài khoản demo sẽ quay về như lúc đầu.', ok: 'Làm mới' });
        if (!yes) return;
        FG.seed.resetDemo();
        location.href = 'index.html';
      });
    const meBtn = top.querySelector('#meBtn');
    const menu = top.querySelector('#meMenu');
    const setMenu = (open) => {
      menu.hidden = !open;
      meBtn.setAttribute('aria-expanded', open);
      if (open) menu.querySelector('a,button').focus();
    };
    meBtn.addEventListener('click', () => setMenu(menu.hidden));
    document.addEventListener('click', (e) => {
      if (!menu.hidden && !e.target.closest('.me')) setMenu(false);
    });
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setMenu(false);
        meBtn.focus();
      }
    });
    top.querySelector('#logoutBtn').addEventListener('click', FG.auth.logout);

    // Chân trang: thương hiệu, liên kết các trang, ghi chú về dữ liệu (chèn ngay sau <main>, trước thanh tab)
    const main = document.querySelector('main');
    if (main && !document.getElementById('siteFoot')) {
      const link = (n) => `<a href="${n.href}"${cur(n.id)}>${n.label}</a>`;
      const foot = document.createElement('footer');
      foot.className = 'site-foot';
      foot.id = 'siteFoot';
      foot.innerHTML = `<div class="foot-in">
        <div class="foot-brand">
          <a class="brand" href="index.html" aria-label="FinGuard, trang tổng quan"><span class="brand-mark">${FG.icon('shield', 17)}</span>FinGuard</a>
          <p>Ghi thu chi, xem trước số dư 30 ngày tới và kiểm tra khoản trả góp trước khi chốt đơn.</p>
        </div>
        <nav class="foot-col" aria-label="Các trang">
          <p class="foot-h">Hằng ngày</p>
          ${nav.map(link).join('')}
        </nav>
        <nav class="foot-col" aria-label="Công cụ">
          <p class="foot-h">Công cụ</p>
          ${link({ id: 'guard', href: 'guard.html', label: 'Kiểm tra trước khi mua' })}
          ${link({ id: 'onboarding', href: 'onboarding.html', label: 'Thiết lập tài chính' })}
        </nav>
        <section class="foot-team" aria-labelledby="footTeamH">
          <p class="foot-h" id="footTeamH">Đội 3 · The Musketeers</p>
          <ul>
            <li>Nguyễn Quốc Phong <span>Đội trưởng, Developer</span></li>
            <li>Nguyễn Thanh Tú <span>Developer</span></li>
            <li>Trần Trung Hiếu <span>Developer</span></li>
            <li>Nguyễn Anh Kiệt <span>Operation</span></li>
          </ul>
        </section>
        <div class="foot-base">
          <span>© ${new Date().getFullYear()} FinGuard</span>
          ${user.guest ? '<span>Tài khoản khách: dữ liệu chỉ lưu trên trình duyệt này.</span>' : String(user.id) === 'demo' && !FG.backend.isRemote() ? '<span>Bản demo: dữ liệu chỉ lưu trên trình duyệt này.</span>' : ''}
          <span class="foot-keys">Nhấn <kbd>N</kbd> để ghi khoản mới</span>
        </div>
      </div>`;
      main.after(foot);
    }

    // Thanh tab di động: 4 mục + nút "Kiểm tra" ở giữa
    const tab = document.getElementById('tabbar');
    if (tab) {
      const t = (n) => `<a href="${n.href}"${cur(n.id)}>${FG.icon(n.icon, 22)}<span>${n.label}</span></a>`;
      tab.innerHTML = `${t(nav[0])}${t(nav[1])}
        <a class="tab-add" href="guard.html"${cur('guard')}>${FG.icon('shield', 24)}<span>Kiểm tra</span></a>
        ${t(nav[2])}${t(nav[3])}`;
    }

    // Phím tắt N: ghi khoản mới (trang có ngăn nhập nhanh tự xử lý phím này)
    if (!opts.quickAdd && active !== 'record' && active !== 'onboarding')
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'n' && e.key !== 'N') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const el = document.activeElement;
        if (el && (el.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(el.tagName))) return;
        if (document.querySelector('dialog[open]')) return;
        e.preventDefault();
        location.href = 'record.html';
      });
  };

  // ---------- Toast ----------
  let toastTimer;
  FG.toast = (msg, action) => {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.innerHTML = FG.icon('check', 18) + `<span>${FG.esc(msg)}</span>` + (action ? `<button type="button">${FG.esc(action.label)}</button>` : '');
    if (action) {
      el.querySelector('button').onclick = () => {
        el.classList.remove('show');
        action.fn();
      };
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), action ? 6000 : 3200);
  };

  // ---------- Hộp xác nhận ----------
  FG.confirm = ({ title, body, ok, danger }) =>
    new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'modal';
      d.innerHTML = `<form method="dialog">
        <h2>${FG.esc(title)}</h2>
        <p>${body}</p>
        <div class="modal-actions">
          <button value="cancel" class="btn btn-ghost">Hủy</button>
          <button value="ok" class="btn ${danger ? 'btn-danger solid' : 'btn-primary'}">${FG.esc(ok || 'Đồng ý')}</button>
        </div>
      </form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => {
        resolve(d.returnValue === 'ok');
        d.remove();
      });
      d.showModal();
      d.querySelector('[value=cancel]').focus();
    });

  // Xóa một giao dịch có hỏi lại + cho hoàn tác
  FG.deleteTx = async (id, onDone) => {
    const t = await FG.tx.get(id);
    if (!t) return;
    const yes = await FG.confirm({
      title: 'Xóa giao dịch này?',
      body: `${FG.esc(t.note || FG.cat(t.category).name)}, <b>${FG.fmt.signed(t.amount, t.type)}</b>, ngày ${FG.date.short(t.date)}. Số dư sẽ được tính lại.`,
      ok: 'Xóa giao dịch',
      danger: true,
    });
    if (!yes) return;
    // remove trả về bản cần khôi phục (khoản trả góp mang theo khoản nợ để trừ lại kỳ)
    const removed = (await FG.tx.remove(id)) || t;
    onDone && onDone();
    FG.toast('Đã xóa giao dịch', {
      label: 'Hoàn tác',
      fn: async () => {
        await FG.tx.restore(removed);
        onDone && onDone();
        FG.toast('Đã khôi phục giao dịch');
      },
    });
  };

  // ---------- Cài lên màn hình chính, mở được khi mất mạng (sw.js) ----------
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})(window.FG);
