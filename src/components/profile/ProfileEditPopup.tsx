import { useEffect, useState } from 'react'
import { Camera, Pencil, X } from 'lucide-react'
import { onAvatarError } from '../../utils/avatarUrl'
import { playSliderClick } from '../../audio/sfx'
import './ProfileEditPopup.css'

type ProfileEditPopupProps = {
  avatarUrl: string
  displayName: string
  onClose: () => void
  onSave: (displayName: string) => void
}

const ProfileEditPopup = ({ avatarUrl, displayName, onClose, onSave }: ProfileEditPopupProps) => {
  const [draftName, setDraftName] = useState(displayName)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    setDraftName(displayName)
    setZoom(1)
  }, [displayName, avatarUrl])

  const name = draftName.trim().slice(0, 24)
  const canSave = name.length > 0 && name !== displayName

  return (
    <div className="profile-notif-settings-overlay" role="presentation" onClick={onClose}>
      <div
        id="profile-edit-popup"
        className="profile-notif-settings-popup profile-edit-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-edit-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-edit-header">
          <div className="profile-edit-header-main">
            <Pencil size={16} strokeWidth={2} />
            <h3 id="profile-edit-heading">Edit profile</h3>
          </div>
          <button type="button" className="notif-settings-close" onClick={onClose} aria-label="Close profile editor">
            <X size={16} />
          </button>
        </div>

        <section className="profile-edit-section" aria-label="Profile photo editor">
          <div className="profile-edit-label">Profile photo</div>
          <div className="profile-edit-pfp">
            <div className="profile-edit-pfp-stage" aria-hidden>
              {avatarUrl ? (
                <img
                  className="profile-edit-pfp-img"
                  src={avatarUrl}
                  alt=""
                  onError={onAvatarError}
                  style={{ transform: `scale(${zoom})` }}
                />
              ) : (
                <div className="profile-edit-pfp-img profile-edit-pfp-img--empty" />
              )}
            </div>
            <div className="profile-edit-pfp-controls">
              <label className="profile-edit-zoom">
                <span>Zoom</span>
                <input
                  type="range"
                  min="1"
                  max="1.8"
                  step="0.02"
                  value={zoom}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    if (next !== zoom) playSliderClick()
                    setZoom(next)
                  }}
                  aria-label="Preview zoom"
                />
              </label>
              <button type="button" className="profile-edit-photo-btn" disabled>
                <Camera size={14} strokeWidth={2.2} />
                Change photo
              </button>
              <p className="profile-edit-hint">Photo editor coming soon</p>
            </div>
          </div>
        </section>

        <section className="profile-edit-section">
          <label className="profile-edit-label" htmlFor="profile-edit-username">
            Username
          </label>
          <input
            id="profile-edit-username"
            className="profile-edit-username"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value.slice(0, 24))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (name) onSave(name)
              }
            }}
            maxLength={24}
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
        </section>

        <div className="profile-edit-actions">
          <button type="button" className="profile-edit-action profile-edit-action--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="profile-edit-action profile-edit-action--save"
            onClick={() => name && onSave(name)}
            disabled={!name}
          >
            {canSave ? 'Save' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProfileEditPopup
