import { Monitor } from 'lucide-react'
import './DesktopOnlyGate.css'

type DesktopOnlyGateProps = {
  tabLabel?: string
}

const DesktopOnlyGate = ({ tabLabel }: DesktopOnlyGateProps) => {
  return (
    <div className="desktop-only-gate" role="status">
      <div className="desktop-only-gate-icon" aria-hidden>
        <Monitor size={28} strokeWidth={1.6} />
      </div>
      {tabLabel ? <p className="desktop-only-gate-tab">{tabLabel}</p> : null}
      <p className="desktop-only-gate-copy">Switch to desktop to access this tab</p>
    </div>
  )
}

export default DesktopOnlyGate
