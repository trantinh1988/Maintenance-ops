/**
 * Cache Manager cho Reports (Lịch công tác)
 * 
 * Features:
 * - Cache API responses với TTL (30-60 seconds)
 * - Deduplication: nếu request đang pending, reuse cùng promise
 * - Auto-clear cache sau TTL
 */

class ReportsCacheManager {
  constructor() {
    this.cache = new Map() // key -> { data, timestamp, ttl }
    this.pendingRequests = new Map() // key -> Promise
  }

  /**
   * Generate cache key từ url + params
   */
  generateKey(url, params = {}) {
    const sortedParams = Object.keys(params)
      .sort()
      .map(k => `${k}=${JSON.stringify(params[k])}`)
      .join('&')
    return `${url}?${sortedParams}`
  }

  /**
   * Wrap API call với cache + dedup
   * @param {string} url - API endpoint
   * @param {object} params - Query parameters
   * @param {function} apiCall - Function trả về Promise (API call)
   * @param {number} ttl - Time to live (ms), default 60000 (60s)
   * @returns {Promise}
   */
  async withCache(url, params, apiCall, ttl = 60000) {
    // ttl <= 0: bỏ cache, vẫn dedup request đang chạy cùng key
    if (ttl <= 0) {
      const key = this.generateKey(url, params)
      if (this.pendingRequests.has(key)) {
        return this.pendingRequests.get(key)
      }
      const promise = Promise.resolve()
        .then(() => apiCall())
        .finally(() => {
          this.pendingRequests.delete(key)
        })
      this.pendingRequests.set(key, promise)
      return promise
    }

    const key = this.generateKey(url, params)

    // Check cache
    const cached = this.cache.get(key)
    if (cached && Date.now() - cached.timestamp < cached.ttl) {
      console.debug(`[Cache HIT] ${key}`)
      return Promise.resolve(cached.data)
    }

    // Check pending request (dedup)
    if (this.pendingRequests.has(key)) {
      console.debug(`[Dedup] Reusing pending request: ${key}`)
      return this.pendingRequests.get(key)
    }

    // Make new request
    console.debug(`[Cache MISS] Fetching: ${key}`)
    const promise = apiCall()
      .then((response) => {
        // Store in cache
        this.cache.set(key, {
          data: response,
          timestamp: Date.now(),
          ttl,
        })

        // Auto-clear after TTL
        setTimeout(() => {
          this.cache.delete(key)
          console.debug(`[Cache EXPIRED] ${key}`)
        }, ttl)

        return response
      })
      .finally(() => {
        // Remove pending request
        this.pendingRequests.delete(key)
      })

    // Track pending request
    this.pendingRequests.set(key, promise)
    return promise
  }

  /**
   * Manually clear cache
   */
  clear() {
    this.cache.clear()
    this.pendingRequests.clear()
    console.debug('[Cache] Cleared all')
  }

  /**
   * Clear specific key
   */
  clearKey(url, params) {
    const key = this.generateKey(url, params)
    this.cache.delete(key)
    console.debug(`[Cache] Cleared: ${key}`)
  }

  /**
   * Get cache stats
   */
  getStats() {
    return {
      cacheSize: this.cache.size,
      pendingRequests: this.pendingRequests.size,
    }
  }
}

export const reportsCacheManager = new ReportsCacheManager()
