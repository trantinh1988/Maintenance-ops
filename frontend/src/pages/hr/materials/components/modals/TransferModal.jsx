import { Alert, Button, Checkbox, DatePicker, Drawer, Form, Input, Select, Space, Tag } from 'antd'
import dayjs from 'dayjs'
import { DEST_OPTIONS, DEST_TYPE_COLORS } from '../../constants'
import {
  atExpectedReturnDefaultTime,
  clampExpectedReturn,
  disableDateBeforeCheckout,
  expectedReturnNotBeforeCheckout,
  expectedReturnShowTime,
} from '../../utils/expectedReturnRules'

const TransferModal = ({
  open,
  asset,
  form,
  onCancel,
  onOk,
  projects,
  constructionWorks,
  borrowerUsers,
  borrowerHint,
  setBorrowerHint,
  onFetchBorrowerContext,
  submitting = false,
  buildings = [],
}) => {
  const transferDestType = Form.useWatch('destination_type', form)
  const holderId = Form.useWatch('borrower_id', form)
  const transferBuildingId = Form.useWatch('building_id', form)
  const holderChanged = Boolean(holderId && asset?.current_holder && holderId !== asset.current_holder)
  const checkoutAt = asset?.checkout_at ? dayjs(asset.checkout_at) : null

  return (
    <Drawer
      rootClassName="materials-drawer"
      title={`Chuyển — ${asset?.name || ''}${asset?.current_holder_name ? ` (đang ở ${asset.current_holder_name})` : ''}`}
      open={open}
      onClose={onCancel}
      width="min(560px, 96vw)"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={onOk} loading={submitting}>
            Xác nhận chuyển
          </Button>
        </Space>
      }
    >
      <Form
        form={form}
        layout="vertical"
        onValuesChange={(changed, all) => {
          if (changed.destination_type) {
            setBorrowerHint(null)
            form.setFieldsValue({
              project_id: undefined,
              construction_work_id: undefined,
              building_id: undefined,
              expected_return_at: undefined,
              purpose_label: changed.destination_type === 'personal' ? 'Điều động → Cá nhân' : undefined,
              location_locked: changed.destination_type === 'personal' ? false : all.location_locked,
            })
            if (all.borrower_id && ['maintenance', 'incident', 'construction'].includes(changed.destination_type)) {
              onFetchBorrowerContext(all.borrower_id, changed.destination_type)
            }
          }
          if (changed.borrower_id && ['maintenance', 'incident', 'construction'].includes(all.destination_type)) {
            onFetchBorrowerContext(changed.borrower_id, all.destination_type)
          }
          if (changed.project_id) {
            const p = projects.find((x) => x.id === changed.project_id)
            if (p?.planned_end_date) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(
                  atExpectedReturnDefaultTime(p.planned_end_date),
                  checkoutAt,
                ),
                purpose_label: `Chuyển → Dự án ${p.code || p.name}`,
              })
            }
          }
          if (
            changed.location_locked !== undefined &&
            borrowerHint &&
            ['maintenance', 'incident'].includes(all.destination_type)
          ) {
            const raw = changed.location_locked
              ? borrowerHint.current_expected_return_at || borrowerHint.expected_return_at
              : borrowerHint.expected_return_at
            if (raw) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(dayjs(raw), checkoutAt),
              })
            }
          }
          if (changed.construction_work_id) {
            const w = constructionWorks.find((x) => x.id === changed.construction_work_id)
            if (w?.end_date) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(dayjs(w.end_date), checkoutAt),
                purpose_label: `Chuyển → Thi công ${w.building_name || w.name}`,
              })
            }
          }
        }}
      >
        <Form.Item name="destination_type" label="Chuyển tới" rules={[{ required: true }]}>
          <Select
            options={DEST_OPTIONS.filter((o) => o.value !== 'repair')}
            optionRender={(option) => (
              <Tag color={DEST_TYPE_COLORS[option.value] || 'default'} style={{ marginInlineEnd: 0 }}>
                {option.label}
              </Tag>
            )}
            labelRender={(props) => (
              <Tag color={DEST_TYPE_COLORS[props.value] || 'default'} style={{ marginInlineEnd: 0 }}>
                {props.label}
              </Tag>
            )}
          />
        </Form.Item>

        {transferDestType === 'project' && (
          <Form.Item name="project_id" label="Dự án" rules={[{ required: true, message: 'Chọn dự án' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={projects.map((p) => ({
                value: p.id,
                label: `${p.code || ''} ${p.name}`.trim(),
              }))}
            />
          </Form.Item>
        )}

        {transferDestType === 'construction' && (
          <Form.Item
            name="construction_work_id"
            label="Công việc thi công"
            rules={[{ required: true, message: 'Chọn công việc' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={[
                ...constructionWorks.map((w) => ({
                  value: w.id,
                  label: `${w.name}${w.building_name ? ` – ${w.building_name}` : ''}`,
                })),
                ...(borrowerHint?.construction_work_id &&
                !constructionWorks.some((w) => w.id === borrowerHint.construction_work_id)
                  ? [{
                      value: borrowerHint.construction_work_id,
                      label: `${borrowerHint.construction_work_name || borrowerHint.building_name || 'Thi công'}${
                        borrowerHint.building_name && borrowerHint.construction_work_name
                          ? ` – ${borrowerHint.building_name}`
                          : ''
                      }`,
                    }]
                  : []),
              ]}
            />
          </Form.Item>
        )}

        {transferDestType === 'construction' && borrowerHint?.building_name && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Công trình lấy từ phân công thi công của người giữ"
            description={
              <div>
                <strong>Đang tại:</strong> {borrowerHint.building_name}
              </div>
            }
          />
        )}

        {(transferDestType === 'maintenance' || transferDestType === 'incident') && (
          <Form.Item
            name="building_id"
            label="Công trình"
            tooltip="Để trống = lấy theo việc đang làm của người giữ trên Điều phối."
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Theo Điều phối"
              options={buildings.map((b) => ({ value: b.id, label: b.region ? `${b.name} (${b.region})` : b.name }))}
            />
          </Form.Item>
        )}

        {(transferDestType === 'maintenance' || transferDestType === 'incident') && borrowerHint && !transferBuildingId && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Công trình lấy từ phân công Điều phối của người giữ"
            description={
              <div>
                <strong>Đang tại:</strong> {borrowerHint.building_name || '—'}
                {borrowerHint.region ? ` (${borrowerHint.region})` : ''}
              </div>
            }
          />
        )}

        {transferDestType && transferDestType !== 'personal' && (
          <Form.Item
            name="location_locked"
            valuePropName="checked"
            extra="Thiết bị ở đúng công trình này cho đến khi trả. Người giữ sang công trình khác thì thiết bị không đi theo."
          >
            <Checkbox>Cố định tại công trình</Checkbox>
          </Form.Item>
        )}

        <Form.Item
          name="borrower_id"
          label="Người giữ"
          rules={[{ required: true, message: 'Chọn người giữ' }]}
          extra={
            holderChanged
              ? 'Người giữ mới nhận tin Telegram bàn giao; người giữ cũ nhận tin đã chuyển.'
              : 'Người giữ nhận tin Telegram báo nơi dùng mới.'
          }
        >
          <Select
            showSearch
            optionFilterProp="label"
            options={[
              ...borrowerUsers.map((u) => ({
                value: u.id,
                label: `${u.full_name || u.username}${u.employee_code ? ` · ${u.employee_code}` : ''}`,
              })),
              // Người giữ hiện tại không còn trong danh sách mượn (đổi phòng ban…) vẫn hiện tên
              ...(asset?.current_holder && !borrowerUsers.some((u) => u.id === asset.current_holder)
                ? [{ value: asset.current_holder, label: asset.current_holder_name || `#${asset.current_holder}` }]
                : []),
            ]}
          />
        </Form.Item>
        <Form.Item
          name="expected_return_at"
          label="Ngày dự kiến trả (mới)"
          rules={[expectedReturnNotBeforeCheckout(checkoutAt)]}
        >
          <DatePicker
            showTime={expectedReturnShowTime}
            style={{ width: '100%' }}
            format="DD/MM/YYYY HH:mm"
            disabledDate={disableDateBeforeCheckout(checkoutAt)}
          />
        </Form.Item>
        {transferDestType !== 'personal' ? (
          <Form.Item name="purpose_label" label="Mục đích / nhãn">
            <Input />
          </Form.Item>
        ) : (
          <Form.Item name="purpose_label" hidden>
            <Input />
          </Form.Item>
        )}
        <Form.Item name="handover_notes" label="Ghi chú chuyển">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default TransferModal
