import fs from 'fs'
import path from 'path'

const dir = 'src/pages/Maintenance/components'
const extra = ['refetchCycles', 'refetchPlanItems', 'refetchSchedules']

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsx'))) {
  const p = path.join(dir, file)
  let s = fs.readFileSync(p, 'utf8')
  if (!s.includes('refetchOperatingYears,')) continue
  if (s.includes('refetchPlanItems,')) {
    console.log('skip', file)
    continue
  }
  s = s.replace(
    '    refetchOperatingYears,\n    refetchSystemTypes,',
    `    refetchOperatingYears,\n    refetchCycles,\n    refetchPlanItems,\n    refetchSchedules,\n    refetchSystemTypes,`
  )
  // Also handle order if refetchBuildingsTree present
  if (!s.includes('refetchPlanItems,')) {
    s = s.replace(
      '    refetchBuildingsTree,\n    refetchOperatingYears,\n    refetchSystemTypes,',
      `    refetchBuildingsTree,\n    refetchCycles,\n    refetchOperatingYears,\n    refetchPlanItems,\n    refetchSchedules,\n    refetchSystemTypes,`
    )
  }
  fs.writeFileSync(p, s)
  console.log('patched', file, s.includes('refetchPlanItems,'))
}
