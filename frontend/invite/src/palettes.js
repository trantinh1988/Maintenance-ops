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

const YEAR_END_BLOCKS = ['marquee', 'tagline', 'stats', 'program']
const TEAM_BLOCKS = ['itinerary', 'checklist', 'team', 'program', 'tagline']
const BIRTHDAY_BLOCKS = ['tagline', 'milestones', 'years', 'program']

const P = (n, v, extra = {}) => ({ n, v, ...extra })

export const LAYOUTS = {
  // ======================= TẤT NIÊN =======================
  led: {
    name: 'Màn hình LED', category: 'year_end', use: 'Chữ LED ma trận điểm, dòng chữ chạy', blocks: YEAR_END_BLOCKS,
    palettes: {
      amber: P('Hổ phách', { bg: '#050505', fg: '#efe8da', muted: '#91877a', line: '#2a241d', panel: '#0d0c0a', accent: '#ffb23e', accent2: '#ff5a36' }, { dim: '#22190c', glow: 'rgba(255,170,50,.22)', dim2: '#230c07', glow2: 'rgba(255,90,54,.22)' }),
      tet: P('Đỏ Tết', { bg: '#0a0303', fg: '#f6e7d8', muted: '#a08a7e', line: '#3a1712', panel: '#140706', accent: '#ff4b3a', accent2: '#ffc24a' }, { dim: '#2a0b08', glow: 'rgba(255,75,58,.24)', dim2: '#2a1d06', glow2: 'rgba(255,194,74,.22)' }),
      ice: P('Xanh băng', { bg: '#03060c', fg: '#e3ecf7', muted: '#7f8ea3', line: '#172233', panel: '#08101c', accent: '#5cc8ff', accent2: '#ffffff' }, { dim: '#0b1a28', glow: 'rgba(92,200,255,.22)', dim2: '#1a1f26', glow2: 'rgba(255,255,255,.18)' }),
      warm: P('Trắng ấm', { bg: '#070706', fg: '#f3efe6', muted: '#8f8a80', line: '#26241f', panel: '#0f0e0c', accent: '#fff1d6', accent2: '#ffb23e' }, { dim: '#1d1b17', glow: 'rgba(255,241,214,.18)', dim2: '#22190c', glow2: 'rgba(255,170,50,.22)' }),
    },
  },
  boarding: {
    name: 'Chuyến bay năm mới', category: 'year_end', use: 'Thẻ lên máy bay: năm cũ → năm mới', blocks: YEAR_END_BLOCKS,
    palettes: {
      midnight: P('Xanh đêm · vàng', { bg: '#070d24', fg: '#eef1fb', muted: '#9aa5c9', line: '#26325e', panel: '#101a44', accent: '#e8c66a', accent2: '#8fb4ff' }),
      plum: P('Mận · san hô', { bg: '#160a1c', fg: '#f7ecf5', muted: '#b59bb3', line: '#3b2440', panel: '#24122b', accent: '#ff8a6b', accent2: '#ffd6a5' }),
      silver: P('Than chì · bạc', { bg: '#0d0f12', fg: '#eceff3', muted: '#98a0ab', line: '#2a2f36', panel: '#171b20', accent: '#c9d3df', accent2: '#ffcf5c' }),
    },
  },
  fireworks: {
    name: 'Pháo hoa giao thừa', category: 'year_end', use: 'Pháo hoa nổ sau số năm mới', blocks: YEAR_END_BLOCKS,
    palettes: {
      night: P('Đêm · vàng', { bg: '#05060f', fg: '#f3f0ff', muted: '#9a98b8', line: '#22223a', panel: '#0d0e1f', accent: '#ffd36b', accent2: '#ff5d8f' }),
      royal: P('Tím hoàng gia', { bg: '#0a0820', fg: '#f1ecff', muted: '#a69cc9', line: '#2a2550', panel: '#141033', accent: '#c9a2ff', accent2: '#ffd36b' }),
      crimson: P('Đỏ thắm', { bg: '#140405', fg: '#fdeceb', muted: '#c19893', line: '#3d1515', panel: '#200809', accent: '#ff6b4a', accent2: '#ffd36b' }),
    },
  },
  flipclock: {
    name: 'Bảng giờ lật', category: 'year_end', use: 'Bảng sân bay chữ lật, đếm ngược lật số', blocks: YEAR_END_BLOCKS,
    palettes: {
      classic: P('Đen · vàng', { bg: '#0b0b0c', fg: '#f2efe6', muted: '#8f8c84', line: '#26262a', panel: '#151517', accent: '#ffd23f', accent2: '#ffffff' }),
      green: P('Xanh rêu', { bg: '#06110c', fg: '#e8f3ec', muted: '#86a493', line: '#183526', panel: '#0c1d15', accent: '#f4f1de', accent2: '#7ee0a6' }),
      orange: P('Than · cam', { bg: '#111214', fg: '#f2f0ec', muted: '#999590', line: '#2b2c30', panel: '#1a1b1e', accent: '#ff8a2a', accent2: '#ffd9b3' }),
    },
  },
  redcarpet: {
    name: 'Đêm vinh quang', category: 'year_end', use: 'Vé thảm đỏ, đèn rọi sân khấu', blocks: YEAR_END_BLOCKS,
    palettes: {
      ruby: P('Đỏ ruby · vàng', { bg: '#12030a', fg: '#fbecef', muted: '#c4949f', line: '#3e1121', panel: '#1f0611', accent: '#f2c46d', accent2: '#d7263d' }),
      champagne: P('Sâm panh', { bg: '#120f0a', fg: '#f7efe1', muted: '#b8a98f', line: '#383022', panel: '#1c1710', accent: '#e9cf9b', accent2: '#b8864b' }),
      emerald: P('Ngọc lục bảo', { bg: '#03110c', fg: '#e8f6ef', muted: '#8fb3a2', line: '#13392a', panel: '#071d14', accent: '#f0cf7a', accent2: '#1fb37a' }),
    },
  },

  // ======================= TEAM BUILDING =======================
  pass: {
    name: 'Access Pass', category: 'team', use: 'Thẻ ra vào, quẹt thẻ «Access granted»', blocks: TEAM_BLOCKS,
    palettes: {
      teal: P('Xanh ngọc', { bg: '#0b2729', fg: '#eef4f1', muted: '#9cb6b1', line: '#22484a', panel: '#0f3336', accent: '#ff7a45', card: '#f5f3ee', ink: '#132322', 'card-muted': '#5d6e6c' }),
      navy: P('Navy', { bg: '#0b1630', fg: '#edf1fa', muted: '#9aa6c4', line: '#22325a', panel: '#101e3e', accent: '#ffcc33', card: '#f4f5f8', ink: '#101a33', 'card-muted': '#5a6482' }),
      carbon: P('Đen cam', { bg: '#0c0c0d', fg: '#f2efea', muted: '#9a958d', line: '#2a2a2c', panel: '#151517', accent: '#ff6a13', card: '#ffffff', ink: '#121212', 'card-muted': '#666666' }),
    },
  },
  treasure: {
    name: 'Bản đồ kho báu', category: 'team', use: 'Bản đồ giấy, đường đi qua từng chặng', blocks: TEAM_BLOCKS,
    palettes: {
      parchment: P('Giấy da', { bg: '#1d140b', fg: '#f4e9d4', muted: '#b9a585', line: '#3d2d1b', panel: '#271b0f', accent: '#e0a13b', accent2: '#c0392b', card: '#f1e3c3', ink: '#3b2a17', 'card-muted': '#7a6446' }),
      sea: P('Biển xanh', { bg: '#0a1c24', fg: '#e8f3f5', muted: '#8fb0b9', line: '#1c3c48', panel: '#0f2832', accent: '#f2b84b', accent2: '#e2574c', card: '#dfeef0', ink: '#12384a', 'card-muted': '#4f7280' }),
      night: P('Bản đồ đêm', { bg: '#0b1117', fg: '#efe6cc', muted: '#9c977f', line: '#233140', panel: '#111b24', accent: '#e8d9a8', accent2: '#ff7a5c', card: '#12202a', ink: '#e8d9a8', 'card-muted': '#9fae9f' }),
    },
  },
  passport: {
    name: 'Hộ chiếu đồng đội', category: 'team', use: 'Hộ chiếu mở ra, đóng dấu từng chặng', blocks: TEAM_BLOCKS,
    palettes: {
      green: P('Xanh rừng', { bg: '#0a1f17', fg: '#ecf3ee', muted: '#94ad9f', line: '#1d3c2f', panel: '#0f2a1f', accent: '#d8b45a', accent2: '#c0392b', card: '#f4f1e6', ink: '#1e2a24', 'card-muted': '#6b776f', cover: '#0f3a2c' }),
      navy: P('Xanh hải quân', { bg: '#0a1222', fg: '#ecf0f8', muted: '#95a1bb', line: '#1f2c48', panel: '#101b33', accent: '#d8b45a', accent2: '#c0392b', card: '#f3f2ec', ink: '#1a2133', 'card-muted': '#687089', cover: '#13264f' }),
      maroon: P('Đỏ mận', { bg: '#1a0a0e', fg: '#f6ecee', muted: '#b9979e', line: '#3e1c23', panel: '#261015', accent: '#e0c072', accent2: '#2a6fb0', card: '#f5f0e8', ink: '#2a1a1d', 'card-muted': '#7c6a6c', cover: '#5b1522' }),
    },
  },
  game: {
    name: 'Màn chơi', category: 'team', use: 'Giao diện game: cấp độ, thanh năng lượng, nhiệm vụ', blocks: TEAM_BLOCKS,
    palettes: {
      arcade: P('Arcade', { bg: '#120a2a', fg: '#f3efff', muted: '#a49ad0', line: '#33276a', panel: '#1b1240', accent: '#ffd23f', accent2: '#3ef0ff' }),
      retro: P('Máy cầm tay', { bg: '#0f380f', fg: '#e3f2b0', muted: '#9bbc0f', line: '#306230', panel: '#1b4a1b', accent: '#c4e05a', accent2: '#e3f2b0' }),
      neon: P('Neon', { bg: '#0a0a0b', fg: '#f4f4f6', muted: '#9a9aa6', line: '#2a2a33', panel: '#131318', accent: '#ff3cac', accent2: '#2bd2ff' }),
    },
  },
  postcard: {
    name: 'Bưu thiếp biển', category: 'team', use: 'Bưu thiếp có tem, dấu bưu điện, sóng biển', blocks: TEAM_BLOCKS,
    palettes: {
      beach: P('Biển xanh', { bg: '#0c2a36', fg: '#eef7fa', muted: '#9dbfcb', line: '#1f4a5a', panel: '#123746', accent: '#ffb347', accent2: '#1f7fa6', card: '#fbf6ea', ink: '#1d3a46', 'card-muted': '#6b8590', sky: '#bfe6f2', sea: '#1f7fa6', sand: '#f3d9a4' }),
      sunset: P('Hoàng hôn', { bg: '#24101f', fg: '#fbedf2', muted: '#c79eb2', line: '#4a2240', panel: '#31162b', accent: '#ff9a62', accent2: '#6b2d5c', card: '#fff6ef', ink: '#3a1d33', 'card-muted': '#8a6a7c', sky: '#ffcf9e', sea: '#6b2d5c', sand: '#ffb38a' }),
      tropical: P('Nhiệt đới', { bg: '#0b2418', fg: '#ecf8f0', muted: '#97bfa7', line: '#1d4632', panel: '#123223', accent: '#ffcd3c', accent2: '#1b7a4a', card: '#f8faf2', ink: '#1b3a28', 'card-muted': '#6a8574', sky: '#d9f2df', sea: '#1b7a4a', sand: '#f2e2a9' }),
    },
  },
  radar: {
    name: 'Radar nhiệm vụ', category: 'team', use: 'Màn radar quét, các điểm đến nhấp nháy', blocks: TEAM_BLOCKS,
    palettes: {
      green: P('Xanh radar', { bg: '#020b06', fg: '#dcffe9', muted: '#7fae92', line: '#12321f', panel: '#06150d', accent: '#3cff8f', accent2: '#eaff6b' }, { rgb: '60,255,143' }),
      amber: P('Hổ phách', { bg: '#0b0700', fg: '#fff1d6', muted: '#b39b72', line: '#33260b', panel: '#140e03', accent: '#ffb000', accent2: '#ff5a36' }, { rgb: '255,176,0' }),
      blue: P('Xanh băng', { bg: '#020814', fg: '#e2f2ff', muted: '#7f9ab3', line: '#12263f', panel: '#06122a', accent: '#4cc9ff', accent2: '#ff6b9d' }, { rgb: '76,201,255' }),
    },
  },

  // ======================= SINH NHẬT CÔNG TY =======================
  iot: {
    name: 'Mạng IoT', category: 'birthday', use: 'Các điểm kết nối bay thành số năm', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      cyan: P('Cyan · vàng', { bg: '#070b1a', fg: '#e7ebff', muted: '#8d97c4', line: '#1d2649', panel: '#0c1330', accent: '#6ee7ff', accent2: '#f2c66d', 'net-bg': '#050817' }, { rgb: '110,231,255' }),
      violet: P('Tím · hồng', { bg: '#0d0818', fg: '#f1eaff', muted: '#a094c2', line: '#2a1f47', panel: '#150d28', accent: '#c49bff', accent2: '#ff8fc7', 'net-bg': '#090513' }, { rgb: '196,155,255' }),
      green: P('Xanh kỹ thuật', { bg: '#04110c', fg: '#e4f5ec', muted: '#85a998', line: '#153626', panel: '#082017', accent: '#3ef0a0', accent2: '#e8f06a', 'net-bg': '#020b07' }, { rgb: '62,240,160' }),
    },
  },
  cake: {
    name: 'Thổi nến', category: 'birthday', use: 'Bánh kem có nến, chạm để thổi nến', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      pastel: P('Hồng pastel (sáng)', { bg: '#fff4f0', fg: '#3a2530', muted: '#8f6f7c', line: '#f0d4d8', panel: '#ffffff', accent: '#e7537a', accent2: '#f6b73c', cream: '#fff7ea', frost: '#ffc2d1', sponge: '#f4c78f' }, { light: true }),
      chocolate: P('Sô-cô-la', { bg: '#1a0f0a', fg: '#fbeee4', muted: '#bf9f8c', line: '#3e281c', panel: '#26170f', accent: '#ffb37a', accent2: '#ff6f91', cream: '#fff3e3', frost: '#7a4a2e', sponge: '#4e2c1a' }),
      mint: P('Bạc hà (sáng)', { bg: '#eefaf5', fg: '#173a2e', muted: '#5f8a7a', line: '#cbe9dc', panel: '#ffffff', accent: '#14a37f', accent2: '#ff7b54', cream: '#fffdf6', frost: '#a8e6cf', sponge: '#f6d8a8' }, { light: true }),
    },
  },
  circuit: {
    name: 'Bảng mạch', category: 'birthday', use: 'Đường mạch sáng dần qua từng mốc năm', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      pcb: P('Mạch xanh', { bg: '#04160c', fg: '#e5f5ea', muted: '#86ad95', line: '#123a22', panel: '#072314', accent: '#f0b44c', accent2: '#c7ccd1', board: '#0a3a1e' }),
      blue: P('Mạch xanh dương', { bg: '#040c1c', fg: '#e5eefc', muted: '#869cbf', line: '#12284a', panel: '#071630', accent: '#f0b44c', accent2: '#9ad1ff', board: '#0b2a57' }),
      black: P('Mạch đen · vàng', { bg: '#070707', fg: '#f2efe8', muted: '#9a958b', line: '#262420', panel: '#121110', accent: '#e8c66a', accent2: '#d0d0d0', board: '#141414' }),
    },
  },
  polaroid: {
    name: 'Ảnh kỷ niệm', category: 'birthday', use: 'Ảnh polaroid ghim theo từng năm', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      cork: P('Bảng gỗ', { bg: '#2a1d14', fg: '#f6ede3', muted: '#c2ab95', line: '#4a3424', panel: '#35261a', accent: '#ffcf5c', accent2: '#e2574c', card: '#fbfaf6', ink: '#2d2a26', 'card-muted': '#7d776f' }),
      linen: P('Vải lanh (sáng)', { bg: '#f3efe7', fg: '#2c2621', muted: '#7d7268', line: '#ddd3c5', panel: '#fbf8f2', accent: '#c2562e', accent2: '#2f6f8f', card: '#ffffff', ink: '#2d2a26', 'card-muted': '#7d776f' }, { light: true }),
      night: P('Đêm', { bg: '#0f1118', fg: '#eef0f6', muted: '#9aa0b3', line: '#262a38', panel: '#171a24', accent: '#ff8fb1', accent2: '#8fd3ff', card: '#f7f7f4', ink: '#22242a', 'card-muted': '#757985' }),
    },
  },
  newspaper: {
    name: 'Số báo đặc biệt', category: 'birthday', use: 'Trang nhất báo «số đặc biệt N năm»', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      classic: P('Giấy báo (sáng)', { bg: '#e9e4d8', fg: '#1b1a17', muted: '#5f5a50', line: '#bdb5a3', panel: '#f4f0e6', accent: '#a3201b', accent2: '#1b1a17', card: '#f4f0e6', ink: '#1b1a17', 'card-muted': '#5f5a50' }, { light: true }),
      sepia: P('Ngả vàng (sáng)', { bg: '#e2d3b5', fg: '#2e2213', muted: '#6c5a40', line: '#b9a27c', panel: '#efe3c8', accent: '#7a3b12', accent2: '#2e2213', card: '#efe3c8', ink: '#2e2213', 'card-muted': '#6c5a40' }, { light: true }),
      night: P('Báo đêm', { bg: '#0f0f10', fg: '#ecebe6', muted: '#9a988f', line: '#2e2d2a', panel: '#18181a', accent: '#ffcf5c', accent2: '#ecebe6', card: '#18181a', ink: '#ecebe6', 'card-muted': '#9a988f' }),
    },
  },
  medal: {
    name: 'Kỷ niệm chương', category: 'birthday', use: 'Huân chương, dải băng, số năm nổi', blocks: BIRTHDAY_BLOCKS,
    palettes: {
      gold: P('Vàng', { bg: '#0b1022', fg: '#f1eee4', muted: '#a3a7bb', line: '#232b4a', panel: '#121937', accent: '#e8c66a', accent2: '#c0392b', metal1: '#fff1b8', metal2: '#d4a83c', metal3: '#8a6216' }),
      silver: P('Bạc', { bg: '#0d1014', fg: '#eef0f3', muted: '#a1a7b0', line: '#272c34', panel: '#161a20', accent: '#d9dee5', accent2: '#2a6fb0', metal1: '#ffffff', metal2: '#b9c0c9', metal3: '#5d6670' }),
      bronze: P('Đồng', { bg: '#140c08', fg: '#f6ece4', muted: '#bba293', line: '#3a271c', panel: '#20140d', accent: '#e0a06a', accent2: '#2a6f5f', metal1: '#ffd9b0', metal2: '#c07a43', metal3: '#6b3d1c' }),
    },
  },

  // ======================= KHÁC =======================
  classic: {
    name: 'Gala cổ điển', category: 'other', use: 'Khung viền vàng, chữ serif trang trọng', blocks: ['program'],
    palettes: {
      noir: P('Đen · vàng', { bg: '#0d0c0a', fg: '#f1e9d8', muted: '#a59a86', line: '#3a3326', panel: '#15130f', accent: '#d4ad62' }),
      wine: P('Đỏ đô', { bg: '#2a0a10', fg: '#f7e8dc', muted: '#c79d97', line: '#54202a', panel: '#330d15', accent: '#e2bd6b' }),
      ivory: P('Ngà (sáng)', { bg: '#f6f1e7', fg: '#2b2418', muted: '#7a6d58', line: '#d8cbb0', panel: '#fffaf0', accent: '#93702f' }, { light: true }),
    },
  },
  mini: {
    name: 'Tiệc mini', category: 'other', use: 'Cột sóng nhạc, gọn trong một màn hình', blocks: ['tagline', 'program'],
    palettes: {
      pink: P('Hồng · cam', { bg: '#170a12', fg: '#fbeef2', muted: '#b896a6', line: '#3a1d2c', panel: '#20101a', accent: '#ff7aa8', accent2: '#ffb35c' }),
      mint: P('Mint', { bg: '#06151a', fg: '#e8f8f6', muted: '#8fb3b0', line: '#173a3f', panel: '#0b2026', accent: '#4fe3c1', accent2: '#ffd166' }),
      grape: P('Tím', { bg: '#100b1f', fg: '#efe9ff', muted: '#a39bc2', line: '#2b2350', panel: '#171030', accent: '#9d7bff', accent2: '#5ee1ff' }),
    },
  },
}

export const LAYOUT_ORDER = Object.keys(LAYOUTS)

export function layoutsOf(category) {
  return LAYOUT_ORDER.filter((key) => LAYOUTS[key].category === category)
}

export function paletteOf(layout, key) {
  const def = LAYOUTS[layout] || LAYOUTS.led
  return def.palettes[key] || def.palettes[Object.keys(def.palettes)[0]]
}
