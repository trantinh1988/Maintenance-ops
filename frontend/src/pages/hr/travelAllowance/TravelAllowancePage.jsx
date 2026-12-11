import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { useModulePermission } from '../../../hooks/useModulePermission'
import SheetTab from './SheetTab'
import KmTab from './KmTab'
import SettingsTab from './SettingsTab'
import './travelAllowance.css'

/**
 * Nhân sự → Công tác phí (2026-12-11; services/travel_allowance.py).
 * Tab ?tab=sheet (Phiếu công tác, mặc định) · km (Bảng km công trình) · settings (Cài đặt công tác phí).
 * Quyền module travel_allowance: view · edit (km) · edit_rate (cài đặt).
 */
export default function TravelAllowancePage() {
  const [params, setParams] = useSearchParams()
  const perm = useModulePermission('travel_allowance')
  const canEdit = perm.canEdit
  const canEditRate = perm.has('edit_rate')
  const tab = ['sheet', 'km', 'settings'].includes(params.get('tab')) ? params.get('tab') : 'sheet'

  const setTab = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'sheet') next.delete('tab')
    else next.set('tab', key)
    setParams(next, { replace: true })
  }

  return (
    <div className="ta-page">
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'sheet', label: 'Phiếu công tác', children: <SheetTab canEdit={canEdit} onOpenKm={() => setTab('km')} onOpenSettings={() => setTab('settings')} /> },
          { key: 'km', label: 'Bảng km công trình', children: <KmTab canEdit={canEdit} /> },
          { key: 'settings', label: 'Cài đặt công tác phí', children: <SettingsTab canEdit={canEditRate} /> },
        ]}
      />
    </div>
  )
}
