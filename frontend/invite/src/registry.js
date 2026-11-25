// Danh sách mọi mẫu thiệp: [render, init]. Khóa khớp palettes.js LAYOUTS và backend LAYOUT_PALETTES.
import './templates/templates.css'
import './templates/team.css'
import './templates/birthday.css'
import './templates/yearEnd2.css'
import './templates/team2.css'
import './templates/birthday2.css'
import './templates/gala.css'
import { BASE_RENDERERS } from './layouts.js'
import { YEAR_END_RENDERERS } from './templates/yearEnd.js'
import { YEAR_END2_RENDERERS } from './templates/yearEnd2.js'
import { TEAM_RENDERERS } from './templates/team.js'
import { TEAM2_RENDERERS } from './templates/team2.js'
import { BIRTHDAY_RENDERERS } from './templates/birthday.js'
import { BIRTHDAY2_RENDERERS } from './templates/birthday2.js'
import { GALA_RENDERERS } from './templates/gala.js'

export const RENDERERS = {
  ...BASE_RENDERERS,
  ...YEAR_END_RENDERERS,
  ...YEAR_END2_RENDERERS,
  ...TEAM_RENDERERS,
  ...TEAM2_RENDERERS,
  ...BIRTHDAY_RENDERERS,
  ...BIRTHDAY2_RENDERERS,
  ...GALA_RENDERERS,
}
