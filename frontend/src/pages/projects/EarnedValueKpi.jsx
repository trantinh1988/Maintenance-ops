import { useEffect, useState } from 'react'
import { Row, Col, Statistic, Tag, Tooltip } from 'antd'
import { fetchProjectEarnedValue } from './api/projectApi'

const metricColor = (value, threshold = 1) => {
  if (value == null) return undefined
  return value < threshold ? '#cf1322' : '#389e0d'
}

const EarnedValueKpi = ({ projectId, stats, loading: statsLoading = false }) => {
  const [evm, setEvm] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!projectId) return
    if (stats?.bac != null) {
      setEvm({
        bac: stats.bac,
        pv: stats.pv,
        ev: stats.ev,
        ac: stats.ac,
        evm_spi: stats.evm_spi,
        cpi: stats.cpi,
        sv: stats.sv,
        cv: stats.cv,
        unit: stats.evm_unit || 'hours',
      })
      return
    }
    setLoading(true)
    fetchProjectEarnedValue(projectId)
      .then(setEvm)
      .catch(() => setEvm(null))
      .finally(() => setLoading(false))
  }, [projectId, stats?.bac, stats?.pv, stats?.ev, stats?.ac, stats?.evm_spi, stats?.cpi])

  if (!evm && !loading && !statsLoading) return null

  const unitLabel = evm?.unit === 'hours' ? 'giờ' : evm?.unit || ''

  return (
    <div className="project-ev-kpi" style={{ marginTop: 20 }}>
      <div className="project-overview-section-title">Earned Value (Ban GĐ)</div>
      <Row gutter={[16, 12]}>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Budget at Completion — tổng giờ công kế hoạch">
            <Statistic loading={loading || statsLoading} title="BAC" value={evm?.bac ?? '—'} suffix={unitLabel} />
          </Tooltip>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Planned Value — giá trị kế hoạch đến hiện tại">
            <Statistic loading={loading || statsLoading} title="PV" value={evm?.pv ?? '—'} suffix={unitLabel} />
          </Tooltip>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Earned Value — giá trị đạt được theo tiến độ">
            <Statistic loading={loading || statsLoading} title="EV" value={evm?.ev ?? '—'} suffix={unitLabel} />
          </Tooltip>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Actual Cost — chi phí/giờ thực tế">
            <Statistic loading={loading || statsLoading} title="AC" value={evm?.ac ?? '—'} suffix={unitLabel} />
          </Tooltip>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Schedule Performance Index (EV/PV)">
            <Statistic
              loading={loading || statsLoading}
              title="SPI (EVM)"
              value={evm?.evm_spi ?? '—'}
              valueStyle={{ color: metricColor(evm?.evm_spi) }}
            />
          </Tooltip>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Tooltip title="Cost Performance Index (EV/AC)">
            <Statistic
              loading={loading || statsLoading}
              title="CPI"
              value={evm?.cpi ?? '—'}
              valueStyle={{ color: metricColor(evm?.cpi) }}
            />
          </Tooltip>
        </Col>
      </Row>
      {(evm?.sv != null || evm?.cv != null) && (
        <div style={{ marginTop: 8 }}>
          <Tag>SV: {evm.sv > 0 ? `+${evm.sv}` : evm.sv} {unitLabel}</Tag>
          <Tag>CV: {evm.cv > 0 ? `+${evm.cv}` : evm.cv} {unitLabel}</Tag>
        </div>
      )}
    </div>
  )
}

export default EarnedValueKpi
