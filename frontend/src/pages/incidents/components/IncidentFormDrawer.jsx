import { useEffect, useMemo, useState } from 'react'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import {
  Button,
  Checkbox,
  Col,
  Drawer,
  Form,
  Input,
  Radio,
  Row,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
  Upload,
  message,
  Spin,
} from 'antd'

const EXECUTION_MODE_OPTIONS = [
  { value: 'urgent', label: '⚡ Xử lý ngay' },
  { value: 'scheduled', label: '📅 Lên lịch' },
]
import {
  SaveOutlined,
  ArrowRightOutlined,
  FilePdfOutlined,
  UploadOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { useAuthStore } from '../../../store/authStore'
import { isTechnicianRole } from '../../../utils/permissions'
import api from '../../../utils/api'
import { loadSiteOptions } from '../../../components/customers/siteOptions'
import {
  colorIncidentStatus,
  labelIncidentStatus,
} from '../../../constants/incidentRepairLabels'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'
import { formDrawerWidth, StaffingFooterSummary } from '../../assignments/components/staffingGridParts'
import { DateTimeField, ExportMenu, FormDrawerFooter, FormSection } from '../../../components/ui'
import StepProgress from '../../../components/workQueue/StepProgress'
import { INCIDENT_STEPS, incidentStep } from '../incidentQueueModel'
import {
  enumerateTaskDates,
  gridToDaysPayload,
  daysToCheckedMap,
  seedCheckedForRange,
  unionUserIdsFromChecked,
  hasAnyDailyAssignment,
  pruneCheckedToDates,
  inferShiftForWorkDate,
} from '../../assignments/staffingUtils'
import {
  mergeAssigneeSelectOptions,
  nameHintsFromIdsAndNames,
} from '../../../utils/assigneeSelectOptions'
import { printIncidentDetail, exportIncidentDetailExcel } from '../exportHelpers'
import { openIncidentConfirmationPdf } from '../openConfirmationPdf'
import {
  INCIDENT_STATUS_STEP,
  PRIORITY_OPTIONS,
  buildIncidentPayload,
  digitsOnlyPhone,
  getApiErrorMessage,
  getEquipmentIds,
} from '../utils'
import { INCIDENT_ASSIGN_STATUS_OPTIONS } from '../../../constants/incidentRepairLabels'
import {
  DEFAULT_INCIDENT_SITE_SOURCES,
  INCIDENT_SITE_SOURCES,
  buildIncidentSiteOptions,
  siteKeyFromBuildingId,
} from '../incidentSiteOptions'
import RepairPhotos from '../../repairs/components/RepairPhotos'
import { equipmentLabel, isCriticalEquipment } from '../../../utils/criticalEquipment'
import { useRepairPhotos } from '../../repairs/hooks/useRepairPhotos'
import { focusFirstError, setFieldError } from '../../../utils/formErrors'

const { TextArea } = Input
const { Text } = Typography

function statusToStep(status) {
  return INCIDENT_STATUS_STEP[status] ?? 0
}

// Ảnh lúc ghi nhận = ảnh hiện trường giai đoạn «Trước» của Bảng công việc (WorkPhoto source 'incident')
const INTAKE_PHOTO_GROUPS = ['before']
const INTAKE_PHOTO_LABELS = { before: 'Ảnh hiện trường lúc ghi nhận (Trước)' }

const RESULT_STATUS_OPTIONS = [
  { value: 'resolved', label: 'Hoàn thành' },
  { value: 'closed', label: 'Đã đóng' },
]

export default function IncidentFormDrawer({
  open,
  form,
  selectedIncident,
  loadingDetail = false,
  buildings = [],
  constructionWorks = [],
  projects = [],
  formSystemTypeOptions = [],
  equipmentOptions = [],
  users = [],
  leaderUsers = [],
  /** Người phụ trách điền sẵn khi mở từ thanh «Gợi ý giao việc» (chỉ khi phiếu chưa có người) */
  prefill = null,
  canEdit = true,
  selectedBuildingInForm,
  selectedSystemTypeInForm,
  onClose,
  onSiteChange,
  onSystemChange,
  saveIntake,
  saveAssign,
  saveComplete,
  onSaved,
}) {
  const isMobile = useIsMobile()
  const currentUser = useAuthStore((state) => state.user)
  const lockOwnLeader = isTechnicianRole(currentUser)
  const [saving, setSaving] = useState(false)
  const [activeStep, setActiveStep] = useState(0)
  const [currentIncident, setCurrentIncident] = useState(null)
  // Liên hệ / địa chỉ theo công trình (thiếu thì của khách hàng) — /site-options/, nhớ 5 phút
  const [siteFills, setSiteFills] = useState(null)
  useEffect(() => {
    if (!open) return
    loadSiteOptions()
      .then((d) => setSiteFills(new Map(d.sites.map((s) => [s.id, s.fill]).filter(([, f]) => f))))
      .catch(() => {})
  }, [open])
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())
  const [pdfFile, setPdfFile] = useState(null)
  const [siteSources, setSiteSources] = useState(() => [...DEFAULT_INCIDENT_SITE_SOURCES])
  const photos = useRepairPhotos(currentIncident?.id || null, '/incidents')

  const executionStart = Form.useWatch('execution_start', form)
  const executionEnd = Form.useWatch('execution_end', form)
  const leaderId = Form.useWatch('leader_id', form)
  const selectedSiteKey = Form.useWatch('site_key', form)
  const assignStatus = Form.useWatch('assign_status', form)
  const equipmentIdsWatch = Form.useWatch('equipment_ids', form)
  // F3: thiết bị quan trọng đã chọn mà danh mục chưa có serial → gợi ý bổ sung ở trang Thiết bị
  const criticalNoSerial = useMemo(() => {
    const ids = new Set(equipmentIdsWatch || [])
    return equipmentOptions
      .filter((eq) => ids.has(eq.id) && isCriticalEquipment(eq.name) && !String(eq.serial_number || '').trim())
      .map((eq) => eq.name)
  }, [equipmentIdsWatch, equipmentOptions])

  const isCreate = !currentIncident?.id
  const status = currentIncident?.status || 'open'
  const workflowStep = isCreate ? 0 : statusToStep(status)
  const isCompleted = ['resolved', 'closed'].includes(status)

  const fillFormFromIncident = (source) => {
    const buildingId = source.building || source.building_id || null
    form.setFieldsValue({
      title: source.title || '',
      site_key: siteKeyFromBuildingId(buildingId),
      building_id: buildingId,
      construction_work_id: undefined,
      project_id: undefined,
      system_type_id: source.system_type || source.system_type_id || null,
      equipment_ids: getEquipmentIds(source),
      address: source.address || source.building_address || '',
      contact_person: source.contact_person || '',
      contact_phone: source.contact_phone || '',
      error_description: source.error_description || '',
      priority: source.priority || 'medium',
      leader_id: lockOwnLeader
        ? currentUser.id
        : source.leader || source.leader_id || undefined,
      execution_start: source.execution_start ? dayjs(source.execution_start) : undefined,
      execution_end: source.execution_end ? dayjs(source.execution_end) : undefined,
      user_ids: Array.isArray(source.assigned_user_ids) ? source.assigned_user_ids : [],
      assign_status: ['resolved', 'closed'].includes(source.status)
        ? source.status
        : source.status === 'in_progress'
          ? 'in_progress'
          : 'pending',
      solution: source.solution || '',
      root_cause: source.root_cause || '',
      result_status: ['resolved', 'closed'].includes(source.status) ? source.status : 'resolved',
    })
  }

  useEffect(() => {
    if (!open) return
    setPdfFile(null)
    photos.clearPending()
    setSiteSources([...DEFAULT_INCIDENT_SITE_SOURCES])
    if (!selectedIncident?.id) {
      setCurrentIncident(null)
      form.resetFields()
      // Không chọn sẵn mức độ: người ghi nhận phải chọn (hạn xử lý tính theo mức độ)
      form.setFieldsValue({ priority: undefined, result_status: 'resolved' })
      setActiveStep(0)
      setDailyStaffingChecked(new Map())
      if (prefill?.building_id) {
        // Lộ trình E11: «Tạo việc xử lý gốc» — điền sẵn công trình + hệ thống + mô tả, sinh mã như khi chọn công trình
        const siteKey = siteKeyFromBuildingId(prefill.building_id)
        form.setFieldsValue({
          site_key: siteKey,
          building_id: prefill.building_id,
          system_type_id: prefill.system_type_id || null,
          error_description: prefill.error_description || '',
          priority: prefill.priority || 'high',
        })
        onSiteChange?.({ name: prefill.building_name || '', buildingId: prefill.building_id })
      }
      return
    }
    setCurrentIncident(selectedIncident)
    fillFormFromIncident(selectedIncident)
    setActiveStep(statusToStep(selectedIncident.status))

    const execStart = selectedIncident.execution_start ? dayjs(selectedIncident.execution_start) : null
    const execEnd = selectedIncident.execution_end ? dayjs(selectedIncident.execution_end) : execStart
    if (execStart) {
      const cols = enumerateTaskDates(execStart, execEnd || execStart)
      setDailyStaffingChecked(
        seedCheckedForRange(selectedIncident.assigned_user_ids || [], cols, (d) =>
          inferShiftForWorkDate(d, execStart, execEnd),
        ),
      )
      api
        .get(`/incidents/${selectedIncident.id}/daily-staffing/`)
        .then((res) => {
          const days = res?.data?.days
          const hasDaily = Array.isArray(days) && days.some(
            (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
          )
          if (hasDaily) {
            setDailyStaffingChecked(daysToCheckedMap(days, { rangeStart: execStart, rangeEnd: execEnd }))
          }
        })
        .catch(() => {})
    } else {
      setDailyStaffingChecked(new Map())
    }
    // Chỉ đồng bộ lại từ selectedIncident khi drawer vừa mở — tránh việc onSaved cập nhật
    // selectedIncident ở component cha (sau khi lưu) làm effect này chạy lại và ghi đè
    // activeStep / dữ liệu form đang thao tác dở trong lúc drawer vẫn đang mở.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Giữ ca trong giao khoảng ngày mới khi đổi thời gian thực hiện
  useEffect(() => {
    if (!open) return
    const cols = enumerateTaskDates(executionStart, executionEnd || executionStart)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, executionStart, executionEnd])

  // Tiến độ (4 bước như hàng đợi, theo trạng thái đã lưu) tách khỏi việc chọn khối để sửa
  const currentStep = isCreate ? 0 : incidentStep(status)
  // Bước sau khi bấm lưu ở khối đang mở (chỉ để nhắc, không đổi luật lưu)
  const previewStep = isCreate || isCompleted
    ? currentStep
    : activeStep === 1
      ? (assignStatus === 'in_progress' ? 2 : 1)
      : activeStep === 2 ? 3 : currentStep
  const stepCaption = (step) => `Bước ${step + 1}/${INCIDENT_STEPS.length} · ${INCIDENT_STEPS[step]}`
  const sectionOptions = useMemo(
    () => ['Thông tin', 'Phân công', 'Kết quả'].map((label, index) => ({
      label: `${index + 1}. ${label}`,
      value: index,
      // Chỉ mở khối đã tới (cùng luật cũ: step <= workflowStep), kể cả khối vừa chuyển sang sau khi lưu
      disabled: isCreate ? index > 0 : index > Math.max(workflowStep, activeStep),
    })),
    [isCreate, workflowStep, activeStep],
  )

  const siteOptions = useMemo(() => {
    const options = buildIncidentSiteOptions({
      buildings,
      constructionWorks,
      projects,
      sources: siteSources,
      siteFills,
    })
    // Khi sửa: đảm bảo công trình hiện tại vẫn có trong list dù filter nguồn đang tắt Bảo trì
    if (!isCreate && currentIncident) {
      const buildingId = currentIncident.building || currentIncident.building_id
      const key = siteKeyFromBuildingId(buildingId)
      if (key && !options.some((o) => o.value === key)) {
        options.unshift({
          value: key,
          label: currentIncident.building_name || `Công trình #${buildingId}`,
          source: 'maintenance',
          buildingId,
          name: currentIncident.building_name || '',
          address: currentIncident.address || currentIncident.building_address || '',
          contact_person: currentIncident.contact_person || '',
          contact_phone: currentIncident.contact_phone || '',
          constructionWorkId: null,
          projectId: null,
        })
      }
    }
    return options
  }, [buildings, constructionWorks, projects, siteSources, siteFills, isCreate, currentIncident])

  // Khách hàng theo công trình đang chọn (chỉ xem — sự cố không có ô khách hàng riêng)
  const selectedSite = siteOptions.find((o) => o.value === selectedSiteKey) || null
  const siteCustomer = selectedSite?.customer || (!isCreate ? currentIncident?.customer : null) || null
  const siteCustomerHint = selectedSiteKey ? (
    siteCustomer
      ? <span>Khách hàng: <b>{siteCustomer.name}</b> · {siteCustomer.code}</span>
      : 'Công trình chưa gắn khách hàng (gắn ở trang Khách hàng)'
  ) : null

  const handleSiteSourcesChange = (nextSources) => {
    if (!Array.isArray(nextSources) || nextSources.length === 0) {
      message.warning('Chọn ít nhất một nguồn công trình')
      return
    }
    setSiteSources(nextSources)
    const currentKey = form.getFieldValue('site_key')
    if (currentKey && !buildIncidentSiteOptions({
      buildings,
      constructionWorks,
      projects,
      sources: nextSources,
    }).some((o) => o.value === currentKey)) {
      form.setFieldsValue({
        site_key: undefined,
        building_id: undefined,
        construction_work_id: undefined,
        project_id: undefined,
        address: undefined,
        contact_person: undefined,
        contact_phone: undefined,
      })
      if (isCreate) form.setFieldsValue({ title: undefined })
      onSiteChange?.(null)
    }
  }

  const runSaveIntake = async ({ advance = false } = {}) => {
    const fields = [
      'site_key', 'building_id', 'construction_work_id', 'project_id',
      'system_type_id', 'title', 'error_description', 'priority',
      'equipment_ids', 'address', 'contact_person', 'contact_phone',
    ]
    try {
      const values = await form.validateFields(fields)
      if (!values.building_id && !values.construction_work_id && !values.project_id) {
        setFieldError(form, 'site_key', 'Vui lòng chọn công trình')
        return
      }
      setSaving(true)
      const payload = buildIncidentPayload(values)
      const saved = await saveIntake(currentIncident?.id || null, payload)
      setCurrentIncident(saved)
      // Ảnh chọn khi phiếu chưa tạo → đẩy lên phiếu vừa tạo (phiếu đã có thì ảnh đã lưu ngay khi chọn)
      if (saved?.id && photos.pending.length) await photos.flushPending(saved.id)
      onSaved?.(saved)
      message.success(isCreate ? 'Đã ghi nhận sự cố' : 'Đã cập nhật thông tin sự cố')
      if (advance) {
        setActiveStep(1)
      } else {
        onClose?.()
      }
    } catch (error) {
      if (error?.errorFields) {
        focusFirstError(form, error)
        return
      }
      console.error('[IncidentFormDrawer] saveIntake:', error)
      message.error(getApiErrorMessage(error, 'Có lỗi xảy ra khi lưu sự cố'))
    } finally {
      setSaving(false)
    }
  }

  const runSaveAssign = async ({ advance = false } = {}) => {
    if (!currentIncident?.id) return
    try {
      const fieldsToValidate = isCompleted
        ? ['leader_id', 'execution_start', 'execution_end']
        : ['leader_id', 'execution_start', 'execution_end', 'assign_status', 'execution_mode']
      const values = await form.validateFields(fieldsToValidate)
      setSaving(true)
      // Nhân viên = toàn bộ người trên lưới Phân công theo ngày (kể cả trùng Người phụ trách)
      const userIds = unionUserIdsFromChecked(dailyStaffingChecked)
      const payload = {
        leader_id: values.leader_id,
        execution_start: values.execution_start
          ? values.execution_start.format('YYYY-MM-DDTHH:mm:ss')
          : null,
        execution_end: values.execution_end
          ? values.execution_end.format('YYYY-MM-DDTHH:mm:ss')
          : null,
        user_ids: userIds,
        // Sự cố đã hoàn thành/đóng: không gửi status để backend giữ nguyên resolved/closed
        ...(isCompleted
          ? {}
          : { status: values.assign_status || 'pending', execution_mode: values.execution_mode || 'urgent' }),
      }
      // Luôn gửi days để backend ghi đúng lưới (kể cả khi chỉ có Người phụ trách trên lưới)
      const dateCols = enumerateTaskDates(
        values.execution_start,
        values.execution_end || values.execution_start,
      )
      const rowIds = unionUserIdsFromChecked(dailyStaffingChecked)
      payload.days = gridToDaysPayload(dateCols, rowIds, dailyStaffingChecked)
        .filter((d) => (d.user_ids || []).length > 0)

      // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
      const reasonHeaders = await confirmStaffingRemoval({
        loadBefore: async () => (await api.get(`/incidents/${currentIncident.id}/daily-staffing/`))?.data?.days,
        afterDays: payload.days,
        nameOf: nameLookup(users, leaderUsers),
      })
      if (reasonHeaders === null) return
      const result = await saveAssign(currentIncident.id, payload, { headers: reasonHeaders })
      const updated = result?.incident || result
      setCurrentIncident(updated)
      onSaved?.(updated)

      // Reload lưới từ API để xác nhận đã ghi (tránh state lệch sau lưu)
      try {
        const start = values.execution_start
        const end = values.execution_end || values.execution_start
        const res = await api.get(`/incidents/${currentIncident.id}/daily-staffing/`)
        const days = res?.data?.days
        const hasDaily = Array.isArray(days) && days.some(
          (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
        )
        if (hasDaily) {
          setDailyStaffingChecked(daysToCheckedMap(days, { rangeStart: start, rangeEnd: end }))
        } else if (!hasAnyDailyAssignment(dailyStaffingChecked)) {
          setDailyStaffingChecked(new Map())
        }
      } catch {
        // giữ state local nếu reload fail
      }

      message.success(isCompleted ? 'Đã cập nhật thông tin phân công' : 'Đã phân công xử lý sự cố')
      if (advance && !isCompleted) {
        setActiveStep(2)
      } else {
        onClose?.()
      }
    } catch (error) {
      if (error?.errorFields) {
        focusFirstError(form, error)
        return
      }
      console.error('[IncidentFormDrawer] saveAssign:', error)
      message.error(getApiErrorMessage(error, 'Có lỗi xảy ra khi phân công'))
    } finally {
      setSaving(false)
    }
  }

  const runSaveComplete = async () => {
    if (!currentIncident?.id) return
    try {
      const values = await form.validateFields(['solution', 'root_cause', 'result_status'])
      setSaving(true)
      let payload
      if (pdfFile) {
        payload = new FormData()
        payload.append('solution', values.solution || '')
        if (values.root_cause) payload.append('root_cause', values.root_cause)
        payload.append('status', values.result_status || 'resolved')
        payload.append('customer_confirmation_pdf', pdfFile)
      } else {
        payload = {
          solution: values.solution || '',
          root_cause: values.root_cause || '',
          status: values.result_status || 'resolved',
        }
      }
      const updated = await saveComplete(currentIncident.id, payload)
      setCurrentIncident(updated)
      onSaved?.(updated)
      message.success('Đã hoàn tất xử lý sự cố')
      onClose?.()
    } catch (error) {
      if (error?.errorFields) {
        focusFirstError(form, error)
        return
      }
      console.error('[IncidentFormDrawer] saveComplete:', error)
      message.error(getApiErrorMessage(error, 'Có lỗi xảy ra khi lưu kết quả'))
    } finally {
      setSaving(false)
    }
  }

  const titleNode = (
    <Space wrap>
      <span>{isCreate ? 'Ghi nhận sự cố mới' : (currentIncident?.title || 'Sửa sự cố')}</span>
      {status === 'closed' && (
        <Tag color={colorIncidentStatus(status)}>{labelIncidentStatus(status)}</Tag>
      )}
    </Space>
  )

  const footer = (
    <FormDrawerFooter
      summary={activeStep === 1 ? (
        <StaffingFooterSummary
          checked={dailyStaffingChecked}
          startDate={executionStart}
          endDate={executionEnd || executionStart}
        />
      ) : null}
    >
      <Button onClick={onClose} disabled={saving}>Hủy</Button>
      {canEdit && activeStep === 0 && (
        <>
          <Button
            type={isCreate ? 'default' : 'primary'}
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => runSaveIntake({ advance: false })}
          >
            {isCreate ? 'Ghi nhận' : 'Lưu'}
          </Button>
          <Button
            type="primary"
            icon={<ArrowRightOutlined />}
            loading={saving}
            onClick={() => runSaveIntake({ advance: true })}
          >
            Lưu &amp; sang Phân công
          </Button>
        </>
      )}
      {canEdit && activeStep === 1 && (
        <>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => runSaveAssign({ advance: false })}
          >
            {isCompleted ? 'Lưu' : 'Lưu phân công'}
          </Button>
          {!isCompleted && (
            <Button
              type="primary"
              icon={<ArrowRightOutlined />}
              loading={saving}
              onClick={() => runSaveAssign({ advance: true })}
            >
              Lưu &amp; sang Kết quả
            </Button>
          )}
        </>
      )}
      {canEdit && activeStep === 2 && (
        <Button
          type="primary"
          icon={<CheckCircleOutlined />}
          loading={saving}
          onClick={runSaveComplete}
        >
          Hoàn tất
        </Button>
      )}
    </FormDrawerFooter>
  )

  return (
    <Drawer
      title={titleNode}
      open={open}
      onClose={onClose}
      width={formDrawerWidth(isMobile, activeStep === 1)}
      destroyOnClose
      className="incident-form-drawer mnt-form-drawer"
      footer={footer}
      extra={
        currentIncident?.id ? (
          <ExportMenu
            items={[
              { key: 'excel', label: 'Xuất Excel', onClick: () => exportIncidentDetailExcel(currentIncident) },
              { key: 'pdf', label: 'Xuất PDF', onClick: () => printIncidentDetail(currentIncident) },
              { key: 'print', label: 'In', onClick: () => printIncidentDetail(currentIncident) },
            ]}
          />
        ) : null
      }
    >
      <Spin spinning={loadingDetail || saving}>
        <div className="incident-form-steps">
          <StepProgress steps={INCIDENT_STEPS} current={currentStep} showLabels />
          <div className="incident-form-steps-caption">
            {isCreate ? (
              <strong>Khi lưu: {stepCaption(0)}</strong>
            ) : (
              <>
                <strong>Hiện tại: {stepCaption(currentStep)}</strong>
                {canEdit && previewStep !== currentStep && <span> → Khi lưu: {stepCaption(previewStep)}</span>}
              </>
            )}
          </div>
          {!isCreate && (
            <Segmented
              block
              className="incident-form-sections"
              value={activeStep}
              onChange={setActiveStep}
              options={sectionOptions}
            />
          )}
        </div>

        <Form form={form} layout="vertical" className="incident-form" disabled={!canEdit}>
          {activeStep === 0 && (
            <FormSection className="incident-drawer-section" step={1} title="Thông tin sự cố">
              <Form.Item
                name="title"
                label="Mã Sự Cố"
                rules={[{ required: true, message: 'Vui lòng chọn công trình để tạo mã sự cố' }]}
                tooltip={
                  !isCreate
                    ? 'Mã sự cố đã được tạo khi ghi nhận.'
                    : 'Mã tự động theo công trình: [Viết tắt]-[Năm]-[STT].'
                }
              >
                <Input
                  placeholder="Chọn công trình để tự tạo mã"
                  readOnly
                  disabled={isCreate && !selectedSiteKey}
                />
              </Form.Item>

              <Row gutter={12}>
                <Col span={24}>
                  <Form.Item label="Nguồn công trình" style={{ marginBottom: 8 }}>
                    <Checkbox.Group
                      options={INCIDENT_SITE_SOURCES}
                      value={siteSources}
                      onChange={handleSiteSourcesChange}
                      disabled={!canEdit}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="building_id" hidden>
                    <Input />
                  </Form.Item>
                  <Form.Item name="construction_work_id" hidden>
                    <Input />
                  </Form.Item>
                  <Form.Item name="project_id" hidden>
                    <Input />
                  </Form.Item>
                  <Form.Item
                    name="site_key"
                    label="Công trình"
                    rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
                    extra={siteCustomerHint}
                  >
                    <Select
                      placeholder={
                        siteSources.length === 0
                          ? 'Chọn ít nhất một nguồn công trình'
                          : 'Chọn công trình'
                      }
                      onChange={(siteKey) => {
                        const site = siteOptions.find((o) => o.value === siteKey) || null
                        form.setFieldsValue({
                          building_id: site?.buildingId ?? undefined,
                          construction_work_id: site?.constructionWorkId ?? undefined,
                          project_id: site?.projectId ?? undefined,
                          address: site?.address || undefined,
                          contact_person: site?.contact_person || undefined,
                          contact_phone: site?.contact_phone || undefined,
                        })
                        onSiteChange?.(site)
                      }}
                      showSearch
                      optionFilterProp="label"
                      options={siteOptions}
                      disabled={siteSources.length === 0}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    name="system_type_id"
                    label="Hệ thống"
                    rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
                  >
                    <Select
                      placeholder="Chọn hệ thống"
                      onChange={onSystemChange}
                      disabled={formSystemTypeOptions.length === 0}
                      showSearch
                      optionFilterProp="label"
                      options={formSystemTypeOptions.map((s) => ({ value: s.id, label: s.name }))}
                    />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item
                    name="equipment_ids"
                    label="Thiết bị (nếu có)"
                    tooltip="Chọn từ danh mục Thiết bị của công trình + hệ thống — lịch sử sự cố gắn với từng thiết bị."
                    extra={criticalNoSerial.length
                      ? `${criticalNoSerial.join(', ')} chưa có serial trong danh mục — nên bổ sung ở trang Thiết bị.`
                      : null}
                  >
                    <Select
                      mode="multiple"
                      placeholder={
                        !selectedBuildingInForm || !selectedSystemTypeInForm
                          ? 'Chọn công trình và hệ thống trước'
                          : equipmentOptions.length === 0
                            ? 'Không có thiết bị cho hệ thống này'
                            : 'Chọn thiết bị liên quan'
                      }
                      disabled={
                        !selectedBuildingInForm
                        || !selectedSystemTypeInForm
                        || equipmentOptions.length === 0
                      }
                      optionFilterProp="label"
                      options={equipmentOptions.map((eq) => ({
                        value: eq.id,
                        label: equipmentLabel(eq),
                      }))}
                    />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item name="address" label="Địa chỉ">
                    <Input placeholder="Địa chỉ hiện trường" />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="contact_person" label="Người liên hệ">
                    <Input placeholder="Tên người liên hệ" />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    name="contact_phone"
                    label="Số điện thoại"
                    normalize={(value) => digitsOnlyPhone(value)}
                  >
                    <Input placeholder="Số điện thoại liên hệ" inputMode="numeric" />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="error_description"
                label="Mô tả lỗi"
                rules={[{ required: true, message: 'Vui lòng mô tả lỗi' }]}
              >
                <TextArea rows={4} placeholder="Mô tả chi tiết lỗi gặp phải" />
              </Form.Item>
              <Form.Item
                name="priority"
                label="Mức độ"
                tooltip="Hạn xử lý tính theo mức độ: Khẩn cấp 4 giờ · Cao 8 giờ · Trung bình 24 giờ · Thấp 72 giờ."
                rules={[{ required: true, message: 'Chọn mức độ sự cố' }]}
              >
                <Select options={PRIORITY_OPTIONS} placeholder="Chọn mức độ" />
              </Form.Item>
              <Form.Item
                label="Ảnh hiện trường"
                tooltip={isCreate
                  ? 'Ảnh tải lên khi bấm Ghi nhận; hiện ở Bảng công việc, mục Ảnh hiện trường — giai đoạn Trước.'
                  : 'Ảnh lưu ngay khi chọn; hiện ở Bảng công việc, mục Ảnh hiện trường — giai đoạn Trước.'}
              >
                <RepairPhotos
                  repairId={currentIncident?.id || null}
                  basePath="/incidents"
                  photos={photos}
                  groups={INTAKE_PHOTO_GROUPS}
                  labels={INTAKE_PHOTO_LABELS}
                  canUpload={canEdit}
                  compact={isMobile}
                />
              </Form.Item>
            </FormSection>
          )}

          {activeStep === 1 && (
            <>
              <FormSection className="incident-drawer-section" step={2} title="Phụ trách & trạng thái">
                <Row gutter={12}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="leader_id"
                      label="Người phụ trách"
                      rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
                    >
                      <Select
                        placeholder="Chọn người phụ trách"
                        showSearch
                        disabled={lockOwnLeader}
                        optionFilterProp="label"
                        options={mergeAssigneeSelectOptions(
                          lockOwnLeader
                            ? [{ id: currentUser.id, full_name: currentUser.full_name || currentUser.username }]
                            : leaderUsers,
                          leaderId != null ? [leaderId] : [],
                          nameHintsFromIdsAndNames(
                            currentIncident?.leader ? [currentIncident.leader] : [],
                            currentIncident?.leader_name ? [currentIncident.leader_name] : [],
                          ),
                        )}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    {isCompleted ? (
                      <Form.Item label="Trạng thái">
                        <Tag color={colorIncidentStatus(status)}>{labelIncidentStatus(status)}</Tag>
                        <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
                          Sự cố đã hoàn tất — lưu phân công sẽ không đổi trạng thái này.
                        </Text>
                      </Form.Item>
                    ) : (
                      <Form.Item
                        name="assign_status"
                        label="Trạng thái"
                        rules={[{ required: true, message: 'Vui lòng chọn trạng thái' }]}
                        initialValue="pending"
                      >
                        <Select options={INCIDENT_ASSIGN_STATUS_OPTIONS} placeholder="Chọn trạng thái" />
                      </Form.Item>
                    )}
                  </Col>
                  {!isCompleted ? (
                    <Col xs={24}>
                      <Form.Item
                        name="execution_mode"
                        label="Chế độ thực hiện"
                        initialValue="urgent"
                        tooltip="Xử lý ngay: nếu thời gian thực hiện có phần ngoài giờ hành chính, tự tạo phiếu OT (duyệt sau) theo đúng giờ đó và báo người phụ trách qua Telegram. Nằm gọn trong giờ hành chính = không có OT."
                      >
                        <Radio.Group optionType="button" options={EXECUTION_MODE_OPTIONS} />
                      </Form.Item>
                    </Col>
                  ) : null}
                </Row>
              </FormSection>
              <FormSection
                className="incident-drawer-section"
                title="Thời gian & phân công"
              >
                <Row gutter={12}>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      name="execution_start"
                      label="Thời gian thực hiện"
                      rules={[{ required: true, message: 'Vui lòng chọn thời gian thực hiện' }]}
                    >
                      <DateTimeField
                        showTime={{ format: 'HH:mm' }}
                        format="DD/MM/YYYY HH:mm"
                        style={{ width: '100%' }}
                        placeholder="Bắt đầu"
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item name="execution_end" label="Thời gian kết thúc (tuỳ chọn)">
                      <DateTimeField
                        showTime={{ format: 'HH:mm' }}
                        format="DD/MM/YYYY HH:mm"
                        style={{ width: '100%' }}
                        placeholder="Kết thúc"
                      />
                    </Form.Item>
                  </Col>
                </Row>

                <AssignmentDailyStaffingGrid
                  startDate={executionStart}
                  endDate={executionEnd || executionStart}
                  users={users}
                  checked={dailyStaffingChecked}
                  onChange={setDailyStaffingChecked}
                  canEdit={canEdit}
                  otSource={currentIncident?.id ? { sourceType: 'incident', sourceId: currentIncident.id } : null}
                  busyCheck={{ exclude: currentIncident?.id ? { kind: 'incident', id: currentIncident.id } : null }}
                />
              </FormSection>
            </>
          )}

          {activeStep === 2 && (
            <FormSection className="incident-drawer-section" step={3} title="Kết quả xử lý">
              <Form.Item
                name="solution"
                label="Kết quả / Giải pháp"
                rules={[{ required: true, message: 'Vui lòng nhập kết quả xử lý' }]}
              >
                <TextArea rows={4} placeholder="Mô tả cách xử lý / kết quả" />
              </Form.Item>
              <Form.Item name="root_cause" label="Nguyên nhân (tuỳ chọn)">
                <TextArea rows={3} placeholder="Nguyên nhân gây ra sự cố" />
              </Form.Item>
              <Form.Item name="result_status" label="Trạng thái kết quả" initialValue="resolved">
                <Select options={RESULT_STATUS_OPTIONS} />
              </Form.Item>
              <Form.Item label="Biên bản xác nhận (PDF, tuỳ chọn)">
                <Upload
                  accept="application/pdf"
                  maxCount={1}
                  beforeUpload={(file) => {
                    setPdfFile(file)
                    return false
                  }}
                  onRemove={() => setPdfFile(null)}
                  fileList={pdfFile ? [{ uid: 'pdf', name: pdfFile.name }] : []}
                >
                  <Button icon={<UploadOutlined />}>Chọn file PDF</Button>
                </Upload>
                {(currentIncident?.customer_confirmation_pdf_url
                  || currentIncident?.customer_confirmation_pdf_name
                  || currentIncident?.customer_confirmation_pdf) && !pdfFile && (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="link"
                      icon={<FilePdfOutlined />}
                      style={{ padding: 0, height: 'auto' }}
                      onClick={() => openIncidentConfirmationPdf(currentIncident, message)}
                    >
                      {currentIncident.customer_confirmation_pdf_name || 'Xem PDF đã tải lên'}
                    </Button>
                  </div>
                )}
              </Form.Item>
              {isCompleted && (
                <Text type="secondary">
                  Sự cố đã {status === 'closed' ? 'đóng' : 'xử lý xong'} — có thể cập nhật lại kết quả nếu cần.
                </Text>
              )}
            </FormSection>
          )}
        </Form>
      </Spin>
    </Drawer>
  )
}
