import { getAllPaginatedData } from '../../utils/api'
import {
  buildIncidentCodePrefix,
  generateProjectCode,
  getNextSequenceFromCodes,
} from './utils'

/**
 * Lấy STT tiếp theo cho prefix mã sự cố (theo năm + viết tắt công trình).
 */
export async function fetchNextIncidentSequence(prefix, year) {
  try {
    const list = await getAllPaginatedData(
      '/incidents/',
      {
        search: prefix,
        operating_year: year,
        cache_ttl: 0,
      },
      { pageSize: 100, maxPages: 20 },
    )
    const titles = (list || []).map((item) => item.title).filter(Boolean)
    return getNextSequenceFromCodes(titles, prefix)
  } catch (err) {
    console.warn('[fetchNextIncidentSequence]', err)
    return 1
  }
}

/**
 * Sinh mã sự cố từ tên công trình + năm (STT tự tăng).
 */
export async function generateIncidentCode(buildingName, year = new Date().getFullYear()) {
  const prefix = buildIncidentCodePrefix(buildingName, year)
  const sequence = await fetchNextIncidentSequence(prefix, year)
  return generateProjectCode(buildingName, year, sequence)
}
