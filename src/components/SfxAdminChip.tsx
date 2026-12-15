import { useSfxOverrideCount } from '../hooks/useSfxOverrides'
import './SoundsAdminPanel.css'

const openSoundsAdmin = () => {
  const url = new URL(window.location.href)
  url.searchParams.set('admin', 'sounds')
  window.location.href = url.pathname + url.search + url.hash
}

const SfxAdminChip = () => {
  const count = useSfxOverrideCount()
  if (count === 0) return null
  return (
    <button type="button" className="sfx-admin-chip" onClick={openSoundsAdmin}>
      Custom sounds ({count}) · Admin
    </button>
  )
}

export default SfxAdminChip
