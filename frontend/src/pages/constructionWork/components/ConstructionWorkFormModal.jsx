import { Drawer, Form, Input, Select, Row, Col, DatePicker, AutoComplete, Upload, Button, Typography, Tag, Space } from 'antd'
import { PaperClipOutlined, CloseOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'

const { TextArea } = Input
const { Text } = Typography

/** Chọn nhiều ngày tạm ngưng (không liên tiếp) trong khoảng thực hiện. */
const ExcludedDatesField = ({ value = [], onChange, startDate, endDate }) => {
  const dates = (Array.isArray(value) ? value : [])
    .map((d) => (dayjs.isDayjs(d) ? d : dayjs(d)))
    .filter((d) => d.isValid())
    .sort((a, b) => a.valueOf() - b.valueOf())

  const keys = new Set(dates.map((d) => d.format('YYYY-MM-DD')))

  const disabledDate = (current) => {
    if (!current) return false
    if (startDate && dayjs(startDate).isValid() && current.isBefore(dayjs(startDate), 'day')) {
      return true
    }
    if (endDate && dayjs(endDate).isValid() && current.isAfter(dayjs(endDate), 'day')) {
      return true
    }
    return keys.has(current.format('YYYY-MM-DD'))
  }

  const handleAdd = (date) => {
    if (!date || !dayjs.isDayjs(date) || !date.isValid()) return
    const key = date.format('YYYY-MM-DD')
    if (keys.has(key)) return
    onChange?.([...dates, date.startOf('day')])
  }

  const handleRemove = (key) => {
    onChange?.(dates.filter((d) => d.format('YYYY-MM-DD') !== key))
  }

  return (
    <div>
      <DatePicker
        style={{ width: '100%' }}
        format="DD/MM/YYYY"
        placeholder="Chọn ngày tạm ngưng"
        disabledDate={disabledDate}
        onChange={handleAdd}
        value={null}
        allowClear={false}
      />
      {dates.length > 0 && (
        <Space size={[4, 4]} wrap style={{ marginTop: 8 }}>
          {dates.map((d) => {
            const key = d.format('YYYY-MM-DD')
            return (
              <Tag
                key={key}
                closable
                closeIcon={<CloseOutlined />}
                onClose={(e) => {
                  e.preventDefault()
                  handleRemove(key)
                }}
              >
                {d.format('DD/MM/YYYY')}
              </Tag>
            )
          })}
        </Space>
      )}
      <Text type="secondary" style={{ display: 'block', marginTop: 6, fontSize: 12 }}>
        Ngày không thực hiện trong khoảng bắt đầu → kết thúc (Timeline / Lịch công tác bỏ qua các ngày này).
      </Text>
    </div>
  )
}

const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

const userSelectOptions = (users) =>
  users.map((user) => {
    const codePart = user.employee_code ? ` [${user.employee_code}]` : ''
    const deptPart = user.department ? ` (${user.department})` : ''
    const label = `${user.full_name || user.username || `User ${user.id}`}${codePart}${deptPart}`.trim()
    return {
      label,
      value: user.id,
      searchText: `${user.full_name || ''} ${user.employee_code || ''}`,
    }
  })

const ConstructionWorkFormModal = ({
  open,
  editingWork,
  form,
  users,
  leaderUsers = [],
  isProjectManager = false,
  buildingOptions = [],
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

  return (
    <Drawer
      className="construction-work-form-drawer"
      title={editingWork ? 'Chỉnh sửa Công việc Thi công' : 'Thêm Công việc Thi công Mới'}
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(720px, 96vw)'}
      destroyOnClose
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
                  { label: 'Chưa bắt đầu', value: 'pending' },
                  { label: 'Đang thực hiện', value: 'in_progress' },
                  { label: 'Hoàn thành', value: 'completed' },
                  { label: 'Đã hủy', value: 'cancelled' },
                ]}
              />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={24}>
            <Form.Item name="leader" label="Người phụ trách">
              <Select
                allowClear={!isProjectManager}
                disabled={isProjectManager}
                placeholder="Tìm theo tên hoặc mã NV"
                showSearch
                optionFilterProp="label"
                filterOption={(input, option) =>
                  (option?.searchText ?? '').toLowerCase().includes(input.toLowerCase().trim())
                }
                options={userSelectOptions(leaderUsers)}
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

        <Form.Item
          noStyle
          shouldUpdate={(prev, next) =>
            prev.start_date !== next.start_date || prev.end_date !== next.end_date
          }
        >
          {({ getFieldValue }) => (
            <Form.Item
              name="excluded_dates"
              label="Ngày tạm ngưng"
              style={{ marginBottom: 8 }}
            >
              <ExcludedDatesField
                startDate={getFieldValue('start_date')}
                endDate={getFieldValue('end_date')}
              />
            </Form.Item>
          )}
        </Form.Item>

        <Form.Item name="description" label="Mô tả" style={{ marginBottom: 8 }}>
          <TextArea rows={2} placeholder="Nhập mô tả công việc" />
        </Form.Item>

        <AssignmentDailyStaffingGrid
          key={editingWork?.id ? `edit-${editingWork.id}` : `new-${open}`}
          startDate={watchedStartDate}
          endDate={watchedEndDate || watchedStartDate}
          users={users}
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
