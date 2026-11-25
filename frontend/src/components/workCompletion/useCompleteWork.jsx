import { useCallback, useState } from 'react'
import CompleteWorkModal from './CompleteWorkModal'
import TravelNextModal from './TravelNextModal'

/**
 * const { openComplete, completeModal } = useCompleteWork()
 * openComplete({ kind, id, title, submit: (completedAt) => api…, onDone })
 * Trang render {completeModal}.
 * Xác nhận xong mà đội còn ở công trình (phiếu di chuyển) → hộp «Tiếp theo?» (TravelNextModal) tự hiện.
 */
export default function useCompleteWork() {
  const [options, setOptions] = useState(null)
  const [travelNext, setTravelNext] = useState(null)
  const openComplete = useCallback((next) => setOptions(next ? {
    ...next,
    onDone: () => {
      next.onDone?.()
      setTravelNext({ kind: next.kind, id: next.id })
    },
  } : next), [])
  const close = useCallback(() => setOptions(null), [])
  const closeTravel = useCallback(() => setTravelNext(null), [])
  const completeModal = (
    <>
      <CompleteWorkModal options={options} onClose={close} />
      <TravelNextModal source={travelNext} onClose={closeTravel} />
    </>
  )
  return { openComplete, completeModal }
}
