import { useEffect, useState } from 'react'
import { Alert, Button, Modal, Table, Tag, Upload, message } from 'antd'
import { DownloadOutlined, InboxOutlined } from '@ant-design/icons'
import { getApiErrorMessage } from '../../../utils/api'
import { downloadXlsxWorkbook } from '../../../utils/xlsxDownload'
import { GROUP_LABEL } from '../eventModel'
import { eventApi } from '../eventApi'

const HEADERS = ['Danh xưng', 'Họ tên *', 'Chức vụ', 'Công ty', 'Số điện thoại', 'Nhóm', 'Số bàn', 'Ghi chú']
const STATUS = { ok: ['success', 'Sẽ nhập'], duplicate: ['default', 'Trùng — bỏ qua'], error: ['error', 'Lỗi'] }

async function downloadTemplate() {
  const XLSX = (await import('xlsx-js-style')).default
  const head = (v) => ({ v, t: 's', s: { font: { bold: true, color: { rgb: 'FFFFFFFF' } }, fill: { fgColor: { rgb: 'FF1F4E79' } } } })
  const ws = XLSX.utils.aoa_to_sheet([
    HEADERS.map(head),
    ['Ông', 'Phạm Quốc Thịnh', 'Tổng giám đốc', 'Công ty Minh Phát', '0909000000', 'VIP', '1', 'Đón tại cửa'],
    ['Chị', 'Lê Thu Hà', 'Trưởng phòng', 'Công ty ABC', '', 'Khách hàng', '2', ''],
  ])
  ws['!cols'] = [10, 26, 20, 26, 16, 14, 10, 24].map((wch) => ({ wch }))
  const guide = XLSX.utils.aoa_to_sheet([
    ['Hướng dẫn'],
    ['• Mỗi dòng một khách. Chỉ «Họ tên» là bắt buộc.'],
    ['• Danh xưng: Anh, Chị, Ông, Bà, Bạn, Em, Anh/Chị, Quý khách (để trống = không ghi).'],
    ['• Nhóm: Nội bộ, Khách hàng, Đối tác, VIP (để trống = Khách hàng).'],
    ['• Trùng họ tên + số điện thoại (hoặc họ tên + công ty) với khách đã có → bỏ qua.'],
    ['• Nhân sự nội bộ nên thêm bằng nút «Thêm nhân sự» để gửi được qua bot (Telegram / Zalo).'],
  ])
  guide['!cols'] = [{ wch: 90 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Khách mời')
  XLSX.utils.book_append_sheet(wb, guide, 'Hướng dẫn')
  await downloadXlsxWorkbook(XLSX, wb, 'Mau_khach_moi.xlsx')
}

export default function ImportGuestsModal({ open, event, onClose, onDone }) {
  const [file, setFile] = useState(null)
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (open) { setFile(null); setRows(null) } }, [open])

  const check = async (f) => {
    setFile(f)
    setRows(null)
    setBusy(true)
    try {
      const res = await eventApi.importGuests(event.id, f, true)
      setRows(res.rows)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không đọc được file'))
      setFile(null)
    } finally {
      setBusy(false)
    }
    return false
  }
  const ok = (rows || []).filter((r) => r.status === 'ok').length
  const commit = async () => {
    setBusy(true)
    try {
      const res = await eventApi.importGuests(event.id, file, false)
      message.success(`Đã nhập ${res.created} khách`)
      onDone()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa nhập được'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onCancel={onClose} title="Nhập khách mời từ Excel" width={760} destroyOnHidden
      footer={[
        <Button key="t" icon={<DownloadOutlined />} onClick={() => downloadTemplate().catch((e) => message.error(e.message))}>Tải file mẫu</Button>,
        <Button key="c" onClick={onClose}>Đóng</Button>,
        <Button key="o" type="primary" disabled={!ok} loading={busy && !!rows} onClick={commit}>Nhập {ok} khách</Button>,
      ]}>
      <Upload.Dragger accept=".xlsx" maxCount={1} showUploadList={false} beforeUpload={check} disabled={busy}>
        <p className="ant-upload-drag-icon"><InboxOutlined /></p>
        <p>{file ? file.name : 'Kéo thả file Excel (.xlsx) vào đây hoặc bấm để chọn'}</p>
        <p className="ev-hint">Dùng «Tải file mẫu». App kiểm tra trước, chưa nhập gì cho tới khi bấm «Nhập».</p>
      </Upload.Dragger>
      {rows ? (
        <>
          <Alert style={{ margin: '12px 0' }} type={ok ? 'info' : 'warning'} showIcon
            message={`${ok} khách sẽ nhập · ${rows.filter((r) => r.status === 'duplicate').length} trùng · ${rows.filter((r) => r.status === 'error').length} lỗi`} />
          <Table size="small" rowKey="line" dataSource={rows} pagination={rows.length > 12 ? { pageSize: 12, showSizeChanger: false } : false} scroll={{ x: 640 }}
            columns={[
              { title: 'Dòng', dataIndex: 'line', width: 60 },
              { title: 'Khách', key: 'n', render: (_, r) => <div><b>{[r.salutation, r.name].filter(Boolean).join(' ') || '—'}</b><div className="ev-sub">{[r.title, r.company].filter(Boolean).join(' · ')}</div></div> },
              { title: 'Nhóm', dataIndex: 'group', width: 100, render: (v) => GROUP_LABEL[v] || v },
              { title: 'Bàn', dataIndex: 'table_no', width: 60 },
              { title: 'Kết quả', key: 's', width: 220, render: (_, r) => <div><Tag color={STATUS[r.status][0]} bordered={false}>{STATUS[r.status][1]}</Tag>{r.message ? <div className="ev-sub">{r.message}</div> : null}</div> },
            ]} />
        </>
      ) : null}
    </Modal>
  )
}
