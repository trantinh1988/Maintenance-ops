import { useEffect, useMemo, useState } from 'react'
import {
  Drawer,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Button,
  Space,
  Steps,
  Collapse,
  Radio,
  Row,
  Col,
  Tag,
  message,
  Spin,
  Popconfirm,
  Dropdown,
  Modal,
} from 'antd'
import CustomerSelect from '../../../components/customers/CustomerSelect'
import { customerFieldValue, customerPayload } from '../../../components/customers/customerOptions'
import useWorkSite, { siteFieldValue } from '../../../components/customers/useWorkSite'
import SiteNameInput from '../../../components/customers/SiteNameInput'
import CatalogEquipmentField from './CatalogEquipmentField'
import { isCriticalEquipment } from '../../../utils/criticalEquipment'
import { sitePayload } from '../../../components/customers/siteOptions'
import {
  SaveOutlined,
  ArrowRightOutlined,
  StopOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  EditOutlined,
  MoreOutlined,
  CheckOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { useAuthStore } from '../../../store/authStore'
import { isTechnicianRole } from '../../../utils/permissions'
import {
  colorRepairStatus,
  labelRepairStatus,
} from '../../../constants/incidentRepairLabels'
import NameSuggestField from './NameSuggestField'
import RepairPhotos from './RepairPhotos'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'
import DurationDaysField, { plannedDaysPayload } from '../../../components/workCompletion/DurationDaysField'
import api from '../../../utils/api'
import { useRepairPhotos } from '../hooks/useRepairPhotos'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import {
  REPAIR_LOCATION_OPTIONS,
  WARRANTY_OPTIONS,
  joinRepairDescription,
  labelRepairLocation,
  parseCost,
  splitRepairDescription,
} from '../utils'
import {
  exportRepairDetailExcel,
  printRepairDetail,
} from '../exportHelpers'
import { REPAIR_STEPS, repairFlow } from '../repairQueueModel'
import {
  mergeAssigneeSelectOptions,
  nameHintsFromIdsAndNames,
} from '../../../utils/assigneeSelectOptions'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'
import { formDrawerWidth, StaffingFooterSummary } from '../../assignments/components/staffingGridParts'
import { DateTimeField, FormDrawerFooter, FormSection } from '../../../components/ui'
import {
  daysToCheckedMap,
  enumerateTaskDates,
  gridToDaysPayload,
  inferShiftForWorkDate,
  pruneCheckedToDates,
  seedCheckedForRange,
  unionUserIdsFromChecked,
} from '../../assignments/staffingUtils'
import { focusFirstError } from '../../../utils/formErrors'

const { TextArea } = Input

/**
 * Drawer Thêm / Sửa phiếu Sửa chữa — quy trình 5 bước một nguồn `repairFlow` (repairQueueModel.js):
 * Tiếp nhận → Đã giao người → Đang sửa → Xong – chờ trả khách (sửa tại công ty) → Đã trả khách / Xong tại công trình.
 * Khối: Tiếp nhận (thu gọn thành tóm tắt khi đã qua) · Phân công · Thực hiện & kết quả (từ Đang sửa).
 * Chân Drawer: Lưu + MỘT nút chính theo bước của dữ liệu đang nhập; «Xác nhận hoàn thành» lưu rồi mở hộp
 * Xác nhận hoàn thành của trang (`onRequestComplete`, mục 3.16 CLAUDE.md). Hủy phiếu nằm trong «⋯».
 * Ảnh = WorkPhoto chung với Bảng công việc / Telegram, lưu ngay (useRepairPhotos).
 */

const FIELD_INTAKE = new Set([
  'title', 'building_name', 'system_type_name', 'equipment_name', 'receive_date', 'expected_return_date',
  'repair_location', 'warranty_status', 'phone', 'address', 'is_chargeable', 'estimated_cost', 'model',
  'serial_number', 'description', 'planned_days',
])

const fmt = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY HH:mm') : null)
const money = (v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

function hydrateRepairDailyStaffing(source, setChecked) {
  const start = source?.receive_date ? dayjs(source.receive_date) : null
  const end = source?.actual_return_date
    ? dayjs(source.actual_return_date)
    : source?.expected_return_date
      ? dayjs(source.expected_return_date)
      : start
  const dateCols = enumerateTaskDates(start, end || start)
  const dailyDays = source?.daily_staffing?.days
  const hasDaily = Array.isArray(dailyDays) && dailyDays.some(
    (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
  )
  if (hasDaily) {
    setChecked(daysToCheckedMap(dailyDays, { rangeStart: start, rangeEnd: end || start }))
    return
  }
  const ids = Array.isArray(source?.assigned_to_ids) ? source.assigned_to_ids : []
  setChecked(
    seedCheckedForRange(ids, dateCols, (d) => inferShiftForWorkDate(d, start, end || start)),
  )
}

export default function RepairDrawer({
  open,
  repair,
  loadingDetail = false,
  buildingOptions = [],
  systemOptions = [],
  users = [],
  leaderUsers = [],
  canEdit = true,
  /** Người phụ trách điền sẵn khi mở từ thanh «Gợi ý giao việc» (chỉ khi phiếu chưa có người) */
  onClose,
  onSaved,
  saveIntake,
  saveExecution,
  /** (record, onDone) → mở hộp Xác nhận hoàn thành của trang */
  onRequestComplete,
}) {
  const isMobile = useIsMobile()
  const currentUser = useAuthStore((state) => state.user)
  const lockOwnLeader = isTechnicianRole(currentUser)
  const [form] = Form.useForm()
  // Khách hàng ↔ Công trình: Sửa chữa không có ô người liên hệ — chỉ SĐT khách
  // Công trình theo danh mục (customer_sites): có công trình → khách hàng theo công trình; khách lẻ chọn KH trực tiếp
  const workSite = useWorkSite(form, { name: 'building_name', address: 'address', phone: 'phone' }, { walkIn: true })
  const isChargeable = Form.useWatch('is_chargeable', form)
  const estimatedWatch = Form.useWatch('estimated_cost', form)
  const actualWatch = Form.useWatch('actual_cost', form)
  const receiveDate = Form.useWatch('receive_date', form)
  const expectedReturnDate = Form.useWatch('expected_return_date', form)
  const actualReturnDate = Form.useWatch('actual_return_date', form)
  const leaderWatch = Form.useWatch('leader_id', form)
  const siteIdWatch = Form.useWatch('site_id', form)
  const equipmentNameWatch = Form.useWatch('equipment_name', form)
  const serialWatch = Form.useWatch('serial_number', form)
  // F3: thiết bị quan trọng (đầu ghi, tủ báo cháy, motor cổng, barrier) chưa có serial → gợi ý nhập
  const serialMissing = isCriticalEquipment(equipmentNameWatch) && !String(serialWatch || '').trim()
  const [saving, setSaving] = useState(false)
  const [currentRepair, setCurrentRepair] = useState(null)
  // Lộ trình E6: ngưỡng do backend trả (`cost_diff_threshold`, services/repair_cost_note.py) — mặc định 20%
  const costThreshold = Number(currentRepair?.cost_diff_threshold) || 20
  const costGapPercent = (() => {
    const est = Number(estimatedWatch)
    const act = actualWatch == null || actualWatch === '' ? null : Number(actualWatch)
    if (!(est > 0) || act == null || Number.isNaN(act)) return null
    const pct = Math.round(((act - est) / est) * 100)
    return Math.abs(act - est) > est * (costThreshold / 100) ? pct : null
  })()
  // Phiếu cũ lưu lại mà giá không đổi thì không bắt buộc (cùng luật backend `repair_cost_note.check`)
  const costChanged = !currentRepair
    || Number(currentRepair.estimated_cost || 0) !== Number(estimatedWatch || 0)
    || Number(currentRepair.actual_cost || 0) !== Number(actualWatch || 0)
  const costReasonRequired = costGapPercent != null && costChanged && !currentRepair?.cost_diff_reason
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())
  // Cho phép mở khóa để sửa phiếu đã trả (status = returned) khi có sai sót
  const [editingReturned, setEditingReturned] = useState(false)
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [returnedInfo, setReturnedInfo] = useState(null)
  const photos = useRepairPhotos(currentRepair?.id || null)

  const isCreate = !currentRepair?.id
  const status = currentRepair?.status || 'received'
  const isCancelled = status === 'cancelled'
  const isReturned = status === 'returned'
  const isDone = status === 'completed' || isReturned
  const readOnly = !canEdit || isCancelled || (isReturned && !editingReturned)
  const staffingEndDate = actualReturnDate || expectedReturnDate || receiveDate

  const leaderSelectedId =
    currentRepair?.leader ?? currentRepair?.leader_id ?? repair?.leader ?? repair?.leader_id ?? null
  const leaderSelectedName = currentRepair?.leader_name || repair?.leader_name || ''

  const formUsers = useMemo(() => {
    const byId = new Map((users || []).map((u) => [Number(u.id), u]))
    const addGhost = (id, name) => {
      const uid = Number(id)
      if (!Number.isFinite(uid) || byId.has(uid)) return
      byId.set(uid, {
        id: uid,
        full_name: `${name || `NV #${uid}`} (Đã nghỉ)`,
        is_terminated: true,
        status: 'inactive',
      })
    }
    const ids = currentRepair?.assigned_to_ids || repair?.assigned_to_ids || []
    const names = currentRepair?.assigned_to_names || repair?.assigned_to_names || []
    ids.forEach((id, idx) => addGhost(id, names[idx]))
    ;(dailyStaffingChecked || new Map()).forEach((_, uid) => addGhost(uid))
    return Array.from(byId.values())
  }, [users, currentRepair, repair, dailyStaffingChecked])

  const fillFormFromRepair = (source) => {
    const { title, details } = splitRepairDescription(source.description || '')
    form.setFieldsValue({
      title,
      description: details,
      building_name: source.building_name || source.equipment?.building_name || '',
      customer_id: customerFieldValue(source),
      site_id: siteFieldValue(source),
      system_type_name: source.system_type_name || source.equipment?.system_type_name || '',
      address: source.address || '',
      phone: source.phone || '',
      equipment_name: source.equipment_name || source.equipment?.name || '',
      equipment_id: (typeof source.equipment === 'object' ? source.equipment?.id : source.equipment) || null,
      model: source.model || '',
      serial_number: source.serial_number || '',
      warranty_status: source.warranty_status || 'unknown',
      is_chargeable: Boolean(source.is_chargeable),
      repair_location: source.repair_location || undefined,
      estimated_cost: source.estimated_cost != null ? parseFloat(source.estimated_cost) : null,
      receive_date: source.receive_date ? dayjs(source.receive_date) : null,
      expected_return_date: source.expected_return_date ? dayjs(source.expected_return_date) : null,
      leader_id: lockOwnLeader ? currentUser.id : source.leader || source.leader_id || undefined,
      technical_report: source.technical_report || '',
      actual_return_date: source.actual_return_date ? dayjs(source.actual_return_date) : null,
      actual_cost: source.actual_cost != null ? parseFloat(source.actual_cost) : null,
      cost_diff_reason: source.cost_diff_reason || '',
      // Không điền sẵn chế độ: chỉ gửi khi người dùng chọn (trước đây mặc định «Lên lịch» → mỗi lần Lưu hủy phiếu OT B1)
      execution_mode: undefined,
    })
    hydrateRepairDailyStaffing(source, setDailyStaffingChecked)
  }

  const cancelEditingReturned = () => {
    if (currentRepair) fillFormFromRepair(currentRepair)
    setEditingReturned(false)
  }

  useEffect(() => {
    if (!open) return
    setEditingReturned(false)
    setIntakeOpen(false)
    if (!repair) {
      setCurrentRepair(null)
      setDailyStaffingChecked(new Map())
      form.resetFields()
      form.setFieldsValue({ warranty_status: 'unknown', is_chargeable: false, receive_date: dayjs() })
      return
    }
    setCurrentRepair(repair)
    fillFormFromRepair(repair)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, repair])

  // Giờ trả khách = nhật ký (không có cột riêng)
  useEffect(() => {
    if (!open || !currentRepair?.id || currentRepair.status !== 'returned') {
      setReturnedInfo(null)
      return undefined
    }
    let alive = true
    api.get(`/repairs/${currentRepair.id}/returned-info/`)
      .then((res) => { if (alive) setReturnedInfo(res.data) })
      .catch(() => {})
    return () => { alive = false }
  }, [open, currentRepair?.id, currentRepair?.status])

  // Đổi khoảng ngày → giữ tick trong giao khoảng mới
  useEffect(() => {
    if (!open || isCreate) return
    const cols = enumerateTaskDates(receiveDate, staffingEndDate || receiveDate)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
  }, [open, isCreate, receiveDate, staffingEndDate])

  // Bước đã lưu và bước theo dữ liệu đang nhập (người phụ trách / lưới) — cùng hàm với hàng đợi
  const savedFlow = repairFlow(currentRepair || { status: 'received' })
  const draftFlow = useMemo(() => {
    const ids = unionUserIdsFromChecked(dailyStaffingChecked)
    return repairFlow({
      ...(currentRepair || {}),
      status,
      leader: leaderWatch || null,
      leader_id: null,
      assigned_to_ids: ids,
      assigned_to_names: [],
    })
  }, [currentRepair, status, leaderWatch, dailyStaffingChecked])
  const stepItems = useMemo(() => REPAIR_STEPS.map((title) => ({ title })), [])
  const intakeCollapsed = !isCreate && savedFlow.step >= 1 && !intakeOpen

  const buildIntakePayload = (values, { status: statusOverride } = {}) => {
    const payload = {
      equipment: values.equipment_id || null,
      building_name: values.building_name || '',
      address: values.address || '',
      phone: values.phone || '',
      system_type_name: values.system_type_name || '',
      equipment_name: values.equipment_name || '',
      model: values.model || '',
      serial_number: values.serial_number || '',
      warranty_status: values.warranty_status || 'unknown',
      is_chargeable: Boolean(values.is_chargeable),
      repair_location: values.repair_location || null,
      estimated_cost: values.is_chargeable ? parseCost(values.estimated_cost) : null,
      receive_date: values.receive_date ? values.receive_date.format('YYYY-MM-DDTHH:mm:ss') : null,
      expected_return_date: values.expected_return_date
        ? values.expected_return_date.format('YYYY-MM-DDTHH:mm:ss')
        : null,
      description: joinRepairDescription(values.title, values.description),
    }
    if (statusOverride) payload.status = statusOverride
    // Khách hàng (không chọn = không gửi → máy chủ tự gắn theo tên công trình)
    Object.assign(payload, customerPayload(values.customer_id))
    Object.assign(payload, sitePayload(values.site_id))
    // «Số ngày thực hiện» (lưu riêng, thước đo KPI) — '' = bỏ
    const days = plannedDaysPayload(values)
    if ('planned_days' in days) payload.planned_days = days.planned_days ?? ''
    return payload
  }

  /** Một PATCH multipart cho cả tiếp nhận + phân công + kết quả ('' = null với trường cho phép null). */
  const buildUpdateFormData = (values, nextStatus) => {
    const fd = new FormData()
    const put = (key, value) => {
      if (value === undefined) return
      if (value === null) fd.append(key, '')
      else if (typeof value === 'boolean') fd.append(key, value ? 'true' : 'false')
      else fd.append(key, String(value))
    }
    Object.entries(buildIntakePayload(values)).forEach(([k, v]) => put(k, v))

    if (values.actual_return_date && isDone) {
      put('actual_return_date', values.actual_return_date.format('YYYY-MM-DDTHH:mm:ss'))
    }
    put('leader', values.leader_id != null && values.leader_id !== '' ? values.leader_id : '')
    if (values.execution_mode) put('execution_mode', values.execution_mode)

    const staffingStart = values.receive_date || receiveDate
    const staffingEnd = values.actual_return_date || values.expected_return_date || staffingEndDate || staffingStart
    const dateCols = enumerateTaskDates(staffingStart, staffingEnd || staffingStart)
    const staffingUserIds = unionUserIdsFromChecked(dailyStaffingChecked)
    const staffingDays = gridToDaysPayload(dateCols, staffingUserIds, dailyStaffingChecked)
      .filter((day) => (day.user_ids || []).length > 0)
    put('assigned_to_ids', JSON.stringify(staffingUserIds))
    put('days', JSON.stringify(staffingDays))

    if (values.is_chargeable) {
      const actualCost = parseCost(values.actual_cost)
      if (actualCost != null) put('actual_cost', actualCost)
      const costReason = (values.cost_diff_reason || '').trim()
      if (costReason && costReason !== (currentRepair?.cost_diff_reason || '')) put('cost_diff_reason', costReason)
    }
    if (values.technical_report !== undefined) put('technical_report', values.technical_report || '')
    put('status', nextStatus || currentRepair?.status)
    return fd
  }

  const errorText = (error) => error.response?.data?.detail
    || error.response?.data?.message
    || (error.response?.data && Object.values(error.response.data).flat().join(', '))
    || 'Có lỗi xảy ra'

  const reloadCurrent = async (id) => {
    const fresh = (await api.get(`/repairs/${id}/`))?.data
    if (!fresh) return null
    setCurrentRepair(fresh)
    fillFormFromRepair(fresh)
    onSaved?.(fresh)
    return fresh
  }

  /**
   * then: null = chỉ lưu · 'keep' (tạo phiếu, giữ Drawer để phân công) · 'complete' (lưu rồi mở hộp hoàn thành)
   * next: trạng thái mới (in_progress | returned | cancelled)
   */
  const runSave = async ({ next = null, then = null } = {}) => {
    let values
    try {
      values = await form.validateFields()
    } catch (error) {
      // Ô lỗi nằm trong khối Tiếp nhận đang thu gọn → mở ra rồi mới cuộn tới
      const inIntake = (error?.errorFields || []).some((f) => FIELD_INTAKE.has(f.name?.[0]))
      if (inIntake) setIntakeOpen(true)
      focusFirstError(form, error, { delay: inIntake ? 150 : 0 })
      return
    }
    setSaving(true)
    try {
      if (isCreate) {
        const created = await saveIntake(null, buildIntakePayload(values, { status: 'received' }))
        const ticket = created?.status ? created : { ...created, status: 'received' }
        if (ticket?.id) await photos.flushPending(ticket.id)
        message.success('Đã tạo phiếu — bước Tiếp nhận')
        setCurrentRepair(ticket)
        onSaved?.(ticket)
        if (then !== 'keep') onClose?.()
        return
      }

      const formData = buildUpdateFormData(values, next)
      // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
      const reasonHeaders = await confirmStaffingRemoval({
        loadBefore: async () => (await api.get(`/repairs/${currentRepair.id}/`))?.data?.daily_staffing?.days,
        afterDays: JSON.parse(formData.get('days') || '[]'),
        nameOf: nameLookup(users, leaderUsers),
      })
      if (reasonHeaders === null) return
      const updated = await saveExecution(currentRepair.id, formData, { headers: reasonHeaders })
      setCurrentRepair(updated)
      if (updated) fillFormFromRepair(updated)
      onSaved?.(updated)

      if (next === 'cancelled') {
        message.success('Đã hủy phiếu sửa chữa')
        onClose?.()
        return
      }
      if (next) {
        message.success(`Đã chuyển sang: ${labelRepairStatus(next)}`)
        if (next === 'returned') onClose?.()
        return
      }
      setEditingReturned(false)
      if (then === 'complete' && updated?.status === 'in_progress') {
        onRequestComplete?.(updated, () => reloadCurrent(updated.id))
        return
      }
      message.success('Đã lưu thông tin')
    } catch (error) {
      console.error('[RepairDrawer] save:', error)
      message.error(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  const confirmCancel = () => Modal.confirm({
    title: 'Hủy phiếu sửa chữa này?',
    content: 'Phiếu chuyển sang Đã hủy và không xử lý tiếp.',
    okText: 'Hủy phiếu',
    okButtonProps: { danger: true },
    cancelText: 'Không',
    onOk: () => runSave({ next: 'cancelled' }),
  })

  const titleText = Form.useWatch('title', form)
  const titleNode = (
    <Space wrap size={6}>
      <span>{isCreate ? 'Thêm sửa chữa' : (currentRepair?.code || `Sửa chữa #${currentRepair?.id}`)}</span>
      {isCreate ? <span className="wqp-muted">· mã phiếu tự cấp khi lưu</span> : null}
      {!isCreate && titleText && titleText.toLowerCase() !== String(currentRepair?.code || '').toLowerCase()
        ? <span className="wqp-muted">· {titleText}</span> : null}
      {!isCreate && <Tag color={colorRepairStatus(status)}>{labelRepairStatus(status)}</Tag>}
    </Space>
  )

  // Nút chính theo bước của dữ liệu đang nhập
  const primary = isCreate ? { key: 'create', label: 'Lưu & phân công' } : draftFlow.primary
  const primaryButton = (() => {
    if (!primary || primary.key === 'assign') return null
    const props = { type: 'primary', loading: saving }
    if (primary.key === 'create') {
      return <Button {...props} icon={<ArrowRightOutlined />} onClick={() => runSave({ then: 'keep' })}>{primary.label}</Button>
    }
    if (primary.key === 'start') {
      return <Button {...props} icon={<ArrowRightOutlined />} onClick={() => runSave({ next: 'in_progress' })}>{primary.label}</Button>
    }
    if (primary.key === 'complete') {
      return <Button {...props} icon={<CheckOutlined />} onClick={() => runSave({ then: 'complete' })}>{primary.label}</Button>
    }
    if (primary.key === 'returned') {
      return (
        <Popconfirm title={primary.confirm} okText="Xác nhận" cancelText="Không" onConfirm={() => runSave({ next: 'returned' })}>
          <Button {...props} icon={<CheckOutlined />}>{primary.label}</Button>
        </Popconfirm>
      )
    }
    return null
  })()

  const footer = (
    <FormDrawerFooter
      summary={!isCreate ? (
        <StaffingFooterSummary
          checked={dailyStaffingChecked}
          startDate={receiveDate}
          endDate={staffingEndDate || receiveDate}
        />
      ) : null}
    >
      {!isMobile && <Button onClick={onClose}>Đóng</Button>}
      {canEdit && !isCancelled && !isReturned && (
        <>
          {!isCreate && (
            <Dropdown
              trigger={['click']}
              menu={{ items: [{ key: 'cancel', danger: true, icon: <StopOutlined />, label: 'Hủy phiếu' }], onClick: confirmCancel }}
            >
              <Button icon={<MoreOutlined />} aria-label="Thao tác khác" />
            </Dropdown>
          )}
          <Button
            type={primaryButton ? 'default' : 'primary'}
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => runSave()}
          >
            Lưu
          </Button>
          {primaryButton}
        </>
      )}
      {canEdit && isReturned && !editingReturned && (
        <Button icon={<EditOutlined />} onClick={() => setEditingReturned(true)}>Chỉnh sửa</Button>
      )}
      {canEdit && isReturned && editingReturned && (
        <>
          <Button disabled={saving} onClick={cancelEditingReturned}>Hủy chỉnh sửa</Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => runSave()}>
            Lưu chỉnh sửa
          </Button>
        </>
      )}
    </FormDrawerFooter>
  )

  // Dải bước: hiện tại + việc tiếp theo; «Khi lưu» khi người phụ trách / lưới đổi bước
  const banner = (() => {
    if (isCreate) {
      return (
        <div className="repair-flow-banner">
          <b>Bước 1/5 · Tiếp nhận</b>
          <span className="repair-flow-next">Nhập thông tin thiết bị rồi «Lưu & phân công» để giao người ngay trong phiếu.</span>
        </div>
      )
    }
    if (isCancelled) return null
    const changed = draftFlow.step !== savedFlow.step
    return (
      <div className="repair-flow-banner">
        <b>{changed ? `Khi lưu: ${REPAIR_STEPS[draftFlow.step]}` : `Hiện tại: ${REPAIR_STEPS[savedFlow.step]}`}</b>
        <span className="repair-flow-next">{draftFlow.hint}</span>
      </div>
    )
  })()

  // Tóm tắt khối Tiếp nhận khi đã qua bước 1
  const v = form.getFieldsValue(true)
  const intakeSummary = (
    <div className="repair-intake-summary">
      <div className="repair-intake-main">
        {[v.equipment_name, v.model, v.serial_number].filter(Boolean).join(' · ') || '—'}
      </div>
      <div className="repair-intake-line">
        {[v.building_name, v.system_type_name, v.repair_location ? labelRepairLocation(v.repair_location) : null]
          .filter(Boolean).join(' · ')}
      </div>
      <div className="repair-intake-line">
        Bắt đầu {fmt(v.receive_date) || '—'} → kết thúc dự kiến {fmt(v.expected_return_date) || 'chưa hẹn'}
        {v.is_chargeable ? ` · Thu phí${v.estimated_cost ? ` ~${money(v.estimated_cost)} đ` : ''}` : ''}
      </div>
      {(v.phone || v.address) && (
        <div className="repair-intake-line">Khách: {[v.phone, v.address].filter(Boolean).join(' · ')}</div>
      )}
    </div>
  )

  const showResult = !isCreate && ['in_progress', 'completed', 'returned'].includes(status)
  const photoCanUpload = canEdit && !isCancelled && !(isReturned && !editingReturned)

  return (
    <Drawer
      title={titleNode}
      open={open}
      onClose={onClose}
      width={formDrawerWidth(isMobile, !isCreate)}
      destroyOnClose
      className="mnt-form-drawer"
      footer={footer}
      extra={
        !isCreate && currentRepair ? (
          <Space>
            <Button size="small" icon={<PrinterOutlined />} onClick={() => printRepairDetail(currentRepair)}>In</Button>
            <Button size="small" icon={<FileExcelOutlined />} onClick={() => exportRepairDetailExcel(currentRepair)}>
              Excel
            </Button>
          </Space>
        ) : null
      }
    >
      <Spin spinning={loadingDetail || saving}>
        {!isCreate && currentRepair?.id ? <SourceTaskStrip sourceType="repair" sourceId={currentRepair.id} /> : null}
        {!isCancelled && (
          <Steps
            size="small"
            current={isCreate ? 0 : Math.max(savedFlow.step, 0)}
            status={savedFlow.step === REPAIR_STEPS.length - 1 ? 'finish' : 'process'}
            items={stepItems}
            responsive={false}
            labelPlacement="vertical"
            className="repair-drawer-steps"
          />
        )}
        {banner}
        {!isCreate && currentRepair?.id ? <PlanBaselineInfo kind="repair" id={currentRepair.id} /> : null}
        {!isCreate && isDone ? <CompletionInfo kind="repair" id={currentRepair.id} /> : null}

        <Form form={form} layout="vertical" disabled={readOnly}>
          <FormSection
            className="repair-drawer-section"
            title="Tiếp nhận"
            description={isCreate
              ? 'Ngày nhận = lúc lưu phiếu'
              : `Nhận ${fmt(currentRepair?.created_at) || '—'}${currentRepair?.created_by_name ? ` · ${currentRepair.created_by_name}` : ''}`}
            extra={!isCreate && savedFlow.step >= 1 ? (
              <Button size="small" type="link" disabled={false} onClick={() => setIntakeOpen((o) => !o)}>
                {intakeOpen ? 'Thu gọn' : readOnly ? 'Xem đầy đủ' : 'Sửa thông tin'}
              </Button>
            ) : null}
          >
            {intakeCollapsed && intakeSummary}
            <div style={intakeCollapsed ? { display: 'none' } : undefined}>
              <Form.Item name="title" label="Tiêu đề" rules={[{ required: true, message: 'Nhập tiêu đề' }]}>
                <Input placeholder="VD: Sửa bơm tăng áp tầng hầm" />
              </Form.Item>

              <Form.Item name="customer_id" label="Khách hàng" tooltip={workSite.customerTip}>
                <CustomerSelect disabled={readOnly || workSite.customerLocked} onCustomer={workSite.onCustomer} />
              </Form.Item>
              <Form.Item name="site_id" hidden><Input /></Form.Item>

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="building_name"
                    label="Công trình"
                    rules={[{ required: true, message: 'Chọn hoặc nhập công trình' }]}
                    extra={workSite.siteHint}
                    tooltip="Gõ để tìm công trình trong danh mục; khách lẻ nhập tên khách."
                  >
                    <SiteNameInput ws={workSite} disabled={readOnly} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="system_type_name"
                    label="Hệ thống"
                    rules={[{ required: true, message: 'Chọn hoặc nhập hệ thống' }]}
                  >
                    <NameSuggestField
                      options={systemOptions}
                      placeholder="Tìm trong danh sách hoặc nhập mới"
                      disabled={readOnly}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item name="equipment_id" hidden><Input /></Form.Item>
              <CatalogEquipmentField form={form} siteId={siteIdWatch} disabled={readOnly} />
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="equipment_name"
                    label="Thiết bị"
                    rules={[{ required: true, message: 'Nhập tên thiết bị' }]}
                    extra={serialMissing ? 'Thiết bị quan trọng — nên nhập Serial (mục «Model, serial…» bên dưới).' : null}
                  >
                    <Input placeholder="Tên thiết bị" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="repair_location" label="Nơi sửa chữa">
                    <Select allowClear options={REPAIR_LOCATION_OPTIONS} placeholder="Chọn nơi SC" />
                  </Form.Item>
                </Col>
              </Row>

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="receive_date"
                    label="Bắt đầu"
                    rules={[{ required: true, message: 'Chọn ngày bắt đầu' }]}
                    tooltip="Lúc bắt tay vào sửa — lưới phân công, Lịch công tác và KPI tính từ đây."
                  >
                    <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="expected_return_date" label="Kết thúc dự kiến">
                    <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                  </Form.Item>
                </Col>
              </Row>
              <DurationDaysField startName="receive_date" endName="expected_return_date" kind="repair" sourceId={currentRepair?.id} />

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item name="phone" label="Số điện thoại khách">
                    <Input placeholder="Liên hệ khi trả thiết bị" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="address" label="Địa chỉ">
                    <Input />
                  </Form.Item>
                </Col>
              </Row>

              <Row gutter={12} align="middle">
                <Col xs={12} sm={6}>
                  <Form.Item name="warranty_status" label="Bảo hành" initialValue="unknown">
                    <Select options={WARRANTY_OPTIONS} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6}>
                  <Form.Item name="is_chargeable" label="Tính phí" valuePropName="checked">
                    <Switch checkedChildren="Có" unCheckedChildren="Không" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  {isChargeable && (
                    <Form.Item
                      name="estimated_cost"
                      label="Chi phí dự kiến"
                      rules={[{ required: true, message: 'Nhập chi phí dự kiến' }]}
                    >
                      <InputNumber
                        style={{ width: '100%' }}
                        min={0}
                        formatter={money}
                        parser={(x) => x.replace(/,/g, '')}
                        placeholder="VNĐ"
                      />
                    </Form.Item>
                  )}
                </Col>
              </Row>

              <Collapse
                ghost
                items={[
                  {
                    key: 'more',
                    label: serialMissing ? 'Model, serial, mô tả chi tiết — nên nhập Serial' : 'Model, serial, mô tả chi tiết (tuỳ chọn)',
                    children: (
                      <>
                        <Row gutter={12}>
                          <Col xs={24} sm={12}>
                            <Form.Item name="model" label="Model"><Input /></Form.Item>
                          </Col>
                          <Col xs={24} sm={12}>
                            <Form.Item name="serial_number" label="Serial"><Input /></Form.Item>
                          </Col>
                        </Row>
                        <Form.Item name="description" label="Mô tả chi tiết">
                          <TextArea rows={3} placeholder="Mô tả hư hỏng / yêu cầu" />
                        </Form.Item>
                      </>
                    ),
                  },
                ]}
              />
            </div>
            <div style={{ marginTop: 12 }}>
              <RepairPhotos
                repairId={currentRepair?.id}
                photos={photos}
                groups={['before']}
                canUpload={photoCanUpload}
                compact={intakeCollapsed}
              />
            </div>
          </FormSection>

          {!isCreate && (
            <FormSection
              className="repair-drawer-section"
              title="Phân công"
              description={receiveDate
                ? `${dayjs(receiveDate).format('DD/MM')} → ${dayjs(staffingEndDate || receiveDate).format('DD/MM/YYYY')}`
                : 'Nhập ngày Bắt đầu ở khối Tiếp nhận để lập phân công theo ngày'}
            >
              {!isDone && !isCancelled ? (
                <Form.Item
                  name="execution_mode"
                  label="Chế độ thực hiện"
                  tooltip="Xử lý ngay: khung giờ thực hiện có phần ngoài giờ hành chính → tự tạo phiếu OT (duyệt sau). Lên lịch: hủy phiếu OT đó. Không chọn = giữ nguyên."
                >
                  <Radio.Group
                    optionType="button"
                    options={[
                      { value: 'urgent', label: '⚡ Xử lý ngay' },
                      { value: 'scheduled', label: '📅 Lên lịch' },
                    ]}
                  />
                </Form.Item>
              ) : null}
              <Form.Item name="leader_id" label="Người phụ trách">
                <Select
                  allowClear={!lockOwnLeader}
                  showSearch
                  disabled={lockOwnLeader}
                  optionFilterProp="label"
                  placeholder="Chọn người phụ trách"
                  options={mergeAssigneeSelectOptions(
                    lockOwnLeader
                      ? [{ id: currentUser.id, full_name: currentUser.full_name || currentUser.username }]
                      : leaderUsers,
                    leaderSelectedId != null ? [leaderSelectedId] : [],
                    nameHintsFromIdsAndNames(
                      leaderSelectedId != null ? [leaderSelectedId] : [],
                      leaderSelectedName ? [leaderSelectedName] : [],
                    ),
                  )}
                />
              </Form.Item>

              <AssignmentDailyStaffingGrid
                key={`repair-${currentRepair.id}`}
                startDate={receiveDate}
                endDate={staffingEndDate || receiveDate}
                users={formUsers}
                checked={dailyStaffingChecked}
                onChange={setDailyStaffingChecked}
                canEdit={!readOnly}
                otSource={{ sourceType: 'repair', sourceId: currentRepair.id }}
                busyCheck={readOnly ? null : { exclude: { kind: 'repair', id: currentRepair.id } }}
              />
            </FormSection>
          )}

          {showResult && (
            <FormSection
              className="repair-drawer-section"
              title={isDone ? 'Kết quả' : 'Thực hiện'}
              tooltip={isDone ? null : 'Báo cáo và ảnh lưu cùng Bảng công việc — kỹ thuật gửi ảnh qua Telegram cũng hiện ở đây.'}
            >
              {isDone && (
                <Row gutter={12}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="actual_return_date"
                      label="Hoàn thành lúc"
                      tooltip="Giờ thực tế đã xác nhận — chỉ sửa khi nhập sai."
                    >
                      <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    {isReturned && returnedInfo?.returned_at ? (
                      <Form.Item label="Đã trả khách">
                        <div>
                          {fmt(returnedInfo.returned_at)}{returnedInfo.by ? ` · ${returnedInfo.by}` : ''}
                        </div>
                      </Form.Item>
                    ) : null}
                  </Col>
                </Row>
              )}
              {isChargeable && (
                <Form.Item name="actual_cost" label="Chi phí thực tế">
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    formatter={money}
                    parser={(x) => x.replace(/,/g, '')}
                    placeholder="VNĐ"
                  />
                </Form.Item>
              )}
              {isChargeable && costGapPercent != null && (
                <Form.Item
                  name="cost_diff_reason"
                  label="Lý do chênh lệch giá"
                  tooltip={`Thực thu lệch chi phí dự kiến hơn ${costThreshold}% thì phải ghi lý do`}
                  extra={`Thực thu ${costGapPercent > 0 ? 'cao' : 'thấp'} hơn dự kiến ${Math.abs(costGapPercent)}%`}
                  rules={[{ required: costReasonRequired, whitespace: true, message: 'Ghi lý do chênh lệch giá' }]}
                >
                  <TextArea rows={2} maxLength={500} placeholder="vd. Thay thêm linh kiện, khách đồng ý báo giá mới" />
                </Form.Item>
              )}
              <Form.Item name="technical_report" label="Báo cáo kỹ thuật">
                <TextArea rows={3} placeholder="Nguyên nhân / cách xử lý" />
              </Form.Item>
              <RepairPhotos
                repairId={currentRepair.id}
                photos={photos}
                groups={['during', 'after']}
                canUpload={photoCanUpload}
              />
            </FormSection>
          )}
        {workSite.modal}
      </Form>
      </Spin>
    </Drawer>
  )
}
