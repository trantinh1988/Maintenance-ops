import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Segmented,
  Select,
  Space,
  Table,
  message,
} from 'antd'
import { DeleteOutlined, FilePdfOutlined, PlusOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft, sanitizeSubnetDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import {
  calcIpv4,
  calcIpv6,
  classLabel,
  classMinPrefix,
  formatBig,
  formatCount,
  intToIp,
  ipToInt,
  maskToPrefix,
  prefixToMask,
  splitEqual,
  splitVlsm,
  subnetChoices,
} from './subnetMath'

const MODE_HINT = {
  ipv4: 'Nhập địa chỉ IPv4 và subnet để xem địa chỉ mạng, dải host, broadcast và các mạng cùng khối.',
  ipv6: 'Nhập địa chỉ IPv6 và prefix để xem mạng, dải địa chỉ và số lượng.',
  equal: 'Chia mạng gốc thành các subnet cùng kích thước — theo số subnet hoặc số host mỗi subnet.',
  vlsm: 'Chia theo nhu cầu từng vùng (camera, văn phòng, wifi…). Vùng cần nhiều host được cấp trước, mỗi vùng nhận block nhỏ nhất vừa đủ.',
}

const V6_PREFIXES = Array.from({ length: 128 }, (_, index) => {
  const prefix = 128 - index
  return { value: prefix, label: `/${prefix}` }
})

function readSubnetInitial() {
  return sanitizeSubnetDraft(readToolDraft(useAuthStore.getState().user?.id, 'subnet'))
}

function nextRowId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

function ipv4FactRows(facts) {
  const rows = [
    { label: 'Địa chỉ IP', value: facts.ip },
    { label: 'Địa chỉ mạng', value: facts.network },
    { label: 'Dải host dùng được', value: facts.hostRange || 'Không có' },
    { label: 'Địa chỉ broadcast', value: facts.broadcast },
    { label: 'Tổng số host', value: formatCount(facts.totalHosts) },
    { label: 'Host dùng được', value: formatCount(facts.usableHosts) },
    { label: 'Subnet mask', value: facts.mask },
    { label: 'Wildcard mask', value: facts.wildcard },
    { label: 'Subnet mask nhị phân', value: facts.binaryMask, mono: true },
  ]
  if (facts.ipClass) rows.push({ label: 'Lớp IP', value: classLabel(facts.ipClass) })
  rows.push(
    { label: 'CIDR', value: facts.cidr },
    { label: 'Loại IP', value: facts.ipType },
    { label: 'Dạng ngắn', value: facts.short },
    { label: 'ID nhị phân', value: facts.binaryId, mono: true },
    { label: 'ID số nguyên', value: facts.integerId },
    { label: 'ID hex', value: facts.hexId, mono: true },
    { label: 'in-addr.arpa', value: facts.arpa, mono: true },
    { label: 'Địa chỉ IPv4 ánh xạ', value: facts.mapped, mono: true },
    { label: 'Tiền tố 6to4', value: facts.sixToFour, mono: true },
  )
  return rows
}

function ipv6FactRows(result) {
  const rows = [
    { label: 'Địa chỉ IP', value: result.entered },
    { label: 'Địa chỉ đầy đủ', value: result.full, mono: true },
    { label: 'Tổng địa chỉ', value: formatBig(result.total) },
  ]
  if (result.networks64 != null) {
    rows.push({ label: 'Số mạng /64', value: formatBig(result.networks64) })
  }
  rows.push(
    { label: 'Mạng', value: result.network, mono: true },
    { label: 'Dải địa chỉ', value: `${result.rangeStart} – ${result.rangeEnd}`, mono: true },
  )
  return rows
}

function siblingTitle(siblings) {
  const count = formatCount(siblings.count)
  if (siblings.label) return `Tất cả ${count} mạng /${siblings.prefix} có thể của ${siblings.label}`
  return `Tất cả ${count} mạng /${siblings.prefix} có thể`
}

function FactList({ rows }) {
  return (
    <div className="subnet-facts">
      {rows.map((row) => (
        <div className="subnet-fact" key={row.label}>
          <em>{row.label}</em>
          <b className={row.mono ? 'mono' : undefined}>{row.value}</b>
        </div>
      ))}
    </div>
  )
}

export default function SubnetTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readSubnetInitial)
  const [mode, setMode] = useState(initial?.mode ?? 'ipv4')
  const [ip, setIp] = useState(initial?.ip ?? '')
  const [prefix, setPrefix] = useState(initial?.prefix ?? null)
  const [maskText, setMaskText] = useState(initial?.maskText ?? '')
  const [maskInvalid, setMaskInvalid] = useState(initial?.maskInvalid ?? false)
  const [netClass, setNetClass] = useState(initial?.netClass ?? 'any')
  const [v6ip, setV6ip] = useState(initial?.v6ip ?? '')
  const [v6prefix, setV6prefix] = useState(initial?.v6prefix ?? null)
  const [equalBy, setEqualBy] = useState(initial?.equalBy ?? 'subnets')
  const [equalCount, setEqualCount] = useState(initial?.equalCount ?? null)
  const [demands, setDemands] = useState(initial?.demands ?? [{ id: 1, name: '', hosts: null }])
  const [siblingPage, setSiblingPage] = useState(1)

  useSaveToolDraft('subnet', {
    mode, ip, prefix, maskText, maskInvalid, netClass, v6ip, v6prefix, equalBy, equalCount, demands,
  })

  const choices = useMemo(() => subnetChoices(netClass), [netClass])

  const result = useMemo(() => {
    if (mode === 'ipv6') return calcIpv6(v6ip, v6prefix)
    if (maskInvalid) {
      return { ok: false, error: 'Subnet mask phải là dải bit 1 liên tục. Ví dụ: 255.255.255.0.' }
    }
    if (mode === 'ipv4') return calcIpv4(ip, prefix)
    if (mode === 'equal') return splitEqual(ip, prefix, { by: equalBy, count: equalCount })
    return splitVlsm(ip, prefix, demands)
  }, [mode, ip, prefix, maskInvalid, equalBy, equalCount, demands, v6ip, v6prefix])

  const siblingIndex = result.ok && result.siblings
    ? result.siblings.rows.findIndex((row) => row.current)
    : -1
  const siblingKey = result.ok && result.kind === 'ipv4' ? `${result.entered}/${result.info.prefix}` : ''

  useEffect(() => {
    if (siblingIndex >= 0) setSiblingPage(Math.floor(siblingIndex / 8) + 1)
  }, [siblingIndex, siblingKey])

  const onClass = (value) => {
    setNetClass(value)
    if (prefix != null && prefix < classMinPrefix(value)) setPrefix(null)
  }

  const onPrefix = (value) => {
    if (value == null) {
      setPrefix(null)
      setMaskText('')
      setMaskInvalid(false)
      return
    }
    const next = Number(value)
    setPrefix(next)
    const mask = prefixToMask(next)
    if (mask != null) {
      setMaskText(intToIp(mask))
      setMaskInvalid(false)
    }
  }

  const onMask = (text) => {
    setMaskText(text)
    if (!text.trim()) {
      setMaskInvalid(false)
      setPrefix(null)
      return
    }
    const parsed = ipToInt(text)
    const nextPrefix = parsed == null ? null : maskToPrefix(parsed)
    if (nextPrefix == null) {
      setMaskInvalid(true)
      return
    }
    setMaskInvalid(false)
    setPrefix(nextPrefix)
  }

  const clearForm = () => {
    if (mode === 'ipv6') {
      setV6ip('')
      setV6prefix(null)
      return
    }
    setIp('')
    setPrefix(null)
    setMaskText('')
    setMaskInvalid(false)
    setNetClass('any')
    if (mode === 'equal') setEqualCount(null)
    if (mode === 'vlsm') setDemands([{ id: 1, name: '', hosts: null }])
  }

  const updateDemand = (id, patch) => {
    setDemands((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const exportPdf = () => {
    if (!result.ok) return
    const sections = []
    if (result.kind === 'ipv4') {
      sections.push({ type: 'pairs', heading: 'Thông tin mạng IPv4', rows: ipv4FactRows(result.facts) })
      if (result.siblings) {
        sections.push({
          type: 'table',
          heading: siblingTitle(result.siblings),
          columns: [
            { key: 'network', label: 'Địa chỉ mạng' },
            { key: 'hosts', label: 'Dải host dùng được' },
            { key: 'broadcast', label: 'Broadcast' },
          ],
          rows: result.siblings.rows.map((row) => ({
            network: row.networkIp,
            hosts: row.hostRange,
            broadcast: row.broadcastIp,
          })),
        })
      }
    } else if (result.kind === 'ipv6') {
      sections.push({ type: 'pairs', heading: 'Thông tin mạng IPv6', rows: ipv6FactRows(result) })
    } else {
      const parentPairs = [
        { label: 'Mạng gốc', value: result.parent.cidr },
        { label: 'Subnet mask', value: result.parent.maskIp },
        { label: 'Dải gốc', value: `${result.parent.firstIp} – ${result.parent.lastIp}` },
        ...(result.kind === 'split'
          ? [{ label: 'Prefix mỗi subnet', value: `/${result.childPrefix}` }]
          : []),
        ...(result.kind === 'vlsm' && result.remaining
          ? [{
            label: 'Địa chỉ còn lại',
            value: `${result.remaining.startIp} – ${result.remaining.endIp} (${formatCount(result.remaining.count)})`,
          }]
          : []),
      ]
      const showRequested = result.rows.some((row) => row.requestedHosts != null)
      sections.push({ type: 'pairs', heading: 'Mạng gốc', rows: parentPairs })
      if (result.note) sections.push({ type: 'note', text: result.note })
      sections.push({
        type: 'table',
        heading: 'Các subnet',
        columns: [
          { key: 'stt', label: 'STT' },
          { key: 'name', label: 'Tên' },
          { key: 'cidr', label: 'Mạng' },
          { key: 'mask', label: 'Mask' },
          { key: 'hosts', label: 'Dải host' },
          { key: 'broadcast', label: 'Broadcast' },
          { key: 'usable', label: 'Host dùng được' },
          ...(showRequested ? [{ key: 'requested', label: 'Host yêu cầu' }] : []),
        ],
        rows: result.rows.map((row, index) => ({
          stt: String(index + 1),
          name: row.name,
          cidr: row.cidr,
          mask: row.maskIp,
          hosts: row.hostRange,
          broadcast: row.broadcastIp,
          usable: formatCount(row.usable),
          requested: row.requestedHosts != null ? formatCount(row.requestedHosts) : '—',
        })),
      })
    }

    const printed = openToolReport({
      title: 'Báo cáo chia subnet IP',
      preparedBy,
      sections,
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const showRequested = result.ok && result.kind !== 'ipv4' && result.kind !== 'ipv6'
    && result.rows?.some((row) => row.requestedHosts != null)
  const columns = [
    { title: 'Tên', dataIndex: 'name', width: 130 },
    { title: 'Mạng', dataIndex: 'cidr', width: 150 },
    { title: 'Mask', dataIndex: 'maskIp', width: 130 },
    { title: 'Dải host', dataIndex: 'hostRange' },
    { title: 'Broadcast', dataIndex: 'broadcastIp', width: 130 },
    {
      title: 'Host',
      dataIndex: 'usable',
      width: 90,
      align: 'right',
      render: (value) => formatCount(value),
    },
    ...(showRequested
      ? [{
        title: 'Yêu cầu',
        dataIndex: 'requestedHosts',
        width: 90,
        align: 'right',
        render: (value) => formatCount(value),
      }]
      : []),
  ]

  const ipv4Blank = !String(ip).trim() && prefix == null
  const ipv6Blank = !String(v6ip).trim() && v6prefix == null
  const splitBlank = !String(ip).trim() && prefix == null && !String(maskText).trim()
  const blank = mode === 'ipv6' ? ipv6Blank : mode === 'ipv4' ? ipv4Blank : splitBlank

  let hero = 'Chưa có kết quả'
  if (result.ok && result.kind === 'ipv4') hero = result.info.cidr
  else if (result.ok && result.kind === 'ipv6') hero = result.network
  else if (result.ok) hero = `${formatCount(result.rows.length)} subnet`

  const siblingColumns = [
    { title: 'Địa chỉ mạng', dataIndex: 'networkIp', width: 150 },
    { title: 'Dải host dùng được', dataIndex: 'hostRange' },
    { title: 'Broadcast', dataIndex: 'broadcastIp', width: 150 },
  ]

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <Segmented
          block
          value={mode}
          onChange={setMode}
          options={[
            { label: 'IPv4', value: 'ipv4' },
            { label: 'IPv6', value: 'ipv6' },
            { label: 'Chia đều', value: 'equal' },
            { label: 'VLSM', value: 'vlsm' },
          ]}
        />
        <p className="tool-hint">{MODE_HINT[mode]}</p>

        {mode === 'ipv6' ? (
          <>
            <label className="tool-field">
              <span>Prefix</span>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="Chọn prefix"
                value={v6prefix}
                options={V6_PREFIXES}
                onChange={setV6prefix}
              />
            </label>
            <label className="tool-field">
              <span>Địa chỉ IPv6</span>
              <Input
                value={v6ip}
                spellCheck={false}
                placeholder="2001:db8::1"
                onChange={(event) => setV6ip(event.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            {mode === 'ipv4' && (
              <label className="tool-field">
                <span>Lọc danh sách subnet theo lớp</span>
                <Segmented
                  block
                  value={netClass}
                  onChange={onClass}
                  options={[
                    { label: 'Bất kỳ', value: 'any' },
                    { label: 'A', value: 'a' },
                    { label: 'B', value: 'b' },
                    { label: 'C', value: 'c' },
                  ]}
                />
              </label>
            )}
            {mode === 'ipv4' ? (
              <>
                <label className="tool-field">
                  <span>Subnet</span>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    placeholder="255.255.255.0 /24"
                    value={prefix}
                    options={choices.map((item) => ({ value: item.prefix, label: item.label }))}
                    onChange={onPrefix}
                  />
                </label>
                <label className="tool-field">
                  <span>Địa chỉ IP</span>
                  <Input
                    value={ip}
                    spellCheck={false}
                    placeholder="192.168.10.0"
                    status={ip && ipToInt(ip) == null ? 'error' : undefined}
                    onChange={(event) => setIp(event.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <div className="tool-form-grid">
                  <label className="tool-field">
                    <span>Địa chỉ IP</span>
                    <Input
                      value={ip}
                      spellCheck={false}
                      placeholder="192.168.10.0"
                      status={ip && ipToInt(ip) == null ? 'error' : undefined}
                      onChange={(event) => setIp(event.target.value)}
                    />
                  </label>
                  <label className="tool-field">
                    <span>Prefix</span>
                    <InputNumber
                      min={0}
                      max={32}
                      precision={0}
                      value={prefix}
                      onChange={onPrefix}
                      addonBefore="/"
                    />
                  </label>
                </div>
                <label className="tool-field">
                  <span>Subnet mask</span>
                  <Input
                    value={maskText}
                    spellCheck={false}
                    placeholder="255.255.255.0"
                    status={maskInvalid ? 'error' : undefined}
                    onChange={(event) => onMask(event.target.value)}
                  />
                </label>
              </>
            )}
          </>
        )}

        {mode === 'equal' && (
          <Space direction="vertical" size={10} style={{ width: '100%' }}>
            <Segmented
              block
              value={equalBy}
              onChange={setEqualBy}
              options={[
                { label: 'Theo số subnet', value: 'subnets' },
                { label: 'Theo số host', value: 'hosts' },
              ]}
            />
            <label className="tool-field">
              <span>{equalBy === 'subnets' ? 'Số subnet cần chia' : 'Số host mỗi subnet (gồm gateway)'}</span>
              <InputNumber
                min={equalBy === 'subnets' ? 2 : 1}
                max={equalBy === 'subnets' ? 256 : 16777214}
                precision={0}
                value={equalCount}
                onChange={(value) => setEqualCount(value == null ? null : Number(value))}
                style={{ width: '100%' }}
              />
            </label>
          </Space>
        )}

        {mode === 'vlsm' && (
          <div className="demand-list">
            <p className="tool-help">Số host mỗi vùng = số thiết bị cần IP, tính cả gateway.</p>
            {demands.map((row) => (
              <div className="demand-row" key={row.id}>
                <Input
                  value={row.name}
                  placeholder="Tên vùng"
                  onChange={(event) => updateDemand(row.id, { name: event.target.value })}
                />
                <InputNumber
                  min={1}
                  precision={0}
                  value={row.hosts}
                  placeholder="Số host"
                  onChange={(value) => updateDemand(row.id, { hosts: value })}
                  style={{ width: '100%' }}
                />
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={demands.length === 1}
                  onClick={() => setDemands((rows) => rows.filter((item) => item.id !== row.id))}
                  aria-label="Xóa vùng"
                />
              </div>
            ))}
            <Button
              className="tool-add"
              type="link"
              icon={<PlusOutlined />}
              onClick={() => {
                setDemands((rows) => [...rows, { id: nextRowId(rows), name: '', hosts: null }])
              }}
            >
              Thêm vùng
            </Button>
          </div>
        )}

        <Button className="tool-clear" onClick={clearForm}>Xóa dữ liệu nhập</Button>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Kết quả</div>
            <div className="tool-hero-value">{hero}</div>
            {result.ok && result.kind === 'ipv4' && (
              <div className="tool-sub">{result.facts.short} · {result.facts.ipType}</div>
            )}
            {result.ok && result.kind === 'ipv6' && (
              <div className="tool-sub">{formatBig(result.total)} địa chỉ</div>
            )}
            {result.ok && result.kind !== 'ipv4' && result.kind !== 'ipv6' && (
              <div className="tool-sub">Mạng gốc {result.parent.cidr}</div>
            )}
          </div>
          <Button
            type="primary"
            icon={<FilePdfOutlined />}
            disabled={!result.ok}
            onClick={exportPdf}
          >
            Xuất PDF
          </Button>
        </div>

        {blank && (
          <Alert
            type="info"
            showIcon
            message={mode === 'ipv6'
              ? 'Chọn prefix và nhập địa chỉ IPv6 để xem kết quả.'
              : 'Nhập địa chỉ IP và chọn subnet để xem kết quả.'}
          />
        )}
        {!blank && !result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && result.kind === 'ipv4' && (
          <>
            <FactList rows={ipv4FactRows(result.facts)} />
            {result.siblings && (
              <>
                <div className="tool-section-title">{siblingTitle(result.siblings)}</div>
                <Table
                  size="small"
                  rowKey="cidr"
                  columns={siblingColumns}
                  dataSource={result.siblings.rows}
                  rowClassName={(row) => (row.current ? 'subnet-current' : '')}
                  pagination={result.siblings.rows.length > 8 ? {
                    current: siblingPage,
                    pageSize: 8,
                    showSizeChanger: false,
                    onChange: setSiblingPage,
                  } : false}
                  scroll={{ x: 640 }}
                />
              </>
            )}
          </>
        )}

        {result.ok && result.kind === 'ipv6' && <FactList rows={ipv6FactRows(result)} />}

        {result.ok && result.note && result.kind !== 'ipv4' && result.kind !== 'ipv6' && (
          <Alert type="info" showIcon message={result.note} />
        )}

        {result.ok && result.kind === 'vlsm' && (
          <div className="tool-sub">
            Đã cấp {formatCount(result.allocated)} / {formatCount(result.parent.size)} địa chỉ
            ({formatCount(Math.round(result.usedPercent))}%).{' '}
            {result.remaining
              ? `Còn trống ${formatCount(result.remaining.count)} địa chỉ: ${result.remaining.startIp} – ${result.remaining.endIp}.`
              : 'Đã dùng hết dải địa chỉ của mạng gốc.'}
          </div>
        )}

        {result.ok && result.kind !== 'ipv4' && result.kind !== 'ipv6' && (
          <Table
            size="small"
            rowKey={(row) => row.cidr}
            columns={columns}
            dataSource={result.rows}
            pagination={result.rows.length > 8 ? { pageSize: 8, showSizeChanger: false } : false}
            scroll={{ x: 760 }}
          />
        )}
      </div>
    </div>
  )
}
