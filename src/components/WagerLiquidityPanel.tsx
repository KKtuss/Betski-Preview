import { useMemo, useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { Send } from 'lucide-react'
import { useKeyboardPinnedStyle } from '../hooks/useKeyboardPinnedStyle'
import type { OpenBet, Wager, WagerFill } from '../types/discovery'
import { CURRENT_USER_HANDLE } from '../data/appStore'
import {
  loadHoldersNotes,
  setHolderThesis,
  subscribeHoldersNotes
} from '../data/holdersNotesStore'
import { PROFILE_AVATARS } from '../data/profileRegistry'
import { hypeStyle, usdHype } from '../utils/amountHype'
import { getFillAnyTopUp, getSelectedLineFills, coverStake, oddsForSide, resolveQuickBuy } from '../utils/wagerFills'
import { FillAnyTopUpCard, type FillAnyTopUpPrompt } from './FillAnyTopUpOverlay'
import { TradeAmountTicket } from './orderbook/TradeAmountTicket'
import VsMark from './icons/VsMark'
import SlideToLock from './shared/SlideToLock'
import { useMarketSwipe } from './MarketSwipeFrame'
import './WagerLiquidityPanel.css'
import './Panel.css'

type WagerLiquidityPanelProps = {
  wager: Wager
  selectedOdds: number
  fillTarget?: OpenBet
  fills: WagerFill[]
  /** Highlight this book fill when opening from a notification. */
  focusFillId?: string
  focusHandle?: string
  focusSide?: 'YES' | 'NO'
  walletBalance: number
  initialAmount?: number
  activeMode: 'orderbook' | 'long' | 'short' | 'share'
  onBack: () => void
  onSelectSide?: (side: 'yes' | 'no') => void
  onExecuteTrade: (params: {
    marketId: string
    marketName: string
    side: 'yes' | 'no'
    usdAmount: number
    price: number
    matchFillId?: string
    autoMatch?: boolean
    skipFillSfx?: boolean
  }) => void
  compact?: boolean
  /** Skip mount fade when parent MarketSwipeFrame already owns the hop. */
  suppressMountMotion?: boolean
  shareTargets?: Array<{
    id: string
    title: string
    kind: 'dm' | 'group'
    avatar?: string
    members?: string[]
  }>
  onShareWager?: (params: {
    chatId: string
    side: 'YES' | 'NO'
    stake: number
  }) => void
}

type WagerOpponent = {
  id: string
  side: 'YES' | 'NO'
  username: string
  avatar: string
  wagered: number
  filledAmount: number
  pairedFillId?: string
  isUser?: boolean
  partialFillAllowed: boolean
  thesis?: string
}

const resolveFillAvatar = (handle: string) =>
  PROFILE_AVATARS[handle] ?? '/Stems/BetskiPEFFPEE.png'

const formatWagerAmount = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 1 : 2)}K` : Math.round(value).toLocaleString()

const formatCurrencyAmount = (value: number) => `$${formatWagerAmount(value)}`

/** Posted on this side. Unmatched makers are X/X (they filled their side), not 0/X. */
const postedOnSide = (opponent: WagerOpponent) =>
  opponent.filledAmount > 0 ? opponent.filledAmount : opponent.wagered

const fillBarPercent = (opponent: WagerOpponent) => {
  if (opponent.wagered <= 0) return 0
  if (opponent.filledAmount <= 0) return 100
  return Math.max(0, Math.min(100, (opponent.filledAmount / opponent.wagered) * 100))
}

const isFullyMatched = (opponent?: WagerOpponent) =>
  Boolean(opponent && opponent.filledAmount > 0 && opponent.filledAmount >= opponent.wagered)

const BOOK_BAR_EASE: [number, number, number, number] = [0.22, 0.82, 0.28, 1]
/** Largest bar uses this fraction of the cell so the book stays airy. */
const BOOK_BAR_MAX_PCT = 54

const BookBar = ({
  side,
  widthPct,
  fillPct,
  delay,
  hollow = false,
  preview = false
}: {
  side: 'yes' | 'no'
  widthPct: number
  fillPct: number
  delay: number
  hollow?: boolean
  preview?: boolean
}) => (
  <motion.div
    className={`wager-ref-bar-container${hollow ? ' is-hollow' : ''}${preview ? ' is-preview' : ''}`}
    style={{
      width: `${widthPct}%`,
      transformOrigin: side === 'yes' ? 'right center' : 'left center'
    }}
    initial={{ scaleX: 0 }}
    animate={{ scaleX: 1 }}
    transition={{ duration: 0.48, delay, ease: BOOK_BAR_EASE }}
  >
    {hollow ? null : (
      <div className="wager-ref-bar-fill" style={{ width: `${fillPct}%` }} />
    )}
  </motion.div>
)

const remainingOf = (opponent: WagerOpponent) =>
  Math.max(0, Math.round(opponent.wagered) - Math.round(opponent.filledAmount))

const EmptyWaitingSide = ({
  needed,
  align = 'left'
}: {
  needed: number
  align?: 'left' | 'right'
}) => (
  <span className={`wager-ref-person wager-ref-person--${align}`}>
    {align === 'left' ? (
      <span className="wager-ref-avatar wager-ref-avatar--empty" aria-hidden>
        ?
      </span>
    ) : null}
    <span className="wager-ref-person-copy">
      <span className="wager-ref-empty-label">Waiting...</span>
      <span className="wager-ref-person-amount">0/{formatWagerAmount(needed)}</span>
    </span>
    {align === 'right' ? (
      <span className="wager-ref-avatar wager-ref-avatar--empty" aria-hidden>
        ?
      </span>
    ) : null}
  </span>
)

const EmptyShareSide = ({
  needed,
  align = 'left',
  sent = false
}: {
  needed: number
  align?: 'left' | 'right'
  sent?: boolean
}) => (
  <span className={`wager-ref-person wager-ref-person--${align}`}>
    {align === 'left' ? (
      <span className="wager-ref-avatar wager-ref-avatar--share" aria-hidden>
        <Send size={12} strokeWidth={2.4} />
      </span>
    ) : null}
    <span className="wager-ref-person-copy">
      <span className="wager-ref-share-label">{sent ? 'Sent' : 'Share'}</span>
      <span className="wager-ref-person-amount">0/{formatWagerAmount(needed)}</span>
    </span>
    {align === 'right' ? (
      <span className="wager-ref-avatar wager-ref-avatar--share" aria-hidden>
        <Send size={12} strokeWidth={2.4} />
      </span>
    ) : null}
  </span>
)

const OpponentIdentity = ({
  opponent,
  align = 'left'
}: {
  opponent: WagerOpponent
  align?: 'left' | 'right'
}) => (
  <span className={`wager-ref-person wager-ref-person--${align}`}>
    {align === 'left' && <img src={opponent.avatar} alt="" className="wager-ref-avatar" />}
    <span className="wager-ref-person-copy">
      <span className="wager-ref-name-line">
        <strong className={opponent.isUser ? 'is-you' : undefined}>{opponent.username}</strong>
      </span>
      <span className="wager-ref-person-amount">
        {formatWagerAmount(postedOnSide(opponent))}/{formatWagerAmount(opponent.wagered)}
      </span>
    </span>
    {align === 'right' && <img src={opponent.avatar} alt="" className="wager-ref-avatar" />}
  </span>
)

const WagerThesisQuote = ({
  author,
  text,
  side
}: {
  author?: string
  text: string
  side?: 'yes' | 'no'
}) => (
  <div className={`wager-ref-thesis-drop${side ? ` wager-ref-thesis-drop--${side}` : ''}`}>
    <span className="wager-ref-thesis-kicker">
      {author ? `${author.replace(/^@/, '')}` : 'Thesis'}
    </span>
    <p className="wager-ref-thesis-text">{text}</p>
  </div>
)

const WagerThesisPair = ({
  yes,
  no
}: {
  yes?: { author?: string; text: string }
  no?: { author?: string; text: string }
}) => {
  if (!yes && !no) return null
  return (
    <div className="wager-ref-thesis-pair">
      <div className="wager-ref-thesis-cell wager-ref-thesis-cell--yes">
        {yes ? <WagerThesisQuote author={yes.author} text={yes.text} side="yes" /> : null}
      </div>
      <div className="wager-ref-thesis-cell wager-ref-thesis-cell--no">
        {no ? <WagerThesisQuote author={no.author} text={no.text} side="no" /> : null}
      </div>
    </div>
  )
}

const WagerLiquidityPanel = ({
  wager,
  selectedOdds,
  fillTarget: _fillTarget,
  fills,
  focusFillId,
  focusHandle,
  focusSide,
  walletBalance,
  initialAmount,
  activeMode,
  onBack,
  onSelectSide,
  onExecuteTrade,
  compact = false,
  suppressMountMotion = false,
  shareTargets = [],
  onShareWager
}: WagerLiquidityPanelProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? wager.id
  const [customAmount, setCustomAmount] = useState(() =>
    initialAmount && initialAmount > 0 ? String(Math.round(initialAmount)) : '250'
  )
  const [fillMode, setFillMode] = useState<'any' | 'specific'>('specific')
  const [selectedOpponentId, setSelectedOpponentId] = useState<string | null>(null)
  const [fillRestriction, setFillRestriction] = useState<'partial' | 'full'>('partial')
  /** When filling someone else's wager: opt into choosing a partial size. */
  const [fillPartially, setFillPartially] = useState(false)
  /** Which column in the row the user clicked: the person or the empty opposite. */
  const [selectedSlot, setSelectedSlot] = useState<'yes' | 'no' | null>(null)
  const [fillTopUp, setFillTopUp] = useState<FillAnyTopUpPrompt | null>(null)
  const resumeTopUpSubmitRef = useRef(false)
  const [shareInvite, setShareInvite] = useState<{
    rowKey: string
    side: 'YES' | 'NO'
    stake: number
  } | null>(null)
  const [shareSentKey, setShareSentKey] = useState<string | null>(null)
  const shareSentTimerRef = useRef<number | null>(null)
  const pinnedFocusIdRef = useRef<string | null>(null)
  const appliedFocusKeyRef = useRef<string | null>(null)
  const focusedBookRowRef = useRef<HTMLDivElement | null>(null)
  const pinOwnRowAfterCreateRef = useRef(false)
  const holdersNotes = useSyncExternalStore(subscribeHoldersNotes, loadHoldersNotes, loadHoldersNotes)
  const storedThesis = holdersNotes.theses[wager.id] ?? ''
  const [thesisDraft, setThesisDraft] = useState(storedThesis)
  const thesisSlotRef = useRef<HTMLDivElement>(null)
  const thesisPinnedStyle = useKeyboardPinnedStyle(thesisSlotRef, compact)

  useEffect(() => {
    setThesisDraft(storedThesis)
  }, [storedThesis, wager.id])

  useEffect(() => {
    if (!initialAmount || initialAmount <= 0) return
    setCustomAmount(String(Math.round(initialAmount)))
    setFillMode('any')
  }, [initialAmount])

  const isTrading = activeMode === 'long' || activeMode === 'short'
  const tradeSide = isTrading ? (activeMode === 'long' ? 'yes' : 'no') : 'yes'
  const yesOdds = selectedOdds
  const noOdds = 100 - selectedOdds
  const tradePrice = tradeSide === 'yes' ? yesOdds : noOdds
  const userSide = tradeSide === 'no' ? 'NO' : 'YES'
  const selectedLineFills = useMemo(
    () => getSelectedLineFills(wager, fills, selectedOdds),
    [wager, fills, selectedOdds]
  )
  
  // Two-sided rows are real matches only. Unmatched stakes sit alone with
  // the opposite slot empty so someone else can fill them.
  const WAGER_BOOK_ROWS = useMemo(() => {
    const mapped: WagerOpponent[] = selectedLineFills.map((fill) => ({
      id: fill.id,
      side: fill.side,
      username: fill.counterpartyName,
      avatar: resolveFillAvatar(fill.counterpartyName),
      wagered: fill.wageredSize,
      filledAmount: fill.matchedSize,
      pairedFillId: fill.pairedFillId,
      isUser: fill.counterpartyType === 'user',
      partialFillAllowed: fill.partialFillAllowed,
      thesis: fill.thesis
    }))
    const byId = new Map(mapped.map((opponent) => [opponent.id, opponent]))
    const used = new Set<string>()
    const rows: Array<{ no?: WagerOpponent; yes?: WagerOpponent }> = []

    const pairWith = (opponent: WagerOpponent) => {
      if (used.has(opponent.id) || !opponent.pairedFillId) return
      const other = byId.get(opponent.pairedFillId)
      if (!other || other.side === opponent.side || used.has(other.id)) return
      used.add(opponent.id)
      used.add(other.id)
      rows.push(
        opponent.side === 'NO'
          ? { no: opponent, yes: other }
          : { no: other, yes: opponent }
      )
    }

    mapped.filter((opponent) => opponent.isUser).forEach(pairWith)
    mapped
      .slice()
      .sort((a, b) => b.wagered - a.wagered)
      .forEach(pairWith)

    mapped
      .filter((opponent) => !used.has(opponent.id))
      .sort((a, b) => b.wagered - a.wagered)
      .forEach((opponent) => {
        rows.push(opponent.side === 'NO' ? { no: opponent } : { yes: opponent })
      })

    const rowSize = (row: { no?: WagerOpponent; yes?: WagerOpponent }) =>
      Math.max(row.yes?.wagered ?? 0, row.no?.wagered ?? 0)

    const isUserOpen = (row: { no?: WagerOpponent; yes?: WagerOpponent }) => {
      const legs = [row.yes, row.no].filter((leg): leg is WagerOpponent => Boolean(leg))
      return legs.some((leg) => leg.isUser && leg.filledAmount < leg.wagered)
    }

    rows.sort((a, b) => {
      const aPin = isUserOpen(a) ? 1 : 0
      const bPin = isUserOpen(b) ? 1 : 0
      if (aPin !== bPin) return bPin - aPin
      const byMax = rowSize(b) - rowSize(a)
      if (byMax !== 0) return byMax
      const aSum = (a.yes?.wagered ?? 0) + (a.no?.wagered ?? 0)
      const bSum = (b.yes?.wagered ?? 0) + (b.no?.wagered ?? 0)
      return bSum - aSum
    })
    return rows
  }, [selectedLineFills])

  const lineOpponents = useMemo(
    () =>
      WAGER_BOOK_ROWS.flatMap((row) =>
        [row.no, row.yes].filter((opponent): opponent is WagerOpponent => Boolean(opponent))
      ),
    [WAGER_BOOK_ROWS]
  )
  const noOpponents = lineOpponents.filter((o) => o.side === 'NO')
  const yesOpponents = lineOpponents.filter((o) => o.side === 'YES')
  const openOpponents = useMemo(
    () => lineOpponents.filter((o) => o.filledAmount < o.wagered),
    [lineOpponents]
  )
  const hasForeignOpenOpponent = useMemo(
    () => openOpponents.some((o) => !o.isUser),
    [openOpponents]
  )

  const selectedOpponent = useMemo(() => {
    if (!selectedOpponentId) return null
    return openOpponents.find((o: WagerOpponent) => o.id === selectedOpponentId) ?? null
  }, [openOpponents, selectedOpponentId])

  /** Creating a new wager at this line vs filling an existing open wager. */
  const isCreatingWager = fillMode === 'any'
  const opponentRemaining = selectedOpponent
    ? Math.max(0, selectedOpponent.wagered - selectedOpponent.filledAmount)
    : 0
  const opponentOdds = selectedOpponent
    ? oddsForSide(selectedOpponent.side, yesOdds)
    : 0
  /** Dollars you must stake on the opposite side to finish their unmatched amount. */
  const remainingToComplete = coverStake(opponentRemaining, opponentOdds)
  /** Filling only when your side is opposite someone else's open wager. */
  const isFillingExisting =
    fillMode === 'specific' &&
    Boolean(selectedOpponent) &&
    !selectedOpponent!.isUser &&
    remainingToComplete > 0 &&
    selectedOpponent!.side !== userSide
  const opponentAllowsPartial = selectedOpponent?.partialFillAllowed !== false
  const canChoosePartialAmount = isFillingExisting && opponentAllowsPartial && fillPartially
  const partialOn = isFillingExisting
    ? fillPartially
    : fillRestriction === 'partial'

  const effectiveStake = useMemo(() => {
    const typed = Math.max(0, Math.round(Number(customAmount) || 0))
    if (isFillingExisting && !canChoosePartialAmount) return remainingToComplete
    if (isFillingExisting) return Math.min(typed, remainingToComplete)
    return typed
  }, [
    canChoosePartialAmount,
    customAmount,
    isFillingExisting,
    remainingToComplete
  ])

  const userStake = effectiveStake

  const lockNotificationFocus = () => {
    if (!focusFillId && !focusHandle) return
    appliedFocusKeyRef.current = `${focusFillId ?? ''}:${focusHandle ?? ''}:${focusSide ?? ''}:${selectedOdds}`
  }

  /** Select a book participant. Own rows open thesis compose; others can be filled. */
  const selectBookParticipant = (opponent: WagerOpponent, slot: 'yes' | 'no') => {
    lockNotificationFocus()
    pinnedFocusIdRef.current = null
    setFillMode('specific')
    setSelectedOpponentId(opponent.id)
    setSelectedSlot(slot)
    if (!opponent.isUser && opponent.filledAmount < opponent.wagered) {
      onSelectSide?.(opponent.side === 'YES' ? 'no' : 'yes')
    }
  }

  useEffect(() => {
    if (!focusFillId && !focusHandle) {
      appliedFocusKeyRef.current = null
      return
    }
    const key = `${focusFillId ?? ''}:${focusHandle ?? ''}:${focusSide ?? ''}:${selectedOdds}`
    if (appliedFocusKeyRef.current === key) return
    const handle = focusHandle?.replace(/^@/, '').toLowerCase()
    const handleMatch = (opponent: WagerOpponent) =>
      Boolean(handle) && opponent.username.replace(/^@/, '').toLowerCase() === handle
    const isOpen = (opponent: WagerOpponent) => opponent.filledAmount < opponent.wagered
    const match =
      (focusFillId
        ? lineOpponents.find((opponent) => opponent.id === focusFillId)
        : undefined) ??
      lineOpponents.find(
        (opponent) =>
          handleMatch(opponent) &&
          (!focusSide || opponent.side === focusSide) &&
          isOpen(opponent)
      ) ??
      lineOpponents.find((opponent) => handleMatch(opponent) && isOpen(opponent)) ??
      lineOpponents.find(
        (opponent) => handleMatch(opponent) && (!focusSide || opponent.side === focusSide)
      ) ??
      lineOpponents.find((opponent) => handleMatch(opponent))
    if (!match) return
    appliedFocusKeyRef.current = key
    pinnedFocusIdRef.current = match.id
    setFillMode('specific')
    setSelectedOpponentId(match.id)
    setSelectedSlot(match.side === 'YES' ? 'yes' : 'no')
  }, [focusFillId, focusHandle, focusSide, selectedOdds, wager.id, lineOpponents])

  // Empty book (or only your own resting orders) → Fill has no target; default to Create.
  useEffect(() => {
    if (focusFillId || focusHandle || pinnedFocusIdRef.current) return
    if (hasForeignOpenOpponent) return
    setFillMode('any')
    setSelectedOpponentId(null)
    setSelectedSlot(null)
  }, [wager.id, selectedOdds, hasForeignOpenOpponent, focusFillId, focusHandle])

  // Drop a fill target if that book closes, belongs to you, or the line no longer has it.
  useEffect(() => {
    if (!selectedOpponentId) return
    if (pinnedFocusIdRef.current === selectedOpponentId) return
    const stillOnBook = lineOpponents.some((o) => o.id === selectedOpponentId)
    if (!stillOnBook) {
      setSelectedOpponentId(null)
      setSelectedSlot(null)
    }
  }, [lineOpponents, selectedOpponentId])

  useEffect(() => {
    if (!pinOwnRowAfterCreateRef.current) return
    const latest = selectedLineFills.find(
      (fill) => fill.counterpartyType === 'user' && fill.side === userSide
    )
    const mine = latest
      ? lineOpponents.find((opponent) => opponent.id === latest.id)
      : lineOpponents.find((opponent) => opponent.isUser && opponent.side === userSide)
    if (!mine) return
    pinOwnRowAfterCreateRef.current = false
    setSelectedOpponentId(mine.id)
    setSelectedSlot(mine.side === 'YES' ? 'yes' : 'no')
  }, [lineOpponents, selectedLineFills, userSide])

  // Filling someone else's wager → lock the ticket to what it takes to complete them.
  useEffect(() => {
    if (!isFillingExisting) return
    if (canChoosePartialAmount) return
    setCustomAmount(String(remainingToComplete))
  }, [canChoosePartialAmount, isFillingExisting, remainingToComplete, selectedOpponent?.id])

  // When enabling partial fill, start from the full remaining size.
  useEffect(() => {
    if (!canChoosePartialAmount) return
    setCustomAmount(String(remainingToComplete))
  }, [canChoosePartialAmount, remainingToComplete, selectedOpponent?.id])

  // Reset partial opt-in when leaving fill mode or changing target.
  useEffect(() => {
    setFillPartially(false)
  }, [fillMode, selectedOpponent?.id])

  const noWageredTotal = noOpponents.reduce((sum, o) => sum + o.wagered, 0)
  const yesWageredTotal = yesOpponents.reduce((sum, o) => sum + o.wagered, 0)
  const previewStake = isCreatingWager ? Math.max(0, userStake) : 0
  const previewCoverUsd =
    previewStake > 0 ? coverStake(previewStake, tradePrice) : 0
  const previewThesis = thesisDraft.trim()
  const previewOpponent: WagerOpponent | null =
    previewStake > 0
      ? {
          id: 'create-preview',
          side: userSide,
          username: CURRENT_USER_HANDLE,
          avatar: resolveFillAvatar(CURRENT_USER_HANDLE),
          wagered: previewStake,
          filledAmount: 0,
          isUser: true,
          partialFillAllowed: true,
          thesis: previewThesis || storedThesis || undefined
        }
      : null
  const maxBarUsd = Math.max(
    1,
    previewStake,
    previewCoverUsd,
    ...lineOpponents.map((o) => o.wagered),
    ...WAGER_BOOK_ROWS.flatMap((row) => {
      const pending: number[] = []
      if (row.yes && !row.no) pending.push(coverStake(row.yes.wagered, yesOdds))
      if (row.no && !row.yes) pending.push(coverStake(row.no.wagered, noOdds))
      return pending
    })
  )
  const potentialMultiplier = tradePrice > 0 ? (100 / tradePrice).toFixed(1) : '0.0'
  const potentialProfitDollars = tradePrice > 0 ? (userStake * (100 / tradePrice) - userStake).toFixed(2) : '0.00'
  const gainHype = usdHype(Number(potentialProfitDollars) || 0)
  const selectedIsOwn = lineOpponents.some(
    (opponent) => opponent.id === selectedOpponentId && opponent.isUser
  )
  const ownOnLine = lineOpponents.some((opponent) => opponent.isUser)
  const showThesisCompose = isCreatingWager || selectedIsOwn || (ownOnLine && !isFillingExisting)

  const publishThesis = (text = thesisDraft) => {
    const next = text.trim()
    if (!next || next === storedThesis) return
    setHolderThesis(wager.id, next)
  }

  const commitBuyThesis = () => {
    const next = thesisDraft.trim()
    if (next) setHolderThesis(wager.id, next)
  }

  const handleCustomBuy = (forcedUsd?: number, matchFillId?: string, skipFillSfx = false) => {
    const usd = forcedUsd ?? userStake
    if (usd <= 0 || usd > walletBalance) return

    if (isCreatingWager) {
      commitBuyThesis()
      pinOwnRowAfterCreateRef.current = true
      onExecuteTrade({
        marketId: wager.id,
        marketName: wager.name,
        side: tradeSide,
        usdAmount: usd,
        price: tradePrice,
        autoMatch: false,
        skipFillSfx
      })
      setFillMode('specific')
      return
    }

    if (isFillingExisting) {
      if (!selectedOpponent || selectedOpponent.isUser) return
      if (selectedOpponent.filledAmount >= selectedOpponent.wagered) return
      const fillUsd = canChoosePartialAmount
        ? Math.min(usd, remainingToComplete)
        : remainingToComplete
      if (fillUsd <= 0) return
      if (forcedUsd == null && fillPartially) {
        const topUp = getFillAnyTopUp(usd, remainingToComplete)
        if (topUp) {
          resumeTopUpSubmitRef.current = true
          setFillTopUp({
            ...topUp,
            side: userSide,
            kind: 'line',
            lineOdds: tradePrice,
            targetId: selectedOpponent.id
          })
          return
        }
      }
      if (!canChoosePartialAmount && fillUsd !== remainingToComplete) return
      commitBuyThesis()
      onExecuteTrade({
        marketId: wager.id,
        marketName: wager.name,
        side: tradeSide,
        usdAmount: fillUsd,
        price: tradePrice,
        matchFillId: selectedOpponent.id,
        skipFillSfx
      })
      onBack()
      return
    }

    const resolved = matchFillId
      ? { kind: 'match' as const, amount: usd, targetId: matchFillId }
      : resolveQuickBuy({
          side: userSide,
          amount: usd,
          yesOdds,
          fills: selectedLineFills
        })

    if (resolved.kind === 'topup') {
      resumeTopUpSubmitRef.current = true
      setFillTopUp({
        amount: resolved.amount,
        remaining: resolved.remaining,
        extra: resolved.extra,
        side: userSide,
        kind: 'line',
        lineOdds: tradePrice,
        targetId: resolved.targetId
      })
      return
    }

    commitBuyThesis()
    onExecuteTrade({
      marketId: wager.id,
      marketName: wager.name,
      side: tradeSide,
      usdAmount: resolved.kind === 'match' ? resolved.amount : usd,
      price: tradePrice,
      matchFillId: resolved.kind === 'match' ? resolved.targetId : undefined,
      skipFillSfx
    })
    onBack()
  }

  const confirmFillTopUp = (useRemaining: boolean) => {
    if (!fillTopUp) return
    const usd = useRemaining ? fillTopUp.remaining : fillTopUp.amount
    const shouldSubmit = resumeTopUpSubmitRef.current
    const targetId = fillTopUp.targetId
    resumeTopUpSubmitRef.current = false
    setFillPartially(!useRemaining)
    setCustomAmount(String(usd))
    setFillTopUp(null)
    if (shouldSubmit) handleCustomBuy(usd, targetId)
  }

  useEffect(() => {
    if (!fillTopUp) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      resumeTopUpSubmitRef.current = false
      setFillTopUp(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fillTopUp])

  const displayBookRows = WAGER_BOOK_ROWS

  const openShareInvite = (opponent: WagerOpponent) => {
    if (!opponent.isUser) return
    setSelectedOpponentId(null)
    setSelectedSlot(null)
    setShareInvite({
      rowKey: opponent.id,
      side: opponent.side,
      stake: remainingOf(opponent) || opponent.wagered
    })
  }

  const sendShareInvite = (chatId: string) => {
    if (!shareInvite) return
    onShareWager?.({ chatId, side: shareInvite.side, stake: shareInvite.stake })
    setShareSentKey(shareInvite.rowKey)
    setShareInvite(null)
    if (shareSentTimerRef.current) window.clearTimeout(shareSentTimerRef.current)
    shareSentTimerRef.current = window.setTimeout(() => setShareSentKey(null), 1800)
  }

  useEffect(() => {
    return () => {
      if (shareSentTimerRef.current) window.clearTimeout(shareSentTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!shareInvite) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShareInvite(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [shareInvite])

  useEffect(() => {
    if (!selectedOpponentId) return
    focusedBookRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedOpponentId, selectedOdds])

  const thesisComposeForm = showThesisCompose ? (
    <form
      className={`wager-ref-thesis-compose${compact ? ' is-ported' : ''}`}
      data-sheet-no-swipe
      style={
        compact
          ? thesisPinnedStyle ?? { position: 'fixed', visibility: 'hidden', pointerEvents: 'none' }
          : undefined
      }
      onSubmit={(e) => {
        e.preventDefault()
        publishThesis()
      }}
    >
      <input
        value={thesisDraft}
        onChange={(e) => setThesisDraft(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        placeholder="Write your thesis on this buy…"
        maxLength={240}
        aria-label="Thesis on your wager"
        enterKeyHint="done"
      />
      <button
        type="submit"
        className="wager-ref-thesis-send"
        aria-label="Post thesis"
        disabled={!thesisDraft.trim() || thesisDraft.trim() === storedThesis}
      >
        <Send size={15} strokeWidth={0} fill="currentColor" />
      </button>
    </form>
  ) : null

  return (
    <motion.div
      className={`panel orderbook-panel wager-liquidity-panel wager-liquidity-panel--trading${compact ? ' wager-liquidity-panel--compact' : ''}`}
      initial={suppressMountMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: suppressMountMotion ? 0 : 0.25 }}
    >
      <div className="wager-ref-shell">
        <div className="wager-ref-head">
          <div className="wager-ref-head-copy">
            <div>
              <div className="wager-ref-title">TRADE</div>
              <div className="wager-ref-line-label">SELECTED LINE</div>
              <div className="wager-ref-line-value">
                {yesOdds}¢ YES <span>•</span> {noOdds}¢ NO
              </div>
            </div>
          </div>

          <div className="wager-ref-mode-slider" role="group" aria-label="Trade mode">
            <motion.div
              className="wager-ref-mode-thumb"
              initial={false}
              animate={
                fillMode === 'any'
                  ? { left: 2, width: 'calc(50% - 2px)' }
                  : { left: '50%', width: 'calc(50% - 2px)' }
              }
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            />
            <button
              type="button"
              className={`wager-ref-mode-option${fillMode === 'any' ? ' is-active' : ''}`}
              aria-pressed={fillMode === 'any'}
              onClick={() => {
                lockNotificationFocus()
                pinnedFocusIdRef.current = null
                setFillMode('any')
                setSelectedOpponentId(null)
                setSelectedSlot(null)
              }}
            >
              Create
            </button>
            <button
              type="button"
              className={`wager-ref-mode-option${fillMode === 'specific' ? ' is-active' : ''}`}
              aria-pressed={fillMode === 'specific'}
              onClick={() => setFillMode('specific')}
            >
              Fill
            </button>
          </div>
        </div>

        <div className={`wager-ref-matchup${isCreatingWager ? ` is-create-${tradeSide}` : ''}`}>
          <div className="wager-ref-totals">
            <button
              type="button"
              className={`wager-ref-totals-side${isCreatingWager && tradeSide === 'yes' ? ' is-lit' : ''}${isCreatingWager && tradeSide === 'no' ? ' is-dim' : ''}`}
              onClick={() => {
                if (!isCreatingWager) return
                onSelectSide?.('yes')
              }}
              aria-pressed={isCreatingWager ? tradeSide === 'yes' : undefined}
              tabIndex={isCreatingWager ? 0 : -1}
            >
              <span>YES wagered</span>
              <strong className="wager-ref-green">{formatCurrencyAmount(yesWageredTotal)}</strong>
            </button>
            <i aria-hidden="true" />
            <button
              type="button"
              className={`wager-ref-totals-side${isCreatingWager && tradeSide === 'no' ? ' is-lit' : ''}${isCreatingWager && tradeSide === 'yes' ? ' is-dim' : ''}`}
              onClick={() => {
                if (!isCreatingWager) return
                onSelectSide?.('no')
              }}
              aria-pressed={isCreatingWager ? tradeSide === 'no' : undefined}
              tabIndex={isCreatingWager ? 0 : -1}
            >
              <span>NO wagered</span>
              <strong className="wager-ref-red">{formatCurrencyAmount(noWageredTotal)}</strong>
            </button>
          </div>
          <VsMark
            fill="gradient"
            className={`wager-ref-matchup-vs${isFillingExisting && selectedOpponentId ? ' is-live' : ''}`}
          />
          <div
            className={`wager-ref-book${isCreatingWager ? ` is-create-idle is-create-${tradeSide}` : ''}`}
          >
            <div className="wager-ref-book-head">
              <button
                type="button"
                className={`wager-ref-book-head-side wager-ref-green${isCreatingWager && tradeSide === 'yes' ? ' is-lit' : ''}${isCreatingWager && tradeSide === 'no' ? ' is-dim' : ''}`}
                onClick={() => {
                  if (!isCreatingWager) return
                  onSelectSide?.('yes')
                }}
                aria-pressed={isCreatingWager ? tradeSide === 'yes' : undefined}
                tabIndex={isCreatingWager ? 0 : -1}
              >
                YES SIDE
              </button>
              <span className="wager-ref-book-head-vs-slot" aria-hidden />
              <button
                type="button"
                className={`wager-ref-book-head-side wager-ref-red${isCreatingWager && tradeSide === 'no' ? ' is-lit' : ''}${isCreatingWager && tradeSide === 'yes' ? ' is-dim' : ''}`}
                onClick={() => {
                  if (!isCreatingWager) return
                  onSelectSide?.('no')
                }}
                aria-pressed={isCreatingWager ? tradeSide === 'no' : undefined}
                tabIndex={isCreatingWager ? 0 : -1}
              >
                NO SIDE
              </button>
            </div>
          <div className="wager-ref-book-rows" data-sheet-no-swipe>
            {previewOpponent ? (
              <div className="wager-ref-book-block">
                <div
                  className={`wager-ref-book-row is-preview is-selected is-selected--${tradeSide}`}
                  aria-label={`Preview ${userSide} wager of ${formatCurrencyAmount(previewStake)}`}
                >
                  {tradeSide === 'yes' ? (
                    <>
                      <div className="wager-ref-person-btn">
                        <OpponentIdentity opponent={previewOpponent} />
                      </div>
                      <div className="wager-ref-bar-cell wager-ref-bar-cell--yes">
                        <BookBar
                          key={`${hopKey}-preview-yes`}
                          side="yes"
                          widthPct={(previewStake / maxBarUsd) * BOOK_BAR_MAX_PCT}
                          fillPct={100}
                          delay={0}
                          preview
                        />
                      </div>
                      <span className="wager-ref-center-line" aria-hidden="true" />
                      <div className="wager-ref-bar-cell wager-ref-bar-cell--empty wager-ref-bar-cell--no">
                        <BookBar
                          key={`${hopKey}-preview-no-wait`}
                          side="no"
                          widthPct={(previewCoverUsd / maxBarUsd) * BOOK_BAR_MAX_PCT}
                          fillPct={0}
                          delay={0}
                          hollow
                          preview
                        />
                      </div>
                      <div className="wager-ref-empty-side wager-ref-empty-side--no">
                        <EmptyWaitingSide needed={previewCoverUsd} align="right" />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="wager-ref-empty-side wager-ref-empty-side--yes">
                        <EmptyWaitingSide needed={previewCoverUsd} />
                      </div>
                      <div className="wager-ref-bar-cell wager-ref-bar-cell--empty wager-ref-bar-cell--yes">
                        <BookBar
                          key={`${hopKey}-preview-yes-wait`}
                          side="yes"
                          widthPct={(previewCoverUsd / maxBarUsd) * BOOK_BAR_MAX_PCT}
                          fillPct={0}
                          delay={0}
                          hollow
                          preview
                        />
                      </div>
                      <span className="wager-ref-center-line" aria-hidden="true" />
                      <div className="wager-ref-bar-cell wager-ref-bar-cell--no">
                        <BookBar
                          key={`${hopKey}-preview-no`}
                          side="no"
                          widthPct={(previewStake / maxBarUsd) * BOOK_BAR_MAX_PCT}
                          fillPct={100}
                          delay={0}
                          preview
                        />
                      </div>
                      <div className="wager-ref-person-btn">
                        <OpponentIdentity opponent={previewOpponent} align="right" />
                      </div>
                    </>
                  )}
                </div>
                {previewThesis ? (
                  <WagerThesisPair
                    yes={
                      tradeSide === 'yes'
                        ? { author: CURRENT_USER_HANDLE, text: previewThesis }
                        : undefined
                    }
                    no={
                      tradeSide === 'no'
                        ? { author: CURRENT_USER_HANDLE, text: previewThesis }
                        : undefined
                    }
                  />
                ) : null}
              </div>
            ) : null}
            {displayBookRows.map((row, index) => {
              const noOpponent = row.no
              const yesOpponent = row.yes
              const noUsd = noOpponent
                ? noOpponent.wagered
                : yesOpponent
                  ? coverStake(yesOpponent.wagered, yesOdds)
                  : 0
              const yesUsd = yesOpponent
                ? yesOpponent.wagered
                : noOpponent
                  ? coverStake(noOpponent.wagered, noOdds)
                  : 0
              const noWidth = (noUsd / maxBarUsd) * BOOK_BAR_MAX_PCT
              const yesWidth = (yesUsd / maxBarUsd) * BOOK_BAR_MAX_PCT
              // Calculate filled percentages (avoid division by zero)
              const noFilledPercent = noOpponent ? fillBarPercent(noOpponent) : 0
              const yesFilledPercent = yesOpponent ? fillBarPercent(yesOpponent) : 0
              const isNoTarget =
                fillMode === 'specific' && Boolean(noOpponent && selectedOpponentId === noOpponent.id)
              const isYesTarget =
                fillMode === 'specific' && Boolean(yesOpponent && selectedOpponentId === yesOpponent.id)
              // Empty slot highlighted only while you're actually taking that side to fill.
              const isTakingNoSlot =
                fillMode === 'specific' &&
                selectedSlot === 'no' &&
                !noOpponent &&
                isYesTarget
              const isTakingYesSlot =
                fillMode === 'specific' &&
                selectedSlot === 'yes' &&
                !yesOpponent &&
                isNoTarget
              const rowFullyFilled = isFullyMatched(noOpponent) && isFullyMatched(yesOpponent)
              const rowIsSelected = isNoTarget || isYesTarget
              const rowSelectedSide =
                selectedSlot ??
                (isYesTarget ? 'yes' : isNoTarget ? 'no' : tradeSide)
              const rowKey = noOpponent?.id ?? yesOpponent?.id ?? `wager-book-row-${index}`
              const shareYesEmpty = Boolean(noOpponent?.isUser && !yesOpponent)
              const shareNoEmpty = Boolean(yesOpponent?.isUser && !noOpponent)
              const shareOpenHere = shareInvite?.rowKey === rowKey
              const thesisOf = (opponent?: WagerOpponent) => {
                if (!opponent) return undefined
                if (opponent.isUser) return storedThesis || opponent.thesis
                return opponent.thesis
              }
              const yesThesis = rowIsSelected ? thesisOf(yesOpponent) : undefined
              const noThesis = rowIsSelected ? thesisOf(noOpponent) : undefined

              return (
                <div
                  key={noOpponent?.id ?? yesOpponent?.id ?? `wager-book-row-${index}`}
                  ref={rowIsSelected ? focusedBookRowRef : undefined}
                  className="wager-ref-book-block"
                >
                <div
                  className={`wager-ref-book-row${rowIsSelected ? ` is-selected is-selected--${rowSelectedSide}` : ''}${rowFullyFilled ? ' is-filled' : ''}`}
                  onClick={
                    rowFullyFilled
                      ? () => {
                          const target =
                            (yesOpponent && !yesOpponent.isUser ? yesOpponent : undefined) ??
                            (noOpponent && !noOpponent.isUser ? noOpponent : undefined)
                          if (target) {
                            selectBookParticipant(target, target.side === 'YES' ? 'yes' : 'no')
                          }
                        }
                      : undefined
                  }
                >
                  {yesOpponent ? (
                    <button
                      type="button"
                      className={`wager-ref-person-btn${isYesTarget && selectedSlot === 'yes' ? ' active' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        selectBookParticipant(yesOpponent, 'yes')
                      }}
                      aria-label={`Select ${yesOpponent.username} on YES`}
                    >
                      <OpponentIdentity opponent={yesOpponent} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`wager-ref-empty-side wager-ref-empty-side--yes${isTakingYesSlot ? ' active' : ''}${shareYesEmpty ? ' is-share' : ''}${shareYesEmpty && shareOpenHere ? ' is-open' : ''}`}
                      onClick={() =>
                        shareYesEmpty && noOpponent
                          ? openShareInvite(noOpponent)
                          : noOpponent && selectBookParticipant(noOpponent, 'yes')
                      }
                      disabled={!noOpponent || (!shareYesEmpty && noOpponent.isUser)}
                      aria-label={
                        shareYesEmpty
                          ? 'Share this wager with friends'
                          : noOpponent
                            ? `Take YES against ${noOpponent.username}`
                            : 'No open NO wager'
                      }
                    >
                      {shareYesEmpty && noOpponent ? (
                        <EmptyShareSide
                          needed={coverStake(remainingOf(noOpponent), noOdds)}
                          sent={shareSentKey === noOpponent.id}
                        />
                      ) : (
                        <EmptyWaitingSide
                          needed={noOpponent ? coverStake(remainingOf(noOpponent), noOdds) : 0}
                        />
                      )}
                    </button>
                  )}
                  {yesOpponent ? (
                    <button
                      type="button"
                      className={`wager-ref-bar-cell wager-ref-bar-cell--yes${isYesTarget && selectedSlot === 'yes' ? ' active' : ''}`}
                      onClick={() => selectBookParticipant(yesOpponent, 'yes')}
                      aria-label={`Select ${yesOpponent.username} on YES`}
                    >
                      <BookBar
                        key={`${hopKey}-yes-${yesOpponent.id}`}
                        side="yes"
                        widthPct={yesWidth}
                        fillPct={yesFilledPercent}
                        delay={index * 0.05}
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`wager-ref-bar-cell wager-ref-bar-cell--empty wager-ref-bar-cell--yes${isTakingYesSlot ? ' active' : ''}${shareYesEmpty ? ' is-share' : ''}`}
                      onClick={() =>
                        shareYesEmpty && noOpponent
                          ? openShareInvite(noOpponent)
                          : noOpponent && selectBookParticipant(noOpponent, 'yes')
                      }
                      disabled={!noOpponent || (!shareYesEmpty && noOpponent.isUser)}
                      aria-label={
                        shareYesEmpty
                          ? 'Share this wager with friends'
                          : noOpponent
                            ? `Take YES against ${noOpponent.username}`
                            : 'No open NO wager'
                      }
                    >
                      {noOpponent ? (
                        <BookBar
                          key={`${hopKey}-yes-wait-${noOpponent.id}`}
                          side="yes"
                          widthPct={yesWidth}
                          fillPct={0}
                          delay={index * 0.05}
                          hollow
                        />
                      ) : null}
                    </button>
                  )}
                  <span className="wager-ref-center-line" aria-hidden="true" />
                  {noOpponent ? (
                    <button
                      type="button"
                      className={`wager-ref-bar-cell wager-ref-bar-cell--no${isNoTarget && selectedSlot === 'no' ? ' active' : ''}`}
                      onClick={() => selectBookParticipant(noOpponent, 'no')}
                      aria-label={`Select ${noOpponent.username} on NO`}
                    >
                      <BookBar
                        key={`${hopKey}-no-${noOpponent.id}`}
                        side="no"
                        widthPct={noWidth}
                        fillPct={noFilledPercent}
                        delay={index * 0.05}
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`wager-ref-bar-cell wager-ref-bar-cell--empty wager-ref-bar-cell--no${isTakingNoSlot ? ' active' : ''}${shareNoEmpty ? ' is-share' : ''}`}
                      onClick={() =>
                        shareNoEmpty && yesOpponent
                          ? openShareInvite(yesOpponent)
                          : yesOpponent && selectBookParticipant(yesOpponent, 'no')
                      }
                      disabled={!yesOpponent || (!shareNoEmpty && yesOpponent.isUser)}
                      aria-label={
                        shareNoEmpty
                          ? 'Share this wager with friends'
                          : yesOpponent
                            ? `Take NO against ${yesOpponent.username}`
                            : 'No open YES wager'
                      }
                    >
                      {yesOpponent ? (
                        <BookBar
                          key={`${hopKey}-no-wait-${yesOpponent.id}`}
                          side="no"
                          widthPct={noWidth}
                          fillPct={0}
                          delay={index * 0.05}
                          hollow
                        />
                      ) : null}
                    </button>
                  )}
                  {noOpponent ? (
                    <button
                      type="button"
                      className={`wager-ref-person-btn${isNoTarget && selectedSlot === 'no' ? ' active' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        selectBookParticipant(noOpponent, 'no')
                      }}
                      aria-label={`Select ${noOpponent.username} on NO`}
                    >
                      <OpponentIdentity opponent={noOpponent} align="right" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`wager-ref-empty-side wager-ref-empty-side--no${isTakingNoSlot ? ' active' : ''}${shareNoEmpty ? ' is-share' : ''}${shareNoEmpty && shareOpenHere ? ' is-open' : ''}`}
                      onClick={() =>
                        shareNoEmpty && yesOpponent
                          ? openShareInvite(yesOpponent)
                          : yesOpponent && selectBookParticipant(yesOpponent, 'no')
                      }
                      disabled={!yesOpponent || (!shareNoEmpty && yesOpponent.isUser)}
                      aria-label={
                        shareNoEmpty
                          ? 'Share this wager with friends'
                          : yesOpponent
                            ? `Take NO against ${yesOpponent.username}`
                            : 'No open YES wager'
                      }
                    >
                      {shareNoEmpty && yesOpponent ? (
                        <EmptyShareSide
                          needed={coverStake(remainingOf(yesOpponent), yesOdds)}
                          align="right"
                          sent={shareSentKey === yesOpponent.id}
                        />
                      ) : (
                        <EmptyWaitingSide
                          needed={yesOpponent ? coverStake(remainingOf(yesOpponent), yesOdds) : 0}
                          align="right"
                        />
                      )}
                    </button>
                  )}
                </div>
                <WagerThesisPair
                  yes={
                    yesThesis
                      ? { author: yesOpponent?.username, text: yesThesis }
                      : undefined
                  }
                  no={
                    noThesis
                      ? { author: noOpponent?.username, text: noThesis }
                      : undefined
                  }
                />
                </div>
              )
            })}
          </div>
        </div>
        </div>

        {isFillingExisting && selectedOpponent && !compact && (
          <div className="wager-ref-selected-fill">
            <div className="wager-ref-selected-label">Filling</div>
            <div className="wager-ref-selected-body">
              <OpponentIdentity opponent={selectedOpponent} />
              <div className="wager-ref-selected-meta">
                <strong>{selectedOpponent.side}</strong>
                <span>·</span>
                <span>{formatCurrencyAmount(remainingToComplete)} left to complete</span>
                <span>·</span>
                <span>
                  {opponentAllowsPartial ? 'Partial fills allowed' : 'Full fill only'}
                </span>
              </div>
            </div>
          </div>
        )}

        {showThesisCompose ? (
          <div className="wager-ref-selected-fill is-create">
            {!compact ? (
              <div className="wager-ref-selected-label">
                {isCreatingWager ? 'Your buy' : 'Your thesis'}
              </div>
            ) : null}
            {compact ? <div ref={thesisSlotRef} className="wager-ref-thesis-compose-slot" aria-hidden /> : null}
            {compact && thesisComposeForm
              ? createPortal(thesisComposeForm, document.body)
              : thesisComposeForm}
          </div>
        ) : null}

        <div className="wager-ref-bottom-grid">
          {fillTopUp ? (
            <div className="wager-ref-amount-card wager-ref-amount-card--fill is-topup">
              <FillAnyTopUpCard
                prompt={fillTopUp}
                onKeep={() => confirmFillTopUp(false)}
                onBump={() => confirmFillTopUp(true)}
              />
            </div>
          ) : (
            <TradeAmountTicket
              className="wager-ref-amount-ticket"
              amount={
                isFillingExisting && !fillPartially
                  ? String(remainingToComplete)
                  : customAmount
              }
              onAmountChange={setCustomAmount}
              walletBalance={walletBalance}
              readOnly={isFillingExisting && !fillPartially}
              chipsLocked={isFillingExisting && !fillPartially}
              maxAmount={isFillingExisting ? remainingToComplete : undefined}
              onQuickAmount={(value) => {
                const capped =
                  isFillingExisting && value > remainingToComplete
                    ? remainingToComplete
                    : value
                if (capped <= 0) return
                if (isFillingExisting) {
                  if (!opponentAllowsPartial) return
                  const topUp = getFillAnyTopUp(capped, remainingToComplete)
                  if (topUp && capped < remainingToComplete) {
                    resumeTopUpSubmitRef.current = false
                    setFillTopUp({
                      ...topUp,
                      side: userSide,
                      kind: 'line',
                      lineOdds: tradePrice
                    })
                    return
                  }
                  setFillPartially(true)
                }
                setCustomAmount(String(capped))
              }}
              head={
                <>
                  <button
                    type="button"
                    className={`wager-ref-mode-label${partialOn ? ' is-dim' : ' is-on'}`}
                    aria-pressed={!partialOn}
                    onClick={() => {
                      if (isFillingExisting) {
                        setFillPartially(false)
                        return
                      }
                      setFillRestriction('full')
                    }}
                  >
                    Full
                  </button>
                  <button
                    type="button"
                    className={`wager-ref-partial-switch${partialOn ? ' is-on' : ''}${
                      isFillingExisting && !opponentAllowsPartial ? ' is-disabled' : ''
                    }`}
                    aria-pressed={partialOn}
                    disabled={isFillingExisting && !opponentAllowsPartial}
                    onClick={() => {
                      if (isFillingExisting) {
                        if (!opponentAllowsPartial) return
                        setFillPartially(true)
                        return
                      }
                      setFillRestriction('partial')
                    }}
                  >
                    Partial
                  </button>
                </>
              }
            />
          )}

          <div className="wager-ref-gain-card" style={hypeStyle(gainHype)}>
            <span className="wager-ref-gain-label">If you win</span>
            <motion.strong
              key={`${potentialProfitDollars}-${potentialMultiplier}`}
              style={{
                ['--tf-gain-chars' as string]: String(
                  Math.max(`+${potentialProfitDollars}`.length, 4)
                )
              }}
              initial={{
                scale: 1 - (0.04 + gainHype * 0.1),
                opacity: 0.72
              }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 520, damping: 18, mass: 0.55 }}
            >
              +${potentialProfitDollars}
            </motion.strong>
            <em>{potentialMultiplier}× payout</em>
          </div>
        </div>

        <SlideToLock
          tone={userSide === 'YES' ? 'yes' : 'no'}
          label={
            isCreatingWager
              ? 'Create wager'
              : isFillingExisting && selectedOpponent
                ? `Wager against ${selectedOpponent.username}`
                : 'Fill a wager'
          }
          disabled={
            userStake <= 0 ||
            (fillMode === 'specific' && !isFillingExisting) ||
            (isFillingExisting && (!selectedOpponent || remainingToComplete <= 0))
          }
          onConfirm={() => handleCustomBuy()}
        />

        {shareInvite ? (
          <div className="wager-ref-share-layer" data-sheet-no-swipe>
            <button
              type="button"
              className="wager-ref-share-backdrop"
              aria-label="Close share picker"
              onClick={() => setShareInvite(null)}
            />
            <div className="wager-ref-share-picker" role="dialog" aria-label="Send wager to friends">
              <div className="wager-ref-share-picker-head">
                <span>Send to friends</span>
                <em>
                  Take the other side of your ${Math.round(shareInvite.stake)} {shareInvite.side}
                </em>
              </div>
              <div className="wager-ref-share-picker-list">
                {shareTargets.length === 0 ? (
                  <p className="wager-ref-share-empty">No chats yet</p>
                ) : (
                  shareTargets.map((target) => {
                    const avatarSrc = target.kind === 'group' ? target.members?.[0] : target.avatar
                    return (
                      <button
                        key={target.id}
                        type="button"
                        className="wager-ref-share-target"
                        onClick={() => sendShareInvite(target.id)}
                      >
                        {avatarSrc ? (
                          <img src={avatarSrc} alt="" />
                        ) : (
                          <span className="wager-ref-share-target-fallback" aria-hidden />
                        )}
                        <span>
                          <strong>{target.title}</strong>
                          <small>{target.kind === 'group' ? 'Group' : 'Direct message'}</small>
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </motion.div>
  )
}

export default WagerLiquidityPanel
