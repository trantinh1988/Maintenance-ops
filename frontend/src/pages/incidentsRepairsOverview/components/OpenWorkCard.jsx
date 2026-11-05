import { Button, Card, Empty, Tabs } from 'antd'
import { CheckCircleOutlined, FieldTimeOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag, TabLabel } from '../../../components/ui'
import {
  labelIncidentPriority,
  labelIncidentStatus,
  labelRepairStatus,
} from '../../../constants/incidentRepairLabels'
import { getRepairTitle } from '../../repairs/utils'
import { formatDeadline, toneColor } from '../overviewModel'

const Due = ({ text, tone }) => (
  <span className="irov-due" style={{ color: toneColor(tone) }}>{text}</span>
)

const Row = ({ title, sub, right, onClick, danger }) => (
  <li>
    <button type="button" className={`irov-row${danger ? ' is-danger' : ''}`} onClick={onClick}>
      <span className="irov-row-body">
        <span className="irov-row-title">{title}</span>
        {sub && <span className="irov-row-sub">{sub}</span>}
      </span>
      <span className="irov-row-right">{right}</span>
      <RightOutlined className="irov-row-go" />
    </button>
  </li>
)

const EmptyOk = ({ text }) => (
  <Empty
    image={<CheckCircleOutlined style={{ fontSize: 30, color: toneColor('success') }} />}
    imageStyle={{ height: 34 }}
    description={text}
  />
)

/**
 * Việc đang mở cần theo dõi — quá hạn lên đầu. Hai tab Sự cố / Sửa chữa; mỗi dòng mở đúng phiếu.
 */
const OpenWorkCard = ({
  incidents,
  repairs,
  loading,
  onOpenIncident,
  onOpenRepair,
  onSeeAll,
}) => {
  const tabs = []

  if (incidents) {
    const list = incidents.open_list || []
    const a = incidents.attention || {}
    tabs.push({
      key: 'incidents',
      label: <TabLabel label="Sự cố đang mở" count={a.open || 0} tone={a.overdue ? 'danger' : 'neutral'} />,
      children: list.length === 0 ? (
        <EmptyOk text="Không có sự cố đang mở" />
      ) : (
        <>
          <ul className="irov-rows">
            {list.map((r) => {
              const due = formatDeadline(r.deadline)
              return (
                <Row
                  key={r.id}
                  danger={r.overdue}
                  title={`${r.title} · ${r.building_name}`}
                  sub={[
                    r.system_type_name,
                    labelIncidentPriority(r.priority),
                    r.leader_name || 'Chưa phân công',
                    `báo ${dayjs(r.reported_at).format('DD/MM HH:mm')}`,
                  ].filter(Boolean).join(' · ')}
                  right={(
                    <>
                      <StatusTag status={r.status}>{labelIncidentStatus(r.status)}</StatusTag>
                      <Due {...due} />
                    </>
                  )}
                  onClick={() => onOpenIncident(r)}
                />
              )
            })}
          </ul>
          <Footer text={`${a.open} sự cố đang mở`} onClick={() => onSeeAll('incidents')} />
        </>
      ),
    })
  }

  if (repairs) {
    const list = repairs.open_list || []
    const a = repairs.attention || {}
    tabs.push({
      key: 'repairs',
      label: <TabLabel label="Sửa chữa đang mở" count={a.open || 0} tone={a.overdue ? 'danger' : 'neutral'} />,
      children: list.length === 0 ? (
        <EmptyOk text="Không có phiếu sửa chữa đang mở" />
      ) : (
        <>
          <ul className="irov-rows">
            {list.map((r) => {
              const due = formatDeadline(r.expected_return_date)
              return (
                <Row
                  key={r.id}
                  danger={r.overdue}
                  title={getRepairTitle(r)}
                  sub={[
                    r.building_name,
                    r.repair_location === 'at_company' ? 'Tại công ty' : r.repair_location === 'at_site' ? 'Tại công trình' : null,
                    r.unassigned ? 'Chưa giao người' : null,
                    r.receive_date ? `nhận ${dayjs(r.receive_date).format('DD/MM')}` : null,
                  ].filter(Boolean).join(' · ')}
                  right={(
                    <>
                      <StatusTag status={r.status}>{labelRepairStatus(r.status)}</StatusTag>
                      <Due {...due} />
                    </>
                  )}
                  onClick={() => onOpenRepair(r)}
                />
              )
            })}
          </ul>
          <Footer text={`${a.open} phiếu đang mở`} onClick={() => onSeeAll('repairs')} />
        </>
      ),
    })
  }

  return (
    <Card
      size="small"
      className="cov-card irov-open"
      loading={loading && tabs.length === 0}
      title={<span className="cov-card-title"><FieldTimeOutlined /> Việc đang mở</span>}
    >
      {tabs.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu" />
      ) : (
        <Tabs size="small" items={tabs} />
      )}
    </Card>
  )
}

const Footer = ({ text, onClick }) => (
  <div className="irov-footer">
    <span className="cov-muted">{text}</span>
    <Button type="link" size="small" onClick={onClick}>
      Mở danh sách <RightOutlined />
    </Button>
  </div>
)

export default OpenWorkCard
