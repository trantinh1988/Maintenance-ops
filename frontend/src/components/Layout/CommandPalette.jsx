import { useEffect, useMemo, useRef, useState } from 'react'
import { Input, Modal } from 'antd'
import { EnterOutlined, LoadingOutlined, PlusOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import AssistantIcon from '../../features/dataAssistant/AssistantIcon'
import {
  allowedQuickCreate,
  allowedQuickLinks,
  matchScore,
  navigablePages,
} from './quickActions'
import useQuickSearch, { looksLikeCode } from './useQuickSearch'

const MAX_PER_GROUP = 8
/** Chưa gõ gì: hiện trang của mục Hằng ngày + tạo mới */
const EMPTY_PAGE_LIMIT = 8

/** Loại việc của kết quả máy chủ → nhãn, icon menu, danh sách khi không mở được trang tổng hợp công trình */
const KIND = {
  incident: { label: 'Sự cố', iconName: 'AlertOutlined', list: (b) => `/incidents?building_ids=${b.id}` },
  repair: { label: 'Sửa chữa', iconName: 'ToolOutlined', list: (b) => `/repairs?search=${encodeURIComponent(b.name)}` },
  maintenance: { label: 'Bảo trì', iconName: 'CalendarOutlined', list: (b) => `/assignments/add?building=${b.id}` },
  construction: { label: 'Hạng mục nhỏ', iconName: 'ApartmentOutlined', list: (b) => `/assignments/construction?search=${encodeURIComponent(b.name)}` },
  project: { label: 'Dự án', iconName: 'ProjectOutlined', list: (b) => `/projects?search=${encodeURIComponent(b.name)}` },
}

/** Chip "Sự cố 2" dưới dòng công trình: mở trang tổng hợp đúng loại, không có quyền thì danh sách gốc */
function buildingChips(b) {
  const toActivity = String(b.path || '').startsWith('/buildings/')
  return Object.entries(b.counts || {})
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => ({
      key: kind,
      label: `${KIND[kind]?.label || kind} ${n}`,
      path: toActivity ? `${b.path}?kind=${kind}` : KIND[kind]?.list(b),
    }))
    .filter((c) => c.path)
}

/**
 * Ô tìm nhanh (Ctrl+K):
 *   - trên trình duyệt: trang trong menu, tạo mới, lối tắt tới danh sách đã lọc, "Hỏi Trợ lý tra cứu" (chỉ điền sẵn);
 *   - trên máy chủ (`/api/quick-search/`, từ 2 ký tự): mã phiếu (mở thẳng phiếu), công trình (một dòng + chip việc
 *     đang mở → trang tổng hợp công trình), nhân viên (→ Lịch công tác của người đó).
 * Gõ giống mã phiếu ("SC26-T10-115") → nhóm Mã phiếu lên đầu.
 */
const CommandPalette = ({ open, onClose, user, allowedPaths, resolveIcon, onAskAssistant }) => {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)

  const pages = useMemo(() => navigablePages(allowedPaths), [allowedPaths])
  const creates = useMemo(() => allowedQuickCreate(user), [user])
  const links = useMemo(() => allowedQuickLinks(user), [user])
  const { result: remote, loading: remoteLoading } = useQuickSearch(query, open)

  useEffect(() => {
    if (!open) return undefined
    setQuery('')
    setActive(0)
    const t = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(t)
  }, [open])

  const groups = useMemo(() => {
    const q = query.trim()
    const rank = (list, fields) => list
      .map((item) => ({ item, score: matchScore(q, ...fields(item)) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item)

    const pageHits = q
      ? rank(pages, (p) => [p.label, p.group]).slice(0, MAX_PER_GROUP)
      : pages.slice(0, EMPTY_PAGE_LIMIT)
    const createHits = rank(creates, (a) => [a.label, a.hint, 'tao them moi']).slice(0, MAX_PER_GROUP)
    const linkHits = q ? rank(links, (a) => [a.label, a.keywords]).slice(0, MAX_PER_GROUP) : []

    const out = []
    const remoteGroups = []
    if (remote.tickets.length) {
      remoteGroups.push({
        key: 'tickets',
        title: 'Mã phiếu',
        items: remote.tickets.map((t) => ({
          key: `ticket:${t.kind}:${t.id}`,
          label: t.title,
          sub: [KIND[t.kind]?.label, t.sub, t.status_label].filter(Boolean).join(' · '),
          iconName: KIND[t.kind]?.iconName,
          run: () => navigate(t.path),
        })),
      })
    }
    if (remote.buildings.length) {
      remoteGroups.push({
        key: 'buildings',
        title: 'Công trình',
        items: remote.buildings.map((b) => {
          const chips = buildingChips(b)
          return {
            key: `building:${b.id}`,
            label: b.name,
            sub: [b.code, b.address, !b.active ? 'Ngừng' : null, chips.length ? null : 'Không có việc đang mở'].filter(Boolean).join(' · '),
            iconName: 'BuildOutlined',
            chips,
            run: () => navigate(b.path),
          }
        }),
      })
    }
    if (remote.people.length) {
      remoteGroups.push({
        key: 'people',
        title: 'Nhân viên',
        items: remote.people.map((p) => ({
          key: `person:${p.id}`,
          label: p.name,
          sub: [p.code, p.department, 'mở Lịch công tác'].filter(Boolean).join(' · '),
          iconName: 'UserOutlined',
          run: () => navigate(p.path),
        })),
      })
    }
    // Gõ giống mã phiếu: kết quả máy chủ lên trước trang / thao tác
    if (looksLikeCode(q)) out.push(...remoteGroups)
    if (createHits.length) {
      out.push({
        key: 'create',
        title: 'Tạo mới',
        items: createHits.map((a) => ({
          key: `create:${a.key}`, label: a.label, sub: a.hint, iconName: a.iconName, badge: <PlusOutlined />,
          run: () => navigate(a.path),
        })),
      })
    }
    if (pageHits.length) {
      out.push({
        key: 'pages',
        title: q ? 'Trang' : 'Đi tới',
        items: pageHits.map((p) => ({
          key: p.key, label: p.label, sub: p.group, iconName: p.iconName,
          run: () => navigate(p.path),
        })),
      })
    }
    if (linkHits.length) {
      out.push({
        key: 'links',
        title: 'Danh sách cần xem',
        items: linkHits.map((a) => ({
          key: `link:${a.key}`, label: a.label, iconName: a.iconName,
          run: () => navigate(a.path),
        })),
      })
    }
    if (!looksLikeCode(q)) out.push(...remoteGroups)
    if (q && onAskAssistant) {
      out.push({
        key: 'assistant',
        title: 'Hỏi số liệu',
        items: [{
          key: 'assistant',
          label: `Hỏi Trợ lý tra cứu: “${q}”`,
          sub: 'Mở Trợ lý với câu hỏi điền sẵn, bấm gửi để hỏi',
          icon: <AssistantIcon />,
          run: () => onAskAssistant(q),
        }],
      })
    }
    return out
  }, [query, pages, creates, links, remote, navigate, onAskAssistant])

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    const node = listRef.current?.querySelector('.is-active')
    node?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const runItem = (item) => {
    if (!item) return
    onClose()
    item.run()
  }

  const onKeyDown = (event) => {
    if (event.nativeEvent?.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => (flat.length ? (i + 1) % flat.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      runItem(flat[active])
    }
  }

  let index = -1
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={620}
      style={{ top: 72 }}
      rootClassName="app-command-palette"
      destroyOnClose
    >
      <Input
        ref={inputRef}
        size="large"
        variant="borderless"
        prefix={<SearchOutlined />}
        placeholder="Tìm mã phiếu, công trình, nhân viên, trang, thao tác…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        allowClear
      />
      <div className="app-command-list" ref={listRef} role="listbox">
        {flat.length === 0 && !remoteLoading && (
          <div className="app-command-empty">Không thấy mục nào khớp “{query.trim()}”.</div>
        )}
        {remoteLoading && (
          <div className="app-command-loading"><LoadingOutlined /> Đang tìm mã phiếu, công trình, nhân viên…</div>
        )}
        {groups.map((group) => (
          <div key={group.key} className="app-command-group">
            <div className="app-command-group-title">{group.title}</div>
            {group.items.map((item) => {
              index += 1
              const i = index
              return (
                <div
                  key={item.key}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === active}
                  className={`app-command-item${i === active ? ' is-active' : ''}`}
                  onMouseMove={() => setActive(i)}
                  onClick={() => runItem(item)}
                >
                  <span className="app-command-icon">{item.icon || resolveIcon(item.iconName)}</span>
                  <span className="app-command-text">
                    <span className="app-command-label">{item.label}</span>
                    {item.sub && <span className="app-command-sub">{item.sub}</span>}
                    {item.chips?.length > 0 && (
                      <span className="app-command-chips">
                        {item.chips.map((c) => (
                          <button
                            key={c.key}
                            type="button"
                            className="app-command-chip"
                            onClick={(e) => {
                              e.stopPropagation()
                              onClose()
                              navigate(c.path)
                            }}
                          >
                            {c.label}
                          </button>
                        ))}
                      </span>
                    )}
                  </span>
                  <span className="app-command-go">
                    {i === active ? <EnterOutlined /> : (item.badge || <RightOutlined />)}
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className="app-command-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> chọn</span>
        <span><kbd>Enter</kbd> mở</span>
        <span><kbd>Esc</kbd> đóng</span>
      </div>
    </Modal>
  )
}

export default CommandPalette
