import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert, Button, Card, Col, Input, InputNumber, Popconfirm, Radio, Row, Select, Space, Switch, Table, Tooltip, Typography, Upload, message,
} from 'antd'
import {
  DeleteOutlined, EditOutlined, EyeOutlined, PictureOutlined, PlusOutlined, SaveOutlined, SkinOutlined, UploadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../utils/api'
import { RowActions, StatusTag } from '../../components/ui'
import useIsMobile from '../../hooks/useIsMobile'
import { themeImageUrl } from '../login/themes/LoginThemeLayer'
import LoginThemePreview from './loginTheme/LoginThemePreview'
import CustomThemeModal from './loginTheme/CustomThemeModal'

const { Text, Paragraph } = Typography

const apiError = (err, fallback) => err?.response?.data?.detail || fallback
const MAX_IMAGE_BYTES = 6 * 1024 * 1024
const EDIT_FIELDS = ['enabled', 'days_before', 'days_after', 'greeting']
const MODE_OPTIONS = [
  { value: 'auto', label: 'Tự động theo ngày' },
  { value: 'manual', label: 'Chọn tay' },
  { value: 'off', label: 'Tắt' },
]

const pad = (value) => String(value).padStart(2, '0')
const ddmm = (value) => (value ? dayjs(value).format('DD/MM') : '')
const dateLabel = (row) => `${pad(row.day)}/${pad(row.month)}${row.calendar === 'lunar' ? ' âm lịch' : ''}${row.span_days > 1 ? ` · ${row.span_days} ngày` : ''}`

/**
 * Hệ thống → Cài đặt → Đăng nhập: chủ đề trang Đăng nhập theo ngày lễ (backend `/system/login-theme/`).
 * Bảng sửa bật / số ngày trước / sau / lời chào, lưu bằng nút Lưu; thêm / sửa / xóa chủ đề riêng và ảnh nền lưu ngay.
 */
export default function LoginThemeSettingsCard({ canEdit, onDirtyChange }) {
  const isMobile = useIsMobile()
  const [data, setData] = useState(null)
  const [patch, setPatch] = useState({ themes: {} })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyKey, setBusyKey] = useState('')
  const [previewKey, setPreviewKey] = useState(null)
  const [modal, setModal] = useState({ open: false, theme: null })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(getResponseObject(await api.get('/system/login-theme/')))
      setPatch({ themes: {} })
    } catch (err) {
      message.error(apiError(err, 'Không tải được chủ đề trang Đăng nhập'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const mode = patch.mode ?? data?.mode ?? 'auto'
  const manualKey = patch.manual_key ?? data?.manual_key ?? ''

  const rows = useMemo(
    () => (data?.themes || []).map((row) => ({ ...row, ...(patch.themes[row.key] || {}) })),
    [data, patch],
  )

  const changedThemes = useMemo(() => {
    const original = Object.fromEntries((data?.themes || []).map((row) => [row.key, row]))
    return Object.entries(patch.themes)
      .map(([key, fields]) => {
        const base = original[key]
        if (!base) return null
        const diff = Object.fromEntries(Object.entries(fields).filter(([field, value]) => value !== base[field]))
        return Object.keys(diff).length ? { key, ...diff } : null
      })
      .filter(Boolean)
  }, [data, patch])

  const dirty = Boolean(
    data && ((patch.mode !== undefined && patch.mode !== data.mode)
      || (patch.manual_key !== undefined && patch.manual_key !== data.manual_key)
      || changedThemes.length),
  )
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])

  const editTheme = (key, field, value) => {
    if (!EDIT_FIELDS.includes(field)) return
    setPatch((current) => ({
      ...current,
      themes: { ...current.themes, [key]: { ...(current.themes[key] || {}), [field]: value } },
    }))
  }

  const save = async () => {
    if (mode === 'manual' && !manualKey) {
      message.warning('Chọn chủ đề cho chế độ Chọn tay')
      return
    }
    setSaving(true)
    try {
      const next = getResponseObject(await api.put('/system/login-theme/', {
        mode, manual_key: manualKey, themes: changedThemes,
      }))
      setData(next)
      setPatch({ themes: {} })
      message.success('Đã lưu chủ đề trang Đăng nhập')
    } catch (err) {
      message.error(apiError(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  // Thao tác lưu ngay (ảnh, thêm / xóa chủ đề): giữ phần đang sửa dở trong bảng
  const runNow = async (key, request, successText) => {
    setBusyKey(key)
    try {
      setData(getResponseObject(await request()))
      if (successText) message.success(successText)
      return true
    } catch (err) {
      message.error(apiError(err, 'Không thực hiện được'))
      return false
    } finally {
      setBusyKey('')
    }
  }

  const uploadImage = (key) => (file) => {
    if (file.size > MAX_IMAGE_BYTES) {
      message.error('Ảnh nền tối đa 6 MB')
      return Upload.LIST_IGNORE
    }
    const body = new FormData()
    body.append('image', file)
    runNow(key, () => api.post(`/system/login-theme/themes/${key}/image/`, body), 'Đã cập nhật ảnh nền')
    return Upload.LIST_IGNORE
  }

  const removeTheme = async (key) => {
    const ok = await runNow(key, () => api.delete(`/system/login-theme/themes/${key}/`), 'Đã xóa chủ đề')
    if (ok) {
      setPatch((current) => {
        const themes = { ...current.themes }
        delete themes[key]
        return { ...current, themes, ...(current.manual_key === key ? { manual_key: '' } : {}) }
      })
      if (previewKey === key) setPreviewKey(null)
    }
  }

  const previewRow = rows.find((row) => row.key === previewKey)
  const previewTheme = previewRow
    ? { decor: previewRow.decor, greeting: previewRow.greeting, image_url: previewRow.image_url, name: previewRow.name }
    : data?.active
  const unavailable = data && data.available === false
  const editable = canEdit && !unavailable

  const columns = [
    {
      title: 'Bật',
      key: 'enabled',
      width: 60,
      render: (_v, row) => (
        <Switch size="small" checked={row.enabled} disabled={!editable} onChange={(value) => editTheme(row.key, 'enabled', value)} />
      ),
    },
    {
      title: 'Chủ đề',
      key: 'name',
      width: 230,
      render: (_v, row) => (
        <div className="login-theme-name">
          <Space size={4} wrap>
            <Text strong>{row.name}</Text>
            {!row.builtin && <StatusTag tone="accent">Riêng</StatusTag>}
            {row.year ? <StatusTag tone="neutral">Năm {row.year}</StatusTag> : null}
            {data?.active?.key === row.key && <StatusTag tone="success">Đang hiện</StatusTag>}
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>{dateLabel(row)}</Text>
        </div>
      ),
    },
    {
      title: 'Hiện năm nay',
      key: 'window',
      width: 150,
      render: (_v, row) => (row.show_from ? (
        <Tooltip title={`Ngày lễ: ${dayjs(row.event_date).format('DD/MM/YYYY')}`}>
          <span>{ddmm(row.show_from)} → {ddmm(row.show_until)}</span>
        </Tooltip>
      ) : <Text type="secondary">Đã qua</Text>),
    },
    {
      title: 'Trước',
      key: 'days_before',
      width: 84,
      render: (_v, row) => (
        <InputNumber size="small" min={0} max={60} value={row.days_before} disabled={!editable} style={{ width: 64 }}
          onChange={(value) => editTheme(row.key, 'days_before', value ?? 0)} />
      ),
    },
    {
      title: 'Sau',
      key: 'days_after',
      width: 84,
      render: (_v, row) => (
        <InputNumber size="small" min={0} max={60} value={row.days_after} disabled={!editable} style={{ width: 64 }}
          onChange={(value) => editTheme(row.key, 'days_after', value ?? 0)} />
      ),
    },
    {
      title: 'Lời chào',
      key: 'greeting',
      width: 240,
      render: (_v, row) => (
        <Input size="small" maxLength={150} value={row.greeting} disabled={!editable}
          placeholder={row.default_greeting || 'Không có lời chào'}
          onChange={(event) => editTheme(row.key, 'greeting', event.target.value)} />
      ),
    },
    {
      title: 'Ảnh nền',
      key: 'image',
      width: 120,
      render: (_v, row) => (
        <Space size={4}>
          {row.image_url
            ? <img className="login-theme-thumb" src={themeImageUrl(row.image_url)} alt="" />
            : <Text type="secondary" style={{ fontSize: 12 }}>Hình vẽ</Text>}
          {editable && (
            <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={uploadImage(row.key)}>
              <Tooltip title={row.image_url ? 'Đổi ảnh nền' : 'Tải ảnh nền'}>
                <Button type="text" size="small" icon={<UploadOutlined />} loading={busyKey === row.key} />
              </Tooltip>
            </Upload>
          )}
        </Space>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 110,
      render: (_v, row) => (
        <RowActions
          actions={[
            { key: 'preview', label: 'Xem trước', icon: <EyeOutlined />, onClick: () => setPreviewKey(row.key) },
            { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: row.builtin || !editable, onClick: () => setModal({ open: true, theme: row }) },
            {
              key: 'remove-image', label: 'Bỏ ảnh nền', icon: <PictureOutlined />, hidden: !row.image_url || !editable,
              confirm: 'Bỏ ảnh nền, dùng hình vẽ?', onClick: () => runNow(row.key, () => api.delete(`/system/login-theme/themes/${row.key}/image/`), 'Đã bỏ ảnh nền'),
            },
            {
              key: 'delete', label: 'Xóa', icon: <DeleteOutlined />, danger: true, hidden: row.builtin || !editable,
              confirm: `Xóa chủ đề «${row.name}»?`, onClick: () => removeTheme(row.key),
            },
          ]}
        />
      ),
    },
  ]

  const visibleColumns = isMobile
    ? columns.filter((column) => !['window', 'greeting'].includes(column.key))
    : columns

  const activeText = data?.active
    ? <>Hôm nay trang Đăng nhập dùng <b>{data.active.name}</b>{data.active.until ? ` (đến ${ddmm(data.active.until)})` : ''}.</>
    : <>Hôm nay trang Đăng nhập dùng giao diện thường.</>

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={16}>
        <Card
          className="glass"
          loading={loading}
          title={<Space size={8}><SkinOutlined /><span>Chủ đề trang Đăng nhập</span></Space>}
          extra={editable ? (
            <Space>
              <Button icon={<PlusOutlined />} onClick={() => setModal({ open: true, theme: null })}>Thêm chủ đề</Button>
              <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>Lưu</Button>
            </Space>
          ) : null}
        >
          {unavailable && (
            <Alert type="warning" showIcon style={{ marginBottom: 16 }}
              message="Máy chủ chưa cập nhật CSDL cho chủ đề trang Đăng nhập"
              description="Báo quản trị viên chạy migrate rồi tải lại trang. Trang Đăng nhập vẫn dùng giao diện thường." />
          )}
          <Paragraph type="secondary">
            Đổi nền và hình trang trí trang Đăng nhập theo các dịp lễ; ngày thường giữ giao diện hiện tại.
            «Trước» / «Sau» = số ngày hiện chủ đề trước và sau dịp lễ. Ngày âm lịch tự quy đổi theo từng năm.
            Hai dịp trùng khoảng ngày: dịp đang diễn ra hoặc gần nhất được ưu tiên.
          </Paragraph>
          <Space wrap align="center" style={{ marginBottom: 12 }}>
            <Radio.Group
              optionType="button"
              options={MODE_OPTIONS}
              value={mode}
              disabled={!editable}
              onChange={(event) => setPatch((current) => ({ ...current, mode: event.target.value }))}
            />
            {mode === 'manual' && (
              <Select
                style={{ minWidth: 240 }}
                placeholder="Chọn chủ đề luôn hiện"
                value={manualKey || undefined}
                disabled={!editable}
                options={rows.map((row) => ({ value: row.key, label: row.name }))}
                onChange={(value) => setPatch((current) => ({ ...current, manual_key: value }))}
              />
            )}
          </Space>
          <Paragraph style={{ marginBottom: 12 }}>
            {activeText}{dirty ? <Text type="warning"> Có thay đổi chưa lưu.</Text> : null}
          </Paragraph>
          <Table
            size="small"
            rowKey="key"
            columns={visibleColumns}
            dataSource={rows}
            pagination={false}
            scroll={{ x: 'max-content' }}
            onRow={(row) => ({ onDoubleClick: () => setPreviewKey(row.key) })}
          />
        </Card>
      </Col>
      <Col xs={24} xl={8}>
        <Card
          className="glass"
          title={<Space size={8}><EyeOutlined /><span>Xem trước</span></Space>}
          extra={previewRow ? <Button type="link" size="small" onClick={() => setPreviewKey(null)}>Hôm nay</Button> : null}
        >
          <Paragraph type="secondary" style={{ marginBottom: 8 }}>
            {previewRow ? previewRow.name : (data?.active ? `Hôm nay: ${data.active.name}` : 'Hôm nay: giao diện thường')}
            {previewRow && changedThemes.some((item) => item.key === previewRow.key) ? ' (chưa lưu)' : ''}
          </Paragraph>
          <LoginThemePreview theme={previewTheme || null} />
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            Bấm biểu tượng con mắt ở một dòng để xem chủ đề đó. Ảnh nền tự nén còn ≤ 1920 px (PNG / JPG / WEBP ≤ 6 MB).
          </Text>
        </Card>
      </Col>
      <CustomThemeModal
        open={modal.open}
        theme={modal.theme}
        decors={data?.decors || []}
        onClose={() => setModal({ open: false, theme: null })}
        onSaved={(next) => {
          setData(next)
          setModal({ open: false, theme: null })
          if (next?.created_key) setPreviewKey(next.created_key)
        }}
      />
    </Row>
  )
}
