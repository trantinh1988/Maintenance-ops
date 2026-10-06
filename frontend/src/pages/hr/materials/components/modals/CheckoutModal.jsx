import { Alert, Button, Checkbox, DatePicker, Drawer, Form, Input, Select, Space, Tag } from 'antd'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../../hooks/useIsMobile'
import { CHECKOUT_DEST_COLORS, CHECKOUT_DEST_OPTIONS } from '../../constants'
import {
  atExpectedReturnDefaultTime,
  clampExpectedReturn,
  disableDateBeforeCheckout,
  expectedReturnNotBeforeCheckout,
  expectedReturnShowTime,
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
  incidents = [],
  borrowerUsers,
  borrowerHint,
  setBorrowerHint,
  onFetchBorrowerContext,
}) => {
  const isMobile = useIsMobile()
  const destType = Form.useWatch('destination_type', form)
  const checkoutAt = Form.useWatch('checkout_at', form)
  const siteRef = Form.useWatch('site_ref', form)

  const activeProjects = projects.filter((p) => ['in_progress', 'planning'].includes(p.status))
  const activeConstructionWorks = constructionWorks.filter((w) =>
    ['in_progress', 'pending'].includes(w.status),
  )
  const activeIncidents = incidents.filter((i) => ['open', 'in_progress'].includes(i.status))

  const constructionSiteOptions = [
    ...activeProjects.map((p) => ({
      value: `project:${p.id}`,
      label: `[Dự án] ${`${p.code || ''} ${p.name}`.trim()}`,
    })),
    ...activeConstructionWorks.map((w) => ({
      value: `construction:${w.id}`,
      label: `[Thi công] ${w.name}${w.building_name ? ` – ${w.building_name}` : ''}`,
    })),
  ]
  if (
    borrowerHint?.construction_work_id &&
    !constructionSiteOptions.some((o) => o.value === `construction:${borrowerHint.construction_work_id}`)
  ) {
    const place = borrowerHint.building_name || borrowerHint.construction_work_name || ''
    constructionSiteOptions.push({
      value: `construction:${borrowerHint.construction_work_id}`,
      label: `[Thi công] ${borrowerHint.construction_work_name || place}${
        borrowerHint.building_name && borrowerHint.construction_work_name
          ? ` – ${borrowerHint.building_name}`
          : ''
      }`,
    })
  }
  if (
    borrowerHint?.project_id &&
    !constructionSiteOptions.some((o) => o.value === `project:${borrowerHint.project_id}`)
  ) {
    constructionSiteOptions.push({
      value: `project:${borrowerHint.project_id}`,
      label: `[Dự án] ${`${borrowerHint.project_code || ''} ${borrowerHint.project_name || borrowerHint.building_name || ''}`.trim()}`,
    })
  }

  const incidentRepairOptions = [
    ...activeIncidents.map((i) => ({
      value: `incident:${i.id}`,
      label: `[Sự cố] ${i.title || `#${i.id}`}${
        i.building_name || i.building?.name ? ` – ${i.building_name || i.building?.name}` : ''
      }`,
    })),
    ...repairs.map((r) => ({
      value: `repair:${r.id}`,
      label: `[Sửa chữa] #${r.id} – ${r.equipment_name || r.building_name || 'Sửa chữa'} (${r.status})`,
    })),
  ]

  const isIncidentSite = typeof siteRef === 'string' && siteRef.startsWith('incident:')

  const applySiteSelection = (ref, all) => {
    const clearIds = {
      project_id: undefined,
      construction_work_id: undefined,
      repair_id: undefined,
    }
    if (!ref || typeof ref !== 'string') {
      form.setFieldsValue({
        ...clearIds,
        expected_return_at: undefined,
        purpose_label: undefined,
      })
      setBorrowerHint(null)
      return
    }
    const [kind, idStr] = ref.split(':')
    const id = Number(idStr)

    if (kind === 'project') {
      const p = projects.find((x) => x.id === id)
      setBorrowerHint(null)
      form.setFieldsValue({
        ...clearIds,
        project_id: id,
        expected_return_at: p?.planned_end_date
          ? clampExpectedReturn(atExpectedReturnDefaultTime(p.planned_end_date), all.checkout_at)
          : undefined,
        purpose_label: p ? `Dự án ${p.code || p.name}` : undefined,
      })
      return
    }
    if (kind === 'construction') {
      const w = constructionWorks.find((x) => x.id === id)
      if (!w) {
        form.setFieldsValue({
          ...clearIds,
          construction_work_id: id,
        })
        return
      }
      setBorrowerHint(null)
      form.setFieldsValue({
        ...clearIds,
        construction_work_id: id,
        expected_return_at: w?.end_date
          ? clampExpectedReturn(dayjs(w.end_date), all.checkout_at)
          : undefined,
        purpose_label: w ? `Thi công ${w.building_name || w.name}` : undefined,
      })
      return
    }
    if (kind === 'repair') {
      const r = repairs.find((x) => x.id === id)
      setBorrowerHint(null)
      form.setFieldsValue({
        ...clearIds,
        repair_id: id,
        expected_return_at: r?.expected_return_date
          ? clampExpectedReturn(dayjs(r.expected_return_date), all.checkout_at)
          : undefined,
        purpose_label: r ? `Sửa chữa #${r.id}` : undefined,
      })
      return
    }
    if (kind === 'incident') {
      const inc = incidents.find((x) => x.id === id)
      form.setFieldsValue({
        ...clearIds,
        expected_return_at: undefined,
        purpose_label: inc
          ? `SC ${inc.title || `#${inc.id}`}${
              inc.building_name || inc.building?.name
                ? ` – ${inc.building_name || inc.building?.name}`
                : ''
            }`
          : 'Sự cố',
      })
      if (all.borrower_id) onFetchBorrowerContext(all.borrower_id, 'incident')
      else setBorrowerHint(null)
    }
  }

  return (
    <Drawer
      rootClassName={`materials-drawer materials-drawer--checkout${isMobile ? ' materials-drawer--mobile' : ''}`}
      title={`Xuất kho — ${asset?.name || ''}`}
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(560px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={onOk}>
            Xác nhận xuất
          </Button>
        </Space>
      }
    >
      <Form
        form={form}
        layout="vertical"
        onValuesChange={(changed, all) => {
          if (changed.destination_type !== undefined) {
            setBorrowerHint(null)
            form.setFieldsValue({
              project_id: undefined,
              construction_work_id: undefined,
              repair_id: undefined,
              site_ref: undefined,
              expected_return_at: undefined,
              purpose_label: changed.destination_type === 'personal' ? 'Cá nhân' : undefined,
              location_locked: changed.destination_type === 'personal' ? false : all.location_locked,
            })
            if (all.borrower_id && changed.destination_type === 'maintenance') {
              onFetchBorrowerContext(all.borrower_id, 'maintenance')
            } else if (all.borrower_id && changed.destination_type === 'construction_site') {
              onFetchBorrowerContext(all.borrower_id, 'construction')
            }
          }
          if (changed.borrower_id) {
            if (all.destination_type === 'maintenance') {
              onFetchBorrowerContext(changed.borrower_id, 'maintenance')
            } else if (all.destination_type === 'construction_site') {
              onFetchBorrowerContext(changed.borrower_id, 'construction')
            } else if (
              all.destination_type === 'incident_repair' &&
              typeof all.site_ref === 'string' &&
              all.site_ref.startsWith('incident:')
            ) {
              onFetchBorrowerContext(changed.borrower_id, 'incident')
            }
          }
          if (changed.checkout_at) {
            const expected = all.expected_return_at
            if (expected && dayjs(expected).isBefore(dayjs(changed.checkout_at))) {
              form.setFieldsValue({ expected_return_at: dayjs(changed.checkout_at) })
            } else {
              form.validateFields(['expected_return_at']).catch(() => {})
            }
          }
          if (changed.site_ref !== undefined) {
            applySiteSelection(changed.site_ref, all)
          }
          if (
            changed.location_locked !== undefined &&
            borrowerHint &&
            (all.destination_type === 'maintenance' ||
              (all.destination_type === 'incident_repair' &&
                typeof all.site_ref === 'string' &&
                all.site_ref.startsWith('incident:')))
          ) {
            const raw = changed.location_locked
              ? borrowerHint.current_expected_return_at || borrowerHint.expected_return_at
              : borrowerHint.expected_return_at
            if (raw) {
              form.setFieldsValue({
                expected_return_at: clampExpectedReturn(raw, all.checkout_at),
              })
            }
          }
        }}
      >
        <Form.Item name="destination_type" label="Xuất tới" rules={[{ required: true }]}>
          <Select
            options={CHECKOUT_DEST_OPTIONS}
            optionRender={(option) => (
              <Tag color={CHECKOUT_DEST_COLORS[option.value] || 'default'} style={{ marginInlineEnd: 0 }}>
                {option.label}
              </Tag>
            )}
            labelRender={(props) => (
              <Tag color={CHECKOUT_DEST_COLORS[props.value] || 'default'} style={{ marginInlineEnd: 0 }}>
                {props.label}
              </Tag>
            )}
          />
        </Form.Item>

        {/* IDs thực tế — submit đọc các field này */}
        <Form.Item name="project_id" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="construction_work_id" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="repair_id" hidden>
          <Input />
        </Form.Item>

        {destType === 'construction_site' && (
          <Form.Item
            name="site_ref"
            label="Công trình"
            rules={[{ required: true, message: 'Chọn công trình' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Dự án hoặc hạng mục thi công"
              options={constructionSiteOptions}
            />
          </Form.Item>
        )}

        {destType === 'incident_repair' && (
          <Form.Item
            name="site_ref"
            label="Công trình"
            rules={[{ required: true, message: 'Chọn công trình' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Sự cố hoặc phiếu sửa chữa"
              options={incidentRepairOptions}
            />
          </Form.Item>
        )}

        {destType === 'construction_site' && borrowerHint && (borrowerHint.building_name || borrowerHint.project_name) && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Công trình lấy từ phân công thi công của người mượn"
            description={
              <div>
                <strong>Đang tại:</strong>{' '}
                {borrowerHint.building_name || borrowerHint.project_name || '—'}
              </div>
            }
          />
        )}

        {destType === 'maintenance' && borrowerHint && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Công trình lấy tự động từ Điều phối / Công trình bảo trì"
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

        {destType === 'incident_repair' && isIncidentSite && borrowerHint && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Công trình sự cố lấy tự động từ Điều phối theo người mượn"
            description={
              <div>
                <strong>Đang tại:</strong> {borrowerHint.building_name || '—'}
                {borrowerHint.region ? ` (${borrowerHint.region})` : ''}
              </div>
            }
          />
        )}

        {destType && destType !== 'personal' && (
          <Form.Item
            name="location_locked"
            valuePropName="checked"
            extra="Thiết bị ở đúng công trình này cho đến khi trả. Người mượn sang công trình khác thì thiết bị không đi theo."
          >
            <Checkbox>Cố định tại công trình</Checkbox>
          </Form.Item>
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
            showTime={expectedReturnShowTime}
            style={{ width: '100%' }}
            format="DD/MM/YYYY HH:mm"
            inputReadOnly={isMobile}
            disabledDate={disableDateBeforeCheckout(checkoutAt)}
            getPopupContainer={(node) => node.parentElement || document.body}
          />
        </Form.Item>

        {destType && destType !== 'maintenance' && destType !== 'personal' && !(destType === 'incident_repair' && isIncidentSite) && (
          <Form.Item name="purpose_label" label="Mục đích / nhãn">
            <Input placeholder="Tự điền theo công việc đã chọn" />
          </Form.Item>
        )}

        {(destType === 'maintenance' ||
          destType === 'personal' ||
          (destType === 'incident_repair' && isIncidentSite)) && (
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
    </Drawer>
  )
}

export default CheckoutModal
