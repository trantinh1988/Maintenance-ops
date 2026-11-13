import { useCallback, useState } from 'react'
import CompleteWorkModal from './CompleteWorkModal'

/**
 * const { openComplete, completeModal } = useCompleteWork()
 * openComplete({ kind, id, title, submit: (completedAt) => api…, onDone })
 * Trang render {completeModal}.
 */
export default function useCompleteWork() {
  const [options, setOptions] = useState(null)
  const openComplete = useCallback((next) => setOptions(next), [])
  const close = useCallback(() => setOptions(null), [])
  const completeModal = <CompleteWorkModal options={options} onClose={close} />
  return { openComplete, completeModal }
}
