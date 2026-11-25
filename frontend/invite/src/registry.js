// Danh sách mọi mẫu thiệp: [render, init]. Khóa khớp palettes.js LAYOUTS và backend LAYOUT_PALETTES.
import './templates/templates.css'
import './templates/team.css'
import './templates/birthday.css'
import { BASE_RENDERERS } from './layouts.js'
import { YEAR_END_RENDERERS } from './templates/yearEnd.js'
import { TEAM_RENDERERS } from './templates/team.js'
import { BIRTHDAY_RENDERERS } from './templates/birthday.js'

export const RENDERERS = {
  ...BASE_RENDERERS,
  ...YEAR_END_RENDERERS,
  ...TEAM_RENDERERS,
  ...BIRTHDAY_RENDERERS,
}
