import fs from 'fs'

const p = 'src/pages/Maintenance/MaintenancePage.jsx'
let s = fs.readFileSync(p, 'utf8')

if (!s.includes('async function loadReportLogo()')) {
  s = s.replace(
    'const { TextArea } = Input\n\nconst MaintenancePage',
    `const { TextArea } = Input

async function loadReportLogo() {
  return import('../../utils/reportLogo')
}

const MaintenancePage`
  )
}

// Each export handler that uses logo: inject dynamic import before first loadLogoHTML in that await chain
s = s.replace(
  /const logoHtml = await loadLogoHTML\(\)/g,
  `const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()`
)

fs.writeFileSync(p, s)
console.log('patched', (s.match(/loadReportLogo\(\)/g) || []).length, 'call sites')
