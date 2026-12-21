import { useEffect, useRef, useState, type PointerEvent, type SyntheticEvent } from 'react'
import { getDisplayThumbnailUrl } from '../../utils/thumbnailProxy'
import { repairPreviewThumbnail } from '../../data/discoveryStore'
import { isBundledClipUrl } from '../../data/localStemVideos'
import { detectContentPlatform } from '../../utils/resolveContentLink'
import { useReelStill } from '../../utils/reelStill'
import type { BatchPreviewItem } from '../../types/discovery'
import { clamp } from '../../utils/math'
import './BatchPreviewCards.css'

export type { BatchPreviewItem } from '../../types/discovery'

const PreviewCardImage = ({ item }: { item: BatchPreviewItem }) => {
  const repairingRef = useRef(false)
  const displayThumb = getDisplayThumbnailUrl(item.thumbnailUrl)
  const bundledClip = item.videoUrl && isBundledClipUrl(item.videoUrl) ? item.videoUrl : null
  const instagram = Boolean(item.sourceUrl && detectContentPlatform(item.sourceUrl) === 'instagram')
  // Instagram previews have a play glyph baked in. A placeholder thumb has no
  // image at all. Either way, use a frame from the local clip.
  const reelSrc = bundledClip && (instagram || !displayThumb) ? bundledClip : null
  const reelStill = useReelStill(reelSrc)

  const handleError = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    img.onerror = null
    img.removeAttribute('src')
    img.style.visibility = 'hidden'

    const sourceUrl = item.sourceUrl?.trim()
    if (!sourceUrl || repairingRef.current || reelSrc) return
    repairingRef.current = true
    void repairPreviewThumbnail(item.id, sourceUrl).finally(() => {
      repairingRef.current = false
    })
  }

  const src = reelSrc ? reelStill : displayThumb
  if (!src) return null

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={handleError}
    />
  )
}

type FanSlot = { left: number; rotate: number; zIndex: number }

/** Idle pack — medium fan, nudged a touch tighter. */
const FAN_BY_COUNT: FanSlot[][] = [
  [{ left: 50, rotate: 0, zIndex: 5 }],
  [
    { left: 41, rotate: -6, zIndex: 3 },
    { left: 59, rotate: 6, zIndex: 5 }
  ],
  [
    { left: 36, rotate: -7, zIndex: 2 },
    { left: 50, rotate: 0, zIndex: 5 },
    { left: 64, rotate: 7, zIndex: 3 }
  ],
  [
    { left: 32, rotate: -7.5, zIndex: 1 },
    { left: 44, rotate: -3.5, zIndex: 3 },
    { left: 56, rotate: 3.5, zIndex: 5 },
    { left: 68, rotate: 7.5, zIndex: 2 }
  ],
  [
    { left: 29, rotate: -7.5, zIndex: 1 },
    { left: 39, rotate: -4, zIndex: 2 },
    { left: 50, rotate: 0, zIndex: 5 },
    { left: 61, rotate: 4, zIndex: 3 },
    { left: 71, rotate: 7.5, zIndex: 2 }
  ]
]

/** Extra px the active card pulls out of the pack (and neighbors yield). */
const POP_GAP_PX = 10
const NEIGHBOR_YIELD_PX = 4

const indexFromClientX = (el: HTMLElement, clientX: number, count: number) => {
  const rect = el.getBoundingClientRect()
  const relativeX = clientX - rect.left
  const stackWidth = rect.width || 1
  const estimated = Math.round((relativeX / stackWidth) * (count - 1))
  return clamp(estimated, 0, count - 1)
}

const defaultFrontIndex = (count: number) => {
  if (count <= 1) return 0
  if (count === 2) return 1
  return Math.floor((count - 1) / 2)
}

const cardMotion = (idx: number, frontIndex: number, count: number, hot: boolean) => {
  const mid = (count - 1) / 2
  const side = idx === mid ? 0 : idx < mid ? -1 : 1

  if (!hot) {
    return { popX: 0, popY: 0, scale: idx === frontIndex ? 1 : 0.97, rotateFactor: 1 }
  }

  if (idx === frontIndex) {
    // Pull the toggled card clear of the pack.
    const popX = side === 0 ? 0 : side * POP_GAP_PX
    return { popX, popY: -7, scale: 1.12, rotateFactor: 0.15 }
  }

  // Neighbors slide away from the front card to open a gap.
  const away = idx < frontIndex ? -1 : 1
  return {
    popX: away * NEIGHBOR_YIELD_PX,
    popY: 1,
    scale: 0.9,
    rotateFactor: 1.15
  }
}

export const BatchPreviewCards = ({
  items,
  interactive = true
}: {
  items: BatchPreviewItem[]
  /** When false, render a static fan (no hover/scrub selection). */
  interactive?: boolean
}) => {
  const displayItems = items.slice(0, 5)
  const count = displayItems.length
  const fan = FAN_BY_COUNT[count - 1] ?? FAN_BY_COUNT[4]
  const [frontIndex, setFrontIndex] = useState(() => defaultFrontIndex(count))
  const [hot, setHot] = useState(false)
  const scrubRef = useRef<{
    pointerId: number
    startX: number
    moved: boolean
  } | null>(null)
  const blockClickRef = useRef(false)

  useEffect(() => {
    setFrontIndex(defaultFrontIndex(count))
    setHot(false)
  }, [count, items[0]?.id])

  const setFrontFromEvent = (el: HTMLElement, clientX: number) => {
    if (!interactive || count <= 1) return
    const idx = indexFromClientX(el, clientX, count)
    setFrontIndex((prev) => (prev === idx ? prev : idx))
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive || count <= 1) return
    if (e.pointerType === 'mouse') return
    blockClickRef.current = false
    setHot(true)
    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      moved: false
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    setFrontFromEvent(e.currentTarget, e.clientX)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive || count <= 1) return

    if (e.pointerType === 'mouse') {
      if (!hot) setHot(true)
      setFrontFromEvent(e.currentTarget, e.clientX)
      return
    }

    const scrub = scrubRef.current
    if (!scrub || scrub.pointerId !== e.pointerId) return
    if (Math.abs(e.clientX - scrub.startX) > 6) {
      scrub.moved = true
      blockClickRef.current = true
    }
    if (scrub.moved) {
      e.preventDefault()
      e.stopPropagation()
    }
    setFrontFromEvent(e.currentTarget, e.clientX)
  }

  const endScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return
    const scrub = scrubRef.current
    if (!scrub || scrub.pointerId !== e.pointerId) return
    if (scrub.moved) {
      e.preventDefault()
      e.stopPropagation()
      blockClickRef.current = true
    }
    scrubRef.current = null
    setHot(false)
    setFrontIndex(defaultFrontIndex(count))
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // ignore
    }
  }

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive) return
    if (blockClickRef.current) {
      e.preventDefault()
      e.stopPropagation()
      blockClickRef.current = false
    }
  }

  if (count === 0) return null

  const activeHot = interactive && hot

  return (
    <div
      className={`discovery-preview-cards${activeHot ? ' is-hot' : ''}${interactive ? '' : ' is-static'}`}
      onPointerDown={interactive ? handlePointerDown : undefined}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerUp={interactive ? endScrub : undefined}
      onPointerCancel={interactive ? endScrub : undefined}
      onPointerEnter={
        interactive
          ? (e) => {
              if (e.pointerType === 'mouse') setHot(true)
            }
          : undefined
      }
      onPointerLeave={
        interactive
          ? (e) => {
              if (e.pointerType === 'mouse') {
                setHot(false)
                setFrontIndex(defaultFrontIndex(count))
              }
            }
          : undefined
      }
      onClickCapture={interactive ? handleClickCapture : undefined}
      role="group"
      aria-label={
        interactive
          ? `${count} video preview${count === 1 ? '' : 's'}. Hover or slide to browse.`
          : `${count} video preview${count === 1 ? '' : 's'}`
      }
    >
      {displayItems.map((item, idx) => {
        const style = fan[idx] ?? fan[fan.length - 1]
        const active = idx === frontIndex
        const motion = cardMotion(idx, frontIndex, count, activeHot)
        const rotate = style.rotate * motion.rotateFactor
        return (
          <div
            key={`${item.id}-${idx}`}
            className={`discovery-preview-card${active && activeHot ? ' is-front' : ''}`}
            style={{
              left: `${style.left}%`,
              transform: `translateX(calc(-50% + ${motion.popX}px)) translateY(calc(-50% + ${motion.popY}px)) rotate(${rotate}deg) scale(${motion.scale})`,
              zIndex: active ? 999 : style.zIndex
            }}
          >
            <PreviewCardImage item={item} />
          </div>
        )
      })}
    </div>
  )
}
