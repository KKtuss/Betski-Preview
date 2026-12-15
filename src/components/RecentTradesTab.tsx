import { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Filter } from 'lucide-react'
import type { Trade } from '../types/trading'
import { onAvatarError } from '../utils/avatarUrl'
import { isFriendskiHandle } from '../data/profileRegistry'
import { useMarketSwipe } from './MarketSwipeFrame'
import './RecentTradesTab.css'

type RecentTradesTabProps = {
  trades: Trade[]
  showYes: boolean
  showNo: boolean
  onViewProfile?: (handle: string) => void
  compact?: boolean
}

const SIZE_FILTERS = [
  { minUsd: 0, label: 'All sizes' },
  { minUsd: 10, label: '$10+' },
  { minUsd: 25, label: '$25+' },
  { minUsd: 50, label: '$50+' },
  { minUsd: 100, label: '$100+' },
  { minUsd: 250, label: '$250+' }
] as const

const ROW_HEIGHT = 44
const OVERSCAN = 6
const VIRTUALIZE_AFTER = 20

const tradeSizeUsd = (trade: Trade) => (trade.quantity * trade.price) / 100

const formatTradeAge = (timestampMs: number | undefined, now: number, fallback: string) => {
  if (timestampMs == null || !Number.isFinite(timestampMs)) return fallback
  const secs = Math.max(0, Math.floor((now - timestampMs) / 1000))
  if (secs < 1) return 'now'
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h`
  return `${Math.floor(hrs / 24)}d`
}

const TradeRow = ({
  trade,
  index,
  hopDir,
  now,
  onViewProfile,
  animate
}: {
  trade: Trade
  index: number
  hopDir: number
  now: number
  onViewProfile?: (handle: string) => void
  animate: boolean
}) => {
  const side = trade.side ?? 'YES'
  const handle = trade.handle ?? 'anon'
  const sizeUsd = tradeSizeUsd(trade)
  const className = `trades-row trades-row--${trade.type}`

  const body = (
    <>
      <button type="button" className="trades-identity" onClick={() => onViewProfile?.(handle)}>
        <img
          src={trade.avatar || '/Stems/BetskiPEFFPEE.png'}
          alt=""
          className="trades-avatar"
          loading="lazy"
          decoding="async"
          onError={onAvatarError}
        />
        <span className="trades-handle">
          {handle}
          {isFriendskiHandle(handle) ? (
            <span className="trades-friend-badge" title="Friendski">
              ★
            </span>
          ) : null}
        </span>
      </button>

      <div className="trades-metrics">
        <span className={`trades-action is-${trade.type}`}>
          {trade.type === 'buy' ? 'Bought' : 'Sold'}
        </span>

        <span className="trades-size">
          $
          {sizeUsd.toLocaleString(undefined, {
            maximumFractionDigits: sizeUsd >= 100 ? 0 : 2
          })}
        </span>

        <span className={`trades-price${side === 'YES' ? ' is-yes' : ' is-no'}`}>
          {trade.price.toFixed(1)}¢
        </span>

        <span className="trades-age" title={trade.time}>
          {formatTradeAge(trade.timestampMs, now, trade.time)}
        </span>
      </div>
    </>
  )

  if (!animate) {
    return <div className={className}>{body}</div>
  }

  return (
    <motion.div
      className={className}
      layout={false}
      initial={{
        opacity: 0,
        y: hopDir >= 0 ? 18 : -18,
        backgroundColor:
          trade.type === 'buy' ? 'rgba(45, 213, 110, 0.16)' : 'rgba(255, 77, 77, 0.16)'
      }}
      animate={{ opacity: 1, y: 0, backgroundColor: 'rgba(0, 0, 0, 0)' }}
      exit={{ opacity: 0 }}
      transition={{
        opacity: { duration: 0.28, delay: Math.min(index, 10) * 0.04 },
        y: {
          duration: 0.42,
          delay: Math.min(index, 10) * 0.04,
          ease: [0.22, 1, 0.36, 1]
        },
        backgroundColor: {
          duration: 0.85,
          delay: Math.min(index, 10) * 0.04,
          ease: 'easeOut'
        }
      }}
    >
      {body}
    </motion.div>
  )
}

export const RecentTradesTab = ({
  trades,
  showYes,
  showNo,
  onViewProfile,
  compact = false
}: RecentTradesTabProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? swipe?.marketId ?? 'boot'
  const hopDir = swipe?.dir ?? 1
  const [showBuys, setShowBuys] = useState(true)
  const [showSells, setShowSells] = useState(true)
  const [showFriendskis, setShowFriendskis] = useState(false)
  const [minSizeUsd, setMinSizeUsd] = useState(0)
  const [sizeMenuOpen, setSizeMenuOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportH, setViewportH] = useState(0)
  const sizeFilterRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!sizeMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!sizeFilterRef.current?.contains(event.target as Node)) {
        setSizeMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSizeMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [sizeMenuOpen])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const sync = () => {
      setScrollTop(el.scrollTop)
      setViewportH(el.clientHeight)
    }
    sync()
    const onScroll = () => setScrollTop(el.scrollTop)
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null
    ro?.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro?.disconnect()
    }
  }, [compact, trades.length])

  const rows = useMemo(() => {
    return trades.filter((t) => {
      const side = t.side ?? 'YES'
      if (side === 'YES' && !showYes) return false
      if (side === 'NO' && !showNo) return false
      if (t.type === 'buy' && !showBuys) return false
      if (t.type === 'sell' && !showSells) return false
      if (showFriendskis && !isFriendskiHandle(t.handle)) return false
      if (tradeSizeUsd(t) < minSizeUsd) return false
      return true
    })
  }, [trades, showYes, showNo, showBuys, showSells, showFriendskis, minSizeUsd])

  const filterActive = showBuys || showSells
  const bothActions = showBuys && showSells
  const useVirtual = !compact && rows.length > VIRTUALIZE_AFTER
  const start = useVirtual
    ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
    : 0
  const end = useVirtual
    ? Math.min(rows.length, Math.ceil((scrollTop + Math.max(viewportH, ROW_HEIGHT)) / ROW_HEIGHT) + OVERSCAN)
    : rows.length
  const windowRows = useVirtual ? rows.slice(start, end) : rows
  const topPad = useVirtual ? start * ROW_HEIGHT : 0
  const bottomPad = useVirtual ? Math.max(0, (rows.length - end) * ROW_HEIGHT) : 0

  return (
    <div className={`trades-tab${compact ? ' trades-tab--compact' : ''}`}>
      <div className="trades-tab-toolbar">
        <div className="trades-filter-slider" role="group" aria-label="Trade action filters">
          <motion.div
            className="trades-filter-thumb"
            initial={false}
            animate={
              !filterActive
                ? { opacity: 0, left: 1, width: 'calc(50% - 1px)' }
                : bothActions
                  ? { opacity: 1, left: 1, width: 'calc(100% - 2px)' }
                  : showBuys
                    ? { opacity: 1, left: 1, width: 'calc(50% - 1px)' }
                    : { opacity: 1, left: '50%', width: 'calc(50% - 1px)' }
            }
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          <button
            type="button"
            aria-pressed={showBuys}
            className={`trades-filter-option${showBuys ? ' is-active' : ''}`}
            onClick={() => setShowBuys((v) => !v)}
          >
            Buys
          </button>
          <button
            type="button"
            aria-pressed={showSells}
            className={`trades-filter-option${showSells ? ' is-active' : ''}`}
            onClick={() => setShowSells((v) => !v)}
          >
            Sells
          </button>
        </div>
        <div className="trades-toolbar-end">
          <button
            type="button"
            aria-pressed={showFriendskis}
            className={`trades-friendskis-btn${showFriendskis ? ' is-active' : ''}`}
            onClick={() => setShowFriendskis((v) => !v)}
          >
            Friendskis
          </button>
          <div className="trades-size-filter" ref={sizeFilterRef}>
            <button
              type="button"
              className={`trades-size-filter-btn${minSizeUsd > 0 ? ' is-active' : ''}${sizeMenuOpen ? ' is-open' : ''}`}
              aria-label="Filter trades by size"
              aria-haspopup="menu"
              aria-expanded={sizeMenuOpen}
              title={minSizeUsd > 0 ? `Size ${minSizeUsd}+` : 'Filter by size'}
              onClick={() => setSizeMenuOpen((open) => !open)}
            >
              <Filter size={14} strokeWidth={2.25} aria-hidden />
            </button>
            {sizeMenuOpen && (
              <div className="trades-size-menu" role="menu" aria-label="Minimum print size">
                {SIZE_FILTERS.map((option) => (
                  <button
                    key={option.minUsd}
                    type="button"
                    role="menuitemradio"
                    aria-checked={minSizeUsd === option.minUsd}
                    className={`trades-size-menu-item${minSizeUsd === option.minUsd ? ' is-active' : ''}`}
                    onClick={() => {
                      setMinSizeUsd(option.minUsd)
                      setSizeMenuOpen(false)
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="trades-list" ref={listRef}>
        <div className="trades-cols" aria-hidden>
          <span className="trades-cols-trader">Trader</span>
          <div className="trades-metrics trades-metrics--header">
            <span className="trades-cols-action">Action</span>
            <span className="trades-cols-size">Size</span>
            <span className="trades-cols-price">Price</span>
            <span className="trades-cols-age">Age</span>
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="trades-empty">
            {showFriendskis ? 'No friendski trades in this filter.' : 'No trades in this filter.'}
          </div>
        ) : useVirtual ? (
          <div className="trades-virtual-body">
            {topPad > 0 ? <div style={{ height: topPad }} aria-hidden /> : null}
            {windowRows.map((trade, i) => {
              const index = start + i
              return (
                <TradeRow
                  key={`${hopKey}-${trade.id ?? `${trade.time}-${index}`}`}
                  trade={trade}
                  index={index}
                  hopDir={hopDir}
                  now={now}
                  onViewProfile={onViewProfile}
                  animate={index < 3}
                />
              )
            })}
            {bottomPad > 0 ? <div style={{ height: bottomPad }} aria-hidden /> : null}
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {windowRows.map((trade, index) => (
              <TradeRow
                key={`${hopKey}-${trade.id ?? `${trade.time}-${index}`}`}
                trade={trade}
                index={index}
                hopDir={hopDir}
                now={now}
                onViewProfile={onViewProfile}
                animate
              />
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  )
}

export default RecentTradesTab
