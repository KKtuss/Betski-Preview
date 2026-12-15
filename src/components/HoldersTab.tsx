import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Heart, Send } from 'lucide-react'
import type { DataPoint } from '../types/chart'
import type { HoldersChangeMode, MarketHolder } from '../types/holders'
import { CURRENT_USER_HANDLE } from '../data/appStore'
import {
  loadHoldersNotes,
  setHolderThesis,
  subscribeHoldersNotes,
  toggleThesisLike
} from '../data/holdersNotesStore'
import { useAppStoreSelector } from '../hooks/useAppStore'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import { formatHoldDuration } from '../utils/buildMarketHolders'
import { formatCompactNumber, formatCompactUsd } from '../utils/formatCompact'
import { HolderFillPreview } from './HolderFillPreview'
import { useMarketSwipe } from './MarketSwipeFrame'
import './HoldersTab.css'

type HoldersTabProps = {
  yesHolders: MarketHolder[]
  noHolders: MarketHolder[]
  showYes: boolean
  showNo: boolean
  onViewProfile?: (handle: string) => void
  compact?: boolean
  /** YES price 0–1 */
  currentPrice?: number
  selectedHolderId?: string | null
  onSelectHolder?: (holder: MarketHolder | null) => void
  pinnedHolder?: MarketHolder | null
  chartSeries?: DataPoint[]
}

const formatShares = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return '0'
  const abs = Math.abs(value)
  if (abs >= 1000) return formatCompactNumber(value)
  if (abs >= 100) return value.toFixed(0)
  return value.toFixed(2).replace(/\.00$/, '')
}

const formatSignedUsd = (value: number) => {
  const abs = formatCompactUsd(Math.abs(value)).replace(/^\$/, '')
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}$${abs}`
}

const formatSignedPct = (value: number) => {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(1)}%`
}

export const HoldersTab = ({
  yesHolders,
  noHolders,
  showYes,
  showNo,
  onViewProfile,
  compact = false,
  currentPrice = 0,
  selectedHolderId = null,
  onSelectHolder,
  pinnedHolder = null,
  chartSeries = []
}: HoldersTabProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? swipe?.marketId ?? 'boot'
  const hopDir = swipe?.dir ?? 1
  const marketId = swipe?.marketId
  const [showFriendskis, setShowFriendskis] = useState(false)
  const [showThesis, setShowThesis] = useState(false)
  const [changeMode, setChangeMode] = useState<HoldersChangeMode>('pct')
  const [draft, setDraft] = useState('')
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null)
  const notes = useSyncExternalStore(subscribeHoldersNotes, loadHoldersNotes, loadHoldersNotes)
  const selectedId = onSelectHolder ? selectedHolderId : localSelectedId
  const selectHolder = (holder: MarketHolder) => {
    if (onSelectHolder) {
      onSelectHolder(holder)
      return
    }
    setLocalSelectedId((id) => (id === holder.id ? null : holder.id))
  }

  const position = useAppStoreSelector((s) => (marketId ? s.positions[marketId] ?? null : null))
  const allTrades = useAppStoreSelector((s) => s.trades)
  const marketTrades = useMemo(
    () => (marketId ? allTrades.filter((t) => t.marketId === marketId) : []),
    [allTrades, marketId]
  )
  const firstBuyAt = useMemo(() => {
    const buys = marketTrades.filter((t) => t.action === 'buy')
    if (buys.length === 0) return null
    return Math.min(...buys.map((t) => t.timestamp))
  }, [marketTrades])

  const storedThesis = marketId ? notes.theses[marketId] ?? '' : ''

  useEffect(() => {
    setDraft(storedThesis)
  }, [storedThesis, marketId])

  const selfRow = useMemo<MarketHolder | null>(() => {
    if (!marketId || !position || position.shares <= 0.0001) return null
    const side: 'YES' | 'NO' = position.side === 'long' ? 'YES' : 'NO'
    const yes = Math.min(0.99, Math.max(0.01, currentPrice || position.avgEntry))
    const entry = Math.min(0.99, Math.max(0.01, position.avgEntry))
    const mark = side === 'YES' ? yes : 1 - yes
    const cost = side === 'YES' ? entry : 1 - entry
    const initialSizeUsd = position.shares * cost
    const holdingsUsd = position.shares * mark
    const changeUsd = holdingsUsd - initialSizeUsd
    const changePct = cost > 0 ? (changeUsd / initialSizeUsd) * 100 : 0
    const hours = firstBuyAt != null ? Math.max(0.02, (Date.now() - firstBuyAt) / 3_600_000) : 0.05
    const fills =
      marketTrades.length > 0
        ? [...marketTrades]
            .sort((a, b) => a.timestamp - b.timestamp)
            .map((t) => ({
              id: t.id,
              kind: t.action === 'buy' ? ('entry' as const) : ('exit' as const),
              timestampMs: t.timestamp,
              cents: Math.round(t.price * 100),
              sizeUsd: t.usdAmount
            }))
        : firstBuyAt != null
          ? [
              {
                id: `you-entry-${marketId}`,
                kind: 'entry' as const,
                timestampMs: firstBuyAt,
                cents: Math.round(entry * 100),
                sizeUsd: initialSizeUsd
              }
            ]
          : []
    return {
      id: `you-${marketId}`,
      handle: CURRENT_USER_HANDLE,
      avatar: resolveProfileAvatar(CURRENT_USER_HANDLE),
      side,
      holdingsUsd,
      holdDurationLabel: formatHoldDuration(hours),
      initialSizeUsd,
      entryCents: Math.round(entry * 100),
      changePct,
      changeUsd,
      isFriendski: false,
      isYou: true,
      thesis: storedThesis || undefined,
      thesisLikes: 0,
      fills
    }
  }, [marketId, position, currentPrice, firstBuyAt, storedThesis, marketTrades])

  const rows = useMemo(() => {
    const list: MarketHolder[] = []
    if (showYes) list.push(...yesHolders)
    if (showNo) list.push(...noHolders)
    const withoutSelf = list.filter((h) => h.handle !== CURRENT_USER_HANDLE)
    withoutSelf.sort((a, b) => b.holdingsUsd - a.holdingsUsd)

    const matchesFilters = (h: MarketHolder) => {
      if (h.side === 'YES' && !showYes) return false
      if (h.side === 'NO' && !showNo) return false
      if (showFriendskis && !h.isYou && !h.isFriendski) return false
      if (showThesis && !h.thesis) return false
      return true
    }

    const rest = withoutSelf.filter(matchesFilters)
    const withSelf = selfRow && matchesFilters(selfRow) ? [selfRow, ...rest] : rest
    const pin =
      pinnedHolder &&
      !withSelf.some((h) => h.id === pinnedHolder.id || h.handle === pinnedHolder.handle)
        ? pinnedHolder
        : null
    const selected =
      selectedHolderId
        ? [...yesHolders, ...noHolders, selfRow, pinnedHolder].find(
            (h) => h && h.id === selectedHolderId
          )
        : null
    const missingSelected =
      selected && !withSelf.some((h) => h.id === selected.id) && selected.id !== pin?.id
        ? selected
        : null
    return [...(pin ? [pin] : []), ...(missingSelected ? [missingSelected] : []), ...withSelf]
  }, [
    yesHolders,
    noHolders,
    showYes,
    showNo,
    showFriendskis,
    showThesis,
    selfRow,
    pinnedHolder,
    selectedHolderId
  ])

  const showSideBadge = showYes && showNo
  const selfVisible = rows.some((h) => h.isYou)
  const filterActive = showFriendskis || showThesis
  const canCompose = selfVisible

  const publishThesis = () => {
    if (!marketId || !draft.trim()) return
    setHolderThesis(marketId, draft)
  }

  return (
    <div className={`holders-tab${compact ? ' holders-tab--compact' : ''}`}>
      <div className="holders-tab-toolbar">
        <div
          className="holders-filter-slider"
          role="group"
          aria-label="List filters"
        >
          <motion.div
            className={`holders-filter-thumb${showFriendskis ? ' is-friendski' : ''}${showThesis ? ' is-thesis' : ''}`}
            initial={false}
            animate={
              !filterActive
                ? { opacity: 0, left: 1, width: 'calc(50% - 1px)' }
                : showFriendskis && showThesis
                  ? { opacity: 1, left: 1, width: 'calc(100% - 2px)' }
                  : showFriendskis
                    ? { opacity: 1, left: 1, width: 'calc(50% - 1px)' }
                    : { opacity: 1, left: '50%', width: 'calc(50% - 1px)' }
            }
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          <button
            type="button"
            aria-pressed={showFriendskis}
            className={`holders-filter-option holders-filter-option--friendski${showFriendskis ? ' is-active' : ''}`}
            onClick={() => setShowFriendskis((v) => !v)}
          >
            Friendskis
          </button>
          <button
            type="button"
            aria-pressed={showThesis}
            className={`holders-filter-option${showThesis ? ' is-active' : ''}`}
            onClick={() => setShowThesis((v) => !v)}
          >
            Thesis
          </button>
        </div>

        <button
          type="button"
          className="holders-change-toggle"
          onClick={() => setChangeMode((m) => (m === 'pct' ? 'usd' : 'pct'))}
          title="Toggle change display"
          aria-label={`Show change as ${changeMode === 'pct' ? 'dollars' : 'percent'}`}
        >
          {changeMode === 'pct' ? '%' : '$'}
        </button>
      </div>

      <div className="holders-list" role="list">
        {rows.length === 0 ? (
          <div className="holders-empty">
            {showFriendskis && showThesis
              ? 'No friendskis with a thesis on these sides.'
              : showFriendskis
                ? 'No friendskis on these sides yet.'
                : showThesis
                  ? 'No theses posted on these sides yet.'
                  : 'No holders on these sides.'}
          </div>
        ) : (
          rows.map((h, index) => (
            <HolderRow
              key={`${hopKey}-${h.id}`}
              holder={h}
              changeMode={changeMode}
              showSideBadge={showSideBadge}
              selected={selectedId === h.id}
              onSelect={() => selectHolder(h)}
              onViewProfile={onViewProfile}
              enterDelay={Math.min(index, 10) * 0.04}
              enterDir={hopDir}
              liked={Boolean(notes.liked[h.id])}
              compact={compact}
              currentPrice={currentPrice}
              chartSeries={chartSeries}
            />
          ))
        )}
      </div>

      {canCompose ? (
        <form
          className="holders-compose"
          onSubmit={(e) => {
            e.preventDefault()
            publishThesis()
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            placeholder="Write your thesis on this buy…"
            maxLength={240}
            aria-label="Thesis on your position"
          />
          <button
            type="submit"
            className="holders-compose-send"
            aria-label="Post thesis"
            disabled={!draft.trim() || draft.trim() === storedThesis}
          >
            <Send size={15} strokeWidth={0} fill="currentColor" />
          </button>
        </form>
      ) : null}
    </div>
  )
}

const HolderRow = ({
  holder,
  changeMode,
  showSideBadge,
  selected,
  onSelect,
  onViewProfile,
  enterDelay,
  enterDir,
  liked,
  compact,
  currentPrice,
  chartSeries
}: {
  holder: MarketHolder
  changeMode: HoldersChangeMode
  showSideBadge: boolean
  selected: boolean
  onSelect: () => void
  onViewProfile?: (handle: string) => void
  enterDelay: number
  enterDir: -1 | 1
  liked: boolean
  compact: boolean
  currentPrice: number
  chartSeries: DataPoint[]
}) => {
  const rowRef = useRef<HTMLDivElement>(null)
  const positive = holder.changePct >= 0
  const changeLabel =
    changeMode === 'pct' ? formatSignedPct(holder.changePct) : formatSignedUsd(holder.changeUsd)
  const likeCount = (holder.thesisLikes ?? 0) + (liked ? 1 : 0)
  const toggleLike = () => toggleThesisLike(holder.id)
  const lastExit = useMemo(() => {
    const exits = holder.fills?.filter((fill) => fill.kind === 'exit') ?? []
    return exits.length > 0 ? exits[exits.length - 1] : null
  }, [holder.fills])
  const mark =
    holder.side === 'YES'
      ? Math.max(0.01, currentPrice || holder.entryCents / 100)
      : Math.max(0.01, 1 - (currentPrice || holder.entryCents / 100))
  const shares = holder.holdingsUsd / mark
  const showPreview = compact && selected && chartSeries.length >= 2 && (holder.fills?.length ?? 0) > 0

  useEffect(() => {
    if (!selected) return
    rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  return (
    <div
      ref={rowRef}
      className={`holders-row${holder.isYou ? ' holders-row--you' : ''}${selected ? ' is-selected' : ''}`}
      role="listitem"
      tabIndex={0}
      aria-expanded={selected}
      aria-label={
        selected
          ? `${holder.handle}, expanded. Activate to collapse`
          : `${holder.handle}. Activate to show position details`
      }
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
    >
      <motion.div
        className="holders-row-main"
        initial={{ y: enterDir >= 0 ? 22 : -22, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.42, delay: enterDelay, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="holders-identity">
          <button
            type="button"
            className="holders-avatar-btn"
            aria-label={`View ${holder.handle}`}
            onClick={(e) => {
              e.stopPropagation()
              onViewProfile?.(holder.handle)
            }}
          >
            <img
              src={holder.avatar}
              alt=""
              className="holders-avatar"
              onError={onAvatarError}
            />
          </button>
          <span className="holders-identity-text">
            <span className="holders-handle">
              <span className={holder.isYou ? 'holders-handle-name holders-handle-name--you' : 'holders-handle-name'}>
                {holder.handle}
              </span>
              {holder.isYou ? <span className="holders-you-mark">(YOU)</span> : null}
              {showSideBadge ? (
                <span
                  className={`holders-side-badge${holder.side === 'YES' ? ' is-yes' : ' is-no'}`}
                >
                  {holder.side}
                </span>
              ) : null}
              {holder.isFriendski ? (
                <span className="holders-friend-badge" title="Friendski">
                  ★
                </span>
              ) : null}
            </span>
            {!selected ? (
              <span className="holders-meta">
                Entry {holder.entryCents}¢ · {holder.holdDurationLabel}
              </span>
            ) : null}
          </span>
        </div>

        <div className="holders-stats">
          <span className="holders-value">{formatCompactUsd(holder.holdingsUsd)}</span>
          <span className={`holders-change${positive ? ' is-up' : ' is-down'}`}>
            {positive ? '▲' : '▼'} {changeLabel}
          </span>
        </div>
      </motion.div>

      {holder.thesis || selected ? (
        <div className="holders-thesis">
          <div className="holders-thesis-rail" aria-hidden />
          <div className="holders-thesis-body">
            <AnimatePresence initial={false}>
              {selected ? (
                <motion.div
                  className="holders-drop"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  <dl className="holders-drop-stats">
                    <div>
                      <dt>Entry</dt>
                      <dd>
                        {holder.entryCents}¢
                        <span className="holders-drop-stats-sub">
                          init {formatCompactUsd(holder.initialSizeUsd)}
                        </span>
                      </dd>
                    </div>
                    {lastExit ? (
                      <div>
                        <dt>Exit</dt>
                        <dd>
                          {lastExit.cents}¢
                          <span className="holders-drop-stats-sub">
                            {formatCompactUsd(lastExit.sizeUsd)} sold
                          </span>
                        </dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>Shares</dt>
                      <dd>
                        {formatShares(shares)} {holder.side}
                      </dd>
                    </div>
                    <div>
                      <dt>Held</dt>
                      <dd>{holder.holdDurationLabel}</dd>
                    </div>
                  </dl>
                </motion.div>
              ) : null}
            </AnimatePresence>
            {holder.thesis ? (
              <div className="holders-thesis-quote">
                <span className="holders-thesis-kicker">Thesis</span>
                <p className="holders-thesis-text">{holder.thesis}</p>
                <button
                  type="button"
                  className={`holders-thesis-likes${liked ? ' is-liked' : ''}`}
                  aria-pressed={liked}
                  aria-label={liked ? 'Unlike thesis' : 'Like thesis'}
                  data-sheet-no-swipe
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    toggleLike()
                  }}
                >
                  <Heart
                    size={12}
                    strokeWidth={2.2}
                    fill={liked ? 'currentColor' : 'none'}
                    aria-hidden
                  />
                  {likeCount}
                </button>
              </div>
            ) : null}
            <AnimatePresence initial={false}>
              {selected && showPreview ? (
                <motion.div
                  className="holders-drop holders-drop--chart"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  <HolderFillPreview holder={holder} series={chartSeries} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default HoldersTab
