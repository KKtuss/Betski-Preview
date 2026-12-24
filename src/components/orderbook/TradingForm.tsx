import { useState, useEffect, useCallback, useMemo, useRef, useId, type PointerEvent, type KeyboardEvent } from 'react'
import { ArrowLeft, Check, Info, Pencil, Wallet, X } from 'lucide-react'
import SlideToLock from '../shared/SlideToLock'
import { BetskiTrendArrow } from '../shared/BetskiTrendArrow'
import { getWalletBalance } from '../../data/appStore'
import { requestConnect, isAuthenticated } from '../../data/sessionStore'
import { useSession } from '../../hooks/useSession'
import type { TradingFormProps } from '../../types/orderbook'
import { playSliderClick, playSfx } from '../../audio/sfx'
import { hypeStyle, usdHype } from '../../utils/amountHype'
import './TradingForm.css'

const DEFAULT_QUICK_BUY_PRESETS = ['5', '10', '25', '50', '100', '250', '500'] as const
const DEFAULT_QUICK_SELL_PRESETS = ['5', '10', '15', '25', '50', '75', '100'] as const
const QUICK_BUY_PRESETS_KEY = 'betski.quickBuyPresets.v2'
const QUICK_SELL_PRESETS_KEY = 'betski.quickSellPresets.v1'
/** 40 steps → each notch is 2.5% of wallet balance. */
const BALANCE_SLIDER_STEPS = 40
const BALANCE_SLIDER_BARS = Array.from({ length: BALANCE_SLIDER_STEPS }, (_, i) => i + 1)
/** Compact ramp icon for the amount-field slider toggle. */
const MINI_SLIDER_BARS = [28, 38, 48, 58, 70, 82, 94]

const formatCents = (price: number) => `${(price * 100).toFixed(1)}¢`
const formatUsd = (value: number) =>
  `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const formatUsdSigned = (value: number) =>
  `${value >= 0 ? '+' : ''}${formatUsd(value)}`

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

const normalizeSellPresetValue = (raw: string, fallback: string) => {
  const cleaned = raw.replace(/[^0-9.]/g, '')
  const n = parseFloat(cleaned)
  if (!Number.isFinite(n) || n <= 0) return fallback
  const clamped = Math.min(100, Math.round(n * 100) / 100)
  return Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(2)
}

const loadPresetList = (
  key: string,
  defaults: readonly string[],
  normalize: (raw: string, fallback: string) => string
): string[] => {
  const fallback = [...defaults]
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length !== defaults.length) return fallback
    return parsed.map((value, index) =>
      normalize(String(value ?? ''), defaults[index] ?? fallback[0])
    )
  } catch {
    return fallback
  }
}

const savePresetList = (key: string, presets: string[]) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(presets))
  } catch {
    /* ignore quota / private mode */
  }
}

const loadQuickBuyPresets = (): string[] =>
  loadPresetList(QUICK_BUY_PRESETS_KEY, DEFAULT_QUICK_BUY_PRESETS, normalizePresetValue)

const saveQuickBuyPresets = (presets: string[]) => savePresetList(QUICK_BUY_PRESETS_KEY, presets)

const loadQuickSellPresets = (): string[] =>
  loadPresetList(QUICK_SELL_PRESETS_KEY, DEFAULT_QUICK_SELL_PRESETS, normalizeSellPresetValue)

const saveQuickSellPresets = (presets: string[]) => savePresetList(QUICK_SELL_PRESETS_KEY, presets)

const stepFromAmount = (usd: number, maxBalance: number) => {
  if (maxBalance <= 0) return 0
  return Math.max(0, Math.min(BALANCE_SLIDER_STEPS, Math.round((usd / maxBalance) * BALANCE_SLIDER_STEPS)))
}

const amountFromStep = (step: number, maxBalance: number) => {
  if (maxBalance <= 0 || step <= 0) return 0
  if (step >= BALANCE_SLIDER_STEPS) return maxBalance
  return (maxBalance * step) / BALANCE_SLIDER_STEPS
}

/** Approx mid move vs pool depth — CFMM-style size / (2L + size). */
const estimatePriceImpactPct = (tradeUsd: number, liquidityUsd: number) => {
  if (!(tradeUsd > 0) || !(liquidityUsd > 0)) return 0
  const sideDepth = Math.max(liquidityUsd * 0.5, 50)
  return (tradeUsd / (2 * sideDepth + tradeUsd)) * 100
}

const formatImpactPct = (pct: number) => {
  if (!(pct > 0)) return '0%'
  if (pct < 0.01) return '<0.01%'
  if (pct < 1) return `${pct.toFixed(2)}%`
  if (pct < 10) return `${pct.toFixed(1)}%`
  return `${Math.round(pct)}%`
}

const TradingForm = ({
  mode,
  onBack,
  walletBalance,
  holdingShares,
  currentPrice,
  marketTitle = 'Market',
  liquidityUsd = 21400,
  priceChange24h = 0,
  avgEntry,
  onTradeExecuted,
  compact = false,
  onToggleSide
}: TradingFormProps) => {
  const session = useSession()
  const isGuest = session.status !== 'authenticated'
  const [amount, setAmount] = useState<string>('0')
  const [isLocked, setIsLocked] = useState(false)
  const releaseTimerRef = useRef<number | null>(null)
  const [tradeAction, setTradeAction] = useState<'buy' | 'sell'>('buy')
  const [amountMode, setAmountMode] = useState<'presets' | 'slider'>('presets')
  const [sellUnit, setSellUnit] = useState<'percent' | 'usd'>('percent')
  const [editingBuyPresets, setEditingBuyPresets] = useState(false)
  const [buyPresets, setBuyPresets] = useState<string[]>(() => loadQuickBuyPresets())
  const [draftBuyPresets, setDraftBuyPresets] = useState<string[]>(() => loadQuickBuyPresets())
  const [editingSellPresets, setEditingSellPresets] = useState(false)
  const [sellPresets, setSellPresets] = useState<string[]>(() => loadQuickSellPresets())
  const [draftSellPresets, setDraftSellPresets] = useState<string[]>(() => loadQuickSellPresets())
  /** Snapshot used by the balance slider — refreshed on form/slider open. */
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
  const formUid = useId().replace(/:/g, '')
  const balanceBarFillId = `tf-balance-bar-fill-${formUid}`
  const sliderIconGradId = `tf-slider-icon-grad-${formUid}`

  const isLong = mode === 'long'
  const sideLabel = isLong ? 'YES' : 'NO'
  const parsedAmount = Math.max(0, parseFloat(amount) || 0)
  const isSubmitDisabled =
    parsedAmount <= 0 || (tradeAction === 'sell' && holdingShares <= 0)
  const displayBalance = Math.max(0, walletBalance, sliderBalance)
  /** While picking a new max, the slider spans the full wallet so you can swipe any ceiling. */
  const effectiveCeiling = pickingSliderMax
    ? sliderBalance
    : sliderMaxOverride !== null
      ? Math.min(sliderBalance, sliderMaxOverride)
      : sliderBalance
  const positionUsd = Math.max(0, holdingShares * currentPrice)

  const refreshSliderBalance = useCallback(() => {
    const live = getWalletBalance()
    const next = Math.max(0, Number.isFinite(live) ? live : walletBalance)
    setSliderBalance(next)
    return next
  }, [walletBalance])

  // Trade panel opened — pull latest wallet so Max / slider match web balance.
  useEffect(() => {
    refreshSliderBalance()
  }, [refreshSliderBalance])

  // Keep slider ceiling in sync if balance changes while the form stays open.
  useEffect(() => {
    if (amountMode !== 'slider') return
    const next = Math.max(0, getWalletBalance() || walletBalance)
    setSliderBalance(next)
    setAmount((prev) => {
      const usd = parseFloat(prev)
      if (!Number.isFinite(usd) || usd <= next) return prev
      return formatAmountInput(next)
    })
  }, [walletBalance, amountMode])

  const selectTradeAction = (next: 'buy' | 'sell') => {
    if (next === tradeAction) return
    if (editingBuyPresets) {
      setEditingBuyPresets(false)
      setDraftBuyPresets(buyPresets)
    }
    if (editingSellPresets) {
      setEditingSellPresets(false)
      setDraftSellPresets(sellPresets)
    }
    setTradeAction(next)
    setAmountMode('presets')
    setSellUnit('percent')
    setAmount(next === 'sell' ? '25' : '0')
  }

  const toggleBuyPresetEditor = () => {
    if (isLocked) return
    if (editingBuyPresets) {
      const next = draftBuyPresets.map((value, index) =>
        normalizePresetValue(value, DEFAULT_QUICK_BUY_PRESETS[index] ?? '10')
      )
      setBuyPresets(next)
      setDraftBuyPresets(next)
      saveQuickBuyPresets(next)
      setEditingBuyPresets(false)
      return
    }
    setDraftBuyPresets(buyPresets)
    setEditingBuyPresets(true)
  }

  const updateDraftBuyPreset = (index: number, raw: string) => {
    setDraftBuyPresets((prev) => {
      const next = [...prev]
      next[index] = raw.replace(/[^0-9.]/g, '')
      return next
    })
  }

  const toggleSellPresetEditor = () => {
    if (isLocked) return
    if (editingSellPresets) {
      const next = draftSellPresets.map((value, index) =>
        normalizeSellPresetValue(value, DEFAULT_QUICK_SELL_PRESETS[index] ?? '25')
      )
      setSellPresets(next)
      setDraftSellPresets(next)
      saveQuickSellPresets(next)
      setEditingSellPresets(false)
      return
    }
    setDraftSellPresets(sellPresets)
    setEditingSellPresets(true)
  }

  const updateDraftSellPreset = (index: number, raw: string) => {
    setDraftSellPresets((prev) => {
      const next = [...prev]
      next[index] = raw.replace(/[^0-9.]/g, '')
      return next
    })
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

  const applyQuickAmount = (raw: string) => {
    const n = parseFloat(raw)
    if (!Number.isFinite(n) || n < 0) return
    const current = Math.max(0, parseFloat(amount) || 0)
    const next = current + n
    if (tradeAction === 'sell' && sellUnit === 'percent') {
      setAmount(formatAmountInput(Math.min(100, n)))
      return
    }
    if (tradeAction === 'sell' && sellUnit === 'usd') {
      const cap = positionUsd > 0 ? positionUsd : next
      setAmount(formatAmountInput(Math.min(next, cap)))
      return
    }
    if (tradeAction === 'buy' && displayBalance > 0) {
      setAmount(formatAmountInput(Math.min(next, displayBalance)))
      return
    }
    setAmount(formatAmountInput(next))
  }

  const toggleSellUnit = () => {
    if (tradeAction !== 'sell' || isLocked) return
    if (editingSellPresets) {
      setDraftSellPresets(sellPresets)
      setEditingSellPresets(false)
    }
    if (editingBuyPresets) {
      setDraftBuyPresets(buyPresets)
      setEditingBuyPresets(false)
    }
    if (sellUnit === 'percent') {
      const pct = Math.max(0, Math.min(100, parseFloat(amount) || 0))
      setAmount(formatAmountInput((positionUsd * pct) / 100))
      setSellUnit('usd')
      return
    }
    const usd = Math.max(0, parseFloat(amount) || 0)
    const pct = positionUsd > 0 ? Math.min(100, (usd / positionUsd) * 100) : 0
    setAmount(formatAmountInput(pct))
    setSellUnit('percent')
  }

  const toggleAmountMode = () => {
    if (tradeAction !== 'buy' || isLocked) return
    if (editingBuyPresets) {
      setDraftBuyPresets(buyPresets)
      setEditingBuyPresets(false)
    }
    if (amountMode === 'presets') {
      const bal = refreshSliderBalance()
      const usd = Math.max(0, parseFloat(amount) || 0)
      const step = stepFromAmount(Math.min(usd, bal), bal)
      setAmount(formatAmountInput(amountFromStep(step, bal)))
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
      const bal = effectiveCeiling > 0 ? effectiveCeiling : refreshSliderBalance()
      const step = Math.max(0, Math.min(BALANCE_SLIDER_STEPS, rawStep | 0))
      if (sliderTickRef.current !== step) {
        sliderTickRef.current = step
        playSliderClick()
      }
      setAmount(formatAmountInput(amountFromStep(step, bal)))
    },
    [refreshSliderBalance, effectiveCeiling]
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
    if (isLocked || effectiveCeiling <= 0) return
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
    if (isLocked || sliderBalance <= 0) return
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

  const releaseLock = useCallback(() => {
    if (compact) {
      setIsLocked(false)
      return
    }
    onBack()
  }, [compact, onBack])

  useEffect(() => {
    return () => {
      if (releaseTimerRef.current != null) window.clearTimeout(releaseTimerRef.current)
    }
  }, [])

  const handlePlaceOrder = () => {
    if (isLocked) return false
    if (!isAuthenticated()) {
      requestConnect({ kind: 'trade' })
      return false
    }
    if (tradeAction === 'buy') {
      const usdAmount = parseFloat(amount)
      if (Number.isNaN(usdAmount) || usdAmount <= 0) return false
      const liveBalance = refreshSliderBalance()
      if (usdAmount > liveBalance) return false
      const sharesAmount = usdAmount / currentPrice
      onTradeExecuted?.({ side: mode, action: 'buy', usdAmount, sharesAmount, price: currentPrice })
    } else {
      const sharesAmount =
        sellUnit === 'usd'
          ? currentPrice > 0
            ? Math.min(holdingShares, Math.max(0, parseFloat(amount) || 0) / currentPrice)
            : 0
          : (holdingShares * Math.max(0, Math.min(100, parseFloat(amount) || 0))) / 100
      if (Number.isNaN(sharesAmount) || sharesAmount <= 0) return false
      const usdAmount = sharesAmount * currentPrice
      onTradeExecuted?.({ side: mode, action: 'sell', usdAmount, sharesAmount, price: currentPrice })
    }
    setIsLocked(true)
    if (releaseTimerRef.current != null) window.clearTimeout(releaseTimerRef.current)
    releaseTimerRef.current = window.setTimeout(() => {
      releaseTimerRef.current = null
      releaseLock()
    }, 460)
    return true
  }

  const tradeMetrics = useMemo(() => {
    if (tradeAction === 'sell') {
      const sharesSold =
        sellUnit === 'usd'
          ? currentPrice > 0
            ? Math.min(holdingShares, Math.max(0, parseFloat(amount) || 0) / currentPrice)
            : 0
          : (holdingShares * Math.max(0, Math.min(100, parseFloat(amount) || 0))) / 100
      const usdProceeds = sharesSold * currentPrice
      const fees = usdProceeds * 0.0014
      const netProceeds = usdProceeds - fees
      const entry = avgEntry ?? currentPrice
      const costBasisSold = sharesSold * entry
      const realizedPnl = netProceeds - costBasisSold
      const profitPct = costBasisSold > 0 ? (realizedPnl / costBasisSold) * 100 : 0
      const positionAfter = Math.max(0, holdingShares - sharesSold)
      const remainingCost = positionAfter * entry
      const remainingMark = positionAfter * currentPrice
      const unrealizedPnl = remainingMark - remainingCost
      const unrealizedPct = remainingCost > 0 ? (unrealizedPnl / remainingCost) * 100 : 0
      return {
        shares: sharesSold,
        fees,
        estReturn: netProceeds,
        estProfit: realizedPnl,
        profitPct,
        positionAfter,
        avgEntryDisplay: entry,
        unrealizedPnl,
        unrealizedPct,
        multiplier: 0
      }
    }

    const usdAmount = Math.max(0, parseFloat(amount) || 0)
    const sharesReceive = currentPrice > 0 ? usdAmount / currentPrice : 0
    const fees = usdAmount * 0.0014
    const payoutIfWin = sharesReceive
    const estProfit = Math.max(0, payoutIfWin - usdAmount)
    const multiplier = currentPrice > 0 ? 1 / currentPrice : 0
    const profitPct = usdAmount > 0 ? (estProfit / usdAmount) * 100 : 0
    const positionAfter = holdingShares + sharesReceive
    const prevAvg = avgEntry ?? currentPrice
    const avgEntryAfter =
      holdingShares > 0
        ? (prevAvg * holdingShares + currentPrice * sharesReceive) / Math.max(positionAfter, 1e-9)
        : currentPrice
    const winPayoutAfter = positionAfter

    return {
      shares: sharesReceive,
      fees,
      estReturn: payoutIfWin,
      estProfit,
      profitPct,
      multiplier,
      positionAfter,
      avgEntryDisplay: avgEntryAfter,
      unrealizedPnl: winPayoutAfter,
      unrealizedPct: 0
    }
  }, [amount, avgEntry, currentPrice, holdingShares, sellUnit, tradeAction])

  const tradeNotionalUsd = useMemo(() => {
    if (tradeAction === 'buy') return Math.max(0, parseFloat(amount) || 0)
    if (sellUnit === 'usd') {
      return Math.min(positionUsd, Math.max(0, parseFloat(amount) || 0))
    }
    const pct = Math.max(0, Math.min(100, parseFloat(amount) || 0))
    return (positionUsd * pct) / 100
  }, [amount, positionUsd, sellUnit, tradeAction])

  const priceImpactPct = useMemo(
    () => estimatePriceImpactPct(tradeNotionalUsd, liquidityUsd),
    [liquidityUsd, tradeNotionalUsd]
  )

  const changeLabel = `${priceChange24h >= 0 ? '+' : ''}${priceChange24h.toFixed(1)}%`
  const gainLabel = formatUsdSigned(tradeMetrics.estProfit)
  const gainHype = usdHype(tradeMetrics.estProfit)
  const stakeHype =
    tradeAction === 'sell' && sellUnit === 'percent' ? 0 : usdHype(tradeNotionalUsd)
  const amountSizePx = 18 + stakeHype * 8
  const showClearBuyAmount =
    tradeAction === 'buy' &&
    !isLocked &&
    amountMode !== 'slider' &&
    !editingBuyPresets &&
    tradeNotionalUsd > 0
  const submitLabel =
    tradeAction === 'buy' ? `Buy ${sideLabel}` : `Sell ${sideLabel}`
  const profitPositive = tradeMetrics.estProfit >= 0
  const sliderPct = (sliderStep / BALANCE_SLIDER_STEPS) * 100

  const startPickingSliderMax = () => {
    if (isLocked || sliderBalance <= 0) return
    const start = Math.min(
      sliderBalance,
      Math.max(parseFloat(amount) || 0, sliderMaxOverride ?? 0) || sliderBalance
    )
    setAmount(formatAmountInput(start))
    setPickingSliderMax(true)
  }

  const commitPickedSliderMax = useCallback(() => {
    setPickingSliderMax((picking) => {
      if (!picking) return false
      const picked = Math.max(0, parseFloat(amount) || 0)
      if (picked <= 0 || picked >= sliderBalance * 0.995) {
        setSliderMaxOverride(null)
      } else {
        setSliderMaxOverride(Math.min(picked, sliderBalance))
      }
      return false
    })
  }, [amount, sliderBalance])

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

  return (
    <div
      className={`trading-form trading-form--${mode}${compact ? ' trading-form--compact' : ''}`}
    >
      <div className="trading-form__glow" aria-hidden />

      <header className="trading-form__head">
        <button
          type="button"
          className="trading-form__back"
          onClick={onBack}
          aria-label="Back"
          disabled={isLocked}
        >
          <ArrowLeft size={16} strokeWidth={2.25} />
        </button>
        <h2 className="trading-form__title">TRADE</h2>
        <button
          type="button"
          className={`trading-form__wallet${isGuest ? ' is-guest' : ''}`}
          title={isGuest ? 'Connect wallet' : 'Wallet balance'}
          onClick={() => {
            if (isGuest) requestConnect({ kind: 'trade' })
          }}
        >
          <svg width={0} height={0} aria-hidden className="trading-form__wallet-defs">
            <defs>
              <linearGradient id={`tf-wallet-sunset-${formUid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ff528c" />
                <stop offset="100%" stopColor="#ff8f32" />
              </linearGradient>
            </defs>
          </svg>
          <span className="trading-form__wallet-chip">
            <Wallet
              size={13}
              strokeWidth={2.25}
              aria-hidden
              className="trading-form__wallet-icon"
              style={{ stroke: `url(#tf-wallet-sunset-${formUid})` }}
            />
            <strong>{isGuest ? 'Connect' : formatUsd(displayBalance)}</strong>
          </span>
        </button>
        <p className="trading-form__market-name">{marketTitle}</p>
      </header>

      <div className="trading-form__scroll">
        <section className="trading-form__ticket trading-form__ticket--gain">
          <div className="trading-form__ticket-label">
            {tradeAction === 'sell' ? 'EST. P&L' : isLong ? 'IF YES' : 'IF NO'}
          </div>
          <strong
            className={`trading-form__gain-value ${profitPositive ? 'is-pos' : 'is-neg'}${
              amountBump ? ` is-bump-${amountBump % 2}` : ''
            }`}
            style={{
              ['--tf-gain-chars' as string]: String(Math.max(gainLabel.length, 4)),
              ...hypeStyle(gainHype)
            }}
          >
            {gainLabel}
          </strong>
          <span className="trading-form__gain-sub">
            {tradeAction === 'sell'
              ? `${tradeMetrics.profitPct.toFixed(0)}% vs entry`
              : `${tradeMetrics.multiplier.toFixed(1)}× payout`}
          </span>
          <div
            className={`trading-form__gain-bar${tradeAction === 'sell' ? '' : ' is-idle'}`}
            aria-hidden
          >
            <i
              style={{
                width:
                  tradeAction === 'sell'
                    ? `${Math.max(8, Math.min(100, Math.abs(tradeMetrics.profitPct)))}%`
                    : '0%'
              }}
            />
          </div>
        </section>

        <div className="trading-form__identity">
          {onToggleSide ? (
            <button
              type="button"
              className={`trading-form__side-mark trading-form__side-mark--${sideLabel.toLowerCase()} trading-form__side-mark--toggle`}
              onClick={onToggleSide}
              disabled={isLocked}
              aria-label={`Switch to ${isLong ? 'NO' : 'YES'}`}
            >
              <BetskiTrendArrow
                direction={isLong ? 'up' : 'down'}
                className="trading-form__side-mark-arrow"
              />
              <span className="trading-form__side-mark-label">{sideLabel}</span>
            </button>
          ) : (
            <div className={`trading-form__side-mark trading-form__side-mark--${sideLabel.toLowerCase()}`}>
              <BetskiTrendArrow
                direction={isLong ? 'up' : 'down'}
                className="trading-form__side-mark-arrow"
              />
              <span className="trading-form__side-mark-label">{sideLabel}</span>
            </div>
          )}
          <div className="trading-form__price-block">
            <span className="trading-form__price-eyebrow">MARKET PRICE</span>
            <div className="trading-form__price-row">
              <strong className="trading-form__price-hero">{formatCents(currentPrice)}</strong>
              <span
                className={`trading-form__change-chip ${priceChange24h >= 0 ? 'is-up' : 'is-down'}`}
              >
                <BetskiTrendArrow
                  direction={priceChange24h >= 0 ? 'up' : 'down'}
                  className="trading-form__change-arrow"
                />
                {changeLabel}
              </span>
            </div>
            <div className="trading-form__price-meta">
              <span
                className={
                  priceImpactPct >= 3
                    ? 'trading-form__impact is-hot'
                    : priceImpactPct >= 1
                      ? 'trading-form__impact is-warn'
                      : 'trading-form__impact'
                }
                title="Estimated mid move from this size vs pool depth"
              >
                Impact <strong>{formatImpactPct(priceImpactPct)}</strong>
              </span>
              <span className="trading-form__price-dot" aria-hidden>
                ·
              </span>
              <span>
                Holding <strong>{holdingShares.toFixed(2)} {sideLabel}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="trading-form__bottom-grid">
          <section
            className={`trading-form__ticket trading-form__ticket--amount${
              stakeHype > 0.04 ? ' is-glowing' : ''
            }`}
            style={{
              ['--tf-amount-size' as string]: `${amountSizePx.toFixed(2)}px`,
              ...hypeStyle(stakeHype)
            }}
          >
            <div className="trading-form__ticket-head">
              <div className="trading-form__ticket-label">
                {tradeAction === 'sell' && sellUnit === 'percent' ? 'PERCENT' : 'AMOUNT'}
              </div>
              <div className="trading-form__mode" role="tablist" aria-label="Buy or sell">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tradeAction === 'buy'}
                  className={`trading-form__mode-btn${tradeAction === 'buy' ? ' is-active' : ''}`}
                  onClick={() => selectTradeAction('buy')}
                  disabled={isLocked}
                >
                  Buy
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tradeAction === 'sell'}
                  className={`trading-form__mode-btn${tradeAction === 'sell' ? ' is-active' : ''}`}
                  onClick={() => selectTradeAction('sell')}
                  disabled={isLocked}
                >
                  Sell
                </button>
              </div>
            </div>
            <div className="trading-form__ticket-shell">
            <div className="trading-form__ticket-input">
              <span
                className={`trading-form__ticket-amount-hit${
                  amountBump ? ` is-bump-${amountBump % 2}` : ''
                }`}
              >
              {tradeAction === 'buy' ? (
                <span className="trading-form__ticket-prefix" aria-hidden>
                  $
                </span>
              ) : (
                <button
                  type="button"
                  className={`trading-form__ticket-prefix trading-form__ticket-prefix--btn${sellUnit === 'usd' ? ' is-active' : ''}`}
                  onClick={toggleSellUnit}
                  disabled={isLocked}
                  aria-pressed={sellUnit === 'usd'}
                  aria-label={
                    sellUnit === 'usd'
                      ? 'Switch to percent of position'
                      : 'Switch to dollar amount'
                  }
                  title={
                    sellUnit === 'usd' ? 'Sell as % of position' : 'Sell in dollars'
                  }
                >
                  {sellUnit === 'usd' ? '$' : '%'}
                </button>
              )}
              <div className="trading-form__ticket-value">
              <input
                type="number"
                className="trading-form__ticket-field"
                value={amount}
                style={{ width: `${Math.max(1, String(amount).length)}ch` }}
                onChange={(e) => {
                  const next = e.target.value
                  if (tradeAction === 'sell' && sellUnit === 'percent') {
                    const n = parseFloat(next)
                    if (next !== '' && !Number.isNaN(n) && n > 100) {
                      setAmount('100')
                      return
                    }
                  } else if (tradeAction === 'sell' && sellUnit === 'usd') {
                    const n = parseFloat(next)
                    if (next !== '' && !Number.isNaN(n) && n > positionUsd) {
                      setAmount(formatAmountInput(positionUsd))
                      return
                    }
                  } else if (amountMode === 'slider') {
                    const n = parseFloat(next)
                    if (next !== '' && !Number.isNaN(n) && n > sliderBalance) {
                      setAmount(formatAmountInput(sliderBalance))
                      return
                    }
                  }
                  setAmount(next)
                }}
                min={0}
                max={
                  tradeAction === 'sell'
                    ? sellUnit === 'percent'
                      ? 100
                      : positionUsd || undefined
                    : undefined
                }
                step={tradeAction === 'buy' && amountMode === 'slider' ? 'any' : undefined}
                disabled={isLocked}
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
              {showClearBuyAmount ? (
                <button
                  type="button"
                  className="trading-form__ticket-clear"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setAmount('0')}
                  disabled={isLocked}
                  aria-label="Clear buy amount"
                  title="Clear amount"
                >
                  <X size={13} strokeWidth={2.25} aria-hidden />
                </button>
              ) : null}
              {tradeAction === 'buy' && (
                <button
                  type="button"
                  className={`trading-form__ticket-slider-toggle${amountMode === 'slider' ? ' is-active' : ''}`}
                  onClick={toggleAmountMode}
                  disabled={isLocked}
                  aria-pressed={amountMode === 'slider'}
                  aria-label={
                    amountMode === 'slider'
                      ? 'Switch to preset amounts'
                      : 'Switch to balance slider'
                  }
                  title={
                    amountMode === 'slider'
                      ? 'Back to presets'
                      : 'Slide balance in 2.5% steps'
                  }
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
                      return (
                        <rect
                          key={h}
                          x={x}
                          y={100 - h}
                          width={barW}
                          height={h}
                          rx={0.08}
                        />
                      )
                    })}
                  </svg>
                </button>
              )}
              {!(tradeAction === 'buy' && amountMode === 'slider') ? (
                <button
                  type="button"
                  className="trading-form__ticket-edit"
                  onClick={
                    tradeAction === 'sell' && sellUnit === 'percent'
                      ? toggleSellPresetEditor
                      : toggleBuyPresetEditor
                  }
                  disabled={isLocked}
                  aria-label={
                    (tradeAction === 'sell' && sellUnit === 'percent' ? editingSellPresets : editingBuyPresets)
                      ? 'Save quick buy presets'
                      : 'Edit quick buy presets'
                  }
                  title={
                    (tradeAction === 'sell' && sellUnit === 'percent' ? editingSellPresets : editingBuyPresets)
                      ? 'Save presets'
                      : 'Edit presets'
                  }
                >
                  {(tradeAction === 'sell' && sellUnit === 'percent' ? editingSellPresets : editingBuyPresets) ? (
                    <Check size={14} strokeWidth={2.5} aria-hidden />
                  ) : (
                    <Pencil size={13} strokeWidth={2.25} aria-hidden />
                  )}
                </button>
              ) : null}
              </div>
            </div>
            {tradeAction === 'buy' && amountMode === 'slider' ? (
              <div className={`trading-form__balance-slider${pickingSliderMax ? ' is-picking-max' : ''}`}>
                <div
                  ref={sliderTrackRef}
                  className={`trading-form__balance-bars${isLocked || effectiveCeiling <= 0 ? ' is-disabled' : ''}`}
                  data-sheet-no-swipe
                  role="slider"
                  tabIndex={isLocked || effectiveCeiling <= 0 ? -1 : 0}
                  aria-label="Bet size as percent of balance"
                  aria-valuemin={0}
                  aria-valuemax={BALANCE_SLIDER_STEPS}
                  aria-valuenow={sliderStep}
                  aria-valuetext={`${sliderPct.toFixed(1)}% of ${sliderMaxOverride !== null ? 'cap' : 'balance'} (${formatUsd(amountFromStep(sliderStep, effectiveCeiling))})`}
                  aria-disabled={isLocked || effectiveCeiling <= 0}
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
            ) : tradeAction === 'buy' || sellUnit === 'usd' ? (
              <div className="trading-form__quick trading-form__quick--buy">
                {(editingBuyPresets ? draftBuyPresets : buyPresets).map((val, index) =>
                  editingBuyPresets ? (
                    <label key={`edit-${index}`} className="trading-form__quick-btn trading-form__quick-edit">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => updateDraftBuyPreset(index, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            toggleBuyPresetEditor()
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            setDraftBuyPresets(buyPresets)
                            setEditingBuyPresets(false)
                          }
                        }}
                        aria-label={`Preset ${index + 1} amount`}
                        disabled={isLocked}
                      />
                    </label>
                  ) : (
                    <button
                      key={`preset-${index}-${val}`}
                      type="button"
                      className={`trading-form__quick-btn${quickFlash?.key === `buy-${index}` ? ' is-pulsing' : ''}`}
                      onClick={() => {
                        playSfx('amountAdd')
                        pulseQuickBtn(`buy-${index}`)
                        pulseAmountDelta(`+${val}`)
                        applyQuickAmount(val)
                      }}
                      disabled={isLocked}
                    >
                      {renderQuickLabel(`buy-${index}`, val)}
                    </button>
                  )
                )}
              </div>
            ) : (
              <div className="trading-form__quick trading-form__quick--buy">
                {(editingSellPresets ? draftSellPresets : sellPresets).map((val, index) =>
                  editingSellPresets ? (
                    <label key={`sell-edit-${index}`} className="trading-form__quick-btn trading-form__quick-edit">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => updateDraftSellPreset(index, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            toggleSellPresetEditor()
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            setDraftSellPresets(sellPresets)
                            setEditingSellPresets(false)
                          }
                        }}
                        aria-label={`Sell preset ${index + 1} percent`}
                        disabled={isLocked}
                      />
                    </label>
                  ) : (
                    <button
                      key={`sell-preset-${index}-${val}`}
                      type="button"
                      className={`trading-form__quick-btn${quickFlash?.key === `sell-${index}` ? ' is-pulsing' : ''}`}
                      onClick={() => {
                        playSfx('amountAdd')
                        pulseQuickBtn(`sell-${index}`)
                        applyQuickAmount(val)
                      }}
                      disabled={isLocked}
                    >
                      {renderQuickLabel(`sell-${index}`, `${val}%`)}
                    </button>
                  )
                )}
              </div>
            )}
            </div>
          </section>
        </div>

        <section className="trading-form__sheet">
          <div className="trading-form__sheet-head">ORDER REVIEW</div>
          {tradeAction === 'sell' ? (
            <>
              <div className="trading-form__sheet-row">
                <span>You sell</span>
                <strong>
                  {tradeMetrics.shares.toFixed(2)} {sideLabel}
                </strong>
              </div>
              <div className="trading-form__sheet-row">
                <span>Sale price</span>
                <strong>{formatCents(currentPrice)}</strong>
              </div>
              <div className="trading-form__sheet-row">
                <span className="trading-form__sheet-label">
                  Fees <Info size={11} aria-hidden />
                </span>
                <strong>{formatUsd(tradeMetrics.fees)}</strong>
              </div>
              <div className="trading-form__sheet-row">
                <span>You receive</span>
                <strong>{formatUsd(tradeMetrics.estReturn)}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="trading-form__sheet-row">
                <span>You receive</span>
                <strong>
                  {tradeMetrics.shares.toFixed(2)} {sideLabel}
                </strong>
              </div>
              <div className="trading-form__sheet-row">
                <span>Avg. price</span>
                <strong>{formatCents(currentPrice)}</strong>
              </div>
              <div className="trading-form__sheet-row">
                <span className="trading-form__sheet-label">
                  Fees <Info size={11} aria-hidden />
                </span>
                <strong>{formatUsd(tradeMetrics.fees)}</strong>
              </div>
              <div className="trading-form__sheet-row">
                <span>Est. return (if {sideLabel})</span>
                <strong>{formatUsd(tradeMetrics.estReturn)}</strong>
              </div>
            </>
          )}
        </section>

        <section className="trading-form__sheet">
          <div className="trading-form__sheet-head">POSITION AFTER</div>
          <div className="trading-form__sheet-row">
            <span>Position</span>
            <strong>
              {tradeMetrics.positionAfter.toFixed(2)} {sideLabel}
            </strong>
          </div>
          <div className="trading-form__sheet-row">
            <span>Avg. entry</span>
            <strong>{formatCents(tradeMetrics.avgEntryDisplay)}</strong>
          </div>
          <div className="trading-form__sheet-row trading-form__sheet-row--accent">
            {tradeAction === 'sell' ? (
              <>
                <span className="trading-form__sheet-label">
                  Open P&amp;L <Info size={11} aria-hidden />
                </span>
                <strong>
                  {formatUsdSigned(tradeMetrics.unrealizedPnl)} ({tradeMetrics.unrealizedPct.toFixed(1)}%)
                </strong>
              </>
            ) : (
              <>
                <span>If {sideLabel} wins</span>
                <strong>{formatUsd(tradeMetrics.unrealizedPnl)}</strong>
              </>
            )}
          </div>
        </section>
      </div>

      <footer className="trading-form__footer" data-sheet-no-swipe>
        <SlideToLock
          tone={isLong ? 'yes' : 'no'}
          label={submitLabel}
          disabled={isSubmitDisabled || isLocked}
          committed={isLocked}
          onConfirm={handlePlaceOrder}
        />
      </footer>
    </div>
  )
}

export default TradingForm
