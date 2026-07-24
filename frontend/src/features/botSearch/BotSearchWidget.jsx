import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Empty, FloatButton, Input, Modal, Spin, Typography } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { useSearchIndex } from './hooks/useSearchIndex'
import { useFuseSearch } from './hooks/useFuseSearch'
import SearchResultItem from './components/SearchResultItem'
import { getEntityPath } from './lib/navigateToEntity'
import './botSearch.css'

const { Text } = Typography

/**
 * Global FAB + Ctrl/Cmd+K offline search modal.
 * Mount once inside AppLayout (authenticated shell).
 * FAB portal → document.body để không bị layout mobile cắt / đè.
 *
 * @param {boolean} [open]           Controlled open (optional)
 * @param {Function} [onOpenChange]  Controlled setter
 * @param {boolean} [showFab=true]   Hiện FAB góc dưới
 */
export default function BotSearchWidget({
  open: openProp,
  onOpenChange,
  showFab = true,
}) {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const [innerOpen, setInnerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef(null)

  const controlled = openProp !== undefined
  const open = controlled ? !!openProp : innerOpen

  const setOpen = useCallback(
    (next) => {
      const value = typeof next === 'function' ? next(open) : next
      if (!controlled) setInnerOpen(value)
      onOpenChange?.(value)
    },
    [controlled, onOpenChange, open]
  )

  const { items, ready, syncing } = useSearchIndex(!!isAuthenticated)
  const { results, debouncedQuery, liveLoading } = useFuseSearch(
    items,
    query,
    user,
    open && !!isAuthenticated,
  )

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
  }, [setOpen])

  const openModal = useCallback(() => {
    setOpen(true)
  }, [setOpen])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus?.(), 50)
      return () => clearTimeout(t)
    }
    return undefined
  }, [open])

  const handleGo = useCallback((item) => {
    const path = getEntityPath(item)
    close()
    navigate(path)
  }, [close, navigate])

  if (!isAuthenticated) return null

  const fab = showFab && !open ? (
    <FloatButton
      className="bot-search-fab"
      icon={<SearchOutlined />}
      type="primary"
      tooltip={{ title: 'Tìm kiếm nhanh (Ctrl+K)', placement: 'left' }}
      onClick={openModal}
      aria-label="Tìm kiếm nhanh"
    />
  ) : null

  return (
    <>
      {typeof document !== 'undefined' && fab
        ? createPortal(fab, document.body)
        : null}

      <Modal
        open={open}
        onCancel={close}
        footer={null}
        title={null}
        width={560}
        destroyOnClose
        centered
        styles={{
          body: { paddingTop: 8 },
          mask: { backdropFilter: 'blur(2px)' },
        }}
      >
        <Input
          ref={inputRef}
          size="large"
          prefix={<SearchOutlined style={{ color: '#8c8c8c' }} />}
          placeholder="Mã SC / SC / DA / HM · tên NV · siêu thị…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          allowClear
          autoFocus
        />
        <div style={{ marginTop: 8, minHeight: 120, maxHeight: 420, overflowY: 'auto' }}>
          {!ready && (
            <div style={{ textAlign: 'center', padding: 24 }}>
              <Spin size="small" />
              <div style={{ marginTop: 8 }}>
                <Text type="secondary">Đang tải chỉ mục tìm kiếm…</Text>
              </div>
            </div>
          )}
          {ready && !debouncedQuery && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <Text type="secondary">
                  Gõ từ khóa để tìm toàn hệ thống (hỗ trợ không dấu)
                  {syncing ? ' · đang đồng bộ chỉ mục nóng…' : ''}
                </Text>
              }
              style={{ marginTop: 24 }}
            />
          )}
          {ready && debouncedQuery && results.length === 0 && !liveLoading && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Không tìm thấy kết quả"
              style={{ marginTop: 24 }}
            />
          )}
          {ready && debouncedQuery && results.length === 0 && liveLoading && (
            <div style={{ textAlign: 'center', padding: 24 }}>
              <Spin size="small" />
              <div style={{ marginTop: 8 }}>
                <Text type="secondary">Đang tìm trên server…</Text>
              </div>
            </div>
          )}
          {results.map((item) => (
            <SearchResultItem key={item.id} item={item} onGo={handleGo} />
          ))}
          {liveLoading && results.length > 0 && (
            <div style={{ textAlign: 'center', padding: '8px 0', color: '#8c8c8c', fontSize: 12 }}>
              <Spin size="small" style={{ marginRight: 8 }} />
              Đang bổ sung kết quả từ toàn bộ dữ liệu…
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
