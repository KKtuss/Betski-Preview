import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { Check, Pencil, X } from 'lucide-react'
import { getWalletBalance } from '../../data/appStore'
import { playSliderClick, playSfx } from '../../audio/sfx'
import { hypeStyle, usdHype } from '../../utils/amountHype'
import './TradingForm.css'

const DEFAULT_QUICK_BUY_PRESETS = ['5', '10', '25', '50', '100', '250', '500'] as const
const QUICK_BUY_PRESETS_KEY = 'betski.quickBuyPresets.v2'
const BALANCE_SLIDER_STEPS = 40
const BALANCE_SLIDER_BARS = Array.from({ length: BALANCE_SLIDER_STEPS }, (_, i) => i + 1)
const MINI_SLIDER_BARS = [28, 38, 48, 58, 70, 82, 94]

const formatUsd = (value: number) =>
  `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const formatAmountInput = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '0'
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

const normalizePresetValue = (raw: string, fallback: string) => {
  const cleaned = raw.replace(/[^0-9.]/g, '')
  const n = parseFloat(cleaned)
  if (!Number.isFinite(n) || n <= 0) return fallback
  const rounded = Math.round(n * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

const loadQuickBuyPresets = (): string[] => {
  const fallback = [...DEFAULT_QUICK_BUY_PRESETS]
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(QUICK_BUY_PRESETS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length !== fallback.length) return fallback
    return parsed.map((value, index) =>
      normalizePresetValue(String(value ?? ''), fallback[index] ?? fallback[0])
    )
  } catch {
    return fallback
  }
}

const saveQuickBuyPresets = (presets: string[]) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(QUICK_BUY_PRESETS_KEY, JSON.stringify(presets))
  } catch {
    /* ignore quota / private mode */
  }
}

const stepFromAmount = (usd: number, maxBalance: number) => {
  if (maxBalance <= 0) return 0
  return Math.max(0, Math.min(BALANCE_SLIDER_STEPS, Math.round((usd / maxBalance) * BALANCE_SLIDER_STEPS)))
}

const amountFromStep = (step: number, maxBalance: number) => {
  if (maxBalance <= 0 || step <= 0) return 0
  if (step >= BALANCE_SLIDER_STEPS) return maxBalance
  return (maxBalance * step) / BALANCE_SLIDER_STEPS
}

export type TradeAmountTicketProps = {
  amount: string
  onAmountChange: (next: string) => void
  walletBalance: number
  head: ReactNode
  disabled?: boolean
  readOnly?: boolean
  chipsLocked?: boolean
  maxAmount?: number
  onQuickAmount?: (value: number) => void
  className?: string
}

export const TradeAmountTicket = ({
  amount,
  onAmountChange,
  walletBalance,
  head,
  disabled = false,
  readOnly = false,
  chipsLocked = false,
  maxAmount,
  onQuickAmount,
  className
}: TradeAmountTicketProps) => {
  const formUid = useId().replace(/:/g, '')
  const balanceBarFillId = `tf-wager-bar-fill-${formUid}`
  const sliderIconGradId = `tf-wager-slider-icon-grad-${formUid}`
  const [amountMode, setAmountMode] = useState<'presets' | 'slider'>('presets')
  const [editingPresets, setEditingPresets] = useState(false)
  const [buyPresets, setBuyPresets] = useState<string[]>(() => loadQuickBuyPresets())
  const [draftBuyPresets, setDraftBuyPresets] = useState<string[]>(() => loadQuickBuyPresets())
  const [sliderBalance, setSliderBalance] = useState(() =>
    Math.max(0, getWalletBalance() || walletBalance)
  )
  const sliderTrackRef = useRef<HTMLDivElement>(null)
  const sliderDraggingRef = useRef(false)
  const sliderTickRef = useRef<number | null>(null)
  const [sliderMaxOverride, setSliderMaxOverride] = useState<number | null>(null)
  const [pickingSliderMax, setPickingSliderMax] = useState(false)
  const sliderMaxEdgeRef = useRef<HTMLSpanElement>(null)
  const [quickFlash, setQuickFlash] = useState<{ key: string; n: number } | null>(null)
  const amountDeltaSeq = useRef(0)
  const [amountDeltas, setAmountDeltas] = useState<{ id: number; text: string }[]>([])
  const [amountBump, setAmountBump] = useState(0)

  const ceiling = Math.max(
    0,
    Math.min(Math.max(0, walletBalance, sliderBalance), maxAmount ?? Number.POSITIVE_INFINITY)
  )
  /** While picking a new max, the slider spans the full ceiling so you can swipe any cap. */
  const effectiveCeiling = pickingSliderMax
    ? ceiling
    : sliderMaxOverride !== null
      ? Math.min(ceiling, sliderMaxOverride)
      : ceiling

  const refreshSliderBalance = useCallback(() => {
    const live = getWalletBalance()
    const next = Math.max(0, Number.isFinite(live) ? live : walletBalance)
    setSliderBalance(next)
    return next
  }, [walletBalance])

  useEffect(() => {
    refreshSliderBalance()
  }, [refreshSliderBalance])

  useEffect(() => {
    if (chipsLocked && amountMode === 'slider') setAmountMode('presets')
  }, [amountMode, chipsLocked])

  useEffect(() => {
    if (amountMode !== 'slider') return
    const next = Math.max(0, getWalletBalance() || walletBalance)
    setSliderBalance(next)
  }, [walletBalance, amountMode])

  const applyAmount = (value: number) => {
    const capped = Math.max(0, Math.min(value, ceiling > 0 ? ceiling : value))
    onAmountChange(formatAmountInput(capped))
  }

  const pulseQuickBtn = (key: string) => {
    setQuickFlash((prev) => ({ key, n: (prev?.n ?? 0) + 1 }))
  }

  const pulseAmountDelta = (text: string) => {
    const id = ++amountDeltaSeq.current
    setAmountDeltas((prev) => [...prev, { id, text }].slice(-3))
    setAmountBump(id)
  }

  const renderQuickLabel = (key: string, text: string) => {
    const pulse = quickFlash?.key === key ? quickFlash.n : 0
    return (
      <span key={pulse} className={pulse ? 'trading-form__quick-hit' : undefined}>
        <span
          className="trading-form__quick-label"
          onAnimationEnd={(event) => {
            if (event.animationName !== 'tf-quick-label') return
            setQuickFlash((prev) => (prev?.key === key && prev.n === pulse ? null : prev))
          }}
        >
          {text}
        </span>
      </span>
    )
  }

  const togglePresetEditor = () => {
    if (disabled || chipsLocked) return
    if (editingPresets) {
      const next = draftBuyPresets.map((value, index) =>
        normalizePresetValue(value, DEFAULT_QUICK_BUY_PRESETS[index] ?? '10')
      )
      setBuyPresets(next)
      setDraftBuyPresets(next)
      saveQuickBuyPresets(next)
      setEditingPresets(false)
      return
    }
    setDraftBuyPresets(buyPresets)
    setEditingPresets(true)
  }

  const toggleAmountMode = () => {
    if (disabled || chipsLocked || readOnly) return
    if (editingPresets) {
      setDraftBuyPresets(buyPresets)
      setEditingPresets(false)
    }
    if (amountMode === 'presets') {
      const bal = refreshSliderBalance()
      const cap = Math.min(bal, maxAmount ?? bal)
      const usd = Math.max(0, parseFloat(amount) || 0)
      const step = stepFromAmount(Math.min(usd, cap), cap)
      applyAmount(amountFromStep(step, cap))
      setAmountMode('slider')
      return
    }
    setAmountMode('presets')
    setPickingSliderMax(false)
  }

  const sliderStep = useMemo(() => {
    const usd = Math.max(0, parseFloat(amount) || 0)
    return stepFromAmount(usd, effectiveCeiling)
  }, [amount, effectiveCeiling])

  useEffect(() => {
    if (!sliderDraggingRef.current) sliderTickRef.current = sliderStep
  }, [sliderStep])

  const handleSliderChange = useCallback(
    (rawStep: number) => {
      if (chipsLocked || readOnly || disabled) return
      const cap = effectiveCeiling > 0 ? effectiveCeiling : Math.min(Math.max(0, getWalletBalance() || walletBalance), maxAmount ?? Number.POSITIVE_INFINITY)
      const step = Math.max(0, Math.min(BALANCE_SLIDER_STEPS, rawStep | 0))
      if (sliderTickRef.current !== step) {
        sliderTickRef.current = step
        playSliderClick()
      }
      onAmountChange(formatAmountInput(amountFromStep(step, cap)))
    },
    [chipsLocked, disabled, effectiveCeiling, maxAmount, onAmountChange, readOnly, walletBalance]
  )

  const stepFromPointer = useCallback((clientX: number) => {
    const track = sliderTrackRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = (clientX - rect.left) / rect.width
    return Math.max(0, Math.min(BALANCE_SLIDER_STEPS, Math.round(ratio * BALANCE_SLIDER_STEPS)))
  }, [])

  const onSliderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || chipsLocked || readOnly || effectiveCeiling <= 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    sliderDraggingRef.current = true
    handleSliderChange(stepFromPointer(e.clientX))
  }

  const onSliderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!sliderDraggingRef.current) return
    e.stopPropagation()
    handleSliderChange(stepFromPointer(e.clientX))
  }

  const onSliderPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!sliderDraggingRef.current) return
    e.stopPropagation()
    sliderDraggingRef.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const onSliderKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || chipsLocked || readOnly || ceiling <= 0) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      handleSliderChange(sliderStep + 1)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      handleSliderChange(sliderStep - 1)
    } else if (e.key === 'Home') {
      e.preventDefault()
      handleSliderChange(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      handleSliderChange(BALANCE_SLIDER_STEPS)
    }
  }

  const sliderPct = effectiveCeiling > 0 ? (sliderStep / BALANCE_SLIDER_STEPS) * 100 : 0
  const showSlider = amountMode === 'slider' && !chipsLocked

  const startPickingSliderMax = () => {
    if (disabled || chipsLocked || readOnly || ceiling <= 0) return
    const start = Math.min(
      ceiling,
      Math.max(parseFloat(amount) || 0, sliderMaxOverride ?? 0) || ceiling
    )
    onAmountChange(formatAmountInput(start))
    setPickingSliderMax(true)
  }

  const commitPickedSliderMax = useCallback(() => {
    setPickingSliderMax((picking) => {
      if (!picking) return false
      const picked = Math.max(0, parseFloat(amount) || 0)
      if (picked <= 0 || picked >= ceiling * 0.995) {
        setSliderMaxOverride(null)
      } else {
        setSliderMaxOverride(Math.min(picked, ceiling))
      }
      return false
    })
  }, [amount, ceiling])

  useEffect(() => {
    if (!pickingSliderMax) return
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (sliderTrackRef.current?.contains(target)) return
      if (sliderMaxEdgeRef.current?.contains(target)) return
      commitPickedSliderMax()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [pickingSliderMax, commitPickedSliderMax])

  const inputLocked = disabled || readOnly || chipsLocked
  const stakeUsd = Math.max(0, parseFloat(amount) || 0)
  const showClearAmount =
    !inputLocked && !editingPresets && amountMode !== 'slider' && stakeUsd > 0

  const clearAmount = () => {
    onAmountChange('0')
  }
  const stakeHype = usdHype(stakeUsd)
  const amountSizePx = 18 + stakeHype * 8

  return (
    <section
      className={`trading-form__ticket trading-form__ticket--amount${
        stakeHype > 0.04 ? ' is-glowing' : ''
      }${className ? ` ${className}` : ''}`}
      style={{
        ['--tf-amount-size' as string]: `${amountSizePx.toFixed(2)}px`,
        ['--tf-amount-row' as string]: '40px',
        ...hypeStyle(stakeHype)
      }}
    >
      <div className="trading-form__ticket-head">{head}</div>
      <div className="trading-form__ticket-shell">
        <div className="trading-form__ticket-input">
          <span
            className={`trading-form__ticket-amount-hit${
              amountBump ? ` is-bump-${amountBump % 2}` : ''
            }`}
          >
          <span className="trading-form__ticket-prefix" aria-hidden>
            $
          </span>
          <div className="trading-form__ticket-value">
          <input
            type="number"
            className="trading-form__ticket-field"
            value={amount}
            style={{ width: `${Math.max(1, String(amount).length)}ch` }}
            readOnly={inputLocked}
            onChange={(e) => {
              if (inputLocked) return
              const next = e.target.value
              const n = parseFloat(next)
              if (next !== '' && !Number.isNaN(n) && ceiling > 0 && n > ceiling) {
                onAmountChange(formatAmountInput(ceiling))
                return
              }
              onAmountChange(next)
            }}
            min={0}
            max={ceiling > 0 ? ceiling : undefined}
            step={showSlider ? 'any' : undefined}
            disabled={disabled}
          />
          {amountDeltas.length > 0 ? (
            <span className="trading-form__ticket-delta-anchor" aria-hidden>
              <span className="trading-form__ticket-delta-sizer">{amount}</span>
              <span className="trading-form__ticket-delta-stack">
                {amountDeltas.map((delta, index) => (
                  <span
                    key={delta.id}
                    className="trading-form__ticket-delta"
                    style={{
                      ['--tf-delta-rise' as string]: amountDeltas.length - 1 - index
                    }}
                    onAnimationEnd={(event) => {
                      if (event.animationName !== 'tf-amount-delta') return
                      setAmountDeltas((prev) => prev.filter((item) => item.id !== delta.id))
                    }}
                  >
                    {delta.text}
                  </span>
                ))}
              </span>
            </span>
          ) : null}
          </div>
          </span>
          <div className="trading-form__ticket-input-actions">
            {!chipsLocked && amountMode !== 'slider' && showClearAmount ? (
              <button
                type="button"
                className="trading-form__ticket-clear"
                onPointerDown={(e) => e.preventDefault()}
                onClick={clearAmount}
                disabled={disabled}
                aria-label="Clear buy amount"
                title="Clear amount"
              >
                <X size={13} strokeWidth={2.25} aria-hidden />
              </button>
            ) : null}
            {!chipsLocked ? (
              <button
                type="button"
                className={`trading-form__ticket-slider-toggle${amountMode === 'slider' ? ' is-active' : ''}${
                  Math.max(0, parseFloat(amount) || 0) <= 0 ? ' is-empty' : ''
                }`}
                onClick={toggleAmountMode}
                disabled={disabled}
                aria-pressed={amountMode === 'slider'}
                aria-label={
                  amountMode === 'slider' ? 'Switch to preset amounts' : 'Switch to balance slider'
                }
                title={amountMode === 'slider' ? 'Back to presets' : 'Slide balance in 2.5% steps'}
              >
                <svg
                  className="trading-form__ticket-slider-mini"
                  viewBox={`0 0 ${MINI_SLIDER_BARS.length} 100`}
                  preserveAspectRatio="none"
                  aria-hidden
                  style={{ ['--tf-slider-icon-fill' as string]: `url(#${sliderIconGradId})` }}
                >
                  <defs>
                    <linearGradient
                      id={sliderIconGradId}
                      gradientUnits="userSpaceOnUse"
                      x1="0"
                      y1="0"
                      x2={MINI_SLIDER_BARS.length}
                      y2="100"
                    >
                      <stop offset="0%" stopColor="#ff9966" />
                      <stop offset="100%" stopColor="#ff5e62" />
                    </linearGradient>
                  </defs>
                  {MINI_SLIDER_BARS.map((h, index) => {
                    const barW = 0.42
                    const x = index + (1 - barW) / 2
                    return <rect key={h} x={x} y={100 - h} width={barW} height={h} rx={0.08} />
                  })}
                </svg>
              </button>
            ) : null}
            {!chipsLocked && amountMode !== 'slider' ? (
              <>
                <button
                  type="button"
                  className="trading-form__ticket-edit"
                  onClick={togglePresetEditor}
                  disabled={disabled}
                  aria-label={editingPresets ? 'Save quick buy presets' : 'Edit quick buy presets'}
                  title={editingPresets ? 'Save presets' : 'Edit presets'}
                >
                  {editingPresets ? (
                    <Check size={14} strokeWidth={2.5} aria-hidden />
                  ) : (
                    <Pencil size={13} strokeWidth={2.25} aria-hidden />
                  )}
                </button>
              </>
            ) : null}
          </div>
        </div>

        {showSlider ? (
          <div className={`trading-form__balance-slider${pickingSliderMax ? ' is-picking-max' : ''}`}>
            <div
              ref={sliderTrackRef}
              className={`trading-form__balance-bars${disabled || effectiveCeiling <= 0 ? ' is-disabled' : ''}${
                sliderStep <= 0 ? ' is-empty' : ''
              }`}
              data-sheet-no-swipe
              role="slider"
              tabIndex={disabled || effectiveCeiling <= 0 ? -1 : 0}
              aria-label="Bet size as percent of balance"
              aria-valuemin={0}
              aria-valuemax={BALANCE_SLIDER_STEPS}
              aria-valuenow={sliderStep}
              aria-valuetext={`${sliderPct.toFixed(1)}% of ${sliderMaxOverride !== null ? 'cap' : 'balance'} (${formatUsd(amountFromStep(sliderStep, effectiveCeiling))})`}
              aria-disabled={disabled || effectiveCeiling <= 0}
              onPointerDown={onSliderPointerDown}
              onPointerMove={onSliderPointerMove}
              onPointerUp={onSliderPointerUp}
              onPointerCancel={onSliderPointerUp}
              onKeyDown={onSliderKeyDown}
            >
              <svg
                className="trading-form__balance-bars-svg"
                viewBox={`0 0 ${BALANCE_SLIDER_STEPS} 100`}
                preserveAspectRatio="none"
                aria-hidden
              >
                <defs>
                  <linearGradient id={balanceBarFillId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffb080" />
                    <stop offset="55%" stopColor="#ff9966" />
                    <stop offset="100%" stopColor="#ff5e62" />
                  </linearGradient>
                </defs>
                {BALANCE_SLIDER_BARS.map((step) => {
                  const active = sliderStep >= step
                  const h = 28 + ((step - 1) / (BALANCE_SLIDER_STEPS - 1)) * 72
                  const barW = 0.28
                  const x = step - 1 + (1 - barW) / 2
                  return (
                    <rect
                      key={step}
                      className={`trading-form__balance-bar${active ? ' is-active' : ''}${sliderStep === step ? ' is-head' : ''}`}
                      x={x}
                      y={100 - h}
                      width={barW}
                      height={h}
                      rx={0.06}
                      style={{
                        fill: active ? `url(#${balanceBarFillId})` : 'rgba(255, 255, 255, 0.16)'
                      }}
                    />
                  )
                })}
              </svg>
            </div>
            <div className="trading-form__balance-slider-meta">
              <span className="trading-form__balance-slider-edge trading-form__balance-slider-edge--start">0%</span>
              <strong>{sliderPct.toFixed(1)}%</strong>
              <span
                ref={sliderMaxEdgeRef}
                className="trading-form__balance-slider-edge trading-form__balance-slider-edge--end"
              >
                {pickingSliderMax ? (
                  <button
                    type="button"
                    className="trading-form__max-btn trading-form__max-btn--picking"
                    onClick={commitPickedSliderMax}
                    title="Confirm max"
                  >
                    ${Math.round(Math.max(0, parseFloat(amount) || 0)).toLocaleString()}
                  </button>
                ) : sliderMaxOverride !== null ? (
                  <span className="trading-form__max-wrap">
                    <button
                      type="button"
                      className="trading-form__max-btn trading-form__max-btn--custom"
                      onClick={startPickingSliderMax}
                      title="Swipe to set a new max"
                    >
                      ${Math.round(effectiveCeiling).toLocaleString()}
                    </button>
                    <button
                      type="button"
                      className="trading-form__max-clear"
                      onClick={() => setSliderMaxOverride(null)}
                      aria-label="Remove max"
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="trading-form__max-btn"
                    onClick={startPickingSliderMax}
                    title="Swipe the slider to set a custom maximum"
                  >
                    Max
                  </button>
                )}
              </span>
            </div>
          </div>
        ) : (
          <div className={`trading-form__quick trading-form__quick--buy${chipsLocked ? ' is-dimmed' : ''}`}>
            {(editingPresets ? draftBuyPresets : buyPresets).map((val, index) =>
              editingPresets ? (
                <label key={`edit-${index}`} className="trading-form__quick-btn trading-form__quick-edit">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={val}
                    onChange={(e) => {
                      setDraftBuyPresets((prev) => {
                        const next = [...prev]
                        next[index] = e.target.value.replace(/[^0-9.]/g, '')
                        return next
                      })
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        togglePresetEditor()
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        setDraftBuyPresets(buyPresets)
                        setEditingPresets(false)
                      }
                    }}
                    aria-label={`Preset ${index + 1} amount`}
                    disabled={disabled}
                  />
                </label>
              ) : (
                <button
                  key={`preset-${index}-${val}`}
                  type="button"
                  className={`trading-form__quick-btn${quickFlash?.key === `buy-${index}` ? ' is-pulsing' : ''}`}
                  onClick={() => {
                    const n = parseFloat(val)
                    if (!Number.isFinite(n) || n < 0) return
                    playSfx('amountAdd')
                    pulseQuickBtn(`buy-${index}`)
                    pulseAmountDelta(`+${val}`)
                    const next = (parseFloat(amount) || 0) + n
                    if (onQuickAmount) {
                      onQuickAmount(next)
                      return
                    }
                    applyAmount(next)
                  }}
                  disabled={disabled || chipsLocked}
                >
                  {renderQuickLabel(`buy-${index}`, val)}
                </button>
              )
            )}
          </div>
        )}
      </div>
    </section>
  )
}
