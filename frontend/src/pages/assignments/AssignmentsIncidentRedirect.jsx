import { Navigate, useSearchParams } from 'react-router-dom'

/**
 * Legacy /assignments/list (Công việc sự cố) → /incidents.
 * - ?incident_id= → /incidents?id=
 * - ?id= cũ là PersonnelTask id — không map sang Incident id (tránh mở nhầm phiếu)
 */
export default function AssignmentsIncidentRedirect() {
  const [searchParams] = useSearchParams()
  const incidentId = searchParams.get('incident_id')
  const search = (searchParams.get('search') || '').trim()

  const next = new URLSearchParams()
  if (incidentId && /^\d+$/.test(String(incidentId))) {
    next.set('id', String(incidentId))
  }
  if (search) next.set('search', search)

  const qs = next.toString()
  return <Navigate to={qs ? `/incidents?${qs}` : '/incidents'} replace />
}
