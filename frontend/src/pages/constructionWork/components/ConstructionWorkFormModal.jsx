import { Drawer, Form, Input, Select, Row, Col, DatePicker, AutoComplete, Upload, Button, Typography, Space } from 'antd'
import { PaperClipOutlined } from '@ant-design/icons'
import { useMemo, useRef } from 'react'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'
import { mergeAssigneeSelectOptions } from '../../../utils/assigneeSelectOptions'
import { useAuthStore } from '../../../store/authStore'

const { TextArea } = Input
const { Text } = Typography

const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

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
  const addressAutoFilledRef = useRef(false)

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
      height={isMobile ? '94%' : undefined}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      destroyOnClose
      afterOpenChange={(visible) => {
        if (!visible) {
          addressAutoFilledRef.current = false
          return
        }
        // Khi mở sửa: nếu địa chỉ trùng công trình có sẵn thì đánh dấu auto-fill
        const buildingName = form.getFieldValue('building_name')
        const currentAddress = String(form.getFieldValue('address') || '').trim()
        const knownAddress = resolveBuildingAddress(buildingName, buildingAddressByName)
        addressAutoFilledRef.current = Boolean(knownAddress && currentAddress === knownAddress)
      }}
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" size="small" onFinish={onSubmit}>
        <Row gutter={12}>
          <Col span={colSpan}>
            <Form.Item
              name="name"
              label="Mã Công Trình"
              rules={[{ required: true, message: 'Vui lòng nhập mã công trình' }]}
            >
              <Input placeholder="Nhập mã công trình" />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item
              name="building_name"
              label="Công trình"
              rules={[{ required: true, message: 'Vui lòng chọn hoặc nhập tên công trình' }]}
            >
              <AutoComplete
                options={buildingOptions.map((name) => ({ value: name }))}
                placeholder="Tìm hoặc nhập công trình"
                filterOption={filterSuggestOption}
                allowClear
                onSelect={applyAddressFromBuilding}
                onChange={handleBuildingNameChange}
              />
            </Form.Item>
          </Col>
        </Row>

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
            <Form.Item name="status" label="Trạng thái" initialValue="pending">
              <Select
                options={[
                  { label: 'Chờ thực hiện', value: 'pending' },
                  { label: 'Đang làm', value: 'in_progress' },
                  { label: 'Hoàn thành', value: 'completed' },
                  { label: 'Đã hủy', value: 'cancelled' },
                ]}
              />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={24}>
            <Form.Item
              name="address"
              label="Địa chỉ"
              extra="Công trình có sẵn: tự lấy địa chỉ. Công trình mới: nhập tay."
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
            <Form.Item name="start_date" label="Ngày bắt đầu">
              <DatePicker
                style={{ width: '100%' }}
                format="DD/MM/YYYY HH:mm"
                showTime={{ format: 'HH:mm', minuteStep: 15 }}
                needConfirm={false}
                placeholder="DD/MM/YYYY HH:mm"
              />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item name="end_date" label="Ngày kết thúc">
              <DatePicker
                style={{ width: '100%' }}
                format="DD/MM/YYYY HH:mm"
                showTime={{ format: 'HH:mm', minuteStep: 15 }}
                needConfirm={false}
                placeholder="DD/MM/YYYY HH:mm"
              />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="description" label="Mô tả" style={{ marginBottom: 8 }}>
          <TextArea rows={2} placeholder="Nhập mô tả công việc" />
        </Form.Item>

        <AssignmentDailyStaffingGrid
          key={editingWork?.id ? `edit-${editingWork.id}` : `new-${open}`}
          startDate={watchedStartDate}
          endDate={watchedEndDate || watchedStartDate}
          users={users}
          nameById={staffingNameById}
          checked={dailyStaffingChecked}
          onChange={onDailyStaffingChange}
          canEdit
        />

        <Form.Item label="Tài liệu đính kèm" style={{ marginBottom: 4, marginTop: 12 }}>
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
                      background: '#fafafa',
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
      </Form>
    </Drawer>
  )
}

export default ConstructionWorkFormModal
