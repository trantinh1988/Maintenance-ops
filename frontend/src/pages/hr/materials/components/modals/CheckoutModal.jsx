import { Alert, Button, DatePicker, Drawer, Form, Input, Select, Space, Tag } from 'antd'
import dayjs from 'dayjs'
import { useIsMobile } from '../../../../../hooks/useIsMobile'
import {
  CHECKOUT_DEST_COLORS,
  CHECKOUT_DEST_OPTIONS,
  CONDITION_OPTIONS,
  LOCATION_MODE_OPTIONS,
  REPAIR_STATUS_LABELS,
} from '../../constants'
import {
  atExpectedReturnDefaultTime,
  clampExpectedReturn,
  disableDateBeforeCheckout,
  expectedReturnNotBeforeCheckout,
  expectedReturnShowTime,
} from '../../utils/expectedReturnRules'

/**
 * Xuất kho một hoặc nhiều thiết bị cho một người — cùng một phiếu mượn, một tin Telegram xác nhận.
 * inStockAssets: thiết bị đang trong kho để chọn thêm.
 */
const CheckoutModal = ({
  open,
  inStockAssets = [],
  categories = [],
  buildings = [],
  submitting = false,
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
  const assetIds = Form.useWatch('asset_ids', form) || []
  const borrowerId = Form.useWatch('borrower_id', form)
  const buildingId = Form.useWatch('building_id', form)
  const locationMode = Form.useWatch('location_mode', form) || 'auto'
  const onSiteCategoryIds = new Set(categories.filter((c) => c.stays_on_site).map((c) => c.id))
  const selectedAssets = inStockAssets.filter((a) => assetIds.includes(a.id))
  const lockedCount = selectedAssets.filter((a) => onSiteCategoryIds.has(a.category)).length
  const locationModeHint = {
    auto: !selectedAssets.length
      ? 'Loại công cụ - dụng cụ đánh dấu «Để tại công trình» sẽ cố định tại công trình; còn lại đi theo người mượn.'
      : lockedCount === selectedAssets.length
        ? 'Tất cả thiết bị đã chọn thuộc loại «Để tại công trình» → cố định tại công trình.'
        : lockedCount
          ? `${lockedCount}/${selectedAssets.length} thiết bị thuộc loại «Để tại công trình» được cố định; còn lại đi theo người mượn.`
          : 'Thiết bị đi theo người mượn; trang Đang mượn gợi ý khi người mượn làm ở nơi khác phiếu.',
    lock: 'Thiết bị ở đúng công trình trên phiếu cho tới khi trả.',
    follow: 'Thiết bị đi theo người mượn; trang Đang mượn gợi ý khi người mượn làm ở nơi khác phiếu.',
  }[locationMode]
  const borrower = borrowerUsers.find((u) => u.id === borrowerId)

  const assetOptions = inStockAssets.map((a) => ({
    value: a.id,
    label: `${a.asset_code ? `${a.asset_code} · ` : ''}${a.name}${a.category_name ? ` (${a.category_name})` : ''}`,
  }))

  const activeProjects = projects
  const activeConstructionWorks = constructionWorks
  const activeIncidents = incidents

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
      label: `[Sửa chữa] #${r.id} – ${r.equipment_name || r.building_name || 'Sửa chữa'} (${
        REPAIR_STATUS_LABELS[r.status] || r.status
      })`,
    })),
  ]

  const isIncidentSite = typeof siteRef === 'string' && siteRef.startsWith('incident:')

  const applySiteSelection = (ref, all) => {
    const clearIds = {
      project_id: undefined,
      construction_work_id: undefined,
      repair_id: undefined,
      incident_id: undefined,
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
        incident_id: id,
        expected_return_at: undefined,
        purpose_label: inc
          ? `SC ${inc.title || `#${inc.id}`}${
              inc.building_name || inc.building?.name
                ? ` – ${inc.building_name || inc.building?.name}`
                : ''
            }`
          : 'Sự cố',
      })
      // Đã chọn đúng sự cố → công trình lấy theo sự cố, không đoán theo Điều phối
      setBorrowerHint(null)
    }
  }

  return (
    <Drawer
      rootClassName={`materials-drawer materials-drawer--checkout${isMobile ? ' materials-drawer--mobile' : ''}`}
      title={assetIds.length > 1 ? `Xuất kho — ${assetIds.length} thiết bị` : 'Xuất kho'}
      open={open}
      onClose={onCancel}
      width={isMobile ? '100%' : 'min(560px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Đóng</Button>
          <Button type="primary" onClick={onOk} loading={submitting} disabled={!assetIds.length}>
            {assetIds.length > 1 ? `Xác nhận xuất ${assetIds.length} thiết bị` : 'Xác nhận xuất'}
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
              building_id: undefined,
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
        }}
      >
        <Form.Item
          name="asset_ids"
          label="Thiết bị"
          rules={[{ required: true, type: 'array', min: 1, message: 'Chọn ít nhất một thiết bị trong kho' }]}
          extra={assetIds.length > 1 ? 'Các thiết bị được ghi chung một phiếu mượn.' : undefined}
        >
          <Select
            mode="multiple"
            showSearch
            optionFilterProp="label"
            placeholder="Chọn thiết bị trong kho"
            options={assetOptions}
            maxTagCount="responsive"
          />
        </Form.Item>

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
        <Form.Item name="incident_id" hidden>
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

        {destType === 'maintenance' && (
          <Form.Item
            name="building_id"
            label="Công trình"
            extra={
              buildingId
                ? 'Chọn tay — không gắn việc trên Điều phối.'
                : 'Để trống = lấy theo việc đang làm của người mượn trên Điều phối.'
            }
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

        {destType === 'maintenance' && borrowerHint && !buildingId && (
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


        {destType && destType !== 'personal' && (
          <Form.Item name="location_mode" label="Vị trí thiết bị" extra={locationModeHint}>
            <Select options={LOCATION_MODE_OPTIONS} />
          </Form.Item>
        )}

        <Form.Item
          name="borrower_id"
          label="Người mượn"
          rules={[{ required: true, message: 'Chọn người mượn' }]}
          extra={
            borrower
              ? borrower.telegram_linked
                ? 'Người mượn sẽ nhận tin Telegram xác nhận danh sách thiết bị.'
                : 'Người này chưa liên kết Telegram nên không nhận được tin xác nhận.'
              : undefined
          }
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Chọn nhân viên kỹ thuật"
            options={borrowerUsers.map((u) => ({
              value: u.id,
              label: `${u.full_name || u.username}${u.employee_code ? ` · ${u.employee_code}` : ''}`,
            }))}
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
          <Select options={CONDITION_OPTIONS} />
        </Form.Item>
        <Form.Item name="handover_notes_out" label="Ghi chú bàn giao">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default CheckoutModal
