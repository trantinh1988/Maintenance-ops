import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Modal, Segmented, Table, Tag, Upload, message } from 'antd'
import { DownloadOutlined, FolderOpenOutlined, InboxOutlined } from '@ant-design/icons'
import { getApiErrorMessage } from '../../../utils/api'
import { downloadXlsxWorkbook } from '../../../utils/xlsxDownload'
import { customerApi } from '../customerApi'

const HEADERS = ['Tên khách hàng *', 'Nhóm', 'Loại', 'Địa chỉ', 'Người liên hệ', 'Chức vụ', 'SĐT', 'Email', 'Mã số thuế', 'Ghi chú']
const STATUS = {
  ok: ['success', 'Sẽ nhập'],
  merged: ['processing', 'Gộp'],
  duplicate: ['default', 'Đã có — bỏ qua'],
  skipped: ['default', 'Bỏ'],
  error: ['error', 'Lỗi'],
}

async function downloadTemplate() {
  const XLSX = (await import('xlsx-js-style')).default
  const head = (v) => ({ v, t: 's', s: { font: { bold: true, color: { rgb: 'FFFFFFFF' } }, fill: { fgColor: { rgb: 'FF1F4E79' } } } })
  // Sheet nhập chỉ có tiêu đề — dòng ví dụ để ở sheet Hướng dẫn (nhập nhầm file mẫu không tạo khách hàng giả)
  const ws = XLSX.utils.aoa_to_sheet([HEADERS.map(head)])
  ws['!cols'] = [30, 24, 14, 34, 18, 16, 14, 24, 14, 24].map((wch) => ({ wch }))
  const guide = XLSX.utils.aoa_to_sheet([
    ['Hướng dẫn'],
    ['• Điền khách hàng vào sheet «Khách hàng», mỗi dòng một khách hàng, từ dòng 2.'],
    ['• Ví dụ: Co.opmart Chư Sê | Siêu thị Co.opmart | Doanh nghiệp | Chư Sê, Gia Lai | Anh Tùng | Trưởng kỹ thuật | 0909…'],
    ['• Ví dụ: Anh Khoa | Khách lẻ | Cá nhân | Q.9, TP.HCM | | | 0912…'],
    ['• Chỉ «Tên khách hàng» là bắt buộc. Mã KH do hệ thống cấp.'],
    ['• Nhóm: ghi đúng tên nhóm đang có (không phân biệt hoa thường / dấu); tên mới → tự tạo nhóm.'],
    ['• Loại: Doanh nghiệp hoặc Cá nhân (trống = theo nhóm: «Khách lẻ» = Cá nhân).'],
    ['• Tên trùng với khách hàng đã có (không phân biệt dấu) → bỏ qua.'],
    ['• Nhận cả file danh sách nháp (có cột «Gộp vào mã KH», «Bỏ», «Các cách viết đã gộp»).'],
  ])
  guide['!cols'] = [{ wch: 96 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Khách hàng')
  XLSX.utils.book_append_sheet(wb, guide, 'Hướng dẫn')
  await downloadXlsxWorkbook(XLSX, wb, 'Mau_trong_nhap_khach_hang.xlsx')
}

export default function ImportCustomersModal({ open, onClose, onDone }) {
  const [file, setFile] = useState(null)
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState('all')

  useEffect(() => { if (open) { setFile(null); setRows(null); setView('all') } }, [open])

  const check = async (f) => {
    setFile(f)
    setRows(null)
    setBusy(true)
    try {
      const res = await customerApi.importExcel(f, true)
      setRows(res.rows)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không đọc được file'))
      setFile(null)
    } finally {
      setBusy(false)
    }
    return false
  }

  const counts = useMemo(() => {
    const out = { ok: 0, merged: 0, duplicate: 0, skipped: 0, error: 0 }
    ;(rows || []).forEach((r) => { out[r.status] = (out[r.status] || 0) + 1 })
    return out
  }, [rows])
  const shown = useMemo(() => (rows || []).filter((r) => view === 'all' || r.status === view), [rows, view])

  const commit = async () => {
    setBusy(true)
    try {
      const res = await customerApi.importExcel(file, false)
      message.success(`Đã nhập ${res.created} khách hàng${res.groups_created ? ` · tạo ${res.groups_created} nhóm mới` : ''}`)
      onDone?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa nhập được'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onCancel={onClose} title="Nhập khách hàng từ Excel" width={860} destroyOnHidden
      footer={[
        <Button key="c" onClick={onClose}>Đóng</Button>,
        <Button key="o" type="primary" disabled={!counts.ok} loading={busy && !!rows} onClick={commit}>Nhập {counts.ok} khách hàng</Button>,
      ]}>
      {/* Bước 1 = chọn file (mở hộp «Mở»). Tải file mẫu là liên kết phụ bên dưới — nút cũ «Tải file mẫu» đặt
          cạnh vùng chọn file bị bấm nhầm, hộp «Lưu» của trình duyệt ghi đè file dữ liệu bằng mẫu trống. */}
      <Upload.Dragger accept=".xlsx" maxCount={1} showUploadList={false} beforeUpload={check} disabled={busy}>
        <p className="ant-upload-drag-icon"><InboxOutlined /></p>
        <p>{file ? <>Đã chọn: <b>{file.name}</b></> : 'Kéo thả file Excel (.xlsx) vào đây'}</p>
        <Button type="primary" icon={<FolderOpenOutlined />} loading={busy && !rows} style={{ margin: '4px 0 8px' }}>
          {file ? 'Chọn file khác…' : 'Chọn file Excel để nhập…'}
        </Button>
        <p className="cus-sub">Hệ thống kiểm tra trước, chưa nhập gì cho tới khi bấm «Nhập».</p>
      </Upload.Dragger>
      <div className="cus-sub" style={{ marginTop: 8 }}>
        Chưa có file?{' '}
        <Button type="link" size="small" icon={<DownloadOutlined />} style={{ padding: 0 }}
          onClick={() => downloadTemplate().catch((e) => message.error(e.message))}>
          Tải file mẫu trống để điền
        </Button>
        {' '}(file tải xuống — đừng lưu đè lên file danh sách của bạn)
      </div>
      {rows ? (
        <>
          <Alert style={{ margin: '12px 0' }} type={counts.ok ? 'info' : 'warning'} showIcon
            message={`${counts.ok} khách hàng sẽ nhập · ${counts.merged} dòng gộp · ${counts.duplicate} đã có · ${counts.skipped} bỏ · ${counts.error} lỗi`} />
          <Segmented size="small" style={{ marginBottom: 8 }} value={view} onChange={setView}
            options={[
              { value: 'all', label: `Tất cả (${rows.length})` },
              ...Object.entries(STATUS).filter(([k]) => counts[k]).map(([k, [, label]]) => ({ value: k, label: `${label} (${counts[k]})` })),
            ]} />
          <Table size="small" rowKey="line" dataSource={shown} pagination={shown.length > 10 ? { pageSize: 10, showSizeChanger: false } : false} scroll={{ x: 700 }}
            columns={[
              { title: 'Dòng', dataIndex: 'line', width: 60 },
              {
                title: 'Khách hàng', key: 'n',
                render: (_, r) => (
                  <div>
                    <b>{r.name || '—'}</b>
                    <div className="cus-sub">{[r.group, r.kind === 'person' ? 'Cá nhân' : null].filter(Boolean).join(' · ')}</div>
                  </div>
                ),
              },
              {
                title: 'Liên hệ', key: 'c', width: 200,
                render: (_, r) => <div className="cus-sub">{[r.phone, ...(r.contacts || []).map((c) => c.name)].filter(Boolean).join(' · ')}</div>,
              },
              {
                title: 'Kết quả', key: 's', width: 250,
                render: (_, r) => (
                  <div>
                    <Tag color={STATUS[r.status]?.[0]} bordered={false}>{STATUS[r.status]?.[1] || r.status}</Tag>
                    {r.message ? <div className="cus-sub">{r.message}</div> : null}
                  </div>
                ),
              },
            ]} />
        </>
      ) : null}
    </Modal>
  )
}
