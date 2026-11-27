// Danh mục mẫu poster theo dịp: mẫu riêng của dịp (nếu có) + 3 mẫu chung (màu theo dịp).
// Mã mẫu lưu ở Announcement.layout — đổi mã = thông báo cũ quay về mẫu đầu tiên.
import { GENERIC_TEMPLATES } from './generic'
import { REUNIFY_TEMPLATES } from './reunify'
import { TEAM_TEMPLATES } from './teamBuilding'
import { TET_TEMPLATES } from './tet'
import { H, W } from './kit'

const OWN = {
  tet: TET_TEMPLATES,
  reunify: REUNIFY_TEMPLATES,
  team_building: TEAM_TEMPLATES,
}

export function templatesFor(theme) {
  return [...(OWN[theme] || []), ...GENERIC_TEMPLATES]
}

export function templateOf(theme, key) {
  const list = templatesFor(theme)
  return list.find((t) => t.key === key) || list[0]
}

export const backgroundOf = (tpl, P) => (typeof tpl.bg === 'function' ? tpl.bg(P) : tpl.bg)

/** Chuỗi SVG đầy đủ của poster. */
export function posterSvg(tpl, P, attrs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${attrs}>${tpl.render(P)}</svg>`
}
