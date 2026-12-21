import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import './SlideToLock.css'

type SlideToLockProps = {
  label: string
  armedLabel?: string
  disabled?: boolean
  committed?: boolean
  tone?: 'yes' | 'no' | 'brand'
  onConfirm: () => void | boolean
}

/** Commit only once the thumb is against the end of the track. */
const END_SLOP_PX = 8
const SUCCESS_HOLD_MS = 380

const readToken = (el: HTMLElement, name: string, fallback: number) => {
  const raw = getComputedStyle(el).getPropertyValue(name).trim()
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) ? value : fallback
}

export const SlideToLock = ({
  label,
  armedLabel,
  disabled = false,
  committed = false,
  tone = 'yes',
  onConfirm
}: SlideToLockProps) => {
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const confirmedRef = useRef(false)
  const originXRef = useRef(0)
  const movedRef = useRef(false)
  const holdTimerRef = useRef<number | null>(null)
  const committedRef = useRef(committed)
  const [dragging, setDragging] = useState(false)
  const [done, setDone] = useState(committed)
  const [progress, setProgress] = useState(committed ? 1 : 0)
  committedRef.current = committed

  useEffect(() => {
    return () => {
      if (holdTimerRef.current != null) window.clearTimeout(holdTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (committed) {
      setProgress(1)
      setDone(true)
      return
    }
    if (!draggingRef.current) {
      confirmedRef.current = false
      setProgress(0)
      setDone(false)
    }
  }, [committed, disabled])

  const metrics = () => {
    const track = trackRef.current
    if (!track) return { inset: 4, thumb: 46, travel: 1 }
    const inset = readToken(track, '--sl-inset', 4)
    const thumb = readToken(track, '--sl-thumb', 46)
    return { inset, thumb, travel: Math.max(1, track.clientWidth - thumb - inset * 2) }
  }

  const setFromClientX = (clientX: number) => {
    const track = trackRef.current
    if (!track) return { value: 0, travel: 1 }
    const { inset, travel } = metrics()
    const x = clientX - track.getBoundingClientRect().left - inset
    return { value: Math.max(0, Math.min(1, x / travel)), travel }
  }

  const reachedEnd = (value: number, travel: number) => value >= 1 - END_SLOP_PX / travel

  const settle = useCallback(() => {
    if (disabled || committed || confirmedRef.current) return
    confirmedRef.current = true
    draggingRef.current = false
    setDragging(false)
    const accepted = onConfirm()
    if (accepted === false) {
      confirmedRef.current = false
      setDone(false)
      setProgress(0)
      return
    }
    setDone(true)
    setProgress(1)
    if (holdTimerRef.current != null) window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null
      if (committedRef.current) return
      confirmedRef.current = false
      setDone(false)
      setProgress(0)
    }, SUCCESS_HOLD_MS)
  }, [committed, disabled, onConfirm])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || committed || confirmedRef.current) return
    e.stopPropagation()
    e.preventDefault()
    draggingRef.current = true
    movedRef.current = false
    originXRef.current = e.clientX
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    setProgress(setFromClientX(e.clientX).value)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled || committed) return
    e.stopPropagation()
    if (Math.abs(e.clientX - originXRef.current) > 12) movedRef.current = true
    const { value, travel } = setFromClientX(e.clientX)
    if (movedRef.current && reachedEnd(value, travel)) {
      settle()
      return
    }
    setProgress(value)
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    e.stopPropagation()
    const { value, travel } = setFromClientX(e.clientX)
    const moved = movedRef.current
    draggingRef.current = false
    setDragging(false)
    if (moved && reachedEnd(value, travel)) {
      settle()
      return
    }
    setProgress(0)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || committed) return
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight' || e.key === 'End') {
      e.preventDefault()
      settle()
    }
  }

  const shownLabel = done && armedLabel ? armedLabel : label

  return (
    <div
      ref={trackRef}
      className={`slide-lock slide-lock--${tone}${disabled ? ' is-disabled' : ''}${committed ? ' is-committed' : ''}${done ? ' is-done' : ''}${dragging ? ' is-dragging' : ''}`}
      style={{ ['--sl-p' as string]: progress }}
      data-sheet-no-swipe
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-disabled={disabled || committed}
      tabIndex={disabled || committed ? -1 : 0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <div className="slide-lock__fill" />
      <span className="slide-lock__label">{shownLabel}</span>
      <div className="slide-lock__thumb">
        <ChevronRight size={20} strokeWidth={2.6} />
      </div>
      <span className="slide-lock__check" aria-hidden>
        <Check size={20} strokeWidth={2.8} />
      </span>
    </div>
  )
}

export default SlideToLock
