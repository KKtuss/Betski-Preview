import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatCompactUsd } from '../utils/formatCompact'
import type { FillAnyTopUp } from '../utils/wagerFills'
import './FillAnyTopUpOverlay.css'

export type FillAnyTopUpKind = 'line' | 'promo'

export type FillAnyTopUpPrompt = FillAnyTopUp & {
  side: 'YES' | 'NO'
  kind: FillAnyTopUpKind
  lineOdds?: number
  targetId?: string
}

export type FillAnyTopUpCardProps = {
  prompt: FillAnyTopUpPrompt
  onKeep: () => void
  onBump: () => void
  variant?: 'inline' | 'sheet'
}

export const fillAnyTopUpTitle = (prompt: FillAnyTopUpPrompt) => {
  const bumpLabel = formatCompactUsd(prompt.remaining)
  if (prompt.kind === 'promo') return `${bumpLabel} to lock this wager`
  const line = prompt.lineOdds != null ? `${prompt.lineOdds}¢ ${prompt.side}` : prompt.side
  return `${bumpLabel} to lock ${line}`
}

export const FillAnyTopUpCard = ({
  prompt,
  onKeep,
  onBump,
  variant = 'inline'
}: FillAnyTopUpCardProps) => {
  const keepLabel = formatCompactUsd(prompt.amount)
  const bumpLabel = formatCompactUsd(prompt.remaining)
  return (
    <div
      className={`fill-any-topup-sheet fill-any-topup-sheet--${variant} fill-any-topup-sheet--${prompt.side.toLowerCase()}`}
      role="dialog"
      aria-label="Top up to lock this fill"
    >
      <div className="fill-any-topup-head">
        <span className="fill-any-topup-kicker">Almost filled</span>
        <strong className="fill-any-topup-title">{fillAnyTopUpTitle(prompt)}</strong>
      </div>
      <div className="fill-any-topup-actions">
        <button type="button" className="fill-any-topup-btn fill-any-topup-btn--keep" onClick={onKeep}>
          Keep {keepLabel}
        </button>
        <button type="button" className="fill-any-topup-btn fill-any-topup-btn--bump" onClick={onBump}>
          Fill {bumpLabel}
        </button>
      </div>
    </div>
  )
}

type FillAnyTopUpOverlayProps = FillAnyTopUpCardProps & {
  onDismiss: () => void
}

/** Full-screen fallback when the prompt is not inlined into a panel. */
const FillAnyTopUpOverlay = ({ prompt, onKeep, onBump, onDismiss }: FillAnyTopUpOverlayProps) => {
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onDismiss])

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (sheetRef.current?.contains(e.target as Node)) return
      onDismiss()
    }
    const t = window.setTimeout(() => document.addEventListener('pointerdown', onDown), 220)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [onDismiss])

  return createPortal(
    <div className="fill-any-topup-overlay" onClick={onDismiss}>
      <div ref={sheetRef} onClick={(e) => e.stopPropagation()}>
        <FillAnyTopUpCard prompt={prompt} onKeep={onKeep} onBump={onBump} variant="sheet" />
      </div>
    </div>,
    document.body
  )
}

export default FillAnyTopUpOverlay
