// Utility để thêm logo vào các form report
// Sử dụng logo từ public folder để có thể truy cập được trong cửa sổ print mới

// Helper function để convert image URL sang base64
const imageToBase64 = (imageUrl) => {
  return new Promise((resolve, reject) => {
    // Tạo absolute URL nếu là relative URL
    let absoluteUrl = imageUrl
    if (imageUrl.startsWith('/')) {
      // Nếu là relative path, tạo absolute URL từ current origin
      absoluteUrl = window.location.origin + imageUrl
    } else if (!imageUrl.startsWith('http') && !imageUrl.startsWith('data:')) {
      // Nếu là relative path không có leading slash
      absoluteUrl = window.location.origin + '/' + imageUrl
    }
    
    console.log('Fetching logo from:', absoluteUrl)
    
    // Sử dụng fetch để load image và convert sang base64
    fetch(absoluteUrl)
      .then(response => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`)
        }
        return response.blob()
      })
      .then(blob => {
        const reader = new FileReader()
        reader.onloadend = () => {
          const base64 = reader.result
          console.log('Logo converted to base64, length:', base64.length)
          resolve(base64) // reader.result là base64 string
        }
        reader.onerror = (e) => {
          console.error('FileReader error:', e)
          reject(e)
        }
        reader.readAsDataURL(blob)
      })
      .catch(error => {
        console.warn('Fetch failed, trying Image fallback:', error)
        // Fallback: thử cách cũ với Image object
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas')
            const ctx = canvas.getContext('2d')
            canvas.width = img.width
            canvas.height = img.height
            ctx.drawImage(img, 0, 0)
            const base64 = canvas.toDataURL('image/png')
            console.log('Logo converted via canvas, length:', base64.length)
            resolve(base64)
          } catch (e) {
            console.error('Canvas conversion error:', e)
            reject(e)
          }
        }
        img.onerror = (e) => {
          console.error('Image load error:', e, 'URL:', absoluteUrl)
          reject(error)
        }
        img.src = absoluteUrl
      })
  })
}

// Logo configuration - sử dụng đường dẫn từ public folder
const LOGO_CONFIG = {
  path: '/img/logo.png', // Đường dẫn từ public folder — dùng chung cho report, login, favicon
  maxWidth: 75,  // 1/2 kích thước ban đầu (150/2 = 75)
  maxHeight: 40, // 1/2 kích thước ban đầu (80/2 = 40)
}

/** Gắn logo công ty làm favicon tab trình duyệt. */
export function setAppFavicon() {
  const href = LOGO_CONFIG.path
  document
    .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')
    .forEach((el) => el.remove())

  const icon = document.createElement('link')
  icon.rel = 'icon'
  icon.type = 'image/png'
  icon.href = href
  document.head.appendChild(icon)

  const apple = document.createElement('link')
  apple.rel = 'apple-touch-icon'
  apple.href = href
  document.head.appendChild(apple)
}

// Cache để lưu logo base64 đã load
let logoBase64Cache = null
let logoLoadPromise = null

/**
 * Pre-load logo và cache lại để sử dụng sau
 */
export const preloadLogo = async () => {
  if (logoBase64Cache) {
    return logoBase64Cache
  }
  
  if (logoLoadPromise) {
    return logoLoadPromise
  }
  
  logoLoadPromise = (async () => {
    try {
      if (!LOGO_CONFIG.path) {
        console.warn('Logo path không được cấu hình')
        return null
      }
      
      const imageUrl = LOGO_CONFIG.path
      console.log('Pre-loading logo from:', imageUrl)
      
      const base64 = await imageToBase64(imageUrl)
      
      if (base64) {
        logoBase64Cache = base64
        console.log('Logo pre-loaded successfully, base64 length:', base64.length)
      }
      
      return base64
    } catch (error) {
      console.error('Lỗi khi pre-load logo:', error)
      logoLoadPromise = null
      return null
    }
  })()
  
  return logoLoadPromise
}

/**
 * Load logo và trả về HTML string cho logo
 * @returns {Promise<string>} HTML string của logo hoặc empty string nếu không load được
 */
export const loadLogoHTML = async () => {
  try {
    // Sử dụng cache nếu có, nếu không thì load mới
    let base64 = logoBase64Cache
    
    if (!base64) {
      base64 = await preloadLogo()
    }
    
    if (!base64) {
      console.warn('Không thể load logo')
      return ''
    }
    
    return `<img src="${base64}" alt="Logo" class="logo" style="width: ${LOGO_CONFIG.maxWidth}px; height: ${LOGO_CONFIG.maxHeight}px; object-fit: contain; display: block;" />`
  } catch (error) {
    console.error('Lỗi khi load logo HTML:', error)
    return ''
  }
}

/**
 * Trả về CSS cho header với logo ở góc trái trên
 * @param {boolean} hasLogo - Có logo hay không
 * @returns {string} CSS string
 */
export const getHeaderCSS = (hasLogo = true) => {
  return `
    .header { margin-bottom: 30px; border-bottom: 2px solid #1677ff; padding-bottom: 20px; }
    .header-top { display: flex; align-items: center; margin-bottom: 15px; }
    .header .logo-container { flex-shrink: 0; margin-right: 20px; }
    .header .logo { width: ${LOGO_CONFIG.maxWidth}px; height: ${LOGO_CONFIG.maxHeight}px; object-fit: contain; display: block; }
    .header .header-info { flex: 1; text-align: left; }
    .header .company-name { font-size: 18px; font-weight: bold; color: #333; margin-bottom: 4px; }
    .header .hotline { font-size: 14px; color: #666; margin: 0; }
    .header .header-content { text-align: center; }
    .header h1 { color: #1677ff; margin: 0; font-size: 20px; }
    .header p { color: #666; margin: 5px 0; }
  `
}

/**
 * Tạo HTML cho header với logo
 * @param {Object} options - Options cho header
 * @param {string} options.companyName - Tên công ty
 * @param {string} options.hotline - Hotline
 * @param {string} options.title - Tiêu đề report
 * @param {string} options.subtitle - Phụ đề (optional)
 * @param {string} options.exportDate - Ngày xuất (optional)
 * @returns {Promise<string>} HTML string của header
 */
export const generateHeaderHTML = async (options) => {
  const { companyName, hotline, title, subtitle, exportDate } = options
  const logoHtml = await loadLogoHTML()
  const hasLogo = !!logoHtml
  
  return `
    <div class="header">
      <div class="header-top">
        ${logoHtml ? `<div class="logo-container">${logoHtml}</div>` : ''}
        <div class="header-info">
          ${companyName ? `<div class="company-name">${companyName}</div>` : ''}
          ${hotline ? `<div class="hotline">Hotline: ${hotline}</div>` : ''}
        </div>
      </div>
      <div class="header-content">
        ${title ? `<h1>${title}</h1>` : ''}
        ${subtitle ? `<p>${subtitle}</p>` : ''}
        ${exportDate ? `<p>Ngày xuất: ${exportDate}</p>` : ''}
      </div>
    </div>
  `
}

export { LOGO_CONFIG }
