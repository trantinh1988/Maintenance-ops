import { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Col,
  Drawer,
  Form,
  Input,
  Row,
  Select,
  Spin,
  message,
} from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { DateTimeField } from '../../../components/ui'
import { useAuthStore } from '../../../store/authStore'
import { isTechnicianRole } from '../../../utils/permissions'
import api from '../../../utils/api'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import AssignmentDailyStaffingGrid from '../../assignments/components/AssignmentDailyStaffingGrid'
import {
  enumerateTaskDates,
  gridToDaysPayload,
  daysToCheckedMap,
  seedCheckedForRange,
  unionUserIdsFromChecked,
  pruneCheckedToDates,
  inferShiftForWorkDate,
} from '../../assignments/staffingUtils'
import {
  mergeAssigneeSelectOptions,
  nameHintsFromIdsAndNames,
} from '../../../utils/assigneeSelectOptions'
import { INCIDENT_ASSIGN_STATUS_OPTIONS } from '../../../constants/incidentRepairLabels'
import { getApiErrorMessage } from '../utils'
import { focusFirstError } from '../../../utils/formErrors'

const { TextArea } = Input

/**
 * Drawer Phân công sự cố — đồng bộ với bước 2 của IncidentFormDrawer
 * (Người phụ trách + thời gian + Phân công theo ngày).
 * Nhân viên lấy từ lưới ngày (không còn field riêng).
 */
export default function IncidentTransferModal({
  open,
  users = [],
  leaderUsers = [],
  form,
  incident = null,
  confirming = false,
  onCancel,
  onSubmit,
}) {
  const isMobile = useIsMobile()
  const currentUser = useAuthStore((state) => state.user)
  const lockOwnLeader = isTechnicianRole(currentUser)
  const [submitting, setSubmitting] = useState(false)
  const [loadingStaffing, setLoadingStaffing] = useState(false)
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())

  const busy = confirming || submitting
  const executionStart = Form.useWatch('execution_start', form)
  const executionEnd = Form.useWatch('execution_end', form)
  const leaderId = Form.useWatch('leader_id', form)

  useEffect(() => {
    if (!open) return

    const start = incident?.execution_start
      ? dayjs(incident.execution_start)
      : dayjs().hour(8).minute(0).second(0).millisecond(0)
    const end = incident?.execution_end ? dayjs(incident.execution_end) : null
    const userIds = Array.isArray(incident?.assigned_user_ids)
      ? incident.assigned_user_ids
      : (incident?.leader ? [incident.leader] : [])

    form.setFieldsValue({
      leader_id: lockOwnLeader ? currentUser.id : incident?.leader || incident?.leader_id || undefined,
      execution_start: start,
      execution_end: end || undefined,
      reason: undefined,
      status: ['pending', 'in_progress', 'transferred'].includes(incident?.status)
        ? (incident.status === 'transferred' ? 'pending' : incident.status)
        : 'pending',
    })

    const cols = enumerateTaskDates(start, end || start)
    setDailyStaffingChecked(
      seedCheckedForRange(userIds, cols, (d) =>
        inferShiftForWorkDate(d, start, end || start),
      ),
    )

    if (!incident?.id) return
    setLoadingStaffing(true)
    api
      .get(`/incidents/${incident.id}/daily-staffing/`)
      .then((res) => {
        const days = res?.data?.days
        const hasDaily = Array.isArray(days) && days.some(
          (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
        )
        if (hasDaily) {
          setDailyStaffingChecked(daysToCheckedMap(days, { rangeStart: start, rangeEnd: end || start }))
        }
      })
      .catch(() => {})
      .finally(() => setLoadingStaffing(false))
  }, [open, incident, form])

  useEffect(() => {
    if (!open) return
    const cols = enumerateTaskDates(executionStart, executionEnd || executionStart)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
  }, [open, executionStart, executionEnd])

  const handleFinish = async (values) => {
    setSubmitting(true)
    try {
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
        reason: values.reason || '',
        status: values.status || 'pending',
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
      const reasonHeaders = incident?.id
        ? await confirmStaffingRemoval({
          loadBefore: async () => (await api.get(`/incidents/${incident.id}/daily-staffing/`))?.data?.days,
          afterDays: payload.days,
          nameOf: nameLookup(users, leaderUsers),
        })
        : {}
      if (reasonHeaders === null) return
      await onSubmit?.(payload, { headers: reasonHeaders })
    } catch (error) {
      if (!error?.errorFields) {
        message.error(getApiErrorMessage(error, 'Lỗi khi phân công'))
      }
      throw error
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      title="Phân công sự cố"
      open={open}
      onClose={busy ? undefined : onCancel}
      width={isMobile ? '100%' : 620}
      destroyOnClose
      className="incident-assign-drawer mnt-form-drawer"
      footer={(
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onCancel} disabled={busy}>Hủy</Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={busy}
            onClick={() => form.submit()}
          >
            Phân công
          </Button>
        </div>
      )}
    >
      <Spin spinning={loadingStaffing}>
        <Form form={form} layout="vertical" onFinish={handleFinish} onFinishFailed={(info) => focusFirstError(form, info)} disabled={busy}>
          {users.length === 0 ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message="Không có nhân viên kỹ thuật khả dụng để phân công"
              description="Cần có tài khoản role technician đang hoạt động."
            />
          ) : null}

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
                  incident?.leader ? [incident.leader] : [],
                  incident?.leader_name ? [incident.leader_name] : [],
                ),
              )}
            />
          </Form.Item>

          <Form.Item
            name="status"
            label="Trạng thái"
            rules={[{ required: true, message: 'Vui lòng chọn trạng thái' }]}
            initialValue="pending"
          >
            <Select
              placeholder="Chọn trạng thái"
              options={INCIDENT_ASSIGN_STATUS_OPTIONS}
            />
          </Form.Item>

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
            canEdit={!busy}
            busyCheck={{ exclude: incident?.id ? { kind: 'incident', id: incident.id } : null }}
          />

          <Form.Item name="reason" label="Ghi chú phân công" style={{ marginTop: 16 }}>
            <TextArea rows={2} placeholder="Ghi chú phân công (tuỳ chọn)" />
          </Form.Item>
        </Form>
      </Spin>
    </Drawer>
  )
}
