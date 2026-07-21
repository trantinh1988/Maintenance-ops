import dayjs from 'dayjs'

/**
 * Resolve maintenance đợt from plan items for a building + system_type + date range.
 * Pure — same rules as the previous inline Form.Item logic.
 */
export const calculateMaintenanceDot = ({
  buildingId,
  systemTypeId,
  executionDate,
  endDate,
  maintenanceSchedules = [],
  maintenancePlans = [],
  maintenancePlanItems = [],
}) => {
  let calculatedDot = null
  let dotValidationError = null

  if (!buildingId || !systemTypeId || !executionDate) {
    return { calculatedDot, dotValidationError, schedule: null, plan: null, planItems: [] }
  }

  const schedule = maintenanceSchedules.find(
    (s) => s.building === buildingId && s.system_type === systemTypeId,
  ) || null
  const plan = maintenancePlans.find(
    (p) =>
      p.schedule &&
      (p.schedule === schedule?.id ||
        (p.building_id === buildingId && p.system_type_id === systemTypeId)),
  ) || null
  const planItems = plan
    ? maintenancePlanItems
        .filter((item) => item.plan === plan.id || item.plan_id === plan.id)
        .slice()
        .sort((a, b) => a.so_thu_tu_dot - b.so_thu_tu_dot)
    : []

  if (!plan || !schedule || planItems.length === 0) {
    return { calculatedDot, dotValidationError, schedule, plan, planItems }
  }

  const execDate = dayjs(executionDate)
  const endDateObj = endDate ? dayjs(endDate) : null

  if (!execDate.isValid()) {
    dotValidationError = 'Ngày bắt đầu không hợp lệ'
  } else if (endDateObj && !endDateObj.isValid()) {
    dotValidationError = 'Ngày kết thúc không hợp lệ'
  } else {
    for (const item of planItems) {
      if (!item.ngay_du_kien) continue

      const itemStartDate = dayjs(item.ngay_du_kien)
      const itemEndDate = itemStartDate.add(item.chu_ky_thang || schedule.cycle_months, 'month')

      const execDateValue = execDate.startOf('day').valueOf()
      const endDateValue = endDateObj ? endDateObj.startOf('day').valueOf() : null
      const itemStartValue = itemStartDate.startOf('day').valueOf()
      const itemEndValue = itemEndDate.startOf('day').valueOf()

      const isExecutionDateInRange = execDateValue >= itemStartValue && execDateValue < itemEndValue
      const isEndDateInRange =
        !endDateValue || (endDateValue >= itemStartValue && endDateValue < itemEndValue)

      if (isExecutionDateInRange && isEndDateInRange) {
        calculatedDot = item.so_thu_tu_dot
        break
      }
    }
  }

  if (executionDate && !calculatedDot && planItems.length > 0) {
    dotValidationError = 'Ngày không khớp với đợt nào trong kế hoạch bảo trì'
  }

  return { calculatedDot, dotValidationError, schedule, plan, planItems }
}

export const getDotMismatchError = (currentDot, calculatedDot) => {
  if (currentDot && calculatedDot && currentDot !== calculatedDot) {
    return `Đợt ${currentDot} không khớp. Đợt phù hợp: ${calculatedDot}`
  }
  return null
}
