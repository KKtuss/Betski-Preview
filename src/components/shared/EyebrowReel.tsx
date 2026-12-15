import { useRef, useState } from 'react'
import { EASE_POWER3_OUT, gsap, prefersReducedMotion, useGSAP } from '../../motion/gsapRuntime'

type EyebrowReelProps = {
  from: string
  to: string
  /** When true, roll from → to once. */
  play: boolean
  /** Reduced motion: snap to `to` without rolling. */
  snap?: boolean
  className?: string
}

const REEL_MS = 520
const REEL_Y = '-1.15em'

/**
 * Clipped two-line eyebrow. Mounted only for the payoff reveal beat —
 * chart dormant/live labels stay plain spans so MARKET OVERVIEW always lands.
 */
export const EyebrowReel = ({
  from,
  to,
  play,
  snap = false,
  className = ''
}: EyebrowReelProps) => {
  const trackRef = useRef<HTMLSpanElement>(null)
  const playedRef = useRef(snap)
  const [reeled, setReeled] = useState(snap)

  useGSAP(
    () => {
      const track = trackRef.current
      if (!track) return

      const reduce = snap || prefersReducedMotion()
      if (reduce) {
        playedRef.current = true
        gsap.set(track, { y: REEL_Y })
        setReeled(true)
        return
      }

      if (!play) {
        playedRef.current = false
        gsap.set(track, { y: 0 })
        setReeled(false)
        return
      }

      if (playedRef.current) {
        gsap.set(track, { y: REEL_Y })
        setReeled(true)
        return
      }

      gsap.set(track, { y: 0 })
      gsap.to(track, {
        y: REEL_Y,
        duration: REEL_MS / 1000,
        ease: EASE_POWER3_OUT,
        onComplete: () => {
          playedRef.current = true
          setReeled(true)
        }
      })
    },
    { dependencies: [play, snap] }
  )

  return (
    <span
      className={[
        'chart-eyebrow',
        'chart-eyebrow-reel',
        'is-ceremony-eyebrow',
        play || snap ? 'is-reel-play' : '',
        reeled || snap ? 'is-reeled' : '',
        className
      ]
        .filter(Boolean)
        .join(' ')}
      aria-live="polite"
    >
      <span ref={trackRef} className="chart-eyebrow-reel-track">
        <span className="chart-eyebrow-reel-item" aria-hidden="true">
          {from}
        </span>
        <span className="chart-eyebrow-reel-item">{to}</span>
      </span>
    </span>
  )
}

export default EyebrowReel
