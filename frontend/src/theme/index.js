import { theme as antdTheme } from 'antd'

/**
 * Theme chung toàn ứng dụng — một nguồn màu duy nhất.
 * Màu dùng trong CSS lấy qua biến `--app-*` (khai báo ở index.css, cùng giá trị với BRAND).
 * Không viết mã màu trực tiếp trong trang: dùng BRAND / TONE hoặc token antd.
 */

export const BRAND = {
  primary: '#1677ff',
  primaryHover: '#4096ff',
  primaryActive: '#0958d9',
  primarySoft: '#e6f4ff',
  navy: '#0f1e3c',
  navyDeep: '#0a1630',
  navyItem: '#1b2d52',
  bgLayout: '#f4f6fa',
  border: '#e5e9f0',
  text: '#1f2937',
  textSecondary: '#64748b',
}

/**
 * Tông màu theo ý nghĩa — dùng cho KPI, viền hàng, nền nhấn.
 * Một ý nghĩa = một màu ở mọi trang. Trạng thái → tông: constants/statusTones.js
 */
export const TONE_HEX = {
  neutral: { color: '#64748b', bg: '#f1f5f9' },
  info: { color: '#1677ff', bg: '#e6f4ff' },
  success: { color: '#389e0d', bg: '#f6ffed' },
  warning: { color: '#d46b08', bg: '#fff7e6' },
  danger: { color: '#cf1322', bg: '#fff1f0' },
  accent: { color: '#531dab', bg: '#f9f0ff' },
}

/**
 * TONE dùng trong style / CSS: biến `--app-tone-*` (đổi theo Sáng / Tối, khai báo ở index.css),
 * kèm mã Sáng làm dự phòng. Cần mã hex thật (xuất Excel, canvas) → dùng TONE_HEX.
 */
export const TONE = Object.fromEntries(
  Object.entries(TONE_HEX).map(([key, value]) => [key, {
    color: `var(--app-tone-${key}, ${value.color})`,
    bg: `var(--app-tone-${key}-bg, ${value.bg})`,
  }]),
)

/** Bảng màu chế độ Tối — cùng giá trị với khối `:root[data-theme="dark"]` trong index.css. */
export const BRAND_DARK = {
  bgLayout: '#0f1217',
  surface: '#171b22',
  elevated: '#1f242d',
  border: '#2b313b',
  borderStrong: '#3a414d',
  text: '#e3e6ea',
  textSecondary: '#98a2b3',
  navy: '#0b1220',
  navyDeep: '#070c16',
  navyItem: '#16223a',
  tableHeader: '#1c2129',
  rowHover: '#1c2433',
  tagBg: '#232832',
  segmentSelected: '#34405a',
}

/**
 * Màu phân loại nút cây công trình (icon cây, chip thống kê, thẻ tổng quan) — không phải màu trạng thái.
 * Khu vực dùng xanh ngọc để không trùng xanh lá "hoàn thành / hoạt động".
 */
export const NODE_TYPE_COLOR = {
  category: '#1677ff',
  zone: '#08979c',
  building: '#722ed1',
}

/**
 * Màu chuỗi trong biểu đồ (phân loại, không phải trạng thái).
 * Cặp xanh dương / xanh ngọc đã kiểm tra phân biệt được với người mù màu (ΔE ≥ 18).
 */
export const CHART_SERIES = {
  project: '#1677ff',
  construction: '#08979c',
  // Dashboard / Tổng quan: màu theo nguồn việc (xanh dương / xanh ngọc / tím — phân biệt được khi mù màu đỏ-lục)
  incident: '#1677ff',
  maintenance: '#08979c',
  repair: '#722ed1',
}

const FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

/** Truyền vào <ConfigProvider theme={appTheme}> */
export const appTheme = {
  token: {
    colorPrimary: BRAND.primary,
    colorInfo: BRAND.primary,
    colorLink: BRAND.primary,
    colorBgLayout: BRAND.bgLayout,
    colorBorderSecondary: BRAND.border,
    colorText: BRAND.text,
    colorTextSecondary: BRAND.textSecondary,
    borderRadius: 8,
    borderRadiusLG: 10,
    fontFamily: FONT_FAMILY,
    fontSize: 14,
    controlHeight: 34,
    motionDurationMid: '0.15s',
    motionDurationSlow: '0.2s',
  },
  components: {
    Layout: {
      siderBg: BRAND.navy,
      triggerBg: BRAND.navyDeep,
      headerBg: '#ffffff',
      bodyBg: BRAND.bgLayout,
    },
    Menu: {
      darkItemBg: BRAND.navy,
      darkSubMenuItemBg: BRAND.navyDeep,
      darkPopupBg: BRAND.navy,
      darkItemSelectedBg: BRAND.primary,
      darkItemHoverBg: BRAND.navyItem,
      darkItemColor: 'rgba(255, 255, 255, 0.72)',
      itemBorderRadius: 6,
      itemMarginInline: 8,
    },
    Table: {
      headerBg: '#f7f9fc',
      headerColor: '#475569',
      headerSplitColor: 'transparent',
      rowHoverBg: '#f3f8ff',
      cellPaddingBlock: 10,
      cellPaddingBlockMD: 8,
      cellPaddingBlockSM: 6,
    },
    Card: {
      headerFontSize: 15,
      paddingLG: 20,
    },
    Tabs: {
      horizontalItemPadding: '10px 4px',
      titleFontSize: 14,
    },
    Tag: {
      defaultBg: '#f1f5f9',
    },
    Statistic: {
      contentFontSize: 26,
    },
  },
}

/**
 * Cấu hình antd theo chế độ: 'light' = appTheme; 'dark' = darkAlgorithm + bảng màu BRAND_DARK
 * (khớp biến `--app-*` của index.css để trang tự viết CSS và component antd cùng một tông).
 */
export function buildAppTheme(mode = 'light') {
  if (mode !== 'dark') return appTheme
  const d = BRAND_DARK
  return {
    algorithm: antdTheme.darkAlgorithm,
    token: {
      ...appTheme.token,
      colorBgLayout: d.bgLayout,
      colorBgContainer: d.surface,
      colorBgElevated: d.elevated,
      colorBorder: d.borderStrong,
      colorBorderSecondary: d.border,
      colorText: d.text,
      colorTextSecondary: d.textSecondary,
    },
    components: {
      ...appTheme.components,
      Layout: {
        siderBg: d.navy,
        triggerBg: d.navyDeep,
        headerBg: d.surface,
        bodyBg: d.bgLayout,
      },
      Menu: {
        ...appTheme.components.Menu,
        darkItemBg: d.navy,
        darkSubMenuItemBg: d.navyDeep,
        darkPopupBg: d.navy,
        darkItemHoverBg: d.navyItem,
      },
      Table: {
        ...appTheme.components.Table,
        headerBg: d.tableHeader,
        headerColor: d.textSecondary,
        rowHoverBg: d.rowHover,
      },
      Tag: { defaultBg: d.tagBg },
      // Thanh chọn (Tất cả · Chưa bắt đầu · …): ô đang chọn phải nổi hẳn khỏi nền rãnh
      Segmented: {
        trackBg: d.bgLayout,
        itemColor: d.textSecondary,
        itemHoverColor: d.text,
        itemHoverBg: d.elevated,
        itemSelectedBg: d.segmentSelected,
        itemSelectedColor: '#ffffff',
      },
    },
  }
}

/**
 * Chủ đề trang Đăng nhập theo ngày lễ (pages/login/themes/) — màu nền và màu hình trang trí.
 * Khóa = `decor` của backend (services/login_theme.py DECORS). Nền màu đặc, không gradient.
 */
export const LOGIN_THEME_PALETTE = {
  tet: { bg: '#7a0f12', accent: '#ffd666', art: { flower: '#fadb14', flowerCore: '#d46b08', branch: '#a0662f', lantern: '#d4380d', gold: '#ffc53d' }, particles: ['#fadb14', '#ffe58f', '#ffd666'] },
  hung: { bg: '#3b2a14', accent: '#e8c27a', art: { bronze: '#b8862b', bronzeDark: '#7c5a1c', light: '#e8c27a' }, particles: [] },
  flowers: { bg: '#5b1036', accent: '#ff85c0', art: { rose: '#eb2f96', roseLight: '#ff85c0', leaf: '#52c41a', stem: '#237804' }, particles: ['#ff85c0', '#ffadd2', '#eb2f96'] },
  reunify: { bg: '#3d0c0c', accent: '#ffd600', art: { flag: '#da251d', star: '#ffff00', pole: '#d9d9d9', dove: '#ffffff', doveShade: '#d6e4ff' }, particles: ['#ffd600', '#ff4d4f', '#ffffff'] },
  national: { bg: '#0f1e3c', accent: '#ffd600', art: { flag: '#da251d', star: '#ffff00', pole: '#d9d9d9', burst1: '#ff4d4f', burst2: '#ffd666', burst3: '#ffffff' }, particles: ['#ff4d4f', '#ffd666', '#ffffff'] },
  midautumn: { bg: '#10204a', accent: '#ffe58f', art: { moon: '#ffe58f', halo: '#fff7d6', lantern: '#fa541c', lanternLight: '#ffd666', string: '#d9d9d9' }, particles: ['#ffe58f', '#fff1b8'] },
  aodai: { bg: '#3d1a4d', accent: '#ffadd2', art: { lotus: '#ff9cc2', lotusDark: '#eb2f96', leaf: '#389e0d', leafDark: '#237804', core: '#fadb14' }, particles: ['#ffadd2', '#ff9cc2', '#ffd6e7'] },
  halloween: { bg: '#1a0f24', accent: '#ffa940', art: { pumpkin: '#fa8c16', pumpkinDark: '#d46b08', stem: '#5b8c00', face: '#1a0f24', moon: '#fff1b8', bat: '#000000' }, particles: ['#ffa940', '#d46b08', '#ad4e00'] },
  culture: { bg: '#1f3a2a', accent: '#d3f261', art: { hat: '#e8d6a8', hatLine: '#b59a5a', bamboo: '#7cb305', bambooDark: '#3f6600', leaf: '#a0d911' }, particles: ['#a0d911', '#d3f261', '#7cb305'] },
  noel: { bg: '#0b2a4a', accent: '#ffffff', art: { tree: '#237804', treeLight: '#389e0d', trunk: '#5c3317', star: '#fadb14', ball1: '#f5222d', ball2: '#fadb14', ball3: '#40a9ff', string: '#d9d9d9' }, particles: ['#ffffff', '#e6f4ff'] },
  festive: { bg: '#1d2b5c', accent: '#ffd666', art: { flags: ['#f5222d', '#fadb14', '#52c41a', '#1677ff', '#eb2f96'], string: '#d9d9d9', gift: '#f5222d', ribbon: '#fadb14' }, particles: ['#f5222d', '#fadb14', '#52c41a', '#40a9ff', '#eb2f96'] },
}

/**
 * Khung đăng nhập theo chủ đề ngày lễ: nền khung, viền nhấn phía trên, màu tiêu đề, màu chính (nút, ô tích, liên kết).
 * mode: 'light' | 'dark' — khung sáng / tối riêng của chủ đề (không theo chế độ Sáng / Tối của người dùng).
 * Khóa = decor (LOGIN_THEME_PALETTE).
 */
export const LOGIN_CARD_PALETTE = {
  tet: { mode: 'light', bg: '#fffaf0', input: '#ffffff', top: '#d4380d', title: '#8c1b13', primary: '#c41d1d' },
  hung: { mode: 'light', bg: '#fbf6ec', input: '#ffffff', top: '#b8862b', title: '#5c4310', primary: '#8c6418' },
  flowers: { mode: 'light', bg: '#fff7fb', input: '#ffffff', top: '#eb2f96', title: '#9e1068', primary: '#c41d7f' },
  reunify: { mode: 'light', bg: '#fffdf5', input: '#ffffff', top: '#da251d', title: '#a8071a', primary: '#cf1322' },
  national: { mode: 'light', bg: '#ffffff', input: '#ffffff', top: '#da251d', title: '#a8071a', primary: '#cf1322' },
  midautumn: { mode: 'dark', bg: '#16234d', input: '#1d2c5e', top: '#ffd666', title: '#ffe58f', primary: '#fa8c16' },
  aodai: { mode: 'light', bg: '#fdf6fb', input: '#ffffff', top: '#b0378f', title: '#7a1f5c', primary: '#b0378f' },
  halloween: { mode: 'dark', bg: '#24152f', input: '#2e1c3c', top: '#fa8c16', title: '#ffa940', primary: '#fa8c16' },
  culture: { mode: 'light', bg: '#fbfaf2', input: '#ffffff', top: '#5b8c00', title: '#3f6600', primary: '#5b8c00' },
  noel: { mode: 'light', bg: '#ffffff', input: '#ffffff', top: '#237804', title: '#237804', primary: '#c41d1d' },
  festive: { mode: 'light', bg: '#ffffff', input: '#ffffff', top: '#1677ff', title: '#1d2b5c', primary: '#1677ff' },
}

/** Cấu hình antd (ConfigProvider lồng) + style cho khung đăng nhập của một chủ đề. */
export function buildLoginCardTheme(decor) {
  const card = LOGIN_CARD_PALETTE[decor] || LOGIN_CARD_PALETTE.festive
  const dark = card.mode === 'dark'
  return {
    card,
    theme: {
      algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        ...appTheme.token,
        colorPrimary: card.primary,
        colorInfo: card.primary,
        colorLink: card.primary,
        colorBgContainer: card.input,
        colorText: dark ? '#eef0f3' : '#1f2937',
        colorTextSecondary: dark ? 'rgba(255, 255, 255, 0.65)' : '#64748b',
        colorBorder: dark ? 'rgba(255, 255, 255, 0.18)' : '#d9d9d9',
      },
    },
    style: {
      background: card.bg,
      borderTop: `4px solid ${card.top}`,
      '--login-card-title': card.title,
      '--login-card-subtitle': dark ? 'rgba(255, 255, 255, 0.6)' : 'rgba(0, 0, 0, 0.45)',
    },
  }
}
