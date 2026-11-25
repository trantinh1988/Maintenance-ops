// Khung thiệp + bảng màu. Một nguồn cho trang thiệp công khai và trang quản trị (chọn mẫu, ô màu xem trước).
// Khóa khung / bảng màu khớp backend services/invite_events.LAYOUT_PALETTES.
export const LAYOUTS = {
  led: {
    name: 'Màn hình LED', use: 'Tất niên, khai trương',
    palettes: {
      amber: { n: 'Hổ phách', v: { bg: '#050505', fg: '#efe8da', muted: '#91877a', line: '#2a241d', panel: '#0d0c0a', accent: '#ffb23e', accent2: '#ff5a36' }, dim: '#22190c', glow: 'rgba(255,170,50,.22)', dim2: '#230c07', glow2: 'rgba(255,90,54,.22)' },
      tet: { n: 'Đỏ Tết', v: { bg: '#0a0303', fg: '#f6e7d8', muted: '#a08a7e', line: '#3a1712', panel: '#140706', accent: '#ff4b3a', accent2: '#ffc24a' }, dim: '#2a0b08', glow: 'rgba(255,75,58,.24)', dim2: '#2a1d06', glow2: 'rgba(255,194,74,.22)' },
      ice: { n: 'Xanh băng', v: { bg: '#03060c', fg: '#e3ecf7', muted: '#7f8ea3', line: '#172233', panel: '#08101c', accent: '#5cc8ff', accent2: '#ffffff' }, dim: '#0b1a28', glow: 'rgba(92,200,255,.22)', dim2: '#1a1f26', glow2: 'rgba(255,255,255,.18)' },
      warm: { n: 'Trắng ấm', v: { bg: '#070706', fg: '#f3efe6', muted: '#8f8a80', line: '#26241f', panel: '#0f0e0c', accent: '#fff1d6', accent2: '#ffb23e' }, dim: '#1d1b17', glow: 'rgba(255,241,214,.18)', dim2: '#22190c', glow2: 'rgba(255,170,50,.22)' },
    },
  },
  pass: {
    name: 'Access Pass', use: 'Team building, hội thảo',
    palettes: {
      teal: { n: 'Xanh ngọc', v: { bg: '#0b2729', fg: '#eef4f1', muted: '#9cb6b1', line: '#22484a', panel: '#0f3336', accent: '#ff7a45', card: '#f5f3ee', ink: '#132322', 'card-muted': '#5d6e6c' } },
      navy: { n: 'Navy', v: { bg: '#0b1630', fg: '#edf1fa', muted: '#9aa6c4', line: '#22325a', panel: '#101e3e', accent: '#ffcc33', card: '#f4f5f8', ink: '#101a33', 'card-muted': '#5a6482' } },
      carbon: { n: 'Đen cam', v: { bg: '#0c0c0d', fg: '#f2efea', muted: '#9a958d', line: '#2a2a2c', panel: '#151517', accent: '#ff6a13', card: '#ffffff', ink: '#121212', 'card-muted': '#666666' } },
    },
  },
  iot: {
    name: 'Mạng IoT', use: 'Sinh nhật công ty',
    palettes: {
      cyan: { n: 'Cyan · vàng', v: { bg: '#070b1a', fg: '#e7ebff', muted: '#8d97c4', line: '#1d2649', panel: '#0c1330', accent: '#6ee7ff', accent2: '#f2c66d', 'net-bg': '#050817' }, rgb: '110,231,255' },
      violet: { n: 'Tím · hồng', v: { bg: '#0d0818', fg: '#f1eaff', muted: '#a094c2', line: '#2a1f47', panel: '#150d28', accent: '#c49bff', accent2: '#ff8fc7', 'net-bg': '#090513' }, rgb: '196,155,255' },
      green: { n: 'Xanh kỹ thuật', v: { bg: '#04110c', fg: '#e4f5ec', muted: '#85a998', line: '#153626', panel: '#082017', accent: '#3ef0a0', accent2: '#e8f06a', 'net-bg': '#020b07' }, rgb: '62,240,160' },
    },
  },
  classic: {
    name: 'Gala cổ điển', use: 'Tri ân khách hàng, lễ trang trọng',
    palettes: {
      noir: { n: 'Đen · vàng', v: { bg: '#0d0c0a', fg: '#f1e9d8', muted: '#a59a86', line: '#3a3326', panel: '#15130f', accent: '#d4ad62' } },
      wine: { n: 'Đỏ đô', v: { bg: '#2a0a10', fg: '#f7e8dc', muted: '#c79d97', line: '#54202a', panel: '#330d15', accent: '#e2bd6b' } },
      ivory: { n: 'Ngà (sáng)', light: true, v: { bg: '#f6f1e7', fg: '#2b2418', muted: '#7a6d58', line: '#d8cbb0', panel: '#fffaf0', accent: '#93702f' } },
    },
  },
  mini: {
    name: 'Tiệc mini', use: 'Liên hoan, sinh nhật tháng',
    palettes: {
      pink: { n: 'Hồng · cam', v: { bg: '#170a12', fg: '#fbeef2', muted: '#b896a6', line: '#3a1d2c', panel: '#20101a', accent: '#ff7aa8', accent2: '#ffb35c' } },
      mint: { n: 'Mint', v: { bg: '#06151a', fg: '#e8f8f6', muted: '#8fb3b0', line: '#173a3f', panel: '#0b2026', accent: '#4fe3c1', accent2: '#ffd166' } },
      grape: { n: 'Tím', v: { bg: '#100b1f', fg: '#efe9ff', muted: '#a39bc2', line: '#2b2350', panel: '#171030', accent: '#9d7bff', accent2: '#5ee1ff' } },
    },
  },
}

export const LAYOUT_ORDER = ['led', 'pass', 'iot', 'classic', 'mini']

export function paletteOf(layout, key) {
  const def = LAYOUTS[layout] || LAYOUTS.led
  return def.palettes[key] || def.palettes[Object.keys(def.palettes)[0]]
}
