import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Segmented,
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
  calcSingle,
  classLabel,
  formatCount,
  intToIp,
  ipToInt,
  maskToPrefix,
  prefixToMask,
  splitEqual,
  splitVlsm,
} from './subnetMath'

const MODE_HINT = {
  single: 'Nhập một địa chỉ và prefix để xem mạng, dải host và broadcast.',
  equal: 'Chia mạng gốc thành các subnet cùng kích thước.',
  vlsm: 'Cấp block nhỏ nhất cho từng vùng. Vùng cần nhiều host hơn được ưu tiên.',
}

function readSubnetInitial() {
  return sanitizeSubnetDraft(readToolDraft(useAuthStore.getState().user?.id, 'subnet'))
}

function nextRowId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

function pairsFromInfo(info) {
  return [
    { label: 'Địa chỉ mạng', value: info.cidr },
    { label: 'Subnet mask', value: info.maskIp },
    { label: 'Wildcard', value: info.wildcardIp },
    { label: 'Broadcast', value: info.broadcastIp },
    { label: 'Host đầu', value: info.firstIp },
    { label: 'Host cuối', value: info.lastIp },
    { label: 'Host dùng được', value: formatCount(info.usable) },
    { label: 'Tổng địa chỉ', value: formatCount(info.size) },
    { label: 'Lớp', value: classLabel(info.ipClass) },
  ]
}

export default function SubnetTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readSubnetInitial)
  const [mode, setMode] = useState(initial?.mode ?? 'single')
  const [ip, setIp] = useState(initial?.ip ?? '')
  const [prefix, setPrefix] = useState(initial?.prefix ?? null)
  const [maskText, setMaskText] = useState(initial?.maskText ?? '')
  const [maskInvalid, setMaskInvalid] = useState(initial?.maskInvalid ?? false)
  const [equalBy, setEqualBy] = useState(initial?.equalBy ?? 'subnets')
  const [equalCount, setEqualCount] = useState(initial?.equalCount ?? null)
  const [demands, setDemands] = useState(initial?.demands ?? [{ id: 1, name: '', hosts: null }])

  useSaveToolDraft('subnet', {
    mode, ip, prefix, maskText, maskInvalid, equalBy, equalCount, demands,
  })

  const result = useMemo(() => {
    if (maskInvalid) {
      return { ok: false, error: 'Subnet mask phải là dải bit 1 liên tục. Ví dụ: 255.255.255.0.' }
    }
    if (mode === 'single') return calcSingle(ip, prefix)
    if (mode === 'equal') return splitEqual(ip, prefix, { by: equalBy, count: equalCount })
    return splitVlsm(ip, prefix, demands)
  }, [mode, ip, prefix, maskInvalid, equalBy, equalCount, demands])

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

  const updateDemand = (id, patch) => {
    setDemands((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const exportPdf = () => {
    if (!result.ok) return
    const parentPairs = result.kind === 'single'
      ? [
        { label: 'Địa chỉ nhập', value: result.entered },
        ...pairsFromInfo(result.info),
      ]
      : [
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

    const showRequested = result.kind !== 'single' && result.rows.some((row) => row.requestedHosts != null)
    const columns = [
      { key: 'stt', label: 'STT' },
      { key: 'name', label: 'Tên' },
      { key: 'cidr', label: 'Mạng' },
      { key: 'mask', label: 'Mask' },
      { key: 'hosts', label: 'Dải host' },
      { key: 'broadcast', label: 'Broadcast' },
      { key: 'usable', label: 'Host dùng được' },
      ...(showRequested ? [{ key: 'requested', label: 'Host yêu cầu' }] : []),
    ]
    const tableRows = (result.rows || []).map((row, index) => ({
      stt: String(index + 1),
      name: row.name,
      cidr: row.cidr,
      mask: row.maskIp,
      hosts: row.hostRange,
      broadcast: row.broadcastIp,
      usable: formatCount(row.usable),
      requested: row.requestedHosts != null ? formatCount(row.requestedHosts) : '—',
    }))

    const sections = [
      { type: 'pairs', heading: result.kind === 'single' ? 'Thông tin mạng' : 'Mạng gốc', rows: parentPairs },
    ]
    if (result.note) sections.push({ type: 'note', text: result.note })
    if (tableRows.length) {
      sections.push({ type: 'table', heading: 'Các subnet', columns, rows: tableRows })
    }
    if (result.kind === 'single' && result.info.note) {
      sections.push({ type: 'note', text: result.info.note })
    }

    const printed = openToolReport({
      title: 'Báo cáo chia subnet IP',
      preparedBy,
      sections,
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const showRequested = result.ok && result.kind !== 'single' && result.rows.some((row) => row.requestedHosts != null)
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

  const subnetBlank = !String(ip).trim() && prefix == null && !String(maskText).trim()

  const hero = !result.ok
    ? 'Chưa có kết quả'
    : result.kind === 'single'
      ? result.info.cidr
      : `${formatCount(result.rows.length)} subnet`

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <Segmented
          block
          value={mode}
          onChange={setMode}
          options={[
            { label: 'Một mạng', value: 'single' },
            { label: 'Chia đều', value: 'equal' },
            { label: 'VLSM', value: 'vlsm' },
          ]}
        />
        <p className="tool-hint">{MODE_HINT[mode]}</p>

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
              <span>{equalBy === 'subnets' ? 'Số subnet cần chia' : 'Số host mỗi subnet'}</span>
              <InputNumber
                min={equalBy === 'subnets' ? 2 : 1}
                max={equalBy === 'subnets' ? 256 : 1000000}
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
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Kết quả</div>
            <div className="tool-hero-value">{hero}</div>
            {result.ok && result.kind === 'single' && !result.aligned && (
              <div className="tool-sub">Địa chỉ {result.entered} thuộc mạng này.</div>
            )}
            {result.ok && result.kind !== 'single' && (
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

        {subnetBlank && (
          <Alert type="info" showIcon message="Nhập địa chỉ IP và prefix để xem kết quả." />
        )}
        {!subnetBlank && !result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && result.kind === 'single' && (
          <>
            {result.info.note && <Alert type="info" showIcon message={result.info.note} />}
            <div className="tool-stats">
              {pairsFromInfo(result.info).map((item) => (
                <div className="tool-stat" key={item.label}>
                  <em>{item.label}</em>
                  <b>{item.value}</b>
                </div>
              ))}
            </div>
          </>
        )}

        {result.ok && result.note && result.kind !== 'single' && (
          <Alert type="info" showIcon message={result.note} />
        )}

        {result.ok && result.kind === 'vlsm' && (
          <div className="tool-sub">
            {result.remaining
              ? `Còn ${formatCount(result.remaining.count)} địa chỉ: ${result.remaining.startIp} – ${result.remaining.endIp}.`
              : 'Đã dùng hết dải địa chỉ của mạng gốc.'}
          </div>
        )}

        {result.ok && result.kind !== 'single' && (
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
