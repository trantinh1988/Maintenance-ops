import { useCallback, useState } from 'react'
import { Button, Dropdown, Tooltip, message } from 'antd'
import {
  FileExcelOutlined,
  FileImageOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  LinkOutlined,
  LoadingOutlined,
  PaperClipOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import api, { getAllPaginatedData } from '../../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../../utils/documentUrl'

/**
 * Nút mở nhanh tài liệu của một hạng mục nhỏ.
 *
 * - Di chuột vào nút (máy tính) = tải sẵn danh sách file.
 * - Bấm khi có đúng 1 file đã tải sẵn = mở file ngay (giữ thao tác người dùng để trình duyệt
 *   không chặn tab mới — `openProjectDocument` mở tab trước khi tải file).
 * - Nhiều file / chưa tải xong = menu thả xuống liệt kê file, bấm tên là mở; cuối menu có
 *   "Xem danh sách đầy đủ" (Drawer cũ, có người tải lên).
 */

// Bộ nhớ đệm theo phiên: khóa gồm số file + giờ cập nhật để thêm / xóa file là tải lại.
const cache = new Map()
const cacheKey = (work) => `${work.id}:${work.file_count || 0}:${work.updated_at || ''}`

const loadDocs = async (work) => {
  const key = cacheKey(work)
  if (cache.has(key)) return cache.get(key)
  const docs = await getAllPaginatedData(
    '/construction-work-files/',
    { construction_work: work.id },
    { maxPages: 20 }
  )
  const rows = (docs || []).map((doc) => ({
    ...doc,
    doc_type: 'file',
    _downloadEndpoint: 'construction-work-files',
  }))
  cache.set(key, rows)
  return rows
}

const fileIcon = (name = '') => {
  const ext = String(name).toLowerCase().split('.').pop()
  if (ext === 'pdf') return <FilePdfOutlined style={{ color: 'var(--app-danger)' }} />
  if (['doc', 'docx'].includes(ext)) return <FileWordOutlined style={{ color: 'var(--app-primary)' }} />
  if (['xls', 'xlsx', 'csv'].includes(ext)) return <FileExcelOutlined style={{ color: 'var(--app-success)' }} />
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return <FileImageOutlined />
  return <FileOutlined />
}

const WorkDocumentsButton = ({ work, onShowAll, variant = 'icon' }) => {
  const [docs, setDocs] = useState(() => cache.get(cacheKey(work)) || null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const count = Number(work?.file_count) || 0

  const prefetch = useCallback(async () => {
    if (docs || loading) return docs
    setLoading(true)
    try {
      const rows = await loadDocs(work)
      setDocs(rows)
      return rows
    } catch {
      message.error('Không tải được tài liệu hạng mục nhỏ')
      return null
    } finally {
      setLoading(false)
    }
  }, [docs, loading, work])

  if (!count) return null

  const openDoc = (doc) => {
    setOpen(false)
    if (canOpenProjectDocument(doc)) openProjectDocument(doc, api, message)
  }

  // Dropdown tự mở / đóng menu (trigger click); ở đây chỉ xử lý trường hợp 1 file.
  const handleClick = () => {
    if (docs && docs.length === 1) {
      openDoc(docs[0])
      return
    }
    prefetch()
  }

  const items = []
  if (!docs) {
    items.push({ key: 'loading', disabled: true, icon: <LoadingOutlined />, label: 'Đang tải danh sách…' })
  } else if (!docs.length) {
    items.push({ key: 'empty', disabled: true, label: 'Chưa có tài liệu' })
  } else {
    docs.forEach((doc) => {
      items.push({
        key: `doc-${doc.id}`,
        icon: fileIcon(doc.name),
        label: (
          <span className="cw-doc-menu-name" title={doc.name}>
            {doc.name || 'Tài liệu'}
          </span>
        ),
        onClick: ({ domEvent }) => {
          domEvent?.stopPropagation()
          openDoc(doc)
        },
      })
    })
  }
  if (onShowAll) {
    items.push({ type: 'divider' })
    items.push({
      key: 'all',
      icon: <UnorderedListOutlined />,
      label: 'Xem danh sách đầy đủ',
      onClick: ({ domEvent }) => {
        domEvent?.stopPropagation()
        setOpen(false)
        onShowAll(work)
      },
    })
  }

  const single = docs && docs.length === 1
  const tip = single ? `Mở ${docs[0].name || 'tài liệu'}` : `${count} tài liệu — bấm để chọn file`

  const button =
    variant === 'text' ? (
      <Button
        type="text"
        size="small"
        icon={loading ? <LoadingOutlined /> : <PaperClipOutlined />}
        onMouseEnter={prefetch}
        onClick={handleClick}
      >
        Tài liệu ({count})
      </Button>
    ) : (
      <Button
        type="link"
        size="small"
        className="cw-doc-btn"
        icon={single ? <LinkOutlined /> : <PaperClipOutlined />}
        onMouseEnter={prefetch}
        onFocus={prefetch}
        onClick={handleClick}
      >
        {count > 1 ? count : null}
      </Button>
    )

  return (
    <Dropdown
      open={open}
      onOpenChange={(next) => {
        // Đã biết chỉ có 1 file → handleClick mở thẳng, không bật menu.
        if (next && single) return
        setOpen(next)
      }}
      trigger={['click']}
      menu={{ items, className: 'cw-doc-menu' }}
      placement="bottomLeft"
    >
      {/* Tooltip ẩn khi menu đang mở để không che danh sách */}
      <Tooltip title={open ? null : tip}>
        <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', flexShrink: 0 }}>
          {button}
        </span>
      </Tooltip>
    </Dropdown>
  )
}

export default WorkDocumentsButton
