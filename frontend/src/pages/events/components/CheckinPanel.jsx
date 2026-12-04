import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Tag, message } from 'antd'
import { CameraOutlined, CheckCircleFilled, CloseCircleFilled, ExclamationCircleFilled, StopOutlined } from '@ant-design/icons'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import { GROUP_LABEL, fmtDateTime, foldText, guestName } from '../eventModel'

const RESULT = {
  ok: { icon: <CheckCircleFilled />, cls: 'ok', title: 'Mời vào' },
  declined: { icon: <ExclamationCircleFilled />, cls: 'warn', title: 'Đã vào — khách từng báo không tham dự' },
  already: { icon: <ExclamationCircleFilled />, cls: 'warn', title: 'Đã check-in trước đó' },
  not_found: { icon: <CloseCircleFilled />, cls: 'bad', title: 'Mã không thuộc sự kiện này' },
}

/** Check-in tại cửa: quét QR trên thiệp (camera điện thoại) hoặc tìm tên. Khách VIP vào → báo qua bot (Telegram / Zalo). */
export default function CheckinPanel({ event, onChanged }) {
  const perm = useModulePermission('events')
  const [guests, setGuests] = useState([])
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState(null)
  const [camError, setCamError] = useState(null)
  const [q, setQ] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const busyRef = useRef(false)

  const load = useCallback(() => eventApi.guests(event.id).then(setGuests).catch(() => {}), [event.id])
  useEffect(() => { load() }, [load])

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setScanning(false)
  }, [])
  useEffect(() => stop, [stop])

  const submit = useCallback(async (code) => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const res = await eventApi.checkinCode(event.id, code)
      setResult(res)
      if (navigator.vibrate) navigator.vibrate(res.result === 'ok' ? 80 : [60, 60, 60])
      load()
      onChanged?.()
    } catch (err) {
      setResult(err?.response?.data?.result ? err.response.data : { result: 'not_found' })
      if (navigator.vibrate) navigator.vibrate([60, 60, 60])
    } finally {
      setTimeout(() => { busyRef.current = false }, 1800)
    }
  }, [event.id, load, onChanged])

  const start = async () => {
    setCamError(null)
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCamError('Trình duyệt chỉ mở camera trên trang https. Dùng ô tìm tên bên dưới, hoặc mở app bằng địa chỉ https.')
      return
    }
    try {
      const { default: jsQR } = await import('jsqr')
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      streamRef.current = stream
      setScanning(true)
      const video = videoRef.current
      video.srcObject = stream
      await video.play()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const tick = () => {
        if (!streamRef.current) return
        if (video.readyState >= 2 && !busyRef.current) {
          const w = Math.min(640, video.videoWidth)
          const h = Math.round((video.videoHeight * w) / video.videoWidth)
          canvas.width = w
          canvas.height = h
          ctx.drawImage(video, 0, 0, w, h)
          const hit = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
          if (hit?.data) submit(hit.data)
        }
        setTimeout(() => requestAnimationFrame(tick), 180)
      }
      tick()
    } catch (err) {
      stop()
      setCamError(err?.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera. Cho phép trong cài đặt trình duyệt rồi thử lại.' : `Không mở được camera: ${err?.message || err}`)
    }
  }

  const manual = async (g) => {
    try {
      const res = await eventApi.checkinCode(event.id, g.code)
      setResult(res)
      load()
      onChanged?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa check-in được'))
    }
  }

  const checked = guests.filter((g) => g.checkin_at)
  const expected = guests.filter((g) => g.rsvp === 'yes').length
  const found = useMemo(() => {
    const needle = foldText(q).trim()
    if (needle.length < 2) return []
    return guests.filter((g) => foldText(`${g.name} ${g.company} ${g.table_no}`).includes(needle)).slice(0, 8)
  }, [guests, q])
  const recent = [...checked].sort((a, b) => (a.checkin_at < b.checkin_at ? 1 : -1)).slice(0, 8)
  const today = new Date().toDateString()
  const notToday = event.start_at && new Date(event.start_at).toDateString() !== today
  const r = result ? RESULT[result.result] || RESULT.not_found : null

  return (
    <div className="ck-panel">
      <div className="ck-stats">
        <div><b>{checked.length}</b><span>đã vào</span></div>
        <div><b>{expected}</b><span>đã xác nhận tham dự</span></div>
        <div><b>{guests.length}</b><span>khách mời</span></div>
      </div>
      {notToday ? <Alert type="warning" showIcon message="Hôm nay không phải ngày sự kiện — vẫn check-in được (để thử)." /> : null}
      {perm.canEdit ? (
        <>
          <div className={`ck-cam${scanning ? ' on' : ''}`}>
            <video ref={videoRef} playsInline muted />
            {scanning ? <span className="ck-aim" aria-hidden="true" /> : null}
            {!scanning ? <Button type="primary" size="large" icon={<CameraOutlined />} onClick={start}>Quét mã QR trên thiệp</Button> : null}
          </div>
          {scanning ? <Button icon={<StopOutlined />} onClick={stop} block>Tắt camera</Button> : null}
          {camError ? <Alert type="error" showIcon message={camError} /> : null}
          {r ? (
            <div className={`ck-result ${r.cls}`} role="status">
              <span className="ck-result-icon">{r.icon}</span>
              <div>
                <div className="ck-result-title">{r.title}</div>
                {result.guest ? (
                  <>
                    <div className="ck-result-name">{guestName(result.guest)}</div>
                    <div className="ev-sub">{[result.guest.title, result.guest.company].filter(Boolean).join(' · ')}</div>
                    <div className="ck-result-tags">
                      {result.guest.table_no ? <Tag color="gold" bordered={false}>{event.content?.seat_label || 'Bàn'} {result.guest.table_no}</Tag> : null}
                      <Tag bordered={false}>{GROUP_LABEL[result.guest.group]}</Tag>
                      {result.guest.rsvp_answers?.plus ? <Tag bordered={false}>+{result.guest.rsvp_answers.plus} người đi cùng</Tag> : null}
                      {result.guest.rsvp_answers?.food === 'veg' ? <Tag bordered={false} color="green">Ăn chay</Tag> : null}
                      {result.result === 'already' ? <Tag bordered={false}>Vào lúc {fmtDateTime(result.guest.checkin_at)}</Tag> : null}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
          <Input.Search allowClear placeholder="Không quét được? Tìm tên / công ty / số bàn" value={q} onChange={(e) => setQ(e.target.value)} size="large" />
          {found.length ? (
            <div className="ck-list">
              {found.map((g) => (
                <div key={g.id} className="ck-row">
                  <div><b>{guestName(g)}</b><div className="ev-sub">{[g.company, g.table_no && `Bàn ${g.table_no}`].filter(Boolean).join(' · ')}</div></div>
                  {g.checkin_at ? <Tag color="green" bordered={false}>Đã vào {fmtDateTime(g.checkin_at).slice(0, 5)}</Tag> : <Button type="primary" onClick={() => manual(g)}>Check-in</Button>}
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : <Alert type="info" showIcon message="Cần quyền Sửa sự kiện để check-in." />}
      <div className="ev-field-label" style={{ marginTop: 8 }}>Vừa vào</div>
      {recent.length ? (
        <div className="ck-list">
          {recent.map((g) => (
            <div key={g.id} className="ck-row">
              <div><b>{guestName(g)}</b><div className="ev-sub">{[g.company, g.table_no && `Bàn ${g.table_no}`].filter(Boolean).join(' · ')}</div></div>
              <span className="ev-sub">{fmtDateTime(g.checkin_at).slice(0, 5)}</span>
            </div>
          ))}
        </div>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có khách check-in" />}
    </div>
  )
}
