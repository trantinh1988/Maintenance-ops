import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { formatPageTitle, resolvePageTitle } from '../utils/pageTitle'

/**
 * @param {string | null | undefined} pageNameOverride — ghi đè tên trang (vd. Login).
 */
export default function useDocumentTitle(pageNameOverride) {
  const { pathname, search } = useLocation()

  useEffect(() => {
    let pageName = pageNameOverride ?? resolvePageTitle(pathname)
    if (!pageNameOverride && (pathname === '/repairs' || pathname.startsWith('/repairs/'))) {
      const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      if (params.get('tab') === 'revenue') pageName = 'Doanh thu'
    }
    document.title = formatPageTitle(pageName)
  }, [pathname, search, pageNameOverride])
}
