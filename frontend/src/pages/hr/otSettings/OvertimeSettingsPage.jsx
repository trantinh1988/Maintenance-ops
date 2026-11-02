import { useCallback, useEffect, useState } from 'react'
import { Button, Col, Row, Spin, message } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { PageToolbar, ReloadButton, StatusTag } from '../../../components/ui'
import OperationCard from './components/OperationCard'
import PolicyForm from './components/PolicyForm'
import PayRateCard from './components/PayRateCard'
import HolidaysCard from './components/HolidaysCard'
import HistoryDrawer from './components/HistoryDrawer'
import './otSettings.css'

/**
 * Nhân sự → Cài đặt OT (đặc tả OT mục 11). Mọi mốc giờ, ngưỡng, hệ số của OT đọc từ đây.
 * Quyền ot_settings: Xem · Sửa (thông số vận hành) · Sửa hệ số lương. Ngày lễ theo quyền Chấm công.
 */
export default function OvertimeSettingsPage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [year, setYear] = useState(dayjs().year())
  const [editing, setEditing] = useState(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/hr/ot-settings/', { params: { year } })
      setData(getResponseObject(response))
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không tải được Cài đặt OT')
    } finally {
      setLoading(false)
    }
  }, [year])

  useEffect(() => {
    load()
  }, [load])

  const saved = (payload) => {
    setEditing(null)
    if (payload) setData(payload)
    else load()
  }

  const permissions = data?.permissions || {}

  return (
    <div className="ot-settings-page">
      <PageToolbar
        left={!permissions.edit && !permissions.edit_pay && data ? <StatusTag tone="neutral">Chỉ xem</StatusTag> : null}
        right={(
          <>
            <Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
              Lịch sử{data?.history?.length ? ` (${data.history.length})` : ''}
            </Button>
            <ReloadButton loading={loading} onClick={load} />
          </>
        )}
      />
      <OperationCard />
      {!data ? <Spin spinning={loading}><div style={{ minHeight: 240 }} /></Spin> : (
        <>
          <PolicyForm data={data} canEdit={permissions.edit} editing={editing}
            onEdit={setEditing} onCancelEdit={() => setEditing(null)} onSaved={saved} />
          <Row gutter={[16, 16]} className="ot-grid">
            <Col xs={24} xl={12}>
              <PayRateCard data={data} canEdit={permissions.edit_pay} onSaved={saved} />
            </Col>
            <Col xs={24} xl={12}>
              <HolidaysCard data={data} canEdit={permissions.edit_holidays} year={year} onYearChange={setYear} onChanged={load} />
            </Col>
          </Row>
        </>
      )}
      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} items={data?.history} />
    </div>
  )
}
