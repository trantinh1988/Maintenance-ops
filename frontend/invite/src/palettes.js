// Danh mục mẫu thiệp + bảng màu. Một nguồn cho trang thiệp công khai và trang quản trị (chọn mẫu, ô màu).
// Khóa mẫu / bảng màu khớp backend services/invite_events.LAYOUT_PALETTES + LAYOUT_CATEGORY.
// blocks = khối nội dung mẫu đó dùng (trang quản trị ẩn ô nhập không dùng tới).
// Biến màu: bg fg muted line panel accent accent2 (+ card ink card-muted cho mẫu có «tấm giấy» sáng).

export const CATEGORIES = [
  { key: 'year_end', name: 'Tất niên' },
  { key: 'team', name: 'Team building' },
  { key: 'birthday', name: 'Sinh nhật công ty' },
  { key: 'other', name: 'Gala & tiệc khác' },
]

// Nhãn lọc ở trang quản trị (thêm tự động «Nền sáng» khi mẫu có bảng màu sáng)
export const TAGS = ['Trang trọng', 'Sang trọng', 'Hiện đại', 'Cổ điển', 'Vui tươi', 'Tết', 'Biển', 'Núi', 'Công nghệ', 'Kỷ niệm', 'Nền sáng']

const YEAR_END_BLOCKS = ['marquee', 'tagline', 'stats', 'program']
const TEAM_BLOCKS = ['itinerary', 'checklist', 'team', 'program', 'tagline']
const BIRTHDAY_BLOCKS = ['tagline', 'milestones', 'years', 'program']

const P = (n, v, extra = {}) => ({ n, v, ...extra })
const L = (light) => ({ light })

export const LAYOUTS = {
  // ======================= TẤT NIÊN =======================
  led: {
    name: 'Màn hình LED', category: 'year_end', use: 'Chữ LED ma trận điểm, dòng chữ chạy', blocks: YEAR_END_BLOCKS, tags: ['Hiện đại', 'Công nghệ'],
    palettes: {
      amber: P('Hổ phách', { bg: '#050505', fg: '#efe8da', muted: '#91877a', line: '#2a241d', panel: '#0d0c0a', accent: '#ffb23e', accent2: '#ff5a36' }, { dim: '#22190c', glow: 'rgba(255,170,50,.22)', dim2: '#230c07', glow2: 'rgba(255,90,54,.22)' }),
      tet: P('Đỏ Tết', { bg: '#0a0303', fg: '#f6e7d8', muted: '#a08a7e', line: '#3a1712', panel: '#140706', accent: '#ff4b3a', accent2: '#ffc24a' }, { dim: '#2a0b08', glow: 'rgba(255,75,58,.24)', dim2: '#2a1d06', glow2: 'rgba(255,194,74,.22)' }),
      ice: P('Xanh băng', { bg: '#03060c', fg: '#e3ecf7', muted: '#7f8ea3', line: '#172233', panel: '#08101c', accent: '#5cc8ff', accent2: '#ffffff' }, { dim: '#0b1a28', glow: 'rgba(92,200,255,.22)', dim2: '#1a1f26', glow2: 'rgba(255,255,255,.18)' }),
      warm: P('Trắng ấm', { bg: '#070706', fg: '#f3efe6', muted: '#8f8a80', line: '#26241f', panel: '#0f0e0c', accent: '#fff1d6', accent2: '#ffb23e' }, { dim: '#1d1b17', glow: 'rgba(255,241,214,.18)', dim2: '#22190c', glow2: 'rgba(255,170,50,.22)' }),
    },
  },
  boarding: {
    name: 'Chuyến bay năm mới', category: 'year_end', use: 'Thẻ lên máy bay: năm cũ → năm mới', blocks: YEAR_END_BLOCKS, tags: ['Hiện đại', 'Trang trọng'],
    palettes: {
      midnight: P('Xanh đêm · vàng', { bg: '#070d24', fg: '#eef1fb', muted: '#9aa5c9', line: '#26325e', panel: '#101a44', accent: '#e8c66a', accent2: '#8fb4ff' }),
      plum: P('Mận · san hô', { bg: '#160a1c', fg: '#f7ecf5', muted: '#b59bb3', line: '#3b2440', panel: '#24122b', accent: '#ff8a6b', accent2: '#ffd6a5' }),
      silver: P('Than chì · bạc', { bg: '#0d0f12', fg: '#eceff3', muted: '#98a0ab', line: '#2a2f36', panel: '#171b20', accent: '#c9d3df', accent2: '#ffcf5c' }),
    },
  },
  fireworks: {
    name: 'Pháo hoa giao thừa', category: 'year_end', use: 'Pháo hoa nổ sau số năm mới', blocks: YEAR_END_BLOCKS, tags: ['Vui tươi'],
    palettes: {
      night: P('Đêm · vàng', { bg: '#05060f', fg: '#f3f0ff', muted: '#9a98b8', line: '#22223a', panel: '#0d0e1f', accent: '#ffd36b', accent2: '#ff5d8f' }),
      royal: P('Tím hoàng gia', { bg: '#0a0820', fg: '#f1ecff', muted: '#a69cc9', line: '#2a2550', panel: '#141033', accent: '#c9a2ff', accent2: '#ffd36b' }),
      crimson: P('Đỏ thắm', { bg: '#140405', fg: '#fdeceb', muted: '#c19893', line: '#3d1515', panel: '#200809', accent: '#ff6b4a', accent2: '#ffd36b' }),
    },
  },
  flipclock: {
    name: 'Bảng giờ lật', category: 'year_end', use: 'Bảng sân bay chữ lật, đếm ngược lật số', blocks: YEAR_END_BLOCKS, tags: ['Hiện đại'],
    palettes: {
      classic: P('Đen · vàng', { bg: '#0b0b0c', fg: '#f2efe6', muted: '#8f8c84', line: '#26262a', panel: '#151517', accent: '#ffd23f', accent2: '#ffffff' }),
      green: P('Xanh rêu', { bg: '#06110c', fg: '#e8f3ec', muted: '#86a493', line: '#183526', panel: '#0c1d15', accent: '#f4f1de', accent2: '#7ee0a6' }),
      orange: P('Than · cam', { bg: '#111214', fg: '#f2f0ec', muted: '#999590', line: '#2b2c30', panel: '#1a1b1e', accent: '#ff8a2a', accent2: '#ffd9b3' }),
    },
  },
  redcarpet: {
    name: 'Đêm vinh quang', category: 'year_end', use: 'Vé thảm đỏ, đèn rọi sân khấu', blocks: YEAR_END_BLOCKS, tags: ['Trang trọng', 'Sang trọng'],
    palettes: {
      ruby: P('Đỏ ruby · vàng', { bg: '#12030a', fg: '#fbecef', muted: '#c4949f', line: '#3e1121', panel: '#1f0611', accent: '#f2c46d', accent2: '#d7263d' }),
      champagne: P('Sâm panh', { bg: '#120f0a', fg: '#f7efe1', muted: '#b8a98f', line: '#383022', panel: '#1c1710', accent: '#e9cf9b', accent2: '#b8864b' }),
      emerald: P('Ngọc lục bảo', { bg: '#03110c', fg: '#e8f6ef', muted: '#8fb3a2', line: '#13392a', panel: '#071d14', accent: '#f0cf7a', accent2: '#1fb37a' }),
    },
  },

  goldfoil: {
    name: 'Thiệp mạ vàng', category: 'year_end', use: 'Khung Art Deco, chữ ánh kim lấp lánh', blocks: YEAR_END_BLOCKS, tags: ['Trang trọng', 'Sang trọng'],
    palettes: {
      noir: P('Đen · vàng', { bg: '#0a0a0a', fg: '#f3ead6', muted: '#a89c80', line: '#3a3220', panel: '#121110', accent: '#d9b45a', accent2: '#f6e3a6' }),
      navy: P('Xanh đêm · vàng', { bg: '#0a1024', fg: '#efeadc', muted: '#a3a6b8', line: '#26304f', panel: '#111933', accent: '#d9b45a', accent2: '#f6e3a6' }),
      emerald: P('Lục bảo · vàng', { bg: '#06140f', fg: '#eef0e2', muted: '#9db0a4', line: '#1e3a2e', panel: '#0b1f17', accent: '#d9b45a', accent2: '#f6e3a6' }),
    },
  },
  champagne: {
    name: 'Ly sâm panh', category: 'year_end', use: 'Hai ly chạm nhau, bọt sâm panh bay lên', blocks: YEAR_END_BLOCKS, tags: ['Sang trọng'],
    palettes: {
      blush: P('Hồng phấn', { bg: '#1a1014', fg: '#fbeef0', muted: '#bfa1aa', line: '#3e2a33', panel: '#241820', accent: '#f3d18b', accent2: '#f7b6c2' }),
      midnight: P('Xanh đêm', { bg: '#0b0f1e', fg: '#eef1fb', muted: '#9aa3c0', line: '#263050', panel: '#121833', accent: '#f3d18b', accent2: '#9fc3ff' }),
      ivory: P('Ngà (sáng)', { bg: '#f7f2e8', fg: '#2b2318', muted: '#7c6f5b', line: '#e1d5bf', panel: '#fffaf1', accent: '#b08a3e', accent2: '#d8a7b1' }, L(true)),
    },
  },
  clock: {
    name: 'Khoảnh khắc giao thừa', category: 'year_end', use: 'Đồng hồ số La Mã chỉ tới 12 giờ', blocks: YEAR_END_BLOCKS, tags: ['Trang trọng', 'Cổ điển'],
    palettes: {
      classic: P('Đen · vàng', { bg: '#0c0b09', fg: '#f4ead3', muted: '#a69a80', line: '#352f22', panel: '#15130f', accent: '#d8b46a', accent2: '#f4ead3' }),
      sapphire: P('Xanh ngọc bích', { bg: '#07102a', fg: '#eaf0ff', muted: '#97a3c4', line: '#22305a', panel: '#0e1838', accent: '#e8c66a', accent2: '#cfe0ff' }),
      wine: P('Rượu vang', { bg: '#1c070d', fg: '#f8e9ea', muted: '#c49aa0', line: '#45161f', panel: '#280b12', accent: '#e6c07a', accent2: '#f8e9ea' }),
    },
  },
  lantern: {
    name: 'Đèn lồng xuân', category: 'year_end', use: 'Đèn lồng đỏ đung đưa, cành mai vàng', blocks: YEAR_END_BLOCKS, tags: ['Tết', 'Trang trọng'],
    palettes: {
      tet: P('Đỏ Tết', { bg: '#3a0a0a', fg: '#fff1e0', muted: '#e3b3a0', line: '#5c1a16', panel: '#4a0f0d', accent: '#ffd36b', accent2: '#ff3b2f', blossom: '#ffcf3f' }),
      night: P('Đêm xuân', { bg: '#120607', fg: '#fdeee4', muted: '#c4998c', line: '#3a1410', panel: '#1e0a0b', accent: '#ffd36b', accent2: '#e8352b', blossom: '#ffcf3f' }),
      ivory: P('Giấy dó (sáng)', { bg: '#fbf3e6', fg: '#3a1d12', muted: '#8a6a58', line: '#ecd8bd', panel: '#fffaf2', accent: '#c8261d', accent2: '#d42a1f', blossom: '#e0a92c' }, L(true)),
    },
  },
  skyline: {
    name: 'Thành phố lên đèn', category: 'year_end', use: 'Tòa nhà sáng dần từng ô cửa dưới trăng', blocks: YEAR_END_BLOCKS, tags: ['Hiện đại'],
    palettes: {
      night: P('Đêm vàng', { bg: '#070b18', fg: '#eef2fb', muted: '#97a1bd', line: '#1f2a46', panel: '#0e1528', accent: '#ffd36b', accent2: '#7fb2ff', city: '#121b33' }),
      dusk: P('Hoàng hôn tím', { bg: '#1a0f24', fg: '#f7edf7', muted: '#b89fbd', line: '#3a2647', panel: '#241632', accent: '#ffb86b', accent2: '#ff7aa8', city: '#2a1a3a' }),
      teal: P('Xanh biển đêm', { bg: '#041419', fg: '#e8f7f6', muted: '#8fb0ae', line: '#143a40', panel: '#08222a', accent: '#f4d58d', accent2: '#5fe0d0', city: '#0b2a31' }),
    },
  },
  // ======================= TEAM BUILDING =======================
  pass: {
    name: 'Access Pass', category: 'team', use: 'Thẻ ra vào, quẹt thẻ «Access granted»', blocks: TEAM_BLOCKS, tags: ['Công nghệ'],
    palettes: {
      teal: P('Xanh ngọc', { bg: '#0b2729', fg: '#eef4f1', muted: '#9cb6b1', line: '#22484a', panel: '#0f3336', accent: '#ff7a45', card: '#f5f3ee', ink: '#132322', 'card-muted': '#5d6e6c' }),
      navy: P('Navy', { bg: '#0b1630', fg: '#edf1fa', muted: '#9aa6c4', line: '#22325a', panel: '#101e3e', accent: '#ffcc33', card: '#f4f5f8', ink: '#101a33', 'card-muted': '#5a6482' }),
      carbon: P('Đen cam', { bg: '#0c0c0d', fg: '#f2efea', muted: '#9a958d', line: '#2a2a2c', panel: '#151517', accent: '#ff6a13', card: '#ffffff', ink: '#121212', 'card-muted': '#666666' }),
    },
  },
  treasure: {
    name: 'Bản đồ kho báu', category: 'team', use: 'Bản đồ giấy, đường đi qua từng chặng', blocks: TEAM_BLOCKS, tags: ['Biển', 'Vui tươi'],
    palettes: {
      parchment: P('Giấy da', { bg: '#1d140b', fg: '#f4e9d4', muted: '#b9a585', line: '#3d2d1b', panel: '#271b0f', accent: '#e0a13b', accent2: '#c0392b', card: '#f1e3c3', ink: '#3b2a17', 'card-muted': '#7a6446' }),
      sea: P('Biển xanh', { bg: '#0a1c24', fg: '#e8f3f5', muted: '#8fb0b9', line: '#1c3c48', panel: '#0f2832', accent: '#f2b84b', accent2: '#e2574c', card: '#dfeef0', ink: '#12384a', 'card-muted': '#4f7280' }),
      night: P('Bản đồ đêm', { bg: '#0b1117', fg: '#efe6cc', muted: '#9c977f', line: '#233140', panel: '#111b24', accent: '#e8d9a8', accent2: '#ff7a5c', card: '#12202a', ink: '#e8d9a8', 'card-muted': '#9fae9f' }),
    },
  },
  passport: {
    name: 'Hộ chiếu đồng đội', category: 'team', use: 'Hộ chiếu mở ra, đóng dấu từng chặng', blocks: TEAM_BLOCKS, tags: ['Trang trọng'],
    palettes: {
      green: P('Xanh rừng', { bg: '#0a1f17', fg: '#ecf3ee', muted: '#94ad9f', line: '#1d3c2f', panel: '#0f2a1f', accent: '#d8b45a', accent2: '#c0392b', card: '#f4f1e6', ink: '#1e2a24', 'card-muted': '#6b776f', cover: '#0f3a2c' }),
      navy: P('Xanh hải quân', { bg: '#0a1222', fg: '#ecf0f8', muted: '#95a1bb', line: '#1f2c48', panel: '#101b33', accent: '#d8b45a', accent2: '#c0392b', card: '#f3f2ec', ink: '#1a2133', 'card-muted': '#687089', cover: '#13264f' }),
      maroon: P('Đỏ mận', { bg: '#1a0a0e', fg: '#f6ecee', muted: '#b9979e', line: '#3e1c23', panel: '#261015', accent: '#e0c072', accent2: '#2a6fb0', card: '#f5f0e8', ink: '#2a1a1d', 'card-muted': '#7c6a6c', cover: '#5b1522' }),
    },
  },
  game: {
    name: 'Màn chơi', category: 'team', use: 'Giao diện game: cấp độ, thanh năng lượng, nhiệm vụ', blocks: TEAM_BLOCKS, tags: ['Vui tươi'],
    palettes: {
      arcade: P('Arcade', { bg: '#120a2a', fg: '#f3efff', muted: '#a49ad0', line: '#33276a', panel: '#1b1240', accent: '#ffd23f', accent2: '#3ef0ff' }),
      retro: P('Máy cầm tay', { bg: '#0f380f', fg: '#e3f2b0', muted: '#9bbc0f', line: '#306230', panel: '#1b4a1b', accent: '#c4e05a', accent2: '#e3f2b0' }),
      neon: P('Neon', { bg: '#0a0a0b', fg: '#f4f4f6', muted: '#9a9aa6', line: '#2a2a33', panel: '#131318', accent: '#ff3cac', accent2: '#2bd2ff' }),
    },
  },
  postcard: {
    name: 'Bưu thiếp biển', category: 'team', use: 'Bưu thiếp có tem, dấu bưu điện, sóng biển', blocks: TEAM_BLOCKS, tags: ['Biển', 'Vui tươi'],
    palettes: {
      beach: P('Biển xanh', { bg: '#0c2a36', fg: '#eef7fa', muted: '#9dbfcb', line: '#1f4a5a', panel: '#123746', accent: '#ffb347', accent2: '#1f7fa6', card: '#fbf6ea', ink: '#1d3a46', 'card-muted': '#6b8590', sky: '#bfe6f2', sea: '#1f7fa6', sand: '#f3d9a4' }),
      sunset: P('Hoàng hôn', { bg: '#24101f', fg: '#fbedf2', muted: '#c79eb2', line: '#4a2240', panel: '#31162b', accent: '#ff9a62', accent2: '#6b2d5c', card: '#fff6ef', ink: '#3a1d33', 'card-muted': '#8a6a7c', sky: '#ffcf9e', sea: '#6b2d5c', sand: '#ffb38a' }),
      tropical: P('Nhiệt đới', { bg: '#0b2418', fg: '#ecf8f0', muted: '#97bfa7', line: '#1d4632', panel: '#123223', accent: '#ffcd3c', accent2: '#1b7a4a', card: '#f8faf2', ink: '#1b3a28', 'card-muted': '#6a8574', sky: '#d9f2df', sea: '#1b7a4a', sand: '#f2e2a9' }),
    },
  },
  radar: {
    name: 'Radar nhiệm vụ', category: 'team', use: 'Màn radar quét, các điểm đến nhấp nháy', blocks: TEAM_BLOCKS, tags: ['Công nghệ'],
    palettes: {
      green: P('Xanh radar', { bg: '#020b06', fg: '#dcffe9', muted: '#7fae92', line: '#12321f', panel: '#06150d', accent: '#3cff8f', accent2: '#eaff6b' }, { rgb: '60,255,143' }),
      amber: P('Hổ phách', { bg: '#0b0700', fg: '#fff1d6', muted: '#b39b72', line: '#33260b', panel: '#140e03', accent: '#ffb000', accent2: '#ff5a36' }, { rgb: '255,176,0' }),
      blue: P('Xanh băng', { bg: '#020814', fg: '#e2f2ff', muted: '#7f9ab3', line: '#12263f', panel: '#06122a', accent: '#4cc9ff', accent2: '#ff6b9d' }, { rgb: '76,201,255' }),
    },
  },

  mountain: {
    name: 'Chinh phục đỉnh núi', category: 'team', use: 'Dãy núi nhiều lớp, cờ trên đỉnh, chặng leo', blocks: TEAM_BLOCKS, tags: ['Núi', 'Trang trọng'],
    palettes: {
      dawn: P('Bình minh', { bg: '#101828', fg: '#eef2fa', muted: '#9aa6bd', line: '#263450', panel: '#16223a', accent: '#ffb35c', accent2: '#e86a4f', m1: '#3b4a6b', m2: '#2a3754', m3: '#1b2540', sky: '#ffcf8a' }),
      forest: P('Rừng thông', { bg: '#0c1a14', fg: '#eef5ef', muted: '#97b3a1', line: '#21402f', panel: '#12261c', accent: '#f2c14e', accent2: '#e86a4f', m1: '#2f5a45', m2: '#22443a', m3: '#163028', sky: '#cde8c9' }),
      snow: P('Núi tuyết (sáng)', { bg: '#eef3f8', fg: '#1d2a3a', muted: '#607089', line: '#d3dce8', panel: '#ffffff', accent: '#e2574c', accent2: '#2a6fb0', m1: '#9fb3cc', m2: '#7a90ad', m3: '#566c8a', sky: '#ffe3b3' }, L(true)),
    },
  },
  camping: {
    name: 'Lửa trại', category: 'team', use: 'Lều, rừng thông, lửa trại dưới trời sao', blocks: TEAM_BLOCKS, tags: ['Núi', 'Vui tươi'],
    palettes: {
      forest: P('Rừng đêm', { bg: '#070d0b', fg: '#f3efe4', muted: '#a3a693', line: '#1c2a22', panel: '#0d1712', accent: '#ffb347', accent2: '#ff6a2b', tree: '#12241c' }),
      blue: P('Trời sao', { bg: '#060a16', fg: '#eef1fa', muted: '#99a2bd', line: '#1a2340', panel: '#0c1327', accent: '#ffc05c', accent2: '#ff7a3d', tree: '#121b33' }),
      dusk: P('Hoàng hôn', { bg: '#120a18', fg: '#f6ecf4', muted: '#b39cb4', line: '#2e1e3a', panel: '#1a1024', accent: '#ffb85c', accent2: '#ff6a5c', tree: '#261a33' }),
    },
  },
  tropical: {
    name: 'Nhiệt đới', category: 'team', use: 'Lá cọ, hoa dâm bụt, nắng hè rực rỡ', blocks: TEAM_BLOCKS, tags: ['Biển', 'Vui tươi'],
    palettes: {
      lime: P('Xanh lá', { bg: '#06261b', fg: '#f1fbf4', muted: '#9cc8b0', line: '#17503a', panel: '#0b3324', accent: '#ffd23f', accent2: '#ff5d8f', leaf: '#1f8a5b', leaf2: '#2fb878' }),
      sunset: P('Hoàng hôn', { bg: '#2a0f1f', fg: '#fdeef3', muted: '#cfa0b4', line: '#4d2238', panel: '#36142a', accent: '#ffb347', accent2: '#ff5d8f', leaf: '#1f6e4b', leaf2: '#3a9a64' }),
      cream: P('Kem (sáng)', { bg: '#fff8ec', fg: '#1e3b2c', muted: '#6f8a7a', line: '#efdcc0', panel: '#ffffff', accent: '#ff6b3d', accent2: '#e8457c', leaf: '#1f8a5b', leaf2: '#48b47a' }, L(true)),
    },
  },
  sail: {
    name: 'Ra khơi', category: 'team', use: 'Thuyền buồm, hải đăng, dây cờ hiệu', blocks: TEAM_BLOCKS, tags: ['Biển', 'Trang trọng'],
    palettes: {
      navy: P('Hải quân', { bg: '#0a1a2f', fg: '#eef4fb', muted: '#94a9c2', line: '#1f3554', panel: '#0f2440', accent: '#f2c14e', accent2: '#e2574c', sea: '#1c4f7a', sail: '#f7f3ea' }),
      teal: P('Biển ngọc', { bg: '#062226', fg: '#eaf8f7', muted: '#8fbab8', line: '#14454a', panel: '#0a2f34', accent: '#ffcf5c', accent2: '#ff6b5c', sea: '#0f6670', sail: '#fbf7ef' }),
      white: P('Trắng biển (sáng)', { bg: '#f4f8fb', fg: '#12304a', muted: '#5d7590', line: '#d6e1ea', panel: '#ffffff', accent: '#d9473c', accent2: '#1f6fb0', sea: '#2b78b5', sail: '#ffffff' }, L(true)),
    },
  },
  // ======================= SINH NHẬT CÔNG TY =======================
  iot: {
    name: 'Mạng IoT', category: 'birthday', use: 'Các điểm kết nối bay thành số năm', blocks: BIRTHDAY_BLOCKS, tags: ['Công nghệ'],
    palettes: {
      cyan: P('Cyan · vàng', { bg: '#070b1a', fg: '#e7ebff', muted: '#8d97c4', line: '#1d2649', panel: '#0c1330', accent: '#6ee7ff', accent2: '#f2c66d', 'net-bg': '#050817' }, { rgb: '110,231,255' }),
      violet: P('Tím · hồng', { bg: '#0d0818', fg: '#f1eaff', muted: '#a094c2', line: '#2a1f47', panel: '#150d28', accent: '#c49bff', accent2: '#ff8fc7', 'net-bg': '#090513' }, { rgb: '196,155,255' }),
      green: P('Xanh kỹ thuật', { bg: '#04110c', fg: '#e4f5ec', muted: '#85a998', line: '#153626', panel: '#082017', accent: '#3ef0a0', accent2: '#e8f06a', 'net-bg': '#020b07' }, { rgb: '62,240,160' }),
    },
  },
  cake: {
    name: 'Thổi nến', category: 'birthday', use: 'Bánh kem có nến, chạm để thổi nến', blocks: BIRTHDAY_BLOCKS, tags: ['Vui tươi'],
    palettes: {
      pastel: P('Hồng pastel (sáng)', { bg: '#fff4f0', fg: '#3a2530', muted: '#8f6f7c', line: '#f0d4d8', panel: '#ffffff', accent: '#e7537a', accent2: '#f6b73c', cream: '#fff7ea', frost: '#ffc2d1', sponge: '#f4c78f' }, { light: true }),
      chocolate: P('Sô-cô-la', { bg: '#1a0f0a', fg: '#fbeee4', muted: '#bf9f8c', line: '#3e281c', panel: '#26170f', accent: '#ffb37a', accent2: '#ff6f91', cream: '#fff3e3', frost: '#7a4a2e', sponge: '#4e2c1a' }),
      mint: P('Bạc hà (sáng)', { bg: '#eefaf5', fg: '#173a2e', muted: '#5f8a7a', line: '#cbe9dc', panel: '#ffffff', accent: '#14a37f', accent2: '#ff7b54', cream: '#fffdf6', frost: '#a8e6cf', sponge: '#f6d8a8' }, { light: true }),
    },
  },
  circuit: {
    name: 'Bảng mạch', category: 'birthday', use: 'Đường mạch sáng dần qua từng mốc năm', blocks: BIRTHDAY_BLOCKS, tags: ['Công nghệ'],
    palettes: {
      pcb: P('Mạch xanh', { bg: '#04160c', fg: '#e5f5ea', muted: '#86ad95', line: '#123a22', panel: '#072314', accent: '#f0b44c', accent2: '#c7ccd1', board: '#0a3a1e' }),
      blue: P('Mạch xanh dương', { bg: '#040c1c', fg: '#e5eefc', muted: '#869cbf', line: '#12284a', panel: '#071630', accent: '#f0b44c', accent2: '#9ad1ff', board: '#0b2a57' }),
      black: P('Mạch đen · vàng', { bg: '#070707', fg: '#f2efe8', muted: '#9a958b', line: '#262420', panel: '#121110', accent: '#e8c66a', accent2: '#d0d0d0', board: '#141414' }),
    },
  },
  polaroid: {
    name: 'Ảnh kỷ niệm', category: 'birthday', use: 'Ảnh polaroid ghim theo từng năm', blocks: BIRTHDAY_BLOCKS, tags: ['Kỷ niệm'],
    palettes: {
      cork: P('Bảng gỗ', { bg: '#2a1d14', fg: '#f6ede3', muted: '#c2ab95', line: '#4a3424', panel: '#35261a', accent: '#ffcf5c', accent2: '#e2574c', card: '#fbfaf6', ink: '#2d2a26', 'card-muted': '#7d776f' }),
      linen: P('Vải lanh (sáng)', { bg: '#f3efe7', fg: '#2c2621', muted: '#7d7268', line: '#ddd3c5', panel: '#fbf8f2', accent: '#c2562e', accent2: '#2f6f8f', card: '#ffffff', ink: '#2d2a26', 'card-muted': '#7d776f' }, { light: true }),
      night: P('Đêm', { bg: '#0f1118', fg: '#eef0f6', muted: '#9aa0b3', line: '#262a38', panel: '#171a24', accent: '#ff8fb1', accent2: '#8fd3ff', card: '#f7f7f4', ink: '#22242a', 'card-muted': '#757985' }),
    },
  },
  newspaper: {
    name: 'Số báo đặc biệt', category: 'birthday', use: 'Trang nhất báo «số đặc biệt N năm»', blocks: BIRTHDAY_BLOCKS, tags: ['Kỷ niệm', 'Cổ điển'],
    palettes: {
      classic: P('Giấy báo (sáng)', { bg: '#e9e4d8', fg: '#1b1a17', muted: '#5f5a50', line: '#bdb5a3', panel: '#f4f0e6', accent: '#a3201b', accent2: '#1b1a17', card: '#f4f0e6', ink: '#1b1a17', 'card-muted': '#5f5a50' }, { light: true }),
      sepia: P('Ngả vàng (sáng)', { bg: '#e2d3b5', fg: '#2e2213', muted: '#6c5a40', line: '#b9a27c', panel: '#efe3c8', accent: '#7a3b12', accent2: '#2e2213', card: '#efe3c8', ink: '#2e2213', 'card-muted': '#6c5a40' }, { light: true }),
      night: P('Báo đêm', { bg: '#0f0f10', fg: '#ecebe6', muted: '#9a988f', line: '#2e2d2a', panel: '#18181a', accent: '#ffcf5c', accent2: '#ecebe6', card: '#18181a', ink: '#ecebe6', 'card-muted': '#9a988f' }),
    },
  },
  medal: {
    name: 'Kỷ niệm chương', category: 'birthday', use: 'Huân chương, dải băng, số năm nổi', blocks: BIRTHDAY_BLOCKS, tags: ['Trang trọng'],
    palettes: {
      gold: P('Vàng', { bg: '#0b1022', fg: '#f1eee4', muted: '#a3a7bb', line: '#232b4a', panel: '#121937', accent: '#e8c66a', accent2: '#c0392b', metal1: '#fff1b8', metal2: '#d4a83c', metal3: '#8a6216' }),
      silver: P('Bạc', { bg: '#0d1014', fg: '#eef0f3', muted: '#a1a7b0', line: '#272c34', panel: '#161a20', accent: '#d9dee5', accent2: '#2a6fb0', metal1: '#ffffff', metal2: '#b9c0c9', metal3: '#5d6670' }),
      bronze: P('Đồng', { bg: '#140c08', fg: '#f6ece4', muted: '#bba293', line: '#3a271c', panel: '#20140d', accent: '#e0a06a', accent2: '#2a6f5f', metal1: '#ffd9b0', metal2: '#c07a43', metal3: '#6b3d1c' }),
    },
  },

  balloons: {
    name: 'Bóng bay số', category: 'birthday', use: 'Bóng bay số ánh kim lơ lửng', blocks: BIRTHDAY_BLOCKS, tags: ['Sang trọng', 'Vui tươi'],
    palettes: {
      rosegold: P('Vàng hồng', { bg: '#1a1012', fg: '#fbeef0', muted: '#c4a2a8', line: '#3d2a2e', panel: '#24171a', accent: '#f2b8a2', accent2: '#e7c27d', metal1: '#ffe0d4', metal2: '#e8a38f', metal3: '#b86f5e' }),
      gold: P('Vàng', { bg: '#0c0c10', fg: '#f3efe4', muted: '#a5a2a0', line: '#2a2a30', panel: '#15151a', accent: '#e8c66a', accent2: '#f2f2f2', metal1: '#fff1b8', metal2: '#d4a83c', metal3: '#8a6216' }),
      silver: P('Bạc (sáng)', { bg: '#f5f6f8', fg: '#22262e', muted: '#6b7280', line: '#dde1e7', panel: '#ffffff', accent: '#8a94a6', accent2: '#c9a24d', metal1: '#ffffff', metal2: '#c5ccd6', metal3: '#7b8594' }, L(true)),
    },
  },
  ribbon: {
    name: 'Hộp quà', category: 'birthday', use: 'Hộp quà thắt nơ, mở nắp hiện số năm', blocks: BIRTHDAY_BLOCKS, tags: ['Sang trọng'],
    palettes: {
      ruby: P('Đỏ ruby', { bg: '#160709', fg: '#fbecee', muted: '#c59aa2', line: '#3e161d', panel: '#220b0f', accent: '#e8c66a', accent2: '#f6e3a6', box: '#8c1426', bow: '#e8c66a' }),
      navy: P('Xanh đêm', { bg: '#0a1022', fg: '#eef1fa', muted: '#9aa3c0', line: '#232e52', panel: '#111934', accent: '#e8c66a', accent2: '#f6e3a6', box: '#1d3570', bow: '#e8c66a' }),
      ivory: P('Ngà (sáng)', { bg: '#f8f3ea', fg: '#2b2116', muted: '#7d6d58', line: '#e6d9c2', panel: '#fffaf2', accent: '#b08a3e', accent2: '#c9a24d', box: '#efe3cf', bow: '#b08a3e' }, L(true)),
    },
  },
  starry: {
    name: 'Bầu trời sao', category: 'birthday', use: 'Chòm sao kết thành số năm', blocks: BIRTHDAY_BLOCKS, tags: ['Trang trọng'],
    palettes: {
      deep: P('Đêm sâu', { bg: '#040616', fg: '#eef0fb', muted: '#949bc0', line: '#1b2143', panel: '#0a0e26', accent: '#ffe9a8', accent2: '#9fc3ff' }, { rgb: '255,233,168' }),
      violet: P('Tím', { bg: '#0c0618', fg: '#f3ecfb', muted: '#a598c0', line: '#2a1d45', panel: '#140c26', accent: '#f6d7ff', accent2: '#ffd36b' }, { rgb: '246,215,255' }),
      teal: P('Xanh ngọc', { bg: '#02121a', fg: '#e6f7f6', muted: '#8db3b4', line: '#103540', panel: '#061d26', accent: '#c8fff4', accent2: '#ffd36b' }, { rgb: '200,255,244' }),
    },
  },
  laurel: {
    name: 'Vòng nguyệt quế', category: 'birthday', use: 'Vòng lá nguyệt quế quanh số năm', blocks: BIRTHDAY_BLOCKS, tags: ['Trang trọng', 'Cổ điển'],
    palettes: {
      gold: P('Xanh đêm · vàng', { bg: '#0b0f1c', fg: '#f3ead6', muted: '#a3a6b8', line: '#252c45', panel: '#121830', accent: '#e8c66a', accent2: '#f3ead6' }),
      green: P('Lục · vàng', { bg: '#08140f', fg: '#eef0e2', muted: '#9db0a4', line: '#1e3a2e', panel: '#0d1f17', accent: '#d9b45a', accent2: '#eef0e2' }),
      ivory: P('Ngà (sáng)', { bg: '#f6f1e6', fg: '#2b2418', muted: '#7a6d58', line: '#e0d3bb', panel: '#fffaf0', accent: '#93702f', accent2: '#2b2418' }, L(true)),
    },
  },
  // ======================= KHÁC =======================
  classic: {
    name: 'Gala cổ điển', category: 'other', use: 'Khung viền vàng, chữ serif trang trọng', blocks: ['program'], tags: ['Trang trọng', 'Cổ điển'],
    palettes: {
      noir: P('Đen · vàng', { bg: '#0d0c0a', fg: '#f1e9d8', muted: '#a59a86', line: '#3a3326', panel: '#15130f', accent: '#d4ad62' }),
      wine: P('Đỏ đô', { bg: '#2a0a10', fg: '#f7e8dc', muted: '#c79d97', line: '#54202a', panel: '#330d15', accent: '#e2bd6b' }),
      ivory: P('Ngà (sáng)', { bg: '#f6f1e7', fg: '#2b2418', muted: '#7a6d58', line: '#d8cbb0', panel: '#fffaf0', accent: '#93702f' }, { light: true }),
    },
  },
  mini: {
    name: 'Tiệc mini', category: 'other', use: 'Cột sóng nhạc, gọn trong một màn hình', blocks: ['tagline', 'program'], tags: ['Vui tươi'],
    palettes: {
      pink: P('Hồng · cam', { bg: '#170a12', fg: '#fbeef2', muted: '#b896a6', line: '#3a1d2c', panel: '#20101a', accent: '#ff7aa8', accent2: '#ffb35c' }),
      mint: P('Mint', { bg: '#06151a', fg: '#e8f8f6', muted: '#8fb3b0', line: '#173a3f', panel: '#0b2026', accent: '#4fe3c1', accent2: '#ffd166' }),
      grape: P('Tím', { bg: '#100b1f', fg: '#efe9ff', muted: '#a39bc2', line: '#2b2350', panel: '#171030', accent: '#9d7bff', accent2: '#5ee1ff' }),
    },
  },
  artdeco: {
    name: 'Art Deco', category: 'other', use: 'Quạt tia vàng, khung hình học thập niên 20', blocks: ['tagline', 'program'], tags: ['Sang trọng', 'Cổ điển'],
    palettes: {
      noir: P('Đen · vàng', { bg: '#080808', fg: '#f2ead8', muted: '#a49a84', line: '#3a3221', panel: '#111010', accent: '#d9b45a', accent2: '#f2ead8' }),
      teal: P('Lục lam · vàng', { bg: '#04191a', fg: '#eaf2ee', muted: '#94b1ad', line: '#16403f', panel: '#082424', accent: '#d9b45a', accent2: '#eaf2ee' }),
      burgundy: P('Đỏ đô · vàng', { bg: '#1a060b', fg: '#f6e8e6', muted: '#c39a9b', line: '#43151d', panel: '#240a10', accent: '#d9b45a', accent2: '#f6e8e6' }),
    },
  },
  marble: {
    name: 'Đá cẩm thạch', category: 'other', use: 'Nền vân đá, viền vàng mảnh', blocks: ['tagline', 'program'], tags: ['Sang trọng'],
    palettes: {
      white: P('Trắng (sáng)', { bg: '#f4f2ee', fg: '#232120', muted: '#77726b', line: '#dedad3', panel: '#ffffff', accent: '#b08a3e', accent2: '#232120', vein: '#d6d1c8' }, L(true)),
      grey: P('Xám (sáng)', { bg: '#e9eaec', fg: '#1f2226', muted: '#6d727a', line: '#d3d6db', panel: '#f7f7f8', accent: '#8a6a2f', accent2: '#1f2226', vein: '#c6c9cf' }, L(true)),
      black: P('Đen', { bg: '#121212', fg: '#f1eee8', muted: '#a09c95', line: '#2e2c29', panel: '#1a1a19', accent: '#d9b45a', accent2: '#f1eee8', vein: '#2e2e2e' }),
    },
  },
  floral: {
    name: 'Hoa trang nhã', category: 'other', use: 'Hoa mẫu đơn nét mảnh ở góc thiệp', blocks: ['tagline', 'program'], tags: ['Trang trọng', 'Cổ điển'],
    palettes: {
      cream: P('Kem (sáng)', { bg: '#faf5ee', fg: '#3a2a22', muted: '#85715f', line: '#eadccb', panel: '#fffdf9', accent: '#b5654a', accent2: '#8a9a5b', petal: '#e9b7a6', leaf: '#9aae7a' }, L(true)),
      blush: P('Hồng phấn (sáng)', { bg: '#fbf0f0', fg: '#3c2528', muted: '#8d6c70', line: '#efd9da', panel: '#fffafa', accent: '#b0455f', accent2: '#8fae8b', petal: '#f2b6c2', leaf: '#8fae8b' }, L(true)),
      night: P('Đêm', { bg: '#14100f', fg: '#f4ece4', muted: '#ab9d90', line: '#352c27', panel: '#1c1715', accent: '#e7c27d', accent2: '#8a9a6b', petal: '#c98b7a', leaf: '#6f8a5b' }),
    },
  },
  velvet: {
    name: 'Nhung & ánh nến', category: 'other', use: 'Nền nhung, đốm sáng nến lung linh', blocks: ['tagline', 'program'], tags: ['Sang trọng'],
    palettes: {
      burgundy: P('Đỏ nhung', { bg: '#1c0710', fg: '#fbecef', muted: '#c79aa6', line: '#47172a', panel: '#270b17', accent: '#f3cf86', accent2: '#ffb35c' }, { rgb: '243,207,134' }),
      navy: P('Xanh nhung', { bg: '#070d22', fg: '#eef1fa', muted: '#9aa3c0', line: '#1f2a4f', panel: '#0e1630', accent: '#f3cf86', accent2: '#ffb35c' }, { rgb: '243,207,134' }),
      emerald: P('Lục nhung', { bg: '#04140e', fg: '#ecf5ef', muted: '#97b3a3', line: '#163a29', panel: '#082016', accent: '#f3cf86', accent2: '#ffb35c' }, { rgb: '243,207,134' }),
    },
  },
  opening: {
    name: 'Khai trương', category: 'other', use: 'Dải băng đỏ thắt nơ, chạm để cắt băng', blocks: ['tagline', 'program'], tags: ['Trang trọng', 'Vui tươi'],
    palettes: {
      red: P('Đỏ · vàng', { bg: '#140606', fg: '#fff1ea', muted: '#cfa49a', line: '#3e1612', panel: '#1f0a09', accent: '#e8c66a', accent2: '#d61f2c', ribbon: '#d61f2c' }),
      gold: P('Đen · vàng', { bg: '#0f0c06', fg: '#f7efdc', muted: '#ad9f7f', line: '#352c18', panel: '#17130b', accent: '#e8c66a', accent2: '#c8102e', ribbon: '#c8102e' }),
      white: P('Trắng (sáng)', { bg: '#fbf8f2', fg: '#2a1d14', muted: '#7d6b5a', line: '#e9dfcf', panel: '#ffffff', accent: '#b08a3e', accent2: '#c8102e', ribbon: '#c8102e' }, L(true)),
    },
  },
  jazz: {
    name: 'Đêm nhạc Jazz', category: 'other', use: 'Đĩa than xoay, nốt nhạc bay', blocks: ['tagline', 'program'], tags: ['Sang trọng', 'Hiện đại'],
    palettes: {
      smoky: P('Khói nâu', { bg: '#0e0b0a', fg: '#f4ebe2', muted: '#a8998c', line: '#2f2721', panel: '#171210', accent: '#e8a54b', accent2: '#d64545' }),
      blue: P('Blue note', { bg: '#071226', fg: '#eaf0fb', muted: '#93a1bf', line: '#1c2b4d', panel: '#0d1a35', accent: '#f2c14e', accent2: '#5fb3ff' }),
      plum: P('Tím mận', { bg: '#170b19', fg: '#f6ecf6', muted: '#b59cb6', line: '#3a213c', panel: '#211224', accent: '#f2b35c', accent2: '#e86aa6' }),
    },
  },
  garden: {
    name: 'Tiệc vườn', category: 'other', use: 'Dây đèn bóng tròn, lá xanh — tiệc ngoài trời', blocks: ['tagline', 'program'], tags: ['Vui tươi'],
    palettes: {
      evening: P('Tối ấm', { bg: '#0c1610', fg: '#f2f5ec', muted: '#a2b39e', line: '#21372a', panel: '#122017', accent: '#ffd98a', accent2: '#ff9aa2', leaf: '#2f6b45' }),
      dusk: P('Hoàng hôn', { bg: '#161021', fg: '#f5eef8', muted: '#ad9fb9', line: '#30244a', panel: '#1e1630', accent: '#ffd98a', accent2: '#ff9aa2', leaf: '#3d5a45' }),
      day: P('Ban ngày (sáng)', { bg: '#f3f7ef', fg: '#1f3326', muted: '#64776a', line: '#d9e4d3', panel: '#ffffff', accent: '#e07a5f', accent2: '#f2cc8f', leaf: '#5c9a6b' }, L(true)),
    },
  },
  minimal: {
    name: 'Tối giản sang trọng', category: 'other', use: 'Chỉ chữ: serif lớn, khoảng trắng rộng', blocks: ['tagline', 'program'], tags: ['Sang trọng', 'Hiện đại'],
    palettes: {
      white: P('Trắng (sáng)', { bg: '#fbfaf7', fg: '#1a1a1a', muted: '#77746e', line: '#e4e1da', panel: '#ffffff', accent: '#1a1a1a', accent2: '#b08a3e' }, L(true)),
      black: P('Đen', { bg: '#0c0c0c', fg: '#f2f2f2', muted: '#9a9a9a', line: '#2a2a2a', panel: '#141414', accent: '#f2f2f2', accent2: '#c9a24d' }),
      sand: P('Cát (sáng)', { bg: '#f1ebe1', fg: '#2a241d', muted: '#7a6e60', line: '#ddd2c2', panel: '#f8f4ed', accent: '#8a5a2b', accent2: '#2a241d' }, L(true)),
    },
  },
}

export const LAYOUT_ORDER = Object.keys(LAYOUTS)

/** Nhãn của mẫu (thêm «Nền sáng» khi có bảng màu sáng). */
export function tagsOf(layout) {
  const def = LAYOUTS[layout]
  if (!def) return []
  const tags = [...(def.tags || [])]
  if (Object.values(def.palettes).some((p) => p.light) && !tags.includes('Nền sáng')) tags.push('Nền sáng')
  return tags
}

export function layoutsOf(category) {
  return LAYOUT_ORDER.filter((key) => LAYOUTS[key].category === category)
}

export function paletteOf(layout, key) {
  const def = LAYOUTS[layout] || LAYOUTS.led
  return def.palettes[key] || def.palettes[Object.keys(def.palettes)[0]]
}
