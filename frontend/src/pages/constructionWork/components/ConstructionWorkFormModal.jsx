import CustomerSelect from '../../../components/customers/CustomerSelect'
import useWorkSite from '../../../components/customers/useWorkSite'
import SiteNameInput from '../../../components/customers/SiteNameInput'
import { Drawer, Form, Input, Select, Row, Col, AutoComplete, Upload, Button, Typography, Space, Alert, Modal, message } from 'antd'
import DurationDaysField from '../../../components/workCompletion/DurationDaysField'
import { PaperClipOutlined } from '@ant-design/icons'
import { useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'
import { formDrawerWidth, StaffingFooterSummary } from '../../assignments/components/staffingGridParts'
import { DateTimeField, FormDrawerFooter, FormSection } from '../../../components/ui'
import { mergeAssigneeSelectOptions } from '../../../utils/assigneeSelectOptions'
import { useAuthStore } from '../../../store/authStore'
import api, { getResponseObject } from '../../../utils/api'
import { useStaffingBusy } from '../../assignments/useStaffingBusy'
import { enumerateTaskDates, unionUserIdsFromChecked } from '../../assignments/staffingUtils'
import {
  CONSTRUCTION_STEPS,
  constructionStatusOptionsFor,
  constructionStepCaption,
  constructionStepFromParts,
  constructionStepNote,
} from '../../../utils/constructionWorkDisplayUtils'
import StepProgress from '../../../components/workQueue/StepProgress'
import { focusFirstError } from '../../../utils/formErrors'

const { TextArea } = Input
const { Text } = Typography

const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

/** Chọn ngày chưa có giờ (00:00) → giờ làm mặc định: bắt đầu 8:00, kết thúc 17:00 */
const withDefaultHour = (value, hour) => {
  if (!value || !dayjs.isDayjs(value)) return value
  return value.format('HH:mm') === '00:00' ? value.hour(hour).minute(0).second(0).millisecond(0) : value
}

const DURATION_CHIPS = [
  { days: 1, label: '1 ngày' },
  { days: 2, label: '2 ngày' },
  { days: 3, label: '3 ngày' },
  { days: 7, label: '1 tuần' },
]

const resolveBuildingAddress = (buildingName, addressByName = {}) => {
  const key = String(buildingName || '').trim().toLowerCase()
  if (!key) return ''
  return addressByName[key] || ''
}

const ConstructionWorkFormModal = ({
  open,
  editingWork,
  form,
  users,
  leaderUsers = [],
  isProjectManager = false,
  buildingOptions = [],
  buildingAddressByName = {},
  systemOptions = [],
  pendingFiles = [],
  existingFiles = [],
  filesToDelete = [],
  onPendingFilesChange,
  onMarkFileDelete,
  onCancel,
  onSubmit,
  isMobile = false,
  dailyStaffingChecked,
  onDailyStaffingChange,
}) => {
  const colSpan = isMobile ? 24 : 12
  const watchedStartDate = Form.useWatch('start_date', form)
  const watchedEndDate = Form.useWatch('end_date', form)
  const watchedStatus = Form.useWatch('status', form)
  const addressAutoFilledRef = useRef(false)
  const [buildingHint, setBuildingHint] = useState(null)
  // Công trình theo danh mục (customer_sites): chọn công trình → địa chỉ, liên hệ, khách hàng theo công trình
  const workSite = useWorkSite(form, {
    name: 'building_name', address: 'address', contact: 'contact_person', phone: 'contact_phone',
  })

  const statusOptions = useMemo(() => constructionStatusOptionsFor(editingWork), [editingWork])

  // Nhân sự bận việc khác trong khoảng ngày đang soạn (chưa lưu) — đánh dấu trên lưới
  const poolUserIds = useMemo(
    () => unionUserIdsFromChecked(dailyStaffingChecked || new Map()),
    [dailyStaffingChecked],
  )
  const busyMap = useStaffingBusy({
    userIds: poolUserIds,
    startDate: watchedStartDate,
    endDate: watchedEndDate || watchedStartDate,
    exclude: editingWork?.id ? { kind: 'construction', id: editingWork.id } : null,
    enabled: open,
  })

  const scheduleSummary = useMemo(() => {
    const dates = enumerateTaskDates(watchedStartDate, watchedEndDate || watchedStartDate)
    if (!dates.length) return null
    const sundays = dates.filter((d) => dayjs(d).day() === 0).length
    return { days: dates.length, sundays }
  }, [watchedStartDate, watchedEndDate])

  /** Mã công trình trùng → báo ngay khi rời ô, không đợi bấm Lưu */
  const validateCodeUnique = async (_, value) => {
    const name = String(value || '').trim()
    if (!name || (editingWork && name.toLowerCase() === String(editingWork.name || '').toLowerCase())) return
    try {
      const res = await api.get('/construction-works/form-hints/', {
        params: { name, exclude_id: editingWork?.id || undefined },
      })
      const hint = getResponseObject(res)
      if (hint?.code_taken) {
        throw new Error(`Mã đã dùng cho hạng mục ở "${hint.code_owner?.building_name || 'công trình khác'}"`)
      }
    } catch (error) {
      if (error?.message?.startsWith('Mã đã dùng')) throw error
      // lỗi mạng: để backend kiểm tra khi lưu
    }
  }

  /** Chọn công trình đã từng thi công → điền sẵn các ô còn trống theo hạng mục gần nhất */
  const loadBuildingHints = async (buildingName) => {
    const name = String(buildingName || '').trim()
    if (!name) {
      setBuildingHint(null)
      return
    }
    try {
      const res = await api.get('/construction-works/form-hints/', { params: { building_name: name } })
      const hint = getResponseObject(res)
      const last = hint?.building_last
      const filled = []
      if (last && !editingWork) {
        const current = form.getFieldsValue(['address', 'contact_person', 'contact_phone', 'system', 'leader'])
        const patch = {}
        if (!current.address && last.address) { patch.address = last.address; filled.push('địa chỉ') }
        if (!current.contact_person && last.contact_person) { patch.contact_person = last.contact_person; filled.push('người liên hệ') }
        if (!current.contact_phone && last.contact_phone) { patch.contact_phone = last.contact_phone; filled.push('số điện thoại') }
        if (!current.system && last.system) { patch.system = last.system; filled.push('hệ thống') }
        if (!current.leader && last.leader && !isProjectManager) {
          patch.leader = last.leader
          filled.push('người phụ trách')
        }
        if (Object.keys(patch).length) form.setFieldsValue(patch)
      }
      setBuildingHint({
        openCount: Math.max(0, (hint?.building_open_count || 0) - (editingWork && ['pending', 'in_progress'].includes(editingWork.status) ? 1 : 0)),
        lastCode: last?.name,
        filled,
      })
    } catch {
      setBuildingHint(null)
    }
  }

  const setDuration = (days) => {
    const start = form.getFieldValue('start_date')
    if (!start) return
    form.setFieldsValue({ end_date: start.add(days - 1, 'day').hour(17).minute(0).second(0).millisecond(0) })
    form.validateFields(['end_date']).catch(() => {})
  }

  /** Lưu: cảnh báo mềm khi việc đang mở chưa có ai trên lưới */
  const handleFinish = (values) => {
    const open = ['pending', 'in_progress'].includes(values.status || 'pending')
    if (open && values.start_date && poolUserIds.length === 0) {
      Modal.confirm({
        title: 'Chưa phân công nhân sự',
        content: 'Hạng mục chưa có ai trên lưới phân công nên sẽ không hiện ở Lịch công tác, Bảng công việc và Telegram. Vẫn lưu?',
        okText: 'Vẫn lưu',
        cancelText: 'Quay lại phân công',
        onOk: () => onSubmit(values),
      })
      return
    }
    onSubmit(values)
  }

  const applyAddressFromBuilding = (buildingName) => {
    const knownAddress = resolveBuildingAddress(buildingName, buildingAddressByName)
    if (knownAddress) {
      form.setFieldsValue({ address: knownAddress })
      addressAutoFilledRef.current = true
      return
    }
    // Công trình mới / không có trong hệ thống → để nhập tay
    if (addressAutoFilledRef.current) {
      form.setFieldsValue({ address: '' })
      addressAutoFilledRef.current = false
    }
  }

  const handleBuildingNameChange = (value) => {
    if (!value) {
      if (addressAutoFilledRef.current) {
        form.setFieldsValue({ address: '' })
        addressAutoFilledRef.current = false
      }
      return
    }
    applyAddressFromBuilding(value)
  }

  /**
   * Tên dự phòng cho NV đã có trên lưới lịch sử nhưng không còn trong pool
   * phân công active (đổi phòng ban / role / …) — KHÔNG gắn nhãn «Đã nghỉ»
   * chỉ vì thiếu trong filterTechDepartmentUsers.
   */
  const staffingNameById = useMemo(() => {
    const map = {}
    const put = (id, name) => {
      const uid = Number(id)
      if (!Number.isFinite(uid) || !name) return
      if (!map[uid]) map[uid] = String(name)
    }
    ;(editingWork?.assignments || []).forEach((a) => {
      put(a?.user_id ?? a?.user, a?.user_name || a?.name)
    })
    ;(editingWork?.daily_staffing?.days || []).forEach((day) => {
      ;(day.users || []).forEach((u) => put(u?.id, u?.name))
      ;(day.assignments || []).forEach((a) => {
        put(a?.user_id ?? a?.user ?? a?.id, a?.user_name || a?.name)
      })
    })
    return map
  }, [editingWork])

  const currentUser = useAuthStore((state) => state.user)
  const leaderOptions = useMemo(() => {
    const self = currentUser?.id
      ? [{ id: currentUser.id, full_name: currentUser.full_name || currentUser.username }]
      : []
    const base = isProjectManager ? self : (leaderUsers || [])
    const selected = isProjectManager && currentUser?.id
      ? currentUser.id
      : (editingWork?.leader || editingWork?.leader_id)
    return mergeAssigneeSelectOptions(
      base,
      selected != null ? [selected] : [],
      selected != null ? { [selected]: isProjectManager ? (currentUser?.full_name || currentUser?.username) : editingWork?.leader_name } : {},
    ).map((opt) => ({
      ...opt,
      searchText: opt.label,
    }))
  }, [leaderUsers, editingWork, isProjectManager, currentUser])

  return (
    <Drawer
      className={`construction-work-form-drawer${isMobile ? ' project-mobile-form-drawer' : ''}`}
      title={editingWork ? 'Chỉnh sửa Công việc Thi công' : 'Thêm Công việc Thi công Mới'}
      open={open}
      onClose={onCancel}
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '100%' : undefined}
      width={formDrawerWidth(isMobile, true)}
      destroyOnClose
      afterOpenChange={(visible) => {
        if (!visible) {
          addressAutoFilledRef.current = false
          setBuildingHint(null)
          return
        }
        // Khi mở sửa: nếu địa chỉ trùng công trình có sẵn thì đánh dấu auto-fill
        const buildingName = form.getFieldValue('building_name')
        const currentAddress = String(form.getFieldValue('address') || '').trim()
        const knownAddress = resolveBuildingAddress(buildingName, buildingAddressByName)
        addressAutoFilledRef.current = Boolean(knownAddress && currentAddress === knownAddress)
      }}
      footer={
        <FormDrawerFooter
          summary={(
            <StaffingFooterSummary
              checked={dailyStaffingChecked}
              startDate={watchedStartDate}
              endDate={watchedEndDate || watchedStartDate}
            />
          )}
        >
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={() => form.submit()}>
            Lưu
          </Button>
        </FormDrawerFooter>
      }
    >
      <Form form={form} layout="vertical" size="small" onFinish={handleFinish} onFinishFailed={(info) => focusFirstError(form, info)}>
        {(() => {
          // Quy trình 4 bước (cùng danh sách): theo Trạng thái đang chọn + người trên lưới
          const parts = { status: watchedStatus || 'pending', hasStaff: poolUserIds.length > 0, startDate: watchedStartDate }
          const step = constructionStepFromParts(parts)
          const note = constructionStepNote(parts)
          return (
            <div className="cw-form-steps">
              {step >= 0 && <StepProgress steps={CONSTRUCTION_STEPS} current={step} showLabels />}
              <div className="cw-form-steps-caption">
                <strong>Khi lưu: {constructionStepCaption(step)}</strong>
                {note && <span> — {note}</span>}
              </div>
              <div className="cw-form-creator">
                {editingWork ? (
                  <>
                    Người tạo: <strong>{editingWork.created_by_name || 'không rõ (tạo trước khi ghi người tạo)'}</strong>
                    {editingWork.created_at && dayjs(editingWork.created_at).isValid() && (
                      <span> · {dayjs(editingWork.created_at).format('DD/MM/YYYY HH:mm')}</span>
                    )}
                  </>
                ) : (
                  <>
                    Người tạo: <strong>{currentUser?.full_name || currentUser?.username || 'bạn'}</strong>
                    <span> (ghi tự động khi lưu)</span>
                  </>
                )}
              </div>
            </div>
          )
        })()}
        <FormSection step={1} title="Thông tin hạng mục">
          {/* Khách hàng → Công trình (danh mục công trình của khách hàng): useWorkSite */}
          <Form.Item name="customer_id" label="Khách hàng" tooltip={workSite.customerTip}>
            <CustomerSelect disabled={workSite.customerLocked} onCustomer={workSite.onCustomer} />
          </Form.Item>
          <Form.Item name="site_id" hidden><Input /></Form.Item>
          {workSite.modal}

          <Row gutter={12}>
            <Col span={colSpan}>
              <Form.Item
                name="name"
                label="Mã Công Trình"
                validateTrigger={['onBlur']}
                validateFirst
                rules={[
                  { required: true, whitespace: true, message: 'Vui lòng nhập mã công trình' },
                  { validator: validateCodeUnique },
                ]}
              >
                <Input placeholder="Nhập mã công trình" />
              </Form.Item>
            </Col>
            <Col span={colSpan}>
              <Form.Item
                name="building_name"
                label="Công trình"
                rules={[{ required: true, message: 'Vui lòng chọn hoặc nhập tên công trình' }]}
                extra={workSite.siteHint}
              >
                <SiteNameInput
                  ws={workSite}
                  placeholder="Tìm trong danh mục hoặc nhập công trình mới"
                  onSelect={(v) => {
                    if (!workSite.site) applyAddressFromBuilding(v)
                    loadBuildingHints(v)
                  }}
                  onTextChange={handleBuildingNameChange}
                  onBlur={() => loadBuildingHints(form.getFieldValue('building_name'))}
                />
              </Form.Item>
            </Col>
          </Row>

          {buildingHint && (buildingHint.openCount > 0 || buildingHint.filled.length > 0) && (
            <Alert
              type={buildingHint.openCount > 0 ? 'warning' : 'info'}
              showIcon
              style={{ marginBottom: 12 }}
              message={[
                buildingHint.openCount > 0
                  ? `Công trình này đang có ${buildingHint.openCount} hạng mục chưa xong — kiểm tra tránh tạo trùng.`
                  : null,
                buildingHint.filled.length > 0
                  ? `Đã điền sẵn ${buildingHint.filled.join(', ')} theo hạng mục gần nhất (${buildingHint.lastCode}).`
                  : null,
              ].filter(Boolean).join(' ')}
            />
          )}

          <Row gutter={12}>
            <Col span={colSpan}>
              <Form.Item name="system" label="Hệ thống">
                <AutoComplete
                  options={systemOptions.map((name) => ({ value: name }))}
                  placeholder="Tìm hoặc nhập hệ thống"
                  filterOption={filterSuggestOption}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col span={colSpan}>
              <Form.Item
                name="status"
                label="Trạng thái"
                initialValue="pending"
                extra={
                  watchedStatus === 'pending' && watchedStartDate && !dayjs(watchedStartDate).isAfter(dayjs()) ? (
                    <span>
                      Đã tới giờ bắt đầu.{' '}
                      <a role="button" onClick={() => form.setFieldsValue({ status: 'in_progress' })}>
                        Chuyển sang Đang làm
                      </a>
                    </span>
                  ) : editingWork ? 'Chỉ hiện các bước chuyển hợp lệ' : null
                }
              >
                <Select options={statusOptions} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={24}>
              <Form.Item
                name="address"
                label="Địa chỉ"
                tooltip="Công trình có sẵn: tự lấy địa chỉ. Công trình mới: nhập tay."
              >
                <Input placeholder="Địa chỉ công trình" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={colSpan}>
              <Form.Item name="contact_person" label="Người liên hệ">
                <Input placeholder="Nhập tên người liên hệ" />
              </Form.Item>
            </Col>
            <Col span={colSpan}>
              <Form.Item name="contact_phone" label="Số điện thoại">
                <Input placeholder="Nhập số điện thoại" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="description" label="Mô tả">
            <TextArea rows={2} placeholder="Nhập mô tả công việc" />
          </Form.Item>

        </FormSection>

        <FormSection step={2} title="Thời gian & phân công">
          <Row gutter={12}>
            <Col span={24}>
              <Form.Item name="leader" label="Người phụ trách">
                <Select
                  allowClear={!isProjectManager}
                  disabled={isProjectManager}
                  placeholder="Chọn người phụ trách"
                  showSearch
                  optionFilterProp="label"
                  filterOption={(input, option) =>
                    (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
                  }
                  options={leaderOptions}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={colSpan}>
              <Form.Item
                name="start_date"
                label="Ngày bắt đầu"
                getValueFromEvent={(value) => withDefaultHour(value, 8)}
              >
                <DateTimeField
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 15 }}
                  needConfirm={false}
                  placeholder="DD/MM/YYYY HH:mm"
                />
              </Form.Item>
            </Col>
            <Col span={colSpan}>
              <Form.Item
                name="end_date"
                label="Ngày kết thúc"
                dependencies={['start_date']}
                getValueFromEvent={(value) => withDefaultHour(value, 17)}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const start = getFieldValue('start_date')
                      if (!value || !start || !value.isBefore(start)) return Promise.resolve()
                      return Promise.reject(new Error('Thời gian kết thúc phải sau thời gian bắt đầu'))
                    },
                  }),
                ]}
              >
                <DateTimeField
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 15 }}
                  needConfirm={false}
                  placeholder="DD/MM/YYYY HH:mm"
                />
              </Form.Item>
            </Col>
          </Row>
          <DurationDaysField startName="start_date" endName="end_date" kind="construction" sourceId={editingWork?.id} />

          {watchedStartDate && (
            <div className="cw-form-schedule">
              <Space size={4} wrap>
                <Text type="secondary">Thời lượng nhanh:</Text>
                {DURATION_CHIPS.map((c) => (
                  <Button key={c.days} size="small" onClick={() => setDuration(c.days)}>
                    {c.label}
                  </Button>
                ))}
              </Space>
              {scheduleSummary && (
                <Text type="secondary" className="cw-form-schedule-summary">
                  {scheduleSummary.days} ngày
                  {scheduleSummary.sundays ? ` (gồm ${scheduleSummary.sundays} Chủ nhật)` : ''}
                </Text>
              )}
            </div>
          )}

          <AssignmentDailyStaffingGrid
            key={editingWork?.id ? `edit-${editingWork.id}` : `new-${open}`}
            startDate={watchedStartDate}
            endDate={watchedEndDate || watchedStartDate}
            users={users}
            nameById={staffingNameById}
            checked={dailyStaffingChecked}
            onChange={onDailyStaffingChange}
            busyMap={busyMap}
            canEdit
            otSource={editingWork?.id ? { sourceType: 'construction', sourceId: editingWork.id } : null}
          />

        </FormSection>

        <FormSection step={3} title="Tài liệu đính kèm">
          <Form.Item style={{ marginBottom: 4 }}>
            {editingWork && existingFiles.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {existingFiles
                  .filter((file) => !filesToDelete.includes(file.id))
                  .map((file) => (
                    <div
                      key={file.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 4,
                        padding: '4px 8px',
                        background: 'var(--app-fill-quaternary)',
                        borderRadius: 6,
                      }}
                    >
                      <Text ellipsis style={{ flex: 1, marginRight: 8 }}>
                        {file.name}
                      </Text>
                      <Button type="link" danger size="small" onClick={() => onMarkFileDelete?.(file.id)}>
                        Xóa
                      </Button>
                    </div>
                  ))}
              </div>
            )}
            <Upload
              multiple
              beforeUpload={() => false}
              fileList={pendingFiles}
              onChange={({ fileList }) => onPendingFilesChange?.(fileList)}
            >
              <Button icon={<PaperClipOutlined />} size="small">
                {editingWork ? 'Thêm file' : 'Chọn file'}
              </Button>
            </Upload>
          </Form.Item>
        </FormSection>
      </Form>
    </Drawer>
  )
}

export default ConstructionWorkFormModal
