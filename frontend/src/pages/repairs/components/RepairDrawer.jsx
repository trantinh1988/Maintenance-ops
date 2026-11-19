import { useEffect, useMemo, useRef, useState } from 'react'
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
} from 'antd'
import {
  SaveOutlined,
  ArrowRightOutlined,
  StopOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  EditOutlined,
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
import RepairImagesSection from './RepairImagesSection'
import SourceTaskStrip from '../../tasks/SourceTaskStrip'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'
import DurationDaysField, { plannedDaysPayload } from '../../../components/workCompletion/DurationDaysField'
import api from '../../../utils/api'
import { useRepairImages } from '../hooks/useRepairImages'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import {
  NEXT_STATUS,
  NEXT_STATUS_LABEL,
  REPAIR_LOCATION_OPTIONS,
  STATUS_STEP,
  WARRANTY_OPTIONS,
  joinRepairDescription,
  parseCost,
  splitRepairDescription,
} from '../utils'
import {
  exportRepairDetailExcel,
  printRepairDetail,
} from '../exportHelpers'
import { REPAIR_STEPS, repairStep } from '../repairQueueModel'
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

const { TextArea } = Input

function statusToStep(status) {
  return STATUS_STEP[status] ?? 0
}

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
  mode = 'create', // create | edit
  repair,
  loadingDetail = false,
  buildingOptions = [],
  systemOptions = [],
  users = [],
  leaderUsers = [],
  canEdit = true,
  /** Người phụ trách điền sẵn khi mở từ thanh «Gợi ý giao việc» (chỉ khi phiếu chưa có người) */
  presetLeaderId = null,
  onClose,
  onSaved,
  saveIntake,
  saveExecution,
}) {
  const isMobile = useIsMobile()
  const currentUser = useAuthStore((state) => state.user)
  const lockOwnLeader = isTechnicianRole(currentUser)
  const [form] = Form.useForm()
  const isChargeable = Form.useWatch('is_chargeable', form)
  const repairLocation = Form.useWatch('repair_location', form)
  const receiveDate = Form.useWatch('receive_date', form)
  const expectedReturnDate = Form.useWatch('expected_return_date', form)
  const actualReturnDate = Form.useWatch('actual_return_date', form)
  const [saving, setSaving] = useState(false)
  const [currentRepair, setCurrentRepair] = useState(null)
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())
  // Cho phép mở khóa để sửa phiếu đã trả (status = returned) khi có sai sót
  const [editingReturned, setEditingReturned] = useState(false)
  const beforeInputRef = useRef(null)
  const afterInputRef = useRef(null)
  const images = useRepairImages()

  // Sau khi tạo phiếu lần đầu, chuyển sang quy trình chỉnh sửa theo status
  const isCreate = !currentRepair?.id
  const status = currentRepair?.status || 'received'
  const isCancelled = status === 'cancelled'
  const isReturned = status === 'returned'
  // Phiếu đã trả: chỉ mở khóa form khi người dùng bấm "Chỉnh sửa"
  const readOnly = !canEdit || isCancelled || (isReturned && !editingReturned)
  const workflowStep = isCreate ? 0 : statusToStep(status)

  const staffingEndDate = actualReturnDate || expectedReturnDate || receiveDate

  const leaderSelectedId =
    currentRepair?.leader ??
    currentRepair?.leader_id ??
    repair?.leader ??
    repair?.leader_id ??
    null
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
      system_type_name: source.system_type_name || source.equipment?.system_type_name || '',
      address: source.address || '',
      phone: source.phone || '',
      equipment_name: source.equipment_name || source.equipment?.name || '',
      model: source.model || '',
      serial_number: source.serial_number || '',
      warranty_status: source.warranty_status || 'unknown',
      is_chargeable: Boolean(source.is_chargeable),
      repair_location: source.repair_location || undefined,
      estimated_cost:
        source.estimated_cost != null ? parseFloat(source.estimated_cost) : null,
      receive_date: source.receive_date ? dayjs(source.receive_date) : null,
      expected_return_date: source.expected_return_date
        ? dayjs(source.expected_return_date)
        : null,
      leader_id: lockOwnLeader ? currentUser.id : source.leader || source.leader_id || undefined,
      technical_report: source.technical_report || '',
      actual_return_date: source.actual_return_date
        ? dayjs(source.actual_return_date)
        : null,
      actual_cost: source.actual_cost != null ? parseFloat(source.actual_cost) : null,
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
    images.clearImages()
    if (!repair) {
      setCurrentRepair(null)
      setDailyStaffingChecked(new Map())
      form.resetFields()
      form.setFieldsValue({
        warranty_status: 'unknown',
        is_chargeable: false,
        receive_date: dayjs(),
      })
      return
    }
    setCurrentRepair(repair)
    fillFormFromRepair(repair)
    if (presetLeaderId && !lockOwnLeader && !(repair.leader || repair.leader_id)) {
      form.setFieldsValue({ leader_id: presetLeaderId })
    }
    if (repair.id) images.loadServerImages(repair)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, repair])

  // Đổi khoảng ngày → giữ tick trong giao khoảng mới
  useEffect(() => {
    if (!open || isCreate) return
    const cols = enumerateTaskDates(receiveDate, staffingEndDate || receiveDate)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
  }, [open, isCreate, receiveDate, staffingEndDate])

  // Thanh bước = cùng 5 bước với hàng đợi (repairStep: trạng thái + người được giao), chỉ để xem
  const displayStep = currentRepair ? repairStep(currentRepair) : 0
  const stepItems = useMemo(() => REPAIR_STEPS.map((title) => ({ title })), [])

  const buildIntakePayload = (values, { status: statusOverride } = {}) => {
    const estimatedCost =
      values.is_chargeable ? parseCost(values.estimated_cost) : null
    const payload = {
      equipment: null,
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
      estimated_cost: estimatedCost,
      receive_date: values.receive_date
        ? values.receive_date.format('YYYY-MM-DDTHH:mm:ss')
        : null,
      expected_return_date: values.expected_return_date
        ? values.expected_return_date.format('YYYY-MM-DDTHH:mm:ss')
        : null,
      description: joinRepairDescription(values.title, values.description),
    }
    if (statusOverride) payload.status = statusOverride
    // «Số ngày thực hiện» (lưu riêng, thước đo KPI) — '' = bỏ (FormData không gửi null)
    const days = plannedDaysPayload(values)
    if ('planned_days' in days) payload.planned_days = days.planned_days ?? ''
    return payload
  }

  /** JSON → FormData (kèm ảnh tiếp nhận) khi tạo/cập nhật có file. */
  const buildIntakeFormData = (values, { status: statusOverride } = {}) => {
    const payload = buildIntakePayload(values, { status: statusOverride })
    const formData = new FormData()
    Object.entries(payload).forEach(([key, value]) => {
      if (value === null || value === undefined) return
      if (typeof value === 'boolean') {
        formData.append(key, value ? 'true' : 'false')
        return
      }
      formData.append(key, String(value))
    })
    const { beforeFilesToSend, afterFilesToSend } = images.appendImagesToFormData(
      formData,
      currentRepair,
    )
    return { formData, beforeFilesToSend, afterFilesToSend }
  }

  const buildExecutionFormData = (values, nextStatus) => {
    const formData = new FormData()
    if (values.actual_return_date) {
      formData.append(
        'actual_return_date',
        values.actual_return_date.format('YYYY-MM-DDTHH:mm:ss'),
      )
    }
    const leaderId = values.leader_id
    formData.append('leader', leaderId != null && leaderId !== '' ? String(leaderId) : '')
    if (values.execution_mode) formData.append('execution_mode', values.execution_mode)

    const staffingStart = values.receive_date || receiveDate
    const staffingEnd =
      values.actual_return_date || values.expected_return_date || staffingEndDate || staffingStart
    const dateCols = enumerateTaskDates(staffingStart, staffingEnd || staffingStart)
    const staffingUserIds = unionUserIdsFromChecked(dailyStaffingChecked)
    const staffingDays = gridToDaysPayload(dateCols, staffingUserIds, dailyStaffingChecked)
      .filter((day) => (day.user_ids || []).length > 0)

    formData.append('assigned_to_ids', JSON.stringify(staffingUserIds))
    formData.append('days', JSON.stringify(staffingDays))

    if (currentRepair?.is_chargeable || values.is_chargeable) {
      const actualCost = parseCost(values.actual_cost)
      if (actualCost != null) formData.append('actual_cost', String(actualCost))
    }
    if (values.technical_report !== undefined) {
      formData.append('technical_report', values.technical_report || '')
    }
    if (nextStatus) formData.append('status', nextStatus)
    else if (currentRepair?.status) formData.append('status', currentRepair.status)

    const { beforeFilesToSend, afterFilesToSend } = images.appendImagesToFormData(
      formData,
      currentRepair,
    )
    return { formData, beforeFilesToSend, afterFilesToSend }
  }

  const runSave = async ({ advance = false, cancel = false } = {}) => {
    try {
      const values = await form.validateFields()
      setSaving(true)

      if (isCreate) {
        // Tạo phiếu ở bước Đã tiếp nhận — không nhảy thẳng sang Đang sửa chữa
        let created
        if (images.hasPendingImageChanges()) {
          const { formData, beforeFilesToSend, afterFilesToSend } = buildIntakeFormData(
            values,
            { status: 'received' },
          )
          created = await saveIntake(null, formData)
          images.revokeLocalPreviews(beforeFilesToSend, afterFilesToSend)
          images.clearLocalImageFiles()
        } else {
          created = await saveIntake(
            null,
            buildIntakePayload(values, { status: 'received' }),
          )
        }
        const ticket = created?.status
          ? created
          : { ...created, status: 'received' }
        message.success('Đã tạo phiếu — Chờ thực hiện')
        setCurrentRepair(ticket)
        if (ticket?.id) await images.loadServerImages(ticket)
        onSaved?.(ticket)
        // Lưu thường: đóng drawer; Lưu & giao người: giữ mở để giao người / bắt đầu SC
        if (!advance) onClose?.()
        return
      }

      let nextStatus = null
      if (cancel) nextStatus = 'cancelled'
      else if (advance) nextStatus = NEXT_STATUS[status] || null

      // Phiếu đã tạo: luôn lưu cả khối Giao người & thực hiện (người phụ trách, lưới) — kể cả khi Chờ thực hiện.
      // Cập nhật master (JSON) rồi execution/ảnh (FormData)
      const { formData, beforeFilesToSend, afterFilesToSend } =
        buildExecutionFormData(values, nextStatus)
      // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
      const reasonHeaders = await confirmStaffingRemoval({
        loadBefore: async () => (await api.get(`/repairs/${currentRepair.id}/`))?.data?.daily_staffing?.days,
        afterDays: JSON.parse(formData.get('days') || '[]'),
        nameOf: nameLookup(users, leaderUsers),
      })
      if (reasonHeaders === null) return
      await saveIntake(currentRepair.id, buildIntakePayload(values), { headers: reasonHeaders })
      const updated = await saveExecution(currentRepair.id, formData, { headers: reasonHeaders })
      images.revokeLocalPreviews(beforeFilesToSend, afterFilesToSend)
      images.clearLocalImageFiles()
      setCurrentRepair(updated)
      if (updated) {
        hydrateRepairDailyStaffing(updated, setDailyStaffingChecked)
        await images.loadServerImages(updated)
      }
      if (nextStatus) {
        message.success(
          cancel
            ? 'Đã hủy phiếu sửa chữa'
            : `Đã chuyển sang: ${labelRepairStatus(nextStatus)}`,
        )
      } else {
        message.success('Đã lưu thông tin')
        setEditingReturned(false)
      }
      onSaved?.(updated)
      if (cancel || nextStatus === 'returned') {
        onClose?.()
      }
    } catch (error) {
      if (error?.errorFields) return
      console.error('[RepairDrawer] save:', error)
      const errorMessage =
        error.response?.data?.detail ||
        error.response?.data?.message ||
        (error.response?.data &&
          Object.values(error.response.data).flat().join(', ')) ||
        'Có lỗi xảy ra'
      message.error(errorMessage)
    } finally {
      setSaving(false)
    }
  }

  const titleNode = (
    <Space wrap>
      <span>{isCreate ? 'Thêm sửa chữa' : `Sửa chữa #${currentRepair?.id}`}</span>
      {isCancelled && (
        <Tag color={colorRepairStatus(status)}>{labelRepairStatus(status)}</Tag>
      )}
    </Space>
  )

  const showStep2Fields = !isCreate
  const showStep3Fields = !isCreate && workflowStep >= 2
  const atCompany = repairLocation === 'at_company'

  const imageSectionSharedProps = {
    loading: images.repairImagesLoading,
    disabled: readOnly,
    serverImageBlobUrls: images.serverImageBlobUrls,
    beforeImageFiles: images.beforeImageFiles,
    afterImageFiles: images.afterImageFiles,
    beforeImageRemovedSlots: images.beforeImageRemovedSlots,
    afterImageRemovedSlots: images.afterImageRemovedSlots,
    beforeImageDeleted: images.beforeImageDeleted,
    afterImageDeleted: images.afterImageDeleted,
    beforeInputRef,
    afterInputRef,
    onBeforeInputChange: images.handleBeforeImageInputChange,
    onAfterInputChange: images.handleAfterImageInputChange,
    onBeforeRemoveServer: (slot) => {
      const next = [...(images.beforeImageRemovedSlots || [])]
      next[slot] = true
      images.setBeforeImageRemovedSlots(next)
    },
    onAfterRemoveServer: (slot) => {
      const next = [...(images.afterImageRemovedSlots || [])]
      next[slot] = true
      images.setAfterImageRemovedSlots(next)
    },
    onBeforeRemoveLocal: (idx) => {
      const next = [...images.beforeImageFilesRef.current]
      const [removed] = next.splice(idx, 1)
      if (removed?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(removed.preview)
      images.beforeImageFilesRef.current = next
      images.setBeforeImageFiles(next)
    },
    onAfterRemoveLocal: (idx) => {
      const next = [...images.afterImageFilesRef.current]
      const [removed] = next.splice(idx, 1)
      if (removed?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(removed.preview)
      images.afterImageFilesRef.current = next
      images.setAfterImageFiles(next)
    },
    onBeforeClearAll: () => images.setBeforeImageDeleted(true),
    onAfterClearAll: () => images.setAfterImageDeleted(true),
  }

  const footer = (
    <FormDrawerFooter
      summary={showStep2Fields ? (
        <StaffingFooterSummary
          checked={dailyStaffingChecked}
          startDate={receiveDate}
          endDate={staffingEndDate || receiveDate}
        />
      ) : null}
    >
      {/* Mobile: đóng bằng × ở đầu Drawer — chừa chỗ cho nút thao tác */}
      {!isMobile && <Button onClick={onClose}>Đóng</Button>}
      {canEdit && !isCancelled && !isReturned && (
        <>
          <Button
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => runSave({ advance: false })}
          >
            Lưu
          </Button>
          {(isCreate || NEXT_STATUS[status]) && (
            <Button
              type="primary"
              icon={<ArrowRightOutlined />}
              loading={saving}
              onClick={() => runSave({ advance: true })}
            >
              {isCreate ? 'Lưu & giao người' : NEXT_STATUS_LABEL[status]}
            </Button>
          )}
          {!isCreate && (
            <Popconfirm
              title="Hủy phiếu sửa chữa này?"
              description="Phiếu chuyển sang Đã hủy và không xử lý tiếp."
              okText="Hủy phiếu"
              okButtonProps={{ danger: true }}
              cancelText="Không"
              onConfirm={() => runSave({ cancel: true })}
            >
              <Button danger icon={<StopOutlined />} loading={saving}>
                Hủy phiếu
              </Button>
            </Popconfirm>
          )}
        </>
      )}
      {canEdit && isReturned && !editingReturned && (
        <Button
          icon={<EditOutlined />}
          onClick={() => setEditingReturned(true)}
        >
          Chỉnh sửa
        </Button>
      )}
      {canEdit && isReturned && editingReturned && (
        <>
          <Button disabled={saving} onClick={cancelEditingReturned}>
            Hủy chỉnh sửa
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            onClick={() => runSave({ advance: false })}
          >
            Lưu chỉnh sửa
          </Button>
        </>
      )}
    </FormDrawerFooter>
  )

  return (
    <Drawer
      title={titleNode}
      open={open}
      onClose={onClose}
      width={formDrawerWidth(isMobile, showStep2Fields)}
      destroyOnClose
      className="mnt-form-drawer"
      footer={footer}
      extra={
        !isCreate && currentRepair ? (
          <Space>
            <Button
              size="small"
              icon={<PrinterOutlined />}
              onClick={() => printRepairDetail(currentRepair)}
            >
              In
            </Button>
            <Button
              size="small"
              icon={<FileExcelOutlined />}
              onClick={() => exportRepairDetailExcel(currentRepair)}
            >
              Excel
            </Button>
          </Space>
        ) : null
      }
    >
      <Spin spinning={loadingDetail || saving}>
        {!isCreate && currentRepair?.id ? (
          <SourceTaskStrip sourceType="repair" sourceId={currentRepair.id} />
        ) : null}
        {!isCreate && currentRepair?.id ? <PlanBaselineInfo kind="repair" id={currentRepair.id} /> : null}
        {!isCreate && ['completed', 'returned'].includes(currentRepair?.status) ? (
          <CompletionInfo kind="repair" id={currentRepair.id} />
        ) : null}
        {!isCreate && !isCancelled && (
          <Steps
            size="small"
            current={displayStep}
            status={displayStep === REPAIR_STEPS.length - 1 ? 'finish' : 'process'}
            items={stepItems}
            responsive={false}
            labelPlacement="vertical"
            className="repair-drawer-steps"
          />
        )}

        <Form form={form} layout="vertical" disabled={readOnly}>
          {(
            <FormSection className="repair-drawer-section" step={1} title="Tiếp nhận">

              <Form.Item
                name="title"
                label="Tiêu đề"
                rules={[{ required: true, message: 'Nhập tiêu đề' }]}
              >
                <Input placeholder="VD: Sửa bơm tăng áp tầng hầm" />
              </Form.Item>

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="building_name"
                    label="Công trình"
                    rules={[{ required: true, message: 'Chọn hoặc nhập công trình' }]}
                  >
                    <NameSuggestField
                      options={buildingOptions}
                      placeholder="Tìm trong danh sách hoặc nhập mới"
                      hint="Gõ để tìm công trình có sẵn; nếu chưa có thì nhập tên mới."
                      disabled={readOnly}
                    />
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
                      hint="Gõ để tìm hệ thống có sẵn; nếu chưa có thì nhập tên mới."
                      disabled={readOnly}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="equipment_name"
                label="Thiết bị"
                rules={[{ required: true, message: 'Nhập tên thiết bị' }]}
              >
                <Input placeholder="Tên thiết bị" />
              </Form.Item>

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="receive_date"
                    label="Ngày nhận"
                    rules={[{ required: true, message: 'Chọn ngày nhận' }]}
                  >
                    <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="expected_return_date" label="Ngày dự kiến xong">
                    <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                  </Form.Item>
                </Col>
              </Row>
              <DurationDaysField startName="receive_date" endName="expected_return_date" kind="repair" sourceId={currentRepair?.id} />

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item name="repair_location" label="Nơi sửa chữa">
                    <Select allowClear options={REPAIR_LOCATION_OPTIONS} placeholder="Chọn nơi SC" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="warranty_status" label="Bảo hành" initialValue="unknown">
                    <Select options={WARRANTY_OPTIONS} />
                  </Form.Item>
                </Col>
              </Row>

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
                <Col span={8}>
                  <Form.Item name="is_chargeable" label="Tính phí" valuePropName="checked">
                    <Switch checkedChildren="Có" unCheckedChildren="Không" />
                  </Form.Item>
                </Col>
                <Col span={16}>
                  {isChargeable && (
                    <Form.Item
                      name="estimated_cost"
                      label="Chi phí dự kiến"
                      rules={[{ required: true, message: 'Nhập chi phí dự kiến' }]}
                    >
                      <InputNumber
                        style={{ width: '100%' }}
                        min={0}
                        formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        parser={(v) => v.replace(/,/g, '')}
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
                    label: 'Model, serial, mô tả chi tiết (tuỳ chọn)',
                    children: (
                      <>
                        <Row gutter={12}>
                          <Col xs={24} sm={12}>
                            <Form.Item name="model" label="Model">
                              <Input />
                            </Form.Item>
                          </Col>
                          <Col xs={24} sm={12}>
                            <Form.Item name="serial_number" label="Serial">
                              <Input />
                            </Form.Item>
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

              <div style={{ marginTop: 16 }}>
                <RepairImagesSection
                  {...imageSectionSharedProps}
                  showBefore
                  showAfter={false}
                  beforeLabel="Ảnh tiếp nhận – trước sửa (tối đa 3)"
                />
              </div>
            </FormSection>
          )}

          {showStep2Fields && (
            <FormSection
              className="repair-drawer-section"
              step={2}
              title="Giao người & thực hiện"
              description={receiveDate
                ? `Phân công ${dayjs(receiveDate).format('DD/MM')} → ${dayjs(staffingEndDate || receiveDate).format('DD/MM/YYYY')}`
                : 'Nhập Ngày nhận ở bước 1 để lập phân công theo ngày'}
            >
              {!['completed', 'returned', 'cancelled'].includes(status) ? (
                <Form.Item
                  name="execution_mode"
                  label="Chế độ thực hiện"
                  initialValue="scheduled"
                  extra="Xử lý ngay: nếu thời gian thực hiện có phần ngoài giờ hành chính, tự tạo phiếu OT (duyệt sau) theo đúng giờ đó và báo người phụ trách qua Telegram. Nằm gọn trong giờ hành chính = không có OT."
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
                  placeholder="Chọn người phụ trách (tuỳ chọn)"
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
                key={currentRepair?.id ? `repair-${currentRepair.id}` : 'repair-new'}
                startDate={receiveDate}
                endDate={staffingEndDate || receiveDate}
                users={formUsers}
                checked={dailyStaffingChecked}
                onChange={setDailyStaffingChecked}
                canEdit={!readOnly}
                otSource={currentRepair?.id ? { sourceType: 'repair', sourceId: currentRepair.id } : null}
                busyCheck={readOnly ? null : { exclude: currentRepair?.id ? { kind: 'repair', id: currentRepair.id } : null }}
              />

              <Form.Item name="technical_report" label="Báo cáo kỹ thuật" style={{ marginTop: 16 }}>
                <TextArea rows={4} placeholder="Nguyên nhân / cách xử lý" />
              </Form.Item>
              <RepairImagesSection
                {...imageSectionSharedProps}
                showBefore={false}
                showAfter
                afterLabel="Ảnh sau sửa chữa (tối đa 3)"
              />
            </FormSection>
          )}

          {showStep3Fields && (
            <FormSection
              className="repair-drawer-section"
              step={3}
              title={atCompany ? 'Hoàn tất / Trả thiết bị' : 'Hoàn tất'}
            >
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item name="actual_return_date" label={atCompany ? 'Ngày xong / trả khách' : 'Ngày hoàn thành'}>
                    <DateTimeField showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  {(currentRepair?.is_chargeable || isChargeable) && (
                    <Form.Item name="actual_cost" label="Chi phí thực tế">
                      <InputNumber
                        style={{ width: '100%' }}
                        min={0}
                        formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        parser={(v) => v.replace(/,/g, '')}
                        placeholder="VNĐ"
                      />
                    </Form.Item>
                  )}
                </Col>
              </Row>
            </FormSection>
          )}
        </Form>
      </Spin>
    </Drawer>
  )
}
