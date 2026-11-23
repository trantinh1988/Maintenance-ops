import { useMemo, useState } from 'react'
import { Button, Table, Tooltip, Typography, message } from 'antd'
import { ArrowRightOutlined, FileTextOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api, { getResponseObject } from '../../utils/api'
import { ExportMenu } from '../../components/ui'
import { exportStyledListExcel, openStyledListReportPrint } from '../../utils/listReportKit'
import { formatCell, safeAppPath } from './assistantModel'
import { openResourceDoc, parseResourceDocLink } from '../../utils/resourceDocLink'

const { Text } = Typography

const formatHeadline = (value) => (typeof value === 'number' ? formatCell(value, 'number') : value)

/**
 * Bảng chi tiết dưới câu trả lời — số liệu lấy thẳng từ kết quả hàm đọc dữ liệu (backend), không qua Gemini.
 * Hiện 50 dòng đầu; Xuất Excel / PDF / In tải bảng đầy đủ (≤ 2000 dòng) từ /assistant/results/<id>/.
 */
export default function ResultTable({ table, question, onNavigate }) {
  const navigate = useNavigate()
  const [exporting, setExporting] = useState(false)

  const columns = useMemo(() => {
    const source = table.columns || []
    const cols = source.map((col, index) => {
      const numeric = col.type === 'number' || col.type === 'money'
      return {
        title: col.label,
        dataIndex: col.key,
        key: col.key,
        align: numeric ? 'right' : undefined,
        // Cột đầu (thường là Công trình / Nhân viên) đứng yên khi bảng cuộn ngang
        fixed: index === 0 && source.length > 3 ? 'left' : undefined,
        className: numeric ? 'assistant-col-num' : (index === 0 ? 'assistant-col-first' : 'assistant-col-text'),
        render: (value) => formatCell(value, col.type),
      }
    })
    const linkKey = table.link_key || 'link'
    if ((table.rows || []).some((row) => safeAppPath(row[linkKey]))) {
      cols.push({
        title: '',
        key: '__open',
        width: 44,
        fixed: 'right',
        render: (_value, row) => {
          const path = safeAppPath(row[linkKey])
          if (!path) return null
          // Nguồn trong tài liệu: mở thẳng tài liệu (PDF đúng trang), không rời trang đang xem.
          const doc = parseResourceDocLink(path)
          if (doc) {
            const label = doc.page ? `Mở tài liệu — trang ${doc.page}` : 'Mở tài liệu'
            return (
              <Tooltip title={label}>
                <Button
                  type="text"
                  size="small"
                  icon={<FileTextOutlined />}
                  aria-label={label}
                  onClick={() => openResourceDoc({ id: doc.id, name: row.document, page: doc.page }, api, message)}
                />
              </Tooltip>
            )
          }
          return (
            <Tooltip title="Mở trên trang gốc">
              <Button
                type="text"
                size="small"
                icon={<ArrowRightOutlined />}
                aria-label="Mở trên trang gốc"
                onClick={() => {
                  navigate(path)
                  onNavigate?.()
                }}
              />
            </Tooltip>
          )
        },
      })
    }
    return cols
  }, [table, navigate, onNavigate])

  const fullRows = async () => {
    const data = getResponseObject(await api.get(`/assistant/results/${table.result_id}/`))
    const types = Object.fromEntries((data.columns || []).map((col) => [col.key, col.type]))
    return {
      columns: (data.columns || []).map((col) => ({
        key: col.key,
        label: col.label,
        align: col.type === 'number' || col.type === 'money' ? 'right' : 'left',
        width: col.type ? 14 : 24,
      })),
      rows: (data.rows || []).map((row) => Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, types[key] === 'money' ? formatCell(value, 'money') : value]),
      )),
    }
  }

  const exportAs = async (mode) => {
    setExporting(true)
    try {
      const { columns: cols, rows } = await fullRows()
      const metaItems = [
        ...(question ? [{ label: 'Câu hỏi', value: question }] : []),
        ...(table.headline || []).map((item) => ({ label: item.label.replace(/^—\s*/, '  '), value: item.value })),
      ]
      if (mode === 'excel') {
        await exportStyledListExcel({ title: table.title, filenamePrefix: 'TroLyTraCuu', metaItems, columns: cols, rows })
      } else {
        const result = await openStyledListReportPrint({ title: table.title, metaItems, columns: cols, rows, mode })
        if (result?.reason === 'popup_blocked') message.warning('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi thử lại')
      }
    } catch (err) {
      message.error(err?.response?.data?.detail || err?.message || 'Không xuất được bảng')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="assistant-result">
      <div className="assistant-result-head">
        <Text strong className="assistant-result-title">{table.title}</Text>
        <ExportMenu
          loading={exporting}
          items={[
            { key: 'excel', label: 'Excel', onClick: () => exportAs('excel') },
            { key: 'pdf', label: 'PDF', onClick: () => exportAs('pdf') },
            { key: 'print', label: 'In', onClick: () => exportAs('print') },
          ]}
        />
      </div>
      {(table.headline || []).length > 0 && (
        <div className="assistant-headline">
          {table.headline.map((item) => (
            <div
              key={item.label}
              className={`assistant-headline-item${item.tone ? ` is-${item.tone}` : ''}${item.label.startsWith('—') ? ' is-sub' : ''}`}
            >
              <span className="assistant-headline-value">{formatHeadline(item.value)}</span>
              <span className="assistant-headline-label">{item.label.replace(/^—\s*/, '')}</span>
            </div>
          ))}
        </div>
      )}
      <Table
        size="small"
        rowKey={(_row, index) => index}
        columns={columns}
        dataSource={table.rows || []}
        pagination={(table.rows || []).length > 10 ? { pageSize: 10, size: 'small', showSizeChanger: false } : false}
        scroll={{ x: 'max-content' }}
      />
      {table.total > (table.rows || []).length && (
        <Text type="secondary" className="assistant-result-more">
          Hiện {(table.rows || []).length}/{table.total} dòng — xuất Excel / PDF để xem đủ.
        </Text>
      )}
    </div>
  )
}
