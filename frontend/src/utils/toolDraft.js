/** Bản nháp công cụ, gắn với phiên đăng nhập (sessionStorage), không sống qua lần đăng xuất. */

const PREFIX = 'mo:tool-draft:'

function keyFor(userId, slice) {
  return `${PREFIX}${userId}:${slice}`
}

export function readToolDraft(userId, slice) {
  if (userId == null || userId === '') return null
  try {
    const raw = sessionStorage.getItem(keyFor(userId, slice))
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function writeToolDraft(userId, slice, value) {
  if (userId == null || userId === '') return
  try {
    sessionStorage.setItem(keyFor(userId, slice), JSON.stringify(value))
  } catch {
    // Phiên riêng tư hoặc hết chỗ lưu — form vẫn dùng được trong lần mở này.
  }
}

export function clearToolDrafts() {
  try {
    const keys = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i)
      if (key && key.startsWith(PREFIX)) keys.push(key)
    }
    keys.forEach((key) => sessionStorage.removeItem(key))
  } catch {
    // sessionStorage không dùng được.
  }
}

function nullableNumber(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function sanitizeSubnetDraft(value) {
  if (!value || typeof value !== 'object') return null
  const demands = Array.isArray(value.demands) && value.demands.length
    ? value.demands.map((row, index) => ({
      id: Number(row?.id) > 0 ? Number(row.id) : index + 1,
      name: String(row?.name || ''),
      hosts: nullableNumber(row?.hosts),
    }))
    : [{ id: 1, name: '', hosts: null }]
  const mode = value.mode === 'single' ? 'ipv4' : value.mode
  const prefix = nullableNumber(value.prefix)
  return {
    mode: ['ipv4', 'ipv6', 'equal', 'vlsm'].includes(mode) ? mode : 'ipv4',
    ip: String(value.ip || ''),
    prefix: prefix != null && prefix >= 0 && prefix <= 32 ? prefix : null,
    maskText: String(value.maskText || ''),
    maskInvalid: Boolean(value.maskInvalid),
    netClass: ['any', 'a', 'b', 'c'].includes(value.netClass) ? value.netClass : 'any',
    v6ip: String(value.v6ip || ''),
    v6prefix: (() => {
      const next = nullableNumber(value.v6prefix)
      return next != null && next >= 1 && next <= 128 ? next : null
    })(),
    equalBy: value.equalBy === 'hosts' ? 'hosts' : 'subnets',
    equalCount: nullableNumber(value.equalCount),
    demands,
  }
}

const BANDWIDTH_MODES = ['camera', 'convert', 'download', 'website', 'hosting']
const DATA_CODES = ['b', 'kb', 'mb', 'gb', 'tb', 'B', 'KB', 'MB', 'GB', 'TB', 'KiB', 'MiB', 'GiB', 'TiB']
const BYTE_CODES = ['B', 'KB', 'MB', 'GB', 'TB', 'KiB', 'MiB', 'GiB', 'TiB']
const RATE_CODES = ['b', 'kb', 'mb', 'gb', 'tb']
const PERIOD_CODES = ['second', 'minute', 'hour', 'day', 'week', 'month', 'year']

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback
}

function sanitizeCameraDraft(value) {
  if (!value || typeof value !== 'object') return null
  const groups = Array.isArray(value.groups) && value.groups.length
    ? value.groups.map((row, index) => ({
      id: Number(row?.id) > 0 ? Number(row.id) : index + 1,
      name: String(row?.name || ''),
      count: nullableNumber(row?.count),
      resolution: String(row?.resolution || '2mp'),
      codec: ['h264', 'h265', 'h265plus'].includes(row?.codec) ? row.codec : 'h265',
      bitrate: nullableNumber(row?.bitrate),
    }))
    : null
  return {
    groups,
    days: nullableNumber(value.days),
    hoursPerDay: nullableNumber(value.hoursPerDay),
    motionPercent: nullableNumber(value.motionPercent),
    diskTb: nullableNumber(value.diskTb),
  }
}

export function sanitizeBandwidthDraft(value) {
  if (!value || typeof value !== 'object') return null
  return {
    mode: oneOf(value.mode, BANDWIDTH_MODES, 'camera'),
    amount: nullableNumber(value.amount),
    amountUnit: oneOf(value.amountUnit, DATA_CODES, 'MB'),
    fileSize: nullableNumber(value.fileSize),
    fileUnit: oneOf(value.fileUnit, BYTE_CODES, 'MB'),
    rate: nullableNumber(value.rate),
    rateUnit: oneOf(value.rateUnit, RATE_CODES, 'mb'),
    views: nullableNumber(value.views),
    viewPeriod: oneOf(value.viewPeriod, PERIOD_CODES, 'day'),
    pageSize: nullableNumber(value.pageSize),
    pageUnit: oneOf(value.pageUnit, BYTE_CODES, 'KB'),
    factor: nullableNumber(value.factor),
    usage: nullableNumber(value.usage),
    usageUnit: oneOf(value.usageUnit, BYTE_CODES, 'GB'),
    hostRate: nullableNumber(value.hostRate),
    hostRateUnit: oneOf(value.hostRateUnit, RATE_CODES, 'mb'),
    hostingSource: value.hostingSource === 'rate' ? 'rate' : 'usage',
    camera: sanitizeCameraDraft(value.camera),
  }
}

export function sanitizeUpsDraft(value) {
  if (!value || typeof value !== 'object') return null
  const loads = Array.isArray(value.loads) && value.loads.length
    ? value.loads.map((row, index) => ({
      id: Number(row?.id) > 0 ? Number(row.id) : index + 1,
      name: String(row?.name || ''),
      qty: nullableNumber(row?.qty),
      watts: nullableNumber(row?.watts),
      pf: nullableNumber(row?.pf),
      kind: String(row?.kind || ''),
    }))
    : [{ id: 1, name: '', qty: null, watts: null, pf: null, kind: '' }]
  return {
    loads,
    marginPercent: nullableNumber(value.marginPercent),
    upsKva: nullableNumber(value.upsKva),
    upsPowerFactor: nullableNumber(value.upsPowerFactor),
    runtimeMinutes: nullableNumber(value.runtimeMinutes),
    cellVoltage: nullableNumber(value.cellVoltage),
    cellAmpHours: nullableNumber(value.cellAmpHours),
    seriesCount: nullableNumber(value.seriesCount),
    parallelCount: nullableNumber(value.parallelCount),
    efficiencyPercent: nullableNumber(value.efficiencyPercent),
    batteryType: oneOf(value.batteryType, ['vrla', 'gel', 'lithium'], 'vrla'),
    healthPercent: (() => {
      const next = nullableNumber(value.healthPercent)
      return next != null && next >= 10 && next <= 100 ? next : 100
    })(),
  }
}
