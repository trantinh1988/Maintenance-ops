/** Minimal IndexedDB store for bot search index. */
import { IDB_NAME, IDB_STORE, IDB_VERSION, INDEX_SCHEMA } from '../constants'

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IDB open failed'))
  })
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('IDB aborted'))
  })
}

/**
 * @returns {Promise<{ items: object[], serverTime: string|null, schema: number|null, stale: boolean }>}
 */
export async function loadSearchCache() {
  try {
    const db = await openDb()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const store = tx.objectStore(IDB_STORE)
      const req = store.get('snapshot')
      req.onsuccess = () => {
        const val = req.result
        if (!val || !Array.isArray(val.items)) {
          resolve({ items: [], serverTime: null, schema: null, stale: true })
          return
        }
        const schema = val.schema ?? 0
        resolve({
          items: val.items,
          serverTime: val.serverTime || null,
          schema,
          stale: schema !== INDEX_SCHEMA,
        })
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return { items: [], serverTime: null, schema: null, stale: true }
  }
}

/**
 * @param {{ items: object[], serverTime: string|null }} snapshot
 */
export async function saveSearchCache(snapshot) {
  try {
    const db = await openDb()
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).put(
      {
        items: snapshot.items || [],
        serverTime: snapshot.serverTime || null,
        schema: INDEX_SCHEMA,
      },
      'snapshot',
    )
    await txDone(tx)
  } catch (err) {
    console.warn('[BotSearch] IDB save failed:', err)
  }
}

export async function clearSearchCache() {
  try {
    const db = await openDb()
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).clear()
    await txDone(tx)
  } catch (err) {
    console.warn('[BotSearch] IDB clear failed:', err)
  }
}

/** Apply delta upserts/deletes onto an items map keyed by id. */
export function mergeIndexItems(currentItems, upserts = [], deletes = []) {
  const map = new Map()
  for (const item of currentItems || []) {
    if (item?.id) map.set(item.id, item)
  }
  for (const id of deletes || []) {
    map.delete(id)
  }
  for (const item of upserts || []) {
    if (item?.id) map.set(item.id, item)
  }
  return Array.from(map.values())
}
