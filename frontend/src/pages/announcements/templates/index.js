// Danh mục mẫu poster theo dịp: mẫu riêng của dịp + 3 mẫu «Ảnh nền» (dùng ảnh tải lên) + 3 mẫu chung (màu theo dịp).
// Mã mẫu lưu ở Announcement.layout — đổi mã = thông báo cũ quay về mẫu đầu tiên.
import { PHOTO_TEMPLATES } from './blocks'
import { CULTURE_TEMPLATES } from './cultureDay'
import { GENERIC_TEMPLATES } from './generic'
import { HUNG_TEMPLATES } from './hung'
import { MARTYRS_TEMPLATES } from './martyrs'
import { NATIONAL_DAY_TEMPLATES } from './nationalDay'
import { NEW_YEAR_TEMPLATES } from './newYear'
import { REUNIFY_TEMPLATES } from './reunify'
import { TEAM_TEMPLATES } from './teamBuilding'
import { TET_TEMPLATES } from './tet'
import { BRAND_TOP_Y, H, W, brandLayer, brandLayout } from './kit'

const OWN = {
  new_year: NEW_YEAR_TEMPLATES,
  tet: TET_TEMPLATES,
  hung: HUNG_TEMPLATES,
  reunify: REUNIFY_TEMPLATES,
  martyrs: MARTYRS_TEMPLATES,
  national_day: NATIONAL_DAY_TEMPLATES,
  culture_day: CULTURE_TEMPLATES,
  team_building: TEAM_TEMPLATES,
}

export function templatesFor(theme) {
  return [...(OWN[theme] || []), ...PHOTO_TEMPLATES, ...GENERIC_TEMPLATES]
}

export function templateOf(theme, key) {
  const list = templatesFor(theme)
  return list.find((t) => t.key === key) || list[0]
}

export const backgroundOf = (tpl, P) => (typeof tpl.bg === 'function' ? tpl.bg(P) : tpl.bg)

/** Chuỗi SVG đầy đủ của poster. */
export function posterSvg(tpl, P, attrs = '') {
  const brand = (typeof tpl.brand === 'function' ? tpl.brand(P) : tpl.brand) || {}
  const Q = { ...P, brandShift: brandLayout(P, brand).nameY - (brand.topY ?? BRAND_TOP_Y) }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${attrs}>${tpl.render(Q)}${brandLayer(Q, brand)}</svg>`
}
