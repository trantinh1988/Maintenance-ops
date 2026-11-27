import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Dropdown, Empty, Select, Skeleton, message } from 'antd'
import { AppstoreOutlined, PlusOutlined } from '@ant-design/icons'
import { PageToolbar, ReloadButton, StatusTag } from '../../components/ui'
import useModulePermission from '../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../utils/api'
import { COMPANY_HOTLINE } from '../../utils/companyInfo'
import { STATUS_META, announceApi } from './announceModel'
import AnnouncementEditor from './components/AnnouncementEditor'
import { TemplatesDrawer } from './components/CompanyTemplates'
import './announcements.css'

const KIND_LABEL = { holiday: 'Nghỉ lễ theo luật', observance: 'Ngày kỷ niệm', event: 'Công ty tổ chức', custom: 'Tự do' }
const NEW_THEMES = [
  { theme: 'team_building', label: 'Team Building' },
  { theme: 'custom', label: 'Chủ đề tự do' },
]

function countdown(days) {
  if (days === 0) return { text: 'Hôm nay', tone: 'danger' }
  if (days < 0) return { text: 'Đã qua', tone: 'neutral' }
  if (days <= 14) return { text: `Còn ${days} ngày`, tone: 'warning' }
  return { text: `Còn ${days} ngày`, tone: 'neutral' }
}

function spanText(span) {
  if (!span?.start) return 'Không có ngày nghỉ — thông báo dạng lời chúc / tri ân'
  const same = span.start.iso === span.end.iso
  const off = same ? `Nghỉ ${span.start.dow} ${span.start.dm}` : `Nghỉ ${span.start.dm} → ${span.end.dm}`
  return span.return ? `${off} · đi làm lại ${span.return.dow} ${span.return.dm}` : off
}

function AnnouncementLink({ row, onOpen }) {
  const meta = STATUS_META[row.status] || STATUS_META.draft
  return (
    <button type="button" className="ann-link" onClick={() => onOpen(row.id)}>
      <span className="ann-link-title">{row.title}</span>
      <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
    </button>
  )
}

function OccasionCard({ item, canCreate, onCreate, onOpen }) {
  const cd = countdown(item.days_until)
  return (
    <article className={`ann-card${item.days_until < 0 ? ' is-past' : ''}`}>
      <header className="ann-card-head">
        <div className="ann-card-date">
          <b>{item.date.dm}</b>
          <span>{item.date.dow}</span>
        </div>
        <div className="ann-card-name">
          <h3>{item.name}</h3>
          <span>{KIND_LABEL[item.kind]}{item.theme === 'tet' || item.theme === 'hung' ? ` · ${item.date.lunar}` : ''}</span>
        </div>
        <StatusTag tone={cd.tone}>{cd.text}</StatusTag>
      </header>
      <p className="ann-card-span">
        {spanText(item.span)}
        {item.span?.source === 'law' ? <span className="ann-chip is-warn">Theo luật · chưa khai báo Ngày lễ</span> : null}
        {item.span?.source === 'holidays' ? <span className="ann-chip">Theo mục Ngày lễ</span> : null}
      </p>
      <footer className="ann-card-foot">
        {item.announcements.map((row) => <AnnouncementLink key={row.id} row={row} onOpen={onOpen} />)}
        {canCreate ? (
          <Button size="small" type={item.announcements.length ? 'default' : 'primary'} ghost={!item.announcements.length} icon={<PlusOutlined />} onClick={() => onCreate(item.theme)}>
            {item.announcements.length ? 'Thêm bản khác' : 'Tạo thông báo'}
          </Button>
        ) : null}
      </footer>
    </article>
  )
}

export default function AnnouncementsPage() {
  const perm = useModulePermission('announcements')
  const [params, setParams] = useSearchParams()
  const nowYear = new Date().getFullYear()
  const year = Number(params.get('year')) || nowYear
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(null)
  const [showTemplates, setShowTemplates] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    announceApi.year(year)
      .then(setData)
      .catch((err) => message.error(getApiErrorMessage(err, 'Không tải được lịch thông báo')))
      .finally(() => setLoading(false))
  }, [year])
  useEffect(() => { load() }, [load])

  const setParam = (patch) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([k, v]) => (v == null || v === '' ? next.delete(k) : next.set(k, String(v))))
    setParams(next, { replace: true })
  }

  const openRecord = useCallback(async (id) => {
    try {
      const rec = await announceApi.get(id)
      setEditing({ ...rec, theme_name: rec.theme_name })
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không mở được thông báo'))
      setParam({ id: null })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const create = async (theme) => {
    try {
      const draft = await announceApi.prefill(theme, year)
      setEditing({
        ...draft,
        status: 'draft',
        content: { ...draft.content, hotline: draft.content.hotline || COMPANY_HOTLINE },
      })
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lấy được dữ liệu điền sẵn'))
    }
  }

  // Deep link: ?id= mở thông báo, ?create=1 = chủ đề tự do, ?create=team_building
  const idParam = params.get('id')
  const createParam = params.get('create')
  useEffect(() => {
    if (idParam && !editing) openRecord(Number(idParam))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam])
  useEffect(() => {
    if (!createParam || !perm.canCreate) return
    create(createParam === 'team_building' ? 'team_building' : 'custom')
    setParam({ create: null })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createParam, perm.canCreate])

  const open = (id) => { setParam({ id }); openRecord(id) }
  const close = () => { setEditing(null); setParam({ id: null }) }
  const saved = (rec) => {
    setEditing({ ...rec })
    setParam({ id: rec.id })
    load()
  }

  const years = [nowYear - 1, nowYear, nowYear + 1, nowYear + 2]
  const others = data?.others || []

  return (
    <div className="ann-page">
      <PageToolbar
        left={(
          <Select value={year} onChange={(v) => setParam({ year: v === nowYear ? null : v, id: null })} style={{ width: 120 }}
            options={years.map((y) => ({ value: y, label: `Năm ${y}` }))} aria-label="Năm" />
        )}
        right={(
          <>
            <ReloadButton onClick={load} loading={loading} />
            <Button icon={<AppstoreOutlined />} onClick={() => setShowTemplates(true)}>Mẫu của công ty</Button>
            {perm.canCreate ? (
              <Dropdown menu={{ items: NEW_THEMES.map((t) => ({ key: t.theme, label: t.label, onClick: () => create(t.theme) })) }} trigger={['click']}>
                <Button type="primary" icon={<PlusOutlined />}>Thêm thông báo</Button>
              </Dropdown>
            ) : null}
          </>
        )}
      />

      {!data ? <Skeleton active /> : (
        <>
          <h2 className="ann-heading">Ngày lễ trong năm {year}</h2>
          <div className="ann-grid">
            {data.items.map((item) => (
              <OccasionCard key={item.theme} item={item} canCreate={perm.canCreate} onCreate={create} onOpen={open} />
            ))}
          </div>

          <h2 className="ann-heading">Team Building &amp; thông báo khác</h2>
          {others.length ? (
            <div className="ann-others">
              {others.map((row) => (
                <div key={row.id} className="ann-other">
                  <span className="ann-other-kind">{row.theme === 'team_building' ? 'Team Building' : 'Tự do'}</span>
                  <AnnouncementLink row={row} onOpen={open} />
                  <span className="ann-other-date">{row.start_date ? `${row.start_date.split('-').reverse().slice(0, 2).join('/')}${row.end_date && row.end_date !== row.start_date ? ` → ${row.end_date.split('-').reverse().slice(0, 2).join('/')}` : ''}` : 'Chưa đặt ngày'}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Chưa có thông báo Team Building hay chủ đề tự do trong năm này"
            >
              {perm.canCreate ? <Button onClick={() => create('team_building')}>Tạo thông báo Team Building</Button> : null}
            </Empty>
          )}
        </>
      )}

      <TemplatesDrawer open={showTemplates} onClose={() => setShowTemplates(false)} />

      {editing ? (
        <AnnouncementEditor
          key={editing.id || `new-${editing.theme}`}
          initial={editing}
          onClose={close}
          onSaved={saved}
          onDeleted={() => { close(); load() }}
        />
      ) : null}
    </div>
  )
}
