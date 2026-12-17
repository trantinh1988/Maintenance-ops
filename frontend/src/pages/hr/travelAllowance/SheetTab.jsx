import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, DatePicker, Empty, Form, InputNumber, Input, Modal, Segmented, Spin, Table, Tooltip, message } from 'antd'
import { EditOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../utils/api'
import { ExportMenu, PageToolbar, ReloadButton, StatCards } from '../../../components/ui'
import {
  AMOUNT_ITEMS, sheetRows, dayLabel, fmtKm, fmtMoney, fmtNum, kmNote, missingText, periodRange, routeText, fmtHours, fuelHint, nightHint
} from './travelModel'
import { exportPersonExcel, exportTravelExcel, printPerson, printTravel } from './travelExport'
import SiteKmModal from './SiteKmModal'

/** Ô của phiếu tuần (bảng xoay: dòng = mục, cột = ngày). */
function SheetCell({ rowKey, day, canEdit, onEditKm }) {
  if (rowKey === 'morning' || rowKey === 'afternoon') {
    const names = day[rowKey]
    const label = rowKey === 'morning' ? day.am_label : day.pm_label
    const quiet = ['Ở công ty', 'Ngày nghỉ', 'Nghỉ lễ'].includes(label)
    return (
      <div>
        {names.map((n) => <div key={n}>{n}</div>)}
        {!names.length && label && <span className={quiet ? 'ta-muted' : 'ta-muted-warn'}>{label}</span>}
        {rowKey === 'afternoon' && day.ot_only.length > 0 && (
          <div className="ta-muted">Tăng ca: {day.ot_only.join(', ')}</div>
        )}
        {rowKey === 'afternoon' && day.ot_pending?.length > 0 && (
          <Tooltip title="Phiếu Tăng ca đã làm nhưng chưa duyệt xong — duyệt ở trang Duyệt OT thì km tự được tính">
            <div className="ta-muted-warn">Tăng ca chờ duyệt — chưa tính km: {day.ot_pending.join(', ')}</div>
          </Tooltip>
        )}
      </div>
    )
  }
  if (rowKey === 'km') {
    const edit = canEdit && (
      <Tooltip title="Sửa km ngày này">
        <Button size="small" type="text" icon={<EditOutlined />} onClick={() => onEditKm(day)} aria-label="Sửa km ngày" />
      </Tooltip>
    )
    if (day.override?.mode === 'province') {
      return (
        <div>
          <b>Công tác tỉnh</b> ✎{edit}
          <div className="ta-note-edit">Đã sửa: {day.override.note}</div>
        </div>
      )
    }
    if (day.province) {
      return <div className="ta-muted">{day.province_rest ? 'CN nghỉ tại tỉnh' : 'Công tác tỉnh'}<div>Không tính km</div></div>
    }
    const hasTrip = day.legs.length > 0 || day.override
    if (!hasTrip) return null
    if (day.km == null) {
      return (
        <div>
          <span className="ta-tag-warn">Thiếu km</span>{edit}
          <div className="ta-muted-warn">{missingText(day)}</div>
        </div>
      )
    }
    return (
      <Tooltip title={routeText(day)}>
        <div>
          <b>{fmtNum(day.km)}</b>{day.override && ' ✎'}{edit}
          <div className={day.override ? 'ta-note-edit' : 'ta-muted'}>
            {day.override ? `Đã sửa: ${day.override.note}` : kmNote(day)}
          </div>
        </div>
      </Tooltip>
    )
  }
  const value = {
    fuel: day.fuel, site_pc: day.site_pc, lunch: day.lunch, province: day.province_amount,
    night_pc: day.night_pc, night_meal: day.night_meal,
  }[rowKey]
  if ((rowKey === 'night_pc' || rowKey === 'night_meal') && day.nights?.length) {
    if (!value && rowKey === 'night_pc') return null
    return (
      <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{nightHint(day, rowKey)}</span>}>
        <span>{value ? fmtNum(value) : <span className="ta-muted">—</span>}</span>
      </Tooltip>
    )
  }
  if (rowKey === 'travel') {
    if (!day.travel_equiv) return null
    return (
      <Tooltip title={`Di chuyển thực tế ${fmtHours(day.travel_hours)} × 1 ÷ hệ số ngày thường = ${fmtHours(day.travel_equiv)} (như Bảng OT)`}>
        <div>
          <b>{fmtHours(day.travel_equiv)}</b>
          <div className="ta-muted">thực tế {fmtHours(day.travel_hours)}</div>
        </div>
      </Tooltip>
    )
  }
  if (rowKey === 'ot_weekday' && day.ot_comp) {
    return (
      <Tooltip title={`OT ngày thường ${fmtHours(day.ot_weekday_raw)} − đã quy đổi nghỉ bù ${fmtHours(day.ot_comp)} = ${fmtHours(day.ot_weekday)} (như Bảng OT)`}>
        <div>
          <b>{day.ot_weekday ? fmtHours(day.ot_weekday) : '0 giờ'}</b>
          <div className="ta-muted">nghỉ bù −{fmtHours(day.ot_comp)}</div>
        </div>
      </Tooltip>
    )
  }
  if (rowKey === 'ot_weekday' || rowKey === 'ot_rest') {
    return day[rowKey] ? fmtHours(day[rowKey]) : null
  }
  if (rowKey === 'fuel' && day.fuel) {
    return (
      <Tooltip title={fuelHint(day)}>
        <span>{fmtNum(day.fuel)}</span>
      </Tooltip>
    )
  }
  return value ? fmtNum(value) : null
}

/** Ô tiền phụ cấp (PC công trình, cơm trưa, tăng ca đêm, cơm tối): người có quyền Sửa đổi được số tiền. */
function AmountCell({ rowKey, day, canEdit, onEdit }) {
  const edit = day.amount_edits?.[rowKey]
  const btn = canEdit && (
    <Tooltip title="Sửa số tiền">
      <Button size="small" type="text" className="ta-amount-edit" icon={<EditOutlined />} onClick={() => onEdit(day)} aria-label="Sửa số tiền" />
    </Tooltip>
  )
  if (edit) {
    return (
      <div className="ta-amount-cell">
        <Tooltip title={`Tự tính: ${fmtMoney(edit.auto)}`}>
          <div>
            <b>{fmtNum(edit.amount)}</b> ✎
            <div className="ta-note-edit">Đã sửa: {edit.note}</div>
          </div>
        </Tooltip>
        {btn}
      </div>
    )
  }
  return <div className="ta-amount-cell"><SheetCell rowKey={rowKey} day={day} />{btn}</div>
}

function AmountModal({ target, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (target) {
      const edit = target.day.amount_edits?.[target.item.key]
      form.setFieldsValue({ amount: edit ? edit.amount : target.day[target.item.key], note: edit?.note || '' })
    }
  }, [target, form])
  if (!target) return null
  const { person, day, item } = target
  const edit = day.amount_edits?.[item.key]
  const auto = edit ? edit.auto : day[item.key]
  const params = { user_id: person.user_id, date: day.date, item: item.key }

  const save = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.post('/travel-allowance/amounts/', { ...params, ...values })
      message.success('Đã sửa số tiền')
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    setSaving(true)
    try {
      await api.delete('/travel-allowance/amounts/', { params })
      message.success('Đã bỏ phần sửa, dùng lại số tự tính')
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không xóa được'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      open
      title={`${item.label} · ${dayLabel(day.date)}/${dayjs(day.date).year()} · ${person.full_name}`}
      onCancel={onClose}
      footer={[
        edit && <Button key="rm" danger onClick={remove} loading={saving}>Bỏ sửa, dùng tự tính</Button>,
        <Button key="c" onClick={onClose}>Hủy</Button>,
        <Button key="s" type="primary" onClick={save} loading={saving}>Lưu</Button>,
      ]}
    >
      <p className="ta-muted">Số tự tính: {fmtMoney(auto)}</p>
      <Form form={form} layout="vertical">
        <Form.Item name="amount" label="Số tiền dùng cho ngày này" rules={[{ required: true, message: 'Nhập số tiền' }]}>
          <InputNumber
            min={0}
            max={10000000}
            step={10000}
            addonAfter="đ"
            style={{ width: 220 }}
            formatter={(v) => (v == null || v === '' ? '' : Number(v).toLocaleString('vi-VN'))}
            parser={(v) => String(v || '').replace(/\D/g, '')}
          />
        </Form.Item>
        <Form.Item name="note" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Ghi lý do sửa' }]}>
          <Input maxLength={255} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

function WeekSheet({ person, labels, canEdit, onEditKm, onEditAmount }) {
  const columns = [
    { title: '', dataIndex: 'label', fixed: 'left', width: 120, render: (v) => <b>{v}</b> },
    ...person.days.map((d) => ({
      title: dayLabel(d.date),
      key: d.date,
      width: 150,
      className: d.weekday === 6 ? 'ta-sunday' : undefined,
      render: (_, row) => (AMOUNT_ITEMS.includes(row.key)
        ? <AmountCell rowKey={row.key} day={d} canEdit={canEdit} onEdit={(day) => onEditAmount(person, day, row)} />
        : <SheetCell rowKey={row.key} day={d} canEdit={canEdit} onEditKm={(day) => onEditKm(person, day)} />),
    })),
    { title: 'Tổng cộng', key: 'total', width: 120, align: 'right', render: (_, row) => (row.total ? <b>{row.total(person.totals)}</b> : null) },
  ]
  return (
    <Table
      size="small"
      className="ta-sheet"
      rowKey="key"
      pagination={false}
      bordered
      scroll={{ x: 'max-content' }}
      columns={columns}
      dataSource={sheetRows(labels)}
      rowClassName={(r) => (r.key === 'km' ? 'ta-row-km' : '')}
    />
  )
}

function OverrideModal({ target, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (target) {
      form.setFieldsValue({
        mode: target.day.override?.mode || 'km',
        km: target.day.override?.km ?? target.day.km_auto ?? null,
        note: target.day.override?.note || '',
      })
    }
  }, [target, form])
  const mode = Form.useWatch('mode', form) || 'km'
  if (!target) return null
  const { person, day } = target

  const save = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const payload = { user_id: person.user_id, date: day.date, ...values }
      if (values.mode === 'province') payload.km = null
      await api.post('/travel-allowance/overrides/', payload)
      message.success(values.mode === 'province' ? 'Đã đánh dấu Công tác tỉnh' : 'Đã sửa km')
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    setSaving(true)
    try {
      await api.delete('/travel-allowance/overrides/', { params: { user_id: person.user_id, date: day.date } })
      message.success('Đã bỏ phần sửa, dùng lại cách tự tính')
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không xóa được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={`Sửa ngày · ${dayLabel(day.date)}/${dayjs(day.date).year()} · ${person.full_name}`}
      onCancel={onClose}
      footer={[
        day.override && <Button key="rm" danger onClick={remove} loading={saving}>Bỏ sửa, dùng tự tính</Button>,
        <Button key="c" onClick={onClose}>Hủy</Button>,
        <Button key="s" type="primary" onClick={save} loading={saving}>Lưu</Button>,
      ]}
    >
      <p className="ta-muted">Lộ trình tự tính: {routeText(day) || '—'}{day.km_auto != null ? ` = ${fmtKm(day.km_auto)}` : ''}</p>
      <Form form={form} layout="vertical">
        <Form.Item name="mode" label="Ngày này tính theo">
          <Segmented options={[{ value: 'km', label: 'Nhập km' }, { value: 'province', label: 'Công tác tỉnh' }]} />
        </Form.Item>
        {mode === 'km' ? (
          <Form.Item name="km" label="Km dùng cho ngày này" rules={[{ required: true, message: 'Nhập km' }]}>
            <InputNumber min={0} max={2000} step={1} addonAfter="km" style={{ width: 200 }} />
          </Form.Item>
        ) : (
          <p className="ta-muted">
            Tính phụ cấp công tác tỉnh theo ngày, không tính km, tiền xăng, phụ cấp công trình và cơm trưa.
          </p>
        )}
        <Form.Item
          name="note"
          label="Lý do"
          tooltip={mode === 'km' ? 'Vd. trưa về công ty rồi chiều đi lại (2 lượt)' : 'Vd. đi công trình ở tỉnh, nghỉ lại'}
          rules={[{ required: true, whitespace: true, message: 'Ghi lý do sửa' }]}
        >
          <Input maxLength={255} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default function SheetTab({ canEdit, onOpenKm, onOpenSettings }) {
  const [mode, setMode] = useState('week')
  const [anchor, setAnchor] = useState(dayjs())
  const [team, setTeam] = useState('tech')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState([])
  const [editing, setEditing] = useState(null)
  const [addingSite, setAddingSite] = useState(null)
  const [query, setQuery] = useState('')
  const [editingAmount, setEditingAmount] = useState(null)
  const [sending, setSending] = useState(null)
  const [from, to] = periodRange(mode, anchor)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/travel-allowance/sheet/', {
        params: { from: from.format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD'), team },
      })
      setData(res.data)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được phiếu công tác'))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.valueOf(), to.valueOf(), team])

  useEffect(() => { load() }, [load])

  const s = data?.summary
  const labels = data?.labels || {}
  const stats = useMemo(() => (s ? [
    { key: 'km', label: 'Tổng km', value: fmtNum(s.km), suffix: ' km', hint: `${s.people} nhân viên có lịch` },
    { key: 'fuel', label: 'Tiền xăng', value: fmtMoney(s.fuel), hint: 'Km ÷ km/lít × giá xăng (Cài đặt)' },
    { key: 'pc', label: labels.site_pc || 'PC công trình', value: fmtMoney(s.site_pc) },
    { key: 'lunch', label: labels.lunch || 'PC cơm trưa', value: fmtMoney(s.lunch) },
    {
      key: 'night', label: labels.night_pc || 'PC tăng ca đêm', value: fmtMoney(s.night_pc + s.night_meal),
      hint: `${labels.night_pc || 'PC tăng ca đêm'} ${fmtMoney(s.night_pc)} · ${labels.night_meal || 'Cơm tối'} ${fmtMoney(s.night_meal)}`,
    },
    { key: 'prov', label: 'Công tác tỉnh', value: fmtMoney(s.province), hint: `${s.province_days} ngày` },
    {
      key: 'miss', label: 'Ngày thiếu km', value: s.missing_days, suffix: ' ngày',
      tone: s.missing_days ? 'warning' : 'neutral', hint: 'Ngày có công trình chưa có km không cộng vào tổng',
    },
  ] : []), [s, labels])

  const missingSites = data?.missing_sites || []
  const people = useMemo(() => {
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    if (!q) return data?.people || []
    const fold = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    return (data?.people || []).filter((p) => fold(p.full_name).includes(q) || fold(p.employee_code).includes(q))
  }, [data, query])

  const sendSheets = async (persons) => {
    const body = { from: data.date_from, to: data.date_to, team, user_ids: persons ? persons.map((p) => p.user_id) : undefined }
    setSending(persons ? persons[0].user_id : 'all')
    try {
      const plan = (await api.post('/travel-allowance/send/', { ...body, dry_run: true })).data
      if (!plan.names.length) {
        message.warning(plan.missing.length ? `${plan.missing.join(', ')} chưa liên kết Telegram / Zalo` : 'Không có phiếu để gửi')
        return
      }
      Modal.confirm({
        title: persons ? `Gửi phiếu cho ${persons[0].full_name}?` : `Gửi phiếu cho ${plan.names.length} nhân viên?`,
        content: (
          <div>
            <div>Mỗi người nhận ảnh phiếu công tác {periodLabel} của chính mình qua Telegram / Zalo.</div>
            {plan.missing.length > 0 && <div className="ta-muted-warn">Chưa liên kết bot (không gửi): {plan.missing.join(', ')}</div>}
          </div>
        ),
        okText: 'Gửi',
        cancelText: 'Hủy',
        onOk: async () => {
          try {
            const res = (await api.post('/travel-allowance/send/', body)).data
            message.success(`Đang gửi phiếu cho ${res.queued} nhân viên — xem kết quả ở Bot nhắn tin → Nhật ký gửi`)
          } catch (err) {
            message.error(getApiErrorMessage(err, 'Không gửi được'))
          }
        },
      })
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không gửi được'))
    } finally {
      setSending(null)
    }
  }

  const columns = [
    {
      title: 'Nhân viên', dataIndex: 'full_name', fixed: 'left', width: 200,
      render: (v, p) => <div><b>{v}</b><div className="ta-muted">{p.employee_code || ''}</div></div>,
    },
    { title: 'Km', align: 'right', width: 90, render: (_, p) => <b>{fmtNum(p.totals.km)}</b> },
    { title: 'Tiền xăng', align: 'right', width: 120, render: (_, p) => fmtMoney(p.totals.fuel) },
    { title: labels.site_pc || 'PC công trình', align: 'right', width: 120, render: (_, p) => fmtMoney(p.totals.site_pc) },
    { title: labels.lunch || 'PC cơm trưa', align: 'right', width: 110, render: (_, p) => fmtMoney(p.totals.lunch) },
    { title: `${labels.night_pc || 'PC tăng ca đêm'} · ${labels.night_meal || 'Cơm tối'}`, align: 'right', width: 150, render: (_, p) => fmtMoney(p.totals.night_pc + p.totals.night_meal) },
    { title: 'CT tỉnh', align: 'right', width: 110, render: (_, p) => fmtMoney(p.totals.province) },
    { title: 'Ngoài giờ NT', align: 'right', width: 100, render: (_, p) => (p.totals.ot_weekday || p.totals.ot_comp ? (
      <Tooltip title={p.totals.ot_comp ? `Đã trừ ${fmtHours(p.totals.ot_comp)} quy đổi nghỉ bù` : ''}>
        <span>{fmtHours(p.totals.ot_weekday)}</span>
      </Tooltip>
    ) : '') },
    { title: 'Ngoài giờ CN', align: 'right', width: 100, render: (_, p) => (p.totals.ot_rest ? fmtHours(p.totals.ot_rest) : '') },
    { title: 'Di chuyển (quy đổi)', align: 'right', width: 110, render: (_, p) => (p.totals.travel_equiv ? fmtHours(p.totals.travel_equiv) : '') },
    {
      title: 'Tình trạng', width: 130,
      render: (_, p) => (
        <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
          {p.totals.missing_days
            ? <span className="ta-tag-warn">Thiếu km {p.totals.missing_days} ngày</span>
            : <span className="ta-tag-ok">Đủ km</span>}
          {p.totals.ot_pending_days > 0 && (
            <span className="ta-tag-warn">OT chờ duyệt {p.totals.ot_pending_days} ngày</span>
          )}
        </span>
      ),
    },
    {
      title: 'Phiếu', width: 150, fixed: 'right',
      render: (_, p) => (
        <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', gap: 4 }}>
          <ExportMenu

            items={[
              { key: 'excel', label: 'Excel', onClick: () => exportPersonExcel(data, p) },
              { key: 'pdf', label: 'PDF', onClick: () => printPerson(data, p, 'pdf') },
              { key: 'print', label: 'In phiếu', onClick: () => printPerson(data, p, 'print') },
            ]}
          />
          {canEdit && (
            <Tooltip title="Gửi ảnh phiếu qua bot cho nhân viên">
              <Button size="small" icon={<SendOutlined />} loading={sending === p.user_id} onClick={() => sendSheets([p])} aria-label="Gửi phiếu" />
            </Tooltip>
          )}
        </span>
      ),
    },
  ]

  const periodLabel = mode === 'week'
    ? `${from.format('DD/MM')} – ${to.format('DD/MM/YYYY')}`
    : to.format('MM/YYYY')

  return (
    <div className="ta-tab">
      <PageToolbar
        left={(
          <>
            <Segmented value={mode} onChange={setMode} options={[{ value: 'week', label: 'Tuần' }, { value: 'month', label: 'Tháng' }]} />
            <DatePicker
              picker={mode}
              value={anchor}
              allowClear={false}
              onChange={(v) => setAnchor(v || dayjs())}
              format={() => periodLabel}
              showWeek={false}
              style={{ width: 170 }}
            />
            <Segmented value={team} onChange={setTeam} options={[{ value: 'tech', label: 'Kỹ thuật' }, { value: 'external', label: 'Đội ngoài' }]} />
            <Input.Search
              allowClear
              placeholder="Tìm nhân viên"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ width: 200 }}
            />
          </>
        )}
        right={(
          <>
            {canEdit && (
              <Button icon={<SendOutlined />} disabled={!data?.people?.length} loading={sending === 'all'} onClick={() => sendSheets(null)}>
                Gửi tất cả
              </Button>
            )}
            <ReloadButton onClick={load} loading={loading} />
            <ExportMenu
              disabled={!data?.people?.length}
              items={[
                { key: 'excel', label: 'Excel', onClick: () => exportTravelExcel(data) },
                { key: 'pdf', label: 'PDF', onClick: () => printTravel(data, 'pdf') },
                { key: 'print', label: 'In phiếu', onClick: () => printTravel(data, 'print') },
              ]}
            />
          </>
        )}
      />

      <StatCards items={stats} loading={loading && !data} />

      {data?.summary?.ot_pending_days > 0 && (
        <Alert
          type="info"
          showIcon
          className="ta-alert"
          message={`${data.summary.ot_pending_days} ngày có Tăng ca chờ duyệt — chưa tính km`}
          description="Km của buổi chỉ làm Tăng ca chỉ tính khi giờ OT đã duyệt. Duyệt xong thì phiếu tự tính lại."
          action={<Link to="/hr/ot-review"><Button>Mở Duyệt OT</Button></Link>}
        />
      )}

      {data?.summary?.no_fuel_days > 0 && (
        <Alert
          type="warning"
          showIcon
          className="ta-alert"
          message={`${data.summary.no_fuel_days} ngày có km nhưng chưa có giá xăng — tiền xăng ngày đó = 0`}
          description="Nhập giá xăng ở Cài đặt công tác phí. Bản cài đặt đầu tiên áp dụng cho cả các ngày trước ngày áp dụng của nó."
          action={<Button onClick={onOpenSettings}>Mở cài đặt</Button>}
        />
      )}

      {missingSites.length > 0 && (
        <Alert
          type="warning"
          showIcon
          className="ta-alert"
          message={`Còn ${missingSites.length} công trình chưa có km`}
          description={(
            <div>
              {missingSites.slice(0, 8).map((m) => (
                <div key={m.key}>
                  <b>{m.name}</b>{m.site_id ? ' — chưa có km từ công ty' : ' — chưa có trong bảng km'} ({m.people.join(', ')})
                  {canEdit && (
                    <Button size="small" type="link" onClick={() => setAddingSite({ site_id: m.site_id, name: m.name })}>
                      {m.site_id ? 'Nhập km' : 'Thêm vào bảng km'}
                    </Button>
                  )}
                </div>
              ))}
              {missingSites.length > 8 && <div className="ta-muted">… và {missingSites.length - 8} công trình khác</div>}
              <div className="ta-muted">Nhập một lần, các tuần sau tự dùng lại.</div>
            </div>
          )}
          action={<Button onClick={onOpenKm}>Mở bảng km</Button>}
        />
      )}

      <Spin spinning={loading}>
        {data && !data.people.length ? (
          <Empty description="Không có ai đi công trình trong kỳ này" />
        ) : (
          <Table
            size="middle"
            rowKey="user_id"
            pagination={false}
            columns={columns}
            dataSource={people}
            scroll={{ x: 'max-content' }}
            expandable={{
              expandedRowKeys: expanded,
              onExpandedRowsChange: (keys) => setExpanded(keys),
              expandedRowRender: (p) => (
                <div className="ta-sheet-wrap">
                  <div className="ta-sheet-title">
                    <b>Phiếu công tác · {p.full_name} · {periodLabel}</b>
                    <span className="ta-muted">Km mỗi ngày = km từ công ty tới mỗi công trình trên Lịch công tác × 2. Rê chuột vào ô km để xem từng công trình.</span>
                  </div>
                  <WeekSheet
                    person={p}
                    labels={labels}
                    canEdit={canEdit}
                    onEditKm={(person, day) => setEditing({ person, day })}
                    onEditAmount={(person, day, item) => setEditingAmount({ person, day, item })}
                  />
                </div>
              ),
            }}
          />
        )}
      </Spin>

      <AmountModal target={editingAmount} onClose={() => setEditingAmount(null)} onSaved={() => { setEditingAmount(null); load() }} />
      <OverrideModal target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
      <SiteKmModal target={addingSite} onClose={() => setAddingSite(null)} onSaved={() => { setAddingSite(null); load() }} />
    </div>
  )
}
