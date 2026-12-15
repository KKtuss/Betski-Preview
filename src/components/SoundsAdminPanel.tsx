import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, RotateCcw, Square, Upload, Volume2 } from 'lucide-react'
import {
  DEFAULT_SFX_VOLUME,
  SFX_CATALOG,
  SFX_CATEGORY_LABEL,
  SFX_CATEGORY_ORDER,
  SFX_IDS,
  SFX_META_BY_ID,
  sfxFileName,
  type SfxId
} from '../audio/sfxCatalog'
import {
  clearSfxOverride,
  clearSfxVolumeOverride,
  getAllVolumeOverrides,
  resetAllVolumeOverrides,
  resetSfxOverrides,
  setSfxFileOverride,
  setSfxUploadOverride,
  setSfxVolumeOverride
} from '../audio/sfxOverrides'
import {
  invalidateSfxCache,
  playBetResolved,
  playLootboxOpenSequence,
  playQuickBuySlide,
  playQuickBuySpread,
  playSliderClickBurst,
  playStatsRollingRetrigger,
  previewSfx,
  stopSfxPreview
} from '../audio/sfx'
import { useSfxOverrides } from '../hooks/useSfxOverrides'
import './SoundsAdminPanel.css'

type SoundsAdminPanelProps = {
  onBack?: () => void
}

type PlayingKey = SfxId | 'lootbox' | 'betWin' | 'betWin2' | 'betLoss' | 'quickBuy' | 'statsRoll' | 'sliderTicks'

const groupedCatalog = SFX_CATEGORY_ORDER.map((category) => ({
  category,
  items: SFX_CATALOG.filter((entry) => entry.category === category)
}))

const setAdminParam = (value: string | null) => {
  const url = new URL(window.location.href)
  if (value) url.searchParams.set('admin', value)
  else url.searchParams.delete('admin')
  window.location.href = url.pathname + (url.search ? url.search : '') + url.hash
}

const SoundsAdminPanel = ({ onBack }: SoundsAdminPanelProps) => {
  const { state, count } = useSfxOverrides()
  const [playing, setPlaying] = useState<PlayingKey | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const fileInputs = useRef<Partial<Record<SfxId, HTMLInputElement | null>>>({})
  const [volumeOverrides, setVolumeOverrides] = useState<Partial<Record<SfxId, number>>>(
    () => getAllVolumeOverrides()
  )

  const stopAll = () => {
    stopRef.current?.()
    stopRef.current = null
    stopSfxPreview()
    setPlaying(null)
  }

  useEffect(
    () => () => {
      stopRef.current?.()
      stopSfxPreview()
    },
    []
  )

  const showFlash = (message: string) => {
    setFlash(message)
    window.setTimeout(() => setFlash(null), 1600)
  }

  const startPreview = (key: PlayingKey, play: () => (() => void) | void) => {
    if (playing === key) {
      stopAll()
      return
    }
    stopAll()
    setPlaying(key)
    const stop = play()
    stopRef.current = () => {
      stop?.()
      setPlaying(null)
    }
  }

  const playSlot = (id: SfxId) => {
    startPreview(id, () => previewSfx(id, () => setPlaying(null)))
  }

  const playLootbox = () => {
    startPreview('lootbox', () => {
      const stop = playLootboxOpenSequence()
      const timer = window.setTimeout(() => {
        stop()
        setPlaying(null)
      }, 4200)
      return () => {
        window.clearTimeout(timer)
        stop()
      }
    })
  }

  const handleSourceChange = async (id: SfxId, value: string) => {
    if (value === '__upload') return
    if (value === '__default') await clearSfxOverride(id)
    else await setSfxFileOverride(id, value as SfxId)
    showFlash('Saved on this browser — hear it in the app without changing the repo.')
  }

  const handleUpload = async (id: SfxId, file: File | undefined) => {
    if (!file) return
    try {
      await setSfxUploadOverride(id, file)
      showFlash(`Loaded ${file.name} for ${SFX_META_BY_ID[id].label}.`)
    } catch {
      showFlash('Could not save that file in this browser.')
    }
  }

  const handleVolumeChange = (id: SfxId, pct: number) => {
    const vol = Math.max(0, Math.min(1, pct / 100))
    setSfxVolumeOverride(id, vol)
    setVolumeOverrides((prev) => ({ ...prev, [id]: vol }))
    invalidateSfxCache()
  }

  const handleVolumeReset = (id: SfxId) => {
    clearSfxVolumeOverride(id)
    setVolumeOverrides((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    invalidateSfxCache()
  }

  const handleResetAll = async () => {
    if (!window.confirm('Reset every sound and volume on this browser back to the shipped defaults?')) return
    stopAll()
    await resetSfxOverrides()
    resetAllVolumeOverrides()
    setVolumeOverrides({})
    invalidateSfxCache()
    showFlash('All slots and volumes restored to defaults.')
  }

  return (
    <div className="sounds-admin">
      <div className="sounds-admin-header">
        <div>
          <div className="sounds-admin-title">Sounds admin</div>
          <div className="sounds-admin-subtitle">
            Preview every SFX, swap in another shipped file, or drop a custom take. Overrides stay on
            this browser so the live app uses them without changing git ({count} custom
            {count === 1 ? ' slot' : ' slots'}).
          </div>
        </div>
        <div className="sounds-admin-actions">
          {onBack && (
            <button type="button" className="sounds-admin-btn" onClick={onBack}>
              <ArrowLeft size={14} style={{ verticalAlign: -2, marginRight: 4 }} />
              Back
            </button>
          )}
          <button type="button" className="sounds-admin-btn" onClick={() => setAdminParam('discovery')}>
            Discovery admin
          </button>
          <button type="button" className="sounds-admin-btn sounds-admin-btn--primary" onClick={() => setAdminParam(null)}>
            Hear in app
          </button>
          <button type="button" className="sounds-admin-btn sounds-admin-btn--danger" onClick={() => void handleResetAll()}>
            <RotateCcw size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
            Reset defaults
          </button>
        </div>
      </div>

      {flash && <div className="sounds-admin-status">{flash}</div>}

      <div className="sounds-admin-sequences">
        <div className="sounds-admin-sequences-label">In-app sequences</div>
        <div className="sounds-admin-sequence-row">
          <SequenceButton active={playing === 'lootbox'} label="Lootbox open" onClick={playLootbox} />
          <SequenceButton
            active={playing === 'betWin'}
            label="Bet win"
            onClick={() =>
              startPreview('betWin', () => {
                playBetResolved(12)
                const t = window.setTimeout(() => setPlaying(null), 1400)
                return () => window.clearTimeout(t)
              })
            }
          />
          <SequenceButton
            active={playing === 'betWin2'}
            label="Big win"
            onClick={() =>
              startPreview('betWin2', () => {
                playBetResolved(80)
                const t = window.setTimeout(() => setPlaying(null), 1400)
                return () => window.clearTimeout(t)
              })
            }
          />
          <SequenceButton
            active={playing === 'betLoss'}
            label="Bet loss"
            onClick={() =>
              startPreview('betLoss', () => {
                playBetResolved(-20)
                const t = window.setTimeout(() => setPlaying(null), 1400)
                return () => window.clearTimeout(t)
              })
            }
          />
          <SequenceButton
            active={playing === 'quickBuy'}
            label="Quick-buy overlay"
            onClick={() =>
              startPreview('quickBuy', () => {
                playQuickBuySpread()
                const slide = window.setTimeout(() => playQuickBuySlide(), 180)
                const done = window.setTimeout(() => setPlaying(null), 1200)
                return () => {
                  window.clearTimeout(slide)
                  window.clearTimeout(done)
                }
              })
            }
          />
          <SequenceButton
            active={playing === 'statsRoll'}
            label="Stats reel"
            onClick={() =>
              startPreview('statsRoll', () => {
                playStatsRollingRetrigger(560)
                const t = window.setTimeout(() => setPlaying(null), 700)
                return () => window.clearTimeout(t)
              })
            }
          />
          <SequenceButton
            active={playing === 'sliderTicks'}
            label="Slider ticks"
            onClick={() =>
              startPreview('sliderTicks', () => {
                const stop = playSliderClickBurst(8, 52)
                const t = window.setTimeout(() => setPlaying(null), 520)
                return () => {
                  stop()
                  window.clearTimeout(t)
                }
              })
            }
          />
        </div>
      </div>

      <div className="sounds-admin-body">
        {groupedCatalog.map(({ category, items }) => (
          <section key={category} className="sounds-admin-section">
            <div className="sounds-admin-section-title">{SFX_CATEGORY_LABEL[category]}</div>
            <div className="sounds-admin-list">
              {items.map((entry) => {
                const slot = state.slots[entry.id]
                const selectValue = !slot ? '__default' : slot.kind === 'upload' ? '__upload' : slot.sfxId
                const isPlaying = playing === entry.id
                const volume = Math.round((DEFAULT_SFX_VOLUME[entry.id] ?? 1) * 100)
                const effectiveVol = volumeOverrides[entry.id] ?? (DEFAULT_SFX_VOLUME[entry.id] ?? 1)
                const volPct = Math.round(effectiveVol * 100)
                const hasVolOverride = entry.id in volumeOverrides
                return (
                  <div key={entry.id} className={`sounds-admin-row${slot ? ' is-custom' : ''}${isPlaying ? ' is-playing' : ''}`}>
                    <button
                      type="button"
                      className={`sounds-admin-play${isPlaying ? ' active' : ''}`}
                      onClick={() => playSlot(entry.id)}
                      aria-label={isPlaying ? `Stop ${entry.label}` : `Play ${entry.label}`}
                    >
                      {isPlaying ? <Square size={14} /> : <Volume2 size={16} />}
                    </button>
                    <div className="sounds-admin-copy">
                      <div className="sounds-admin-label">
                        {entry.label}
                        {slot && <span className="sounds-admin-pill">Custom</span>}
                        {hasVolOverride && <span className="sounds-admin-pill sounds-admin-pill--vol">Vol {volPct}%</span>}
                      </div>
                      <div className="sounds-admin-used">{entry.usedWhen}</div>
                      <div className="sounds-admin-file">
                        Default {sfxFileName(entry.id)} · default volume {volume}%
                        {slot?.kind === 'file' && ` · playing ${sfxFileName(slot.sfxId)}`}
                        {slot?.kind === 'upload' && ` · uploaded ${slot.name}`}
                      </div>
                    </div>
                    <div className="sounds-admin-controls">
                      <label className="sounds-admin-select-wrap">
                        <span>Play as</span>
                        <select
                          className="sounds-admin-select"
                          value={selectValue}
                          onChange={(event) => void handleSourceChange(entry.id, event.target.value)}
                        >
                          <option value="__default">Default — {sfxFileName(entry.id)}</option>
                          {slot?.kind === 'upload' && (
                            <option value="__upload">Uploaded — {slot.name}</option>
                          )}
                          {SFX_IDS.filter((id) => id !== entry.id).map((id) => (
                            <option key={id} value={id}>
                              {SFX_META_BY_ID[id].label} — {sfxFileName(id)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sounds-admin-vol-wrap">
                        <span className="sounds-admin-vol-label">
                          Volume
                          <strong className="sounds-admin-vol-pct">{volPct}%</strong>
                          {hasVolOverride && (
                            <button
                              type="button"
                              className="sounds-admin-vol-reset"
                              title="Reset volume to default"
                              onClick={() => handleVolumeReset(entry.id)}
                            >↺</button>
                          )}
                        </span>
                        <input
                          type="range"
                          className="sounds-admin-vol-slider"
                          min={0}
                          max={100}
                          step={1}
                          value={volPct}
                          onChange={(e) => handleVolumeChange(entry.id, Number(e.target.value))}
                        />
                      </label>
                      <input
                        ref={(node) => {
                          fileInputs.current[entry.id] = node
                        }}
                        type="file"
                        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/*"
                        hidden
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          event.target.value = ''
                          void handleUpload(entry.id, file)
                        }}
                      />
                      <button
                        type="button"
                        className="sounds-admin-btn"
                        onClick={() => fileInputs.current[entry.id]?.click()}
                      >
                        <Upload size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                        Upload
                      </button>
                      <button
                        type="button"
                        className="sounds-admin-btn"
                        disabled={!slot && !hasVolOverride}
                        onClick={() => {
                          void clearSfxOverride(entry.id)
                          handleVolumeReset(entry.id)
                        }}
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

const SequenceButton = ({
  active,
  label,
  onClick
}: {
  active: boolean
  label: string
  onClick: () => void
}) => (
  <button type="button" className={`sounds-admin-seq-btn${active ? ' active' : ''}`} onClick={onClick}>
    {active ? <Square size={12} /> : <Volume2 size={13} />}
    {label}
  </button>
)

export default SoundsAdminPanel
