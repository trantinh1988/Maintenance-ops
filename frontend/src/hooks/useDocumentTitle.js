import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { formatPageTitle, resolvePageTitle } from '../utils/pageTitle'

/**
 * @param {string | null | undefined} pageNameOverride — ghi đè tên trang (vd. Login).
 */
export default function useDocumentTitle(pageNameOverride) {
  const { pathname } = useLocation()

  useEffect(() => {
    const pageName = pageNameOverride ?? resolvePageTitle(pathname)
    document.title = formatPageTitle(pageName)
  }, [pathname, pageNameOverride])
}
