import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { playQuickBuySlide, playQuickBuySpread } from '../audio/sfx'
import { subscribeCollectionFly } from '../utils/collectionFlyBus'
import { EASE_FLY_SINK, gsap, useGSAP } from '../motion/gsapRuntime'
import './CollectionFlyOverlay.css'

type FlyJob = {
  id: number
  thumbnails: [string, string, string]
  origin: { x: number; y: number }
}

const CARD_H = 54

const padThumbs = (thumbs: string[]): [string, string, string] => {
  const a = thumbs[0]
  const b = thumbs[1] ?? a
  const c = thumbs[2] ?? thumbs[1] ?? a
  return [a, b, c]
}

const getProfileAnchor = () => {
  const el = document.querySelector<HTMLElement>('[data-bottom-tab="profile"]')
  const bar = document.querySelector<HTMLElement>('.bottom-bar')
  if (!el) return null
  const rect = el.getBoundingClientRect()
  const barTop = bar?.getBoundingClientRect().top ?? rect.top
  return {
    x: rect.left + rect.width / 2,
    y: barTop
  }
}

/**
 * Hand-fan → merge → sink behind the bottom bar into profile.
 * Card order: center (1), left (2), right (3).
 */
const CollectionFlyOverlay = () => {
  const [job, setJob] = useState<FlyJob | null>(null)

  useEffect(() => {
    return subscribeCollectionFly(({ thumbnails }) => {
      const origin = getProfileAnchor()
      if (!origin) return
      setJob({
        id: Date.now(),
        thumbnails: padThumbs(thumbnails),
        origin: { x: origin.x, y: origin.y }
      })
    })
  }, [])

  if (typeof document === 'undefined') return null

  return createPortal(
    job ? (
      <div className="collection-fly">
        <CollectionFlyBurst
          key={job.id}
          thumbnails={job.thumbnails}
          origin={job.origin}
          onDone={() => setJob(null)}
        />
      </div>
    ) : null,
    document.body
  )
}

const CollectionFlyBurst = ({
  thumbnails,
  origin,
  onDone
}: {
  thumbnails: [string, string, string]
  origin: { x: number; y: number }
  onDone: () => void
}) => {
  const stageRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useGSAP(
    () => {
      const stage = stageRef.current
      const anchor = anchorRef.current
      if (!stage || !anchor) return

      const syncClip = () => {
        const bar = document.querySelector<HTMLElement>('.bottom-bar')
        const barTop = bar?.getBoundingClientRect().top ?? window.innerHeight
        const profile = document.querySelector<HTMLElement>('[data-bottom-tab="profile"]')
        const rect = profile?.getBoundingClientRect()
        // Clip at the top edge of the floating bar so the stack cannot reappear below it.
        gsap.set(stage, { bottom: `${Math.max(0, window.innerHeight - barTop)}px` })
        gsap.set(anchor, {
          left: rect ? rect.left + rect.width / 2 : origin.x,
          top: barTop
        })
      }
      syncClip()
      const onResize = () => syncClip()
      window.addEventListener('resize', onResize)
      window.visualViewport?.addEventListener('resize', onResize)

      playQuickBuySpread()
      const cards = gsap.utils.toArray<HTMLElement>('.collection-fly-card', anchor)
      const left = cards.find((el) => el.dataset.role === 'left')
      const center = cards.find((el) => el.dataset.role === 'center')
      const right = cards.find((el) => el.dataset.role === 'right')
      const sinkY = CARD_H + 28

      gsap.set(cards, { x: 0, y: 4, rotate: 0, scale: 0.15, opacity: 0, transformOrigin: '50% 100%' })

      const tl = gsap.timeline()

      // Fan-in
      if (center) {
        tl.to(center, { x: 0, y: -CARD_H - 30, rotate: 0, scale: 1, opacity: 1, duration: 0.55, ease: 'power3.out' }, 0)
      }
      if (left) {
        tl.to(left, { x: -18, y: -CARD_H - 20, rotate: -16, scale: 0.92, opacity: 1, duration: 0.55, ease: 'power3.out' }, 0.12)
      }
      if (right) {
        tl.to(right, { x: 18, y: -CARD_H - 20, rotate: 16, scale: 0.92, opacity: 1, duration: 0.55, ease: 'power3.out' }, 0.24)
      }

      // Merge
      tl.to(center!, { x: 0, y: -CARD_H - 28, rotate: 0, scale: 1, duration: 0.32, ease: 'power2.out' }, 0.9)
      tl.to(left!, { x: 0, y: -CARD_H - 23, rotate: 0, scale: 0.98, duration: 0.32, ease: 'power2.out' }, 0.9)
      tl.to(right!, { x: 0, y: -CARD_H - 18, rotate: 0, scale: 0.96, duration: 0.32, ease: 'power2.out' }, 0.9)

      // Sink
      tl.call(() => playQuickBuySlide(), [], 1.28)
      tl.to(center!, { x: 0, y: sinkY - 10, scale: 0.55, duration: 0.7, ease: EASE_FLY_SINK }, 1.28)
      tl.to(left!, { x: 0, y: sinkY - 5, scale: 0.53, duration: 0.7, ease: EASE_FLY_SINK }, 1.28)
      tl.to(right!, { x: 0, y: sinkY, scale: 0.51, duration: 0.7, ease: EASE_FLY_SINK }, 1.28)
      tl.call(() => onDoneRef.current(), [], 2.2)

      return () => {
        window.removeEventListener('resize', onResize)
        window.visualViewport?.removeEventListener('resize', onResize)
      }
    },
    { dependencies: [] }
  )

  const cards = [
    { src: thumbnails[1], role: 'left' as const },
    { src: thumbnails[0], role: 'center' as const },
    { src: thumbnails[2], role: 'right' as const }
  ]

  return (
    <div ref={stageRef} className="collection-fly-stage">
      <div ref={anchorRef} className="collection-fly-anchor" style={{ left: origin.x, top: origin.y }}>
        {cards.map((card) => (
          <div
            key={`${card.role}-${card.src}`}
            data-role={card.role}
            className={`collection-fly-card collection-fly-card--${card.role}`}
          >
            <img src={card.src} alt="" draggable={false} />
          </div>
        ))}
      </div>
    </div>
  )
}

export default CollectionFlyOverlay
