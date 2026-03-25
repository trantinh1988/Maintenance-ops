import axios from 'axios'

/**
 * API Task microservice — qua Nginx prefix /task-api/ (hoặc Vite proxy khi dev).
 */
export const getTaskApiBaseURL = () => {
  if (import.meta.env.VITE_TASK_API_URL) {
    return import.meta.env.VITE_TASK_API_URL.replace(/\/$/, '')
  }
  const hostname = window.location.hostname
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    // Local dev: frontend chạy ở :3000 (static SPA), còn microservice proxy nằm ở nginx :3001.
    // Gọi relative '/task-api' sẽ đi nhầm sang nginx của frontend -> 405.
    return 'http://localhost:3001/task-api'
  }
  if (hostname === 'maintenance-ops.local' || hostname.includes('.')) {
    return '/task-api'
  }
  return '/task-api'
}

const taskApi = axios.create({
  baseURL: getTaskApiBaseURL(),
})

taskApi.interceptors.request.use(
  (config) => {
    if (config.data instanceof FormData) {
      if (config.headers) {
        delete config.headers['Content-Type']
        delete config.headers['content-type']
      }
    } else if (config.data && typeof config.data === 'object' && !(config.data instanceof FormData)) {
      if (!config.headers['Content-Type'] && !config.headers['content-type']) {
        config.headers['Content-Type'] = 'application/json'
      }
    }
    if (!config.headers.Authorization) {
      const token = localStorage.getItem('auth-storage')
      if (token) {
        try {
          const parsed = JSON.parse(token)
          if (parsed.state?.token) {
            config.headers.Authorization = `Bearer ${parsed.state.token}`
          }
        } catch {
          // ignore
        }
      }
    }
    return config
  },
  (error) => Promise.reject(error)
)

taskApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const isLoginPage = window.location.pathname === '/login'
      if (!isLoginPage) {
        localStorage.removeItem('auth-storage')
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

export default taskApi
