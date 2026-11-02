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
export const TONE = {
  neutral: { color: '#64748b', bg: '#f1f5f9' },
  info: { color: '#1677ff', bg: '#e6f4ff' },
  success: { color: '#389e0d', bg: '#f6ffed' },
  warning: { color: '#d46b08', bg: '#fff7e6' },
  danger: { color: '#cf1322', bg: '#fff1f0' },
  accent: { color: '#531dab', bg: '#f9f0ff' },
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
  // Tổng quan Bảo trì & Sửa chữa: ba nguồn việc (xanh dương / xanh ngọc / tím — phân biệt được khi mù màu đỏ-lục)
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
