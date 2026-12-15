import { AnimatePresence, motion } from 'framer-motion'
import './PreviewVideoStage.css'

type PreviewVideoStageProps = {
  mode: 'wager' | 'market'
  livePrice: number
  timeLeftLabel: string
  title: string
  creatorHandle: string
  thumbnailUrl: string
  compact?: boolean
}

const EASE = [0.22, 1, 0.36, 1] as const

/** Center video chrome — enough of VideoContainer to feel the YES/NO → Long/Short flip. */
export const PreviewVideoStage = ({
  mode,
  livePrice,
  timeLeftLabel,
  title,
  creatorHandle,
  thumbnailUrl,
  compact = false
}: PreviewVideoStageProps) => {
  const isWager = mode === 'wager'
  const yesLabel = `${livePrice.toFixed(1)}¢`
  const noLabel = `${(100 - livePrice).toFixed(1)}¢`

  return (
    <div className={`pvs-stage${compact ? ' is-compact' : ''}`}>
      <div className="pvs-card">
        <div
          className="pvs-media"
          style={{ backgroundImage: `url(${thumbnailUrl})` }}
        />
        <div className="pvs-gradient" />

        <div className="pvs-overlay">
          <div className="pvs-creator">
            <div className="pvs-avatar" />
            <div>
              <div className="pvs-handle">@{creatorHandle}</div>
              <div className="pvs-title">{title}</div>
              <div className="pvs-meta">
                {livePrice.toFixed(1)}¢ YES · {timeLeftLabel} left
              </div>
            </div>
          </div>
        </div>

        <div className="pvs-rail" aria-hidden>
          <motion.div
            className="pvs-btn pvs-btn--yes"
            layout
            transition={{ duration: 0.35, ease: EASE }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isWager ? 'yes' : 'long'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
              >
                {isWager ? 'YES' : '▲'}
              </motion.span>
            </AnimatePresence>
            <span className="pvs-btn-price">{yesLabel}</span>
          </motion.div>

          <motion.div
            className="pvs-btn pvs-btn--no"
            layout
            transition={{ duration: 0.35, ease: EASE }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isWager ? 'no' : 'short'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
              >
                {isWager ? 'NO' : '▼'}
              </motion.span>
            </AnimatePresence>
            <span className="pvs-btn-price">{noLabel}</span>
          </motion.div>
        </div>
      </div>
    </div>
  )
}

export default PreviewVideoStage
