import { isAuthenticated, requestConnect } from '../../data/sessionStore'
import { queueTestResolutions } from '../../data/resolutionInbox'
import './ResolutionInboxOverlay.css'

const ResolutionInboxDevChip = () => {
  if (!import.meta.env.DEV) return null
  return (
    <button
      type="button"
      className="res-inbox-dev-chip"
      title="DEV: preview the resolved-bets overlay"
      onClick={() => {
        if (!isAuthenticated()) {
          requestConnect({ kind: 'connect' })
          return
        }
        queueTestResolutions()
      }}
    >
      DEV · new resolutions
    </button>
  )
}

export default ResolutionInboxDevChip
