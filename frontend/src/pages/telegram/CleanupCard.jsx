import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, Radio, Space, Switch, Typography, message } from 'antd'
import { ClearOutlined, SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import { WORK_KINDS, errorText } from './shared'

const { Text } = Typography

const MODES = [
  { value: 'delete', label: 'Xóa tin', desc: 'Tin quá 48 giờ (Telegram không cho xóa) thì sửa thành «✅ … đã hoàn thành» và bỏ nút.' },
  { value: 'mark', label: 'Chỉ đánh dấu đã xong', desc: 'Giữ tin, sửa thành «✅ … đã hoàn thành» và bỏ nút.' },
]

/**
 * Tự dọn tin khi việc hoàn thành (services/telegram_cleanup.py). Lưu riêng, không chung nút Lưu của tab.
 * Thẻ việc + tin phiên Ảnh / Ghi chú + ảnh / ghi chú nhân viên đã lưu; không đụng tin tóm tắt và tin rút phân công.
 */
export default function CleanupCard({ canEdit }) {
  const [saved, setSaved] = useState(undefined)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/cleanup/')
      const settings = getResponseObject(response)?.settings ?? null
      setSaved(settings)
      setDraft(settings)
    } catch {
      setSaved(null)
      message.error('Không tải được cài đặt dọn tin')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const dirty = Boolean(draft && saved) && JSON.stringify(draft) !== JSON.stringify(saved)
  const patch = (value) => setDraft((current) => ({ ...current, ...value }))

  const save = async () => {
    setSaving(true)
    try {
      const response = await api.put('/system/telegram/cleanup/', draft)
      const settings = getResponseObject(response)?.settings ?? draft
      setSaved(settings)
      setDraft(settings)
      message.success('Đã lưu cài đặt dọn tin')
    } catch (error) {
      message.error(errorText(error, 'Không lưu được cài đặt dọn tin'))
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canEdit || !draft
  const off = !draft?.is_active

  return (
    <Card
      className="glass tg-cleanup-card"
      loading={saved === undefined}
      title={(
        <Space size={8} wrap>
          <ClearOutlined />
          <span>Tự dọn tin khi việc hoàn thành</span>
          {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
        </Space>
      )}
      extra={canEdit && draft ? (
        <Space size={8}>
          {dirty ? <Button size="small" onClick={() => setDraft(saved)}>Hoàn tác</Button> : null}
          <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
            Lưu
          </Button>
        </Space>
      ) : null}
    >
      {saved === null ? (
        <Alert type="warning" showIcon message="Máy chủ chưa cập nhật CSDL (migrate) cho phần dọn tin." />
      ) : draft ? (
        <>
          <Text type="secondary" className="tg-intro">
            Khi phiếu sang trạng thái xong (dự án: Nghiệm thu / Đóng), bot dọn thẻ việc đã gửi cho người phụ trách
            và người thực hiện, tin phiên Ảnh / Ghi chú, và ảnh / ghi chú nhân viên gửi mà máy chủ đã lưu.
            Xác nhận bằng nút Telegram thì chờ 1 phút; xác nhận trên web thì dọn ngay. Thẻ có nút của người phụ trách
            và tin ảnh chờ thêm 120 phút để họ còn gửi ảnh Hoàn thành bằng nút 📷.
            Không đụng tin tóm tắt nhiều việc và tin «rút khỏi phân công». Chỉ áp cho tin gửi từ khi bật tính năng.
          </Text>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Bật tự dọn tin</div>
              <div className="tg-setting-desc">Tắt = giữ mọi tin như trước.</div>
            </div>
            <Switch checked={draft.is_active} disabled={disabled} onChange={(value) => patch({ is_active: value })} />
          </div>

          <div className="tg-setting tg-setting-block">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Loại việc được dọn</div>
            </div>
            <Checkbox.Group
              disabled={disabled || off}
              value={draft.kinds}
              onChange={(value) => patch({ kinds: value })}
              options={WORK_KINDS.map((item) => ({ value: item.kind, label: item.label }))}
            />
          </div>

          <div className="tg-setting tg-setting-block">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Cách dọn</div>
            </div>
            <Radio.Group disabled={disabled || off} value={draft.mode} onChange={(event) => patch({ mode: event.target.value })}>
              <Space direction="vertical" size={4}>
                {MODES.map((item) => (
                  <Radio key={item.value} value={item.value}>
                    {item.label}
                    <div className="tg-setting-desc">{item.desc}</div>
                  </Radio>
                ))}
              </Space>
            </Radio.Group>
          </div>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Xóa ảnh / ghi chú nhân viên đã gửi</div>
              <div className="tg-setting-desc">
                Chỉ ảnh / ghi chú máy chủ đã lưu vào Bảng công việc (ảnh vẫn còn trên máy chủ và bản sao Google Drive).
                Ảnh chưa lưu không bao giờ bị xóa. Ảnh quá 48 giờ giữ trong chat.
              </div>
            </div>
            <Switch
              checked={draft.delete_user_media}
              disabled={disabled || off || draft.mode === 'mark'}
              onChange={(value) => patch({ delete_user_media: value })}
            />
          </div>
        </>
      ) : null}
    </Card>
  )
}
