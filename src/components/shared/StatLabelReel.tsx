import { useRef, useState } from 'react'
import { EASE_POWER3_OUT, gsap, prefersReducedMotion, useGSAP } from '../../motion/gsapRuntime'

type StatLabelReelProps = {
  from: string
  to: string
  play: boolean
  delayMs?: number
}

const REEL_MS = 520
const FROM_Y = '-1.15em'

/**
 * Vertical label reel for the overview strip (Goal→Volume, etc.).
 * Plain color text — safe with overflow clip (unlike gradient eyebrows).
 * Rolls top→bottom (dest sits above and drops into place).
 */
export const StatLabelReel = ({
  from,
  to,
  play,
  delayMs = 0
}: StatLabelReelProps) => {
  const trackRef = useRef<HTMLSpanElement>(null)
  const playedRef = useRef(false)
  const [reeled, setReeled] = useState(false)

  useGSAP(
    () => {
      const track = trackRef.current
      if (!track) return

      if (!play) {
        playedRef.current = false
        gsap.set(track, { y: FROM_Y })
        setReeled(false)
        return
      }

      if (playedRef.current) {
        gsap.set(track, { y: 0 })
        setReeled(true)
        return
      }

      const duration = prefersReducedMotion() ? 0 : REEL_MS / 1000
      const delay = prefersReducedMotion() ? 0 : delayMs / 1000
      gsap.set(track, { y: FROM_Y })
      gsap.to(track, {
        y: 0,
        duration,
        delay,
        ease: EASE_POWER3_OUT,
        onComplete: () => {
          playedRef.current = true
          setReeled(true)
        }
      })
    },
    { dependencies: [play, delayMs] }
  )

  return (
    <span
      className={`chart-stat-label${play ? ' is-reeling' : ''}${reeled ? ' is-reeled' : ''}`}
    >
      <span ref={trackRef} className="chart-stat-label-track">
        <span className="chart-stat-label-item">{to}</span>
        <span className="chart-stat-label-item" aria-hidden={reeled || undefined}>
          {from}
        </span>
      </span>
    </span>
  )
}

export default StatLabelReel
