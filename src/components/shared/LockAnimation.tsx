import { useEffect, useRef } from 'react'
import { EASE_POWER3_OUT, gsap, useGSAP } from '../../motion/gsapRuntime'
import './LockAnimation.css'

const TOTAL_FRAMES = 60
const FRAME_MS = 28

const frameSrc = (mode: 'long' | 'short', frame: number) => {
  if (mode === 'long') {
    return `/assets/lock/green/sequence/lock%20green_${frame.toString().padStart(5, '0')}.png`
  }
  return `/assets/lock/sequence/lock%20red_${frame.toString().padStart(5, '0')}.png`
}

const openSrc = (mode: 'long' | 'short') =>
  mode === 'long' ? '/assets/lock/green/lock_open.png' : '/assets/lock/lock_open.png'

const LockAnimation = ({
  isLocked,
  mode,
  accentColor,
  onAnimationComplete
}: {
  isLocked: boolean
  mode: 'long' | 'short'
  accentColor?: string
  onAnimationComplete?: () => void
}) => {
  const color = accentColor ?? (mode === 'long' ? '#2DD56E' : '#FF4D4D')
  const completeRef = useRef(onAnimationComplete)
  completeRef.current = onAnimationComplete
  const imgRef = useRef<HTMLImageElement>(null)
  const pulseRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      const preload = new Image()
      preload.src = frameSrc(mode, i)
    }
  }, [mode])

  useGSAP(
    () => {
      const img = imgRef.current
      const pulse = pulseRef.current
      if (!img) return

      if (!isLocked) {
        img.src = openSrc(mode)
        gsap.set(img, { scale: 0.92, opacity: 0.55 })
        if (pulse) gsap.set(pulse, { opacity: 0, scale: 0.85 })
        return
      }

      gsap.set(img, { scale: 1, opacity: 1 })
      if (pulse) gsap.set(pulse, { opacity: 0, scale: 0.85 })
      img.src = frameSrc(mode, 0)
      const proxy = { frame: 0 }
      let pulsed = false
      let pulseOff = false
      gsap.to(proxy, {
        frame: TOTAL_FRAMES - 1,
        duration: ((TOTAL_FRAMES - 1) * FRAME_MS) / 1000,
        ease: 'none',
        onUpdate: () => {
          const current = Math.round(proxy.frame)
          img.src = frameSrc(mode, current)
          if (!pulse) return
          if (current >= 22 && !pulsed) {
            pulsed = true
            gsap.fromTo(
              pulse,
              { opacity: 0, scale: 0.85 },
              { opacity: 1, scale: 1, duration: 0.22, ease: EASE_POWER3_OUT, overwrite: true }
            )
            gsap.to(img, { scale: 1.08, duration: 0.18, ease: EASE_POWER3_OUT, yoyo: true, repeat: 1 })
          }
          if (current >= 34 && !pulseOff) {
            pulseOff = true
            gsap.to(pulse, { opacity: 0, duration: 0.22, ease: EASE_POWER3_OUT, overwrite: true })
          }
        },
        onComplete: () => {
          img.src = frameSrc(mode, TOTAL_FRAMES - 1)
          completeRef.current?.()
        }
      })
    },
    { dependencies: [isLocked, mode], scope: rootRef }
  )

  return (
    <div
      ref={rootRef}
      className={`lock-anim${isLocked ? ' lock-anim--active' : ' lock-anim--idle'}`}
      style={{ ['--lock-accent' as string]: color }}
    >
      <div ref={pulseRef} className="lock-anim__pulse" aria-hidden />
      <img ref={imgRef} className="lock-anim__img" alt="" draggable={false} src={openSrc(mode)} />
    </div>
  )
}

export default LockAnimation
