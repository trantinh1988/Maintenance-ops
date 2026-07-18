import { Alert, DatePicker, Form, Input, Modal, Select, Tag } from 'antd'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../../hooks/useIsMobile'
import { DEST_OPTIONS, DEST_TYPE_COLORS } from '../../constants'
import {
  clampExpectedReturn,
  disableDateBeforeCheckout,
  expectedReturnNotBeforeCheckout,
} from '../../utils/expectedReturnRules'

const CheckoutModal = ({
  open,
  asset,
  form,
  onCancel,
  onOk,
  projects,
  constructionWorks,
  repairs,
  borrowerUsers,
  borrowerHint,
  setBorrowerHint,
  onFetchBorrowerContext,
}) => {
  const isMobile = useIsMobile()
  const destType = Form.useWatch('destination_type', form)
  const checkoutAt = Form.useWatch('checkout_at', form)

  return (
    <Modal
      rootClassName={`materials-modal materials-modal--checkout${isMobile ? ' materials-modal--mobile' : ''}`}
      className={isMobile ? 'materials-modal-dialog--mobile' : undefined}
      title={`Xuất kho — ${asset?.name || ''}`}
      open={open}
      onCancel={onCancel}
      onOk={onOk}
      okText="Xác nhận xuất"
      width={isMobile ? '100%' : 560}
      centered={!isMobile}
      destroyOnClose
      styles={
        isMobile
          ? {
              wrapper: { overflow: 'hidden' },
              content: {
                height: '100dvh',
                maxHeight: '100dvh',
                borderRadius: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              },
              body: {
                flex: '1 1 auto',
                minHeight: 0,
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                padding: '12px 14px',
              },
              header: { padding: '12px 14px', marginBottom: 0, flexShrink: 0 },
              footer: {
                padding: '10px 14px calc(10px + env(safe-area-inset-bottom, 0px))',
                marginTop: 0,
                flexShrink: 0,
              },
            }
          : undefined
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
              repair_id: undefined,
              expected_return_at: undefined,
              purpose_label: changed.destination_type === 'personal' ? 'Cá nhân' : undefined,
            })
            if (all.borrower_id && ['maintenance', 'incident'].includes(changed.destination_type)) {
              onFetchBorrowerContext(all.borrower_id, changed.destination_type)
            }
          }
          if (changed.borrower_id && ['maintenance', 'incident'].includes(all.destination_type)) {
            onFetchBorrowerContext(changed.borrower_id, all.destination_type)
          }
          if (changed.checkout_at) {
            const expected = all.expected_return_at
            if (expected && dayjs(expected).isBefore(dayjs(changed.checkout_at))) {
              form.setFieldsValue({ expected_return_at: dayjs(changed.checkout_at) })
            } else {
              form.validateFields(['expected_return_at']).catch(() => {})
            }
          }
          if (changed.project_id) {
            const p = projects.find((x) => x.id === changed.project_id)
            if (p?.planned_end_date) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(
                  dayjs(p.planned_end_date).hour(17).minute(0),
                  all.checkout_at,
                ),
                purpose_label: `Dự án ${p.code || p.name}`,
              })
            }
          }
          if (changed.construction_work_id) {
            const w = constructionWorks.find((x) => x.id === changed.construction_work_id)
            if (w?.end_date) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(dayjs(w.end_date), all.checkout_at),
                purpose_label: `Thi công ${w.name}`,
              })
            }
          }
          if (changed.repair_id) {
            const r = repairs.find((x) => x.id === changed.repair_id)
            if (r?.expected_return_date) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(
                  dayjs(r.expected_return_date),
                  all.checkout_at,
                ),
                purpose_label: `Sửa chữa #${r.id}`,
              })
            }
          }
        }}
      >
        <Form.Item name="destination_type" label="Xuất tới" rules={[{ required: true }]}>
          <Select
            options={DEST_OPTIONS}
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

        {destType === 'project' && (
          <Form.Item
            name="project_id"
            label="Công trình dự án"
            rules={[{ required: true, message: 'Chọn công trình dự án' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={projects
                .filter((p) => ['in_progress', 'planning'].includes(p.status))
                .map((p) => ({
                  value: p.id,
                  label: `${p.code || ''} ${p.name}`.trim(),
                }))}
            />
          </Form.Item>
        )}

        {destType === 'construction' && (
          <Form.Item
            name="construction_work_id"
            label="Hạng mục nhỏ"
            rules={[{ required: true, message: 'Chọn hạng mục nhỏ' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={constructionWorks
                .filter((w) => ['in_progress', 'pending'].includes(w.status))
                .map((w) => ({
                  value: w.id,
                  label: `${w.name}${w.building_name ? ` – ${w.building_name}` : ''}`,
                }))}
            />
          </Form.Item>
        )}

        {destType === 'repair' && (
          <Form.Item
            name="repair_id"
            label="Phiếu sửa chữa"
            rules={[{ required: true, message: 'Chọn phiếu đang thực hiện' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={repairs.map((r) => ({
                value: r.id,
                label: `#${r.id} – ${r.equipment_name || r.building_name || 'Sửa chữa'} (${r.status})`,
              }))}
            />
          </Form.Item>
        )}

        {(destType === 'maintenance' || destType === 'incident') && borrowerHint && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={
              destType === 'maintenance'
                ? 'Công trình lấy tự động từ Điều phối / Công trình bảo trì'
                : 'Công trình lấy tự động từ Điều phối / Công việc sự cố'
            }
            description={
              <div>
                <div>
                  <strong>Đang tại:</strong> {borrowerHint.building_name || '—'}
                  {borrowerHint.region ? ` (${borrowerHint.region})` : ''}
                </div>
                {borrowerHint.maintenance_dot != null && (
                  <div>
                    <strong>Đợt:</strong> {borrowerHint.maintenance_dot}
                  </div>
                )}
              </div>
            }
          />
        )}

        <Form.Item name="borrower_id" label="Người mượn" rules={[{ required: true, message: 'Chọn người mượn' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            options={borrowerUsers.map((u) => ({ value: u.id, label: u.full_name || u.username }))}
          />
        </Form.Item>

        <Form.Item name="checkout_at" label="Ngày mượn" rules={[{ required: true, message: 'Chọn ngày mượn' }]}>
          <DatePicker
            showTime
            style={{ width: '100%' }}
            format="DD/MM/YYYY HH:mm"
            inputReadOnly={isMobile}
            getPopupContainer={(node) => node.parentElement || document.body}
          />
        </Form.Item>

        <Form.Item
          name="expected_return_at"
          label="Ngày dự kiến trả"
          dependencies={['checkout_at']}
          rules={[expectedReturnNotBeforeCheckout(() => form.getFieldValue('checkout_at'))]}
        >
          <DatePicker
            showTime
            style={{ width: '100%' }}
            format="DD/MM/YYYY HH:mm"
            inputReadOnly={isMobile}
            disabledDate={disableDateBeforeCheckout(checkoutAt)}
            getPopupContainer={(node) => node.parentElement || document.body}
          />
        </Form.Item>

        {destType &&
          destType !== 'maintenance' &&
          destType !== 'incident' &&
          destType !== 'personal' && (
          <Form.Item name="purpose_label" label="Mục đích / nhãn">
            <Input placeholder="Tự điền theo công việc đã chọn" />
          </Form.Item>
        )}

        {(destType === 'maintenance' || destType === 'incident' || destType === 'personal') && (
          <Form.Item name="purpose_label" label="Mục đích / nhãn" hidden>
            <Input />
          </Form.Item>
        )}

        <Form.Item name="condition_out" label="Tình trạng bàn giao" initialValue="good">
          <Select
            options={[
              { value: 'good', label: 'Tốt' },
              { value: 'fair', label: 'Khá' },
              { value: 'damaged', label: 'Hư hỏng' },
            ]}
          />
        </Form.Item>
        <Form.Item name="handover_notes_out" label="Ghi chú bàn giao">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default CheckoutModal
