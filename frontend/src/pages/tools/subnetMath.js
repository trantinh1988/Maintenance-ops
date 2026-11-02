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

/**
 * Prefix nhỏ nhất của một mạng LAN đủ số host (đã gồm gateway).
 * Mạng LAN luôn trừ địa chỉ mạng và broadcast, nên nhỏ nhất là /30 (2 host);
 * /31, /32 chỉ dùng cho liên kết điểm-điểm / địa chỉ đơn, không cấp khi chia mạng.
 */
export function prefixForHosts(hosts) {
  const need = Number(hosts)
  if (!Number.isInteger(need) || need < 1) return null
  for (let prefix = 30; prefix >= 0; prefix -= 1) {
    if (2 ** (32 - prefix) - 2 >= need) return prefix
  }
  return null
}

/** /32 = 1 host (địa chỉ đơn), /31 = 2 host (điểm-điểm, RFC 3021), còn lại trừ địa chỉ mạng và broadcast. */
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
  const hostRange = first === last ? intToIp(first) : `${intToIp(first)} – ${intToIp(last)}`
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
    // /31, /32 không có broadcast: mọi địa chỉ đều là host.
    broadcastIp: prefix >= 31 ? 'Không có' : intToIp(broadcast),
    prefix,
    cidr: `${intToIp(network)}/${prefix}`,
    size,
    usable,
    first,
    firstIp: intToIp(first),
    last,
    lastIp: intToIp(last),
    hostRange,
    ipClass,
    note: notes.join(' '),
  }
}

function bits32(value) {
  return (value >>> 0).toString(2).padStart(32, '0')
}

export function dottedBinary(value) {
  const bits = bits32(value)
  return [0, 8, 16, 24].map((index) => bits.slice(index, index + 8)).join('.')
}

export function isPrivateIp(ipInt) {
  const first = (ipInt >>> 24) & 255
  const second = (ipInt >>> 16) & 255
  if (first === 10) return true
  if (first === 172 && second >= 16 && second <= 31) return true
  if (first === 192 && second === 168) return true
  return false
}

// Dải dùng riêng theo IANA (RFC 6890). Thứ tự: dải hẹp trước.
const SPECIAL_RANGES = [
  ['255.255.255.255', 32, 'Broadcast giới hạn'],
  ['0.0.0.0', 8, 'Đặc biệt (mạng hiện tại)'],
  ['127.0.0.0', 8, 'Loopback'],
  ['169.254.0.0', 16, 'Link-local (APIPA — máy không nhận được DHCP)'],
  ['100.64.0.0', 10, 'CGNAT của nhà mạng (RFC 6598)'],
  ['192.0.2.0', 24, 'Dải tài liệu (TEST-NET-1)'],
  ['198.51.100.0', 24, 'Dải tài liệu (TEST-NET-2)'],
  ['203.0.113.0', 24, 'Dải tài liệu (TEST-NET-3)'],
  ['198.18.0.0', 15, 'Dải đo kiểm (RFC 2544)'],
  ['224.0.0.0', 4, 'Multicast'],
  ['240.0.0.0', 4, 'Dự trữ (lớp E)'],
]

function inRange(ipInt, base, prefix) {
  const mask = prefixToMask(prefix)
  return ((ipInt & mask) >>> 0) === ipToInt(base)
}

/** Loại địa chỉ: riêng tư / công cộng / các dải đặc biệt. */
export function ipCategory(ipInt) {
  const special = SPECIAL_RANGES.find(([base, prefix]) => inRange(ipInt, base, prefix))
  if (special) return special[2]
  return isPrivateIp(ipInt) ? 'Riêng tư (RFC 1918)' : 'Công cộng'
}

/** Hai nhóm 16 bit dạng hex rút gọn, dùng cho địa chỉ IPv6 nhúng IPv4. */
function ipv4AsHexGroups(ipInt) {
  const n = ipInt >>> 0
  return [((n >>> 16) & 65535).toString(16), (n & 65535).toString(16)]
}

export function classMinPrefix(netClass) {
  if (netClass === 'a') return 8
  if (netClass === 'b') return 16
  if (netClass === 'c') return 24
  return 1
}

export function subnetChoices(netClass) {
  const min = classMinPrefix(netClass)
  const choices = []
  for (let prefix = 32; prefix >= min; prefix -= 1) {
    choices.push({
      prefix,
      label: `${intToIp(prefixToMask(prefix))} /${prefix}`,
    })
  }
  return choices
}

function starLabel(network, parentPrefix) {
  if (!parentPrefix) return null
  const parts = intToIp(network).split('.')
  const keep = parentPrefix / 8
  return parts.map((part, index) => (index < keep ? part : '*')).join('.')
}

/** Mọi subnet cùng prefix trong khối octet chứa địa chỉ. Tối đa 128 dòng. */
export function listSiblingNetworks(ipInt, prefix) {
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 31) return null
  const parentPrefix = Math.floor(prefix / 8) * 8
  if (parentPrefix === prefix) return null
  const parentMask = prefixToMask(parentPrefix)
  const parentNet = parentPrefix === 0 ? 0 : ((ipInt & parentMask) >>> 0)
  const count = 2 ** (prefix - parentPrefix)
  const block = 2 ** (32 - prefix)
  const rows = []
  for (let index = 0; index < count; index += 1) {
    const start = (parentNet + index * block) >>> 0
    const info = describeNetwork(start, prefix)
    rows.push({
      ...info,
      current: ipInt >= info.network && ipInt <= info.broadcast,
    })
  }
  return {
    count,
    prefix,
    label: starLabel(parentNet, parentPrefix),
    rows,
  }
}

export function ipv4Facts(ipInt, prefix, info) {
  const entered = intToIp(ipInt)
  const octets = entered.split('.')
  // Lớp theo octet đầu của địa chỉ (không theo prefix: 10.0.0.1/24 vẫn là lớp A).
  const ipClass = classifyIp(Number(octets[0]))
  const [high, low] = ipv4AsHexGroups(ipInt)
  return {
    ip: entered,
    network: info.networkIp,
    hostRange: info.hostRange,
    broadcast: info.broadcastIp,
    totalHosts: info.size,
    usableHosts: info.usable,
    mask: info.maskIp,
    wildcard: info.wildcardIp,
    binaryMask: dottedBinary(info.mask),
    ipClass,
    cidr: `/${prefix}`,
    ipType: ipCategory(ipInt),
    short: `${entered} /${prefix}`,
    binaryId: bits32(ipInt),
    integerId: String(ipInt >>> 0),
    hexId: `0x${(ipInt >>> 0).toString(16)}`,
    arpa: `${octets.slice().reverse().join('.')}.in-addr.arpa`,
    mapped: `::ffff:${high}:${low}`,
    sixToFour: `2002:${high}:${low}::/48`,
  }
}

function invalidIp() {
  return { ok: false, error: 'Địa chỉ IP không hợp lệ. Ví dụ: 192.168.10.0' }
}

function invalidPrefix() {
  return { ok: false, error: 'Prefix phải là số nguyên từ 0 đến 32.' }
}

export function calcIpv4(ipText, prefix) {
  const ipInt = ipToInt(ipText)
  if (ipInt == null) return invalidIp()
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 32) {
    return { ok: false, error: 'Chọn subnet từ /1 đến /32.' }
  }
  const info = describeNetwork(ipInt, prefix)
  return {
    ok: true,
    kind: 'ipv4',
    entered: intToIp(ipInt),
    info,
    facts: ipv4Facts(ipInt, prefix, info),
    siblings: listSiblingNetworks(ipInt, prefix),
    aligned: intToIp(ipInt) === info.networkIp,
  }
}

function alignNote(ipInt, parent) {
  if (ipInt === parent.network) return ''
  return `${intToIp(ipInt)} không phải địa chỉ mạng — đã chia từ mạng ${parent.cidr}.`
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
      note = `Số subnet được làm tròn từ ${formatCount(n)} lên ${formatCount(blocks)} vì khi chia đều, số subnet luôn là lũy thừa của 2 (2, 4, 8, 16…).`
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
    note: [alignNote(ipInt, parent), note].filter(Boolean).join(' '),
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

  const allocated = rows.reduce((sum, row) => sum + row.size, 0)
  return {
    ok: true,
    kind: 'vlsm',
    parent,
    rows,
    remaining,
    allocated,
    usedPercent: (allocated / parent.size) * 100,
    note: [
      alignNote(ipInt, parent),
      'Vùng cần nhiều host hơn được cấp trước. Mỗi vùng nhận block nhỏ nhất vừa đủ (số host đã gồm gateway).',
    ].filter(Boolean).join(' '),
  }
}

export function formatBig(value) {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function parseIpv6Side(side) {
  if (side === '') return []
  const parts = side.split(':')
  if (parts.some((part) => !/^[0-9a-fA-F]{1,4}$/.test(part))) return null
  return parts.map((part) => Number.parseInt(part, 16))
}

/** 8 nhóm 16 bit, hoặc null nếu địa chỉ không hợp lệ. */
export function parseIpv6(value) {
  let text = String(value || '').trim()
  if (!text || text.includes('%')) return null
  const dotted = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (dotted) {
    const ipv4 = ipToInt(dotted[2])
    if (ipv4 == null) return null
    const high = ((ipv4 >>> 16) & 65535).toString(16)
    const low = (ipv4 & 65535).toString(16)
    text = `${dotted[1]}${high}:${low}`
  }
  if (text.includes(':::')) return null
  const halves = text.split('::')
  if (halves.length > 2) return null
  if (halves.length === 1) {
    const groups = parseIpv6Side(halves[0])
    if (!groups || groups.length !== 8) return null
    return groups
  }
  const left = parseIpv6Side(halves[0])
  const right = parseIpv6Side(halves[1])
  if (!left || !right || left.length + right.length >= 8) return null
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right]
}

function expandIpv6(groups) {
  return groups.map((group) => group.toString(16).padStart(4, '0')).join(':')
}

function maskIpv6(groups, prefix, fillHost) {
  return groups.map((group, index) => {
    const start = index * 16
    if (prefix <= start) return fillHost ? 65535 : 0
    if (prefix >= start + 16) return group
    const keep = prefix - start
    const mask = (65535 << (16 - keep)) & 65535
    return fillHost ? (group | (mask ^ 65535)) : (group & mask)
  })
}

/** Dạng rút gọn chuẩn RFC 5952: bỏ số 0 đầu nhóm, chuỗi số 0 dài nhất (≥ 2 nhóm) thành "::". */
export function compressIpv6(groups) {
  let bestStart = -1
  let bestLength = 0
  for (let index = 0; index < 8;) {
    if (groups[index] !== 0) {
      index += 1
      continue
    }
    let end = index
    while (end < 8 && groups[end] === 0) end += 1
    if (end - index > bestLength) {
      bestStart = index
      bestLength = end - index
    }
    index = end
  }
  const hex = groups.map((group) => group.toString(16))
  if (bestLength < 2) return hex.join(':')
  const head = hex.slice(0, bestStart).join(':')
  const tail = hex.slice(bestStart + bestLength).join(':')
  return `${head}::${tail}`
}

export function calcIpv6(ipText, prefix) {
  const groups = parseIpv6(ipText)
  if (!groups) return { ok: false, error: 'Địa chỉ IPv6 không hợp lệ. Ví dụ: 2001:db8::1' }
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > 128) {
    return { ok: false, error: 'Prefix IPv6 phải từ /1 đến /128.' }
  }
  const networkGroups = maskIpv6(groups, prefix, false)
  const endGroups = maskIpv6(groups, prefix, true)
  const total = 1n << BigInt(128 - prefix)
  return {
    ok: true,
    kind: 'ipv6',
    entered: `${compressIpv6(groups)}/${prefix}`,
    full: expandIpv6(groups),
    total,
    network: `${compressIpv6(networkGroups)}/${prefix}`,
    rangeStart: expandIpv6(networkGroups),
    rangeEnd: expandIpv6(endGroups),
    networks64: prefix < 64 ? (1n << BigInt(64 - prefix)) : null,
  }
}
