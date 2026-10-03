/**
 * Tính subnet IPv4 thuần (không phụ thuộc React).
 * Phép bitwise của JS ép về int32 có dấu — luôn >>> 0 trước khi đổi lại địa chỉ.
 */

const MAX_BLOCKS = 256

export function formatCount(value) {
  return new Intl.NumberFormat('vi-VN').format(value)
}

export function ipToInt(value) {
  const text = String(value || '').trim()
  const parts = text.split('.')
  if (parts.length !== 4) return null
  let n = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (octet > 255) return null
    n = n * 256 + octet
  }
  return n
}

export function intToIp(value) {
  const n = value >>> 0
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}

export function prefixToMask(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null
  if (prefix === 0) return 0
  return (0xffffffff << (32 - prefix)) >>> 0
}

/** null nếu mask không phải dải bit 1 liên tục. */
export function maskToPrefix(mask) {
  if (typeof mask !== 'number' || !Number.isFinite(mask)) return null
  const m = mask >>> 0
  if (m !== mask) return null
  let prefix = 0
  let seenZero = false
  for (let bit = 31; bit >= 0; bit -= 1) {
    if ((m >>> bit) & 1) {
      if (seenZero) return null
      prefix += 1
    } else {
      seenZero = true
    }
  }
  return prefix
}

export function classifyIp(octet) {
  if (octet === 0) return 'Đặc biệt'
  if (octet === 127) return 'Loopback'
  if (octet >= 1 && octet <= 126) return 'A'
  if (octet >= 128 && octet <= 191) return 'B'
  if (octet >= 192 && octet <= 223) return 'C'
  if (octet >= 224 && octet <= 239) return 'D'
  if (octet >= 240 && octet <= 255) return 'E'
  return '—'
}

export function classLabel(ipClass) {
  return ipClass && ipClass.length === 1 ? `Lớp ${ipClass}` : (ipClass || '—')
}

/** Prefix nhỏ nhất còn đủ số host ( /32 = 1, /31 = 2, còn lại trừ network và broadcast). */
export function prefixForHosts(hosts) {
  const need = Number(hosts)
  if (!Number.isInteger(need) || need < 1) return null
  if (need === 1) return 32
  if (need === 2) return 31
  for (let prefix = 30; prefix >= 0; prefix -= 1) {
    if (2 ** (32 - prefix) - 2 >= need) return prefix
  }
  return null
}

export function describeNetwork(ipInt, prefix) {
  const mask = prefixToMask(prefix)
  if (mask == null || ipInt == null) return null
  const network = (ipInt & mask) >>> 0
  const wildcard = (~mask) >>> 0
  const broadcast = (network | wildcard) >>> 0
  const size = 2 ** (32 - prefix)
  let usable
  let first
  let last
  const notes = []
  if (prefix === 32) {
    usable = 1
    first = network
    last = network
    notes.push('Địa chỉ đơn (/32).')
  } else if (prefix === 31) {
    usable = 2
    first = network
    last = broadcast
    notes.push('Liên kết điểm-điểm (/31): cả hai địa chỉ đều dùng được.')
  } else {
    usable = size - 2
    first = (network + 1) >>> 0
    last = (broadcast - 1) >>> 0
  }
  const ipClass = classifyIp(Number(intToIp(network).split('.')[0]))
  if (ipClass === 'D') notes.push('Dải multicast, không dùng để gán host thông thường.')
  if (ipClass === 'E') notes.push('Dải dự trữ lớp E.')
  return {
    network,
    networkIp: intToIp(network),
    mask,
    maskIp: intToIp(mask),
    wildcard,
    wildcardIp: intToIp(wildcard),
    broadcast,
    broadcastIp: intToIp(broadcast),
    prefix,
    cidr: `${intToIp(network)}/${prefix}`,
    size,
    usable,
    first,
    firstIp: intToIp(first),
    last,
    lastIp: intToIp(last),
    hostRange: first === last ? intToIp(first) : `${intToIp(first)} – ${intToIp(last)}`,
    ipClass,
    note: notes.join(' '),
  }
}

function invalidIp() {
  return { ok: false, error: 'Địa chỉ IP không hợp lệ. Ví dụ: 192.168.10.0' }
}

function invalidPrefix() {
  return { ok: false, error: 'Prefix phải là số nguyên từ 0 đến 32.' }
}

export function calcSingle(ipText, prefix) {
  const ipInt = ipToInt(ipText)
  if (ipInt == null) return invalidIp()
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return invalidPrefix()
  const info = describeNetwork(ipInt, prefix)
  const entered = intToIp(ipInt)
  return {
    ok: true,
    kind: 'single',
    entered,
    info,
    aligned: entered === info.networkIp,
  }
}

function blockRows(network, childPrefix, count, requestedHosts) {
  const blockSize = 2 ** (32 - childPrefix)
  const rows = []
  for (let i = 0; i < count; i += 1) {
    const info = describeNetwork(network + i * blockSize, childPrefix)
    rows.push({
      name: `Subnet ${i + 1}`,
      requestedHosts,
      ...info,
    })
  }
  return rows
}

export function splitEqual(ipText, prefix, { by, count }) {
  const ipInt = ipToInt(ipText)
  if (ipInt == null) return invalidIp()
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return invalidPrefix()
  const parent = describeNetwork(ipInt, prefix)
  const n = Number(count)
  if (!Number.isInteger(n) || n < 1) {
    return { ok: false, error: 'Nhập số nguyên lớn hơn 0.' }
  }

  let childPrefix
  let blocks
  let note = ''
  let requestedHosts = null

  if (by === 'subnets') {
    if (n < 2) return { ok: false, error: 'Cần ít nhất 2 subnet để chia đều.' }
    const bits = Math.ceil(Math.log2(n))
    childPrefix = prefix + bits
    if (childPrefix > 32) {
      return { ok: false, error: 'Mạng gốc không đủ chỗ để chia số subnet này.' }
    }
    blocks = 2 ** bits
    if (blocks !== n) {
      note = `Số subnet được làm tròn từ ${formatCount(n)} lên ${formatCount(blocks)} vì số subnet phải là bội của 2.`
    }
  } else {
    childPrefix = prefixForHosts(n)
    if (childPrefix == null) return { ok: false, error: 'Số host vượt quá khả năng của IPv4.' }
    if (childPrefix < prefix) {
      return {
        ok: false,
        error: `Mỗi subnet cần /${childPrefix} cho ${formatCount(n)} host, nhưng mạng gốc chỉ là /${prefix}.`,
      }
    }
    blocks = 2 ** (childPrefix - prefix)
    requestedHosts = n
  }

  if (blocks > MAX_BLOCKS) {
    return {
      ok: false,
      error: `Kết quả có ${formatCount(blocks)} subnet, vượt giới hạn ${formatCount(MAX_BLOCKS)}. Hãy thu hẹp yêu cầu.`,
    }
  }

  return {
    ok: true,
    kind: 'split',
    parent,
    rows: blockRows(parent.network, childPrefix, blocks, requestedHosts),
    note,
    childPrefix,
  }
}

export function splitVlsm(ipText, prefix, requests) {
  const ipInt = ipToInt(ipText)
  if (ipInt == null) return invalidIp()
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return invalidPrefix()
  const parent = describeNetwork(ipInt, prefix)
  const cleaned = (requests || [])
    .map((row, index) => ({
      name: String(row.name || '').trim() || `Vùng ${index + 1}`,
      hosts: Number(row.hosts),
      index,
    }))
    .filter((row) => Number.isInteger(row.hosts) && row.hosts > 0)

  if (!cleaned.length) {
    return { ok: false, error: 'Thêm ít nhất một vùng với số host lớn hơn 0.' }
  }
  if (cleaned.length > 30) {
    return { ok: false, error: 'Tối đa 30 vùng trong một lần chia.' }
  }

  const sorted = [...cleaned].sort((a, b) => b.hosts - a.hosts || a.index - b.index)
  let cursor = parent.network
  const end = parent.broadcast
  const rows = []

  for (const req of sorted) {
    const childPrefix = prefixForHosts(req.hosts)
    if (childPrefix == null || childPrefix < prefix) {
      return {
        ok: false,
        error: `«${req.name}» cần ${formatCount(req.hosts)} host, lớn hơn mạng gốc /${prefix}.`,
      }
    }
    const blockSize = 2 ** (32 - childPrefix)
    const rem = cursor % blockSize
    const start = rem === 0 ? cursor : cursor + (blockSize - rem)
    const last = start + blockSize - 1
    if (last > end) {
      return {
        ok: false,
        error: `Không đủ địa chỉ cho «${req.name}» (${formatCount(req.hosts)} host, cần /${childPrefix}).`,
      }
    }
    rows.push({
      name: req.name,
      requestedHosts: req.hosts,
      ...describeNetwork(start, childPrefix),
    })
    cursor = last + 1
  }

  const remaining = cursor <= end
    ? {
      startIp: intToIp(cursor),
      endIp: intToIp(end),
      count: end - cursor + 1,
    }
    : null

  return {
    ok: true,
    kind: 'vlsm',
    parent,
    rows,
    remaining,
    note: 'Vùng cần nhiều host hơn được cấp trước. Mỗi vùng nhận block nhỏ nhất vừa đủ.',
  }
}
