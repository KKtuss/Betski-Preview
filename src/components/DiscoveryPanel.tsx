import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { TrendingUp, Plus, ChevronDown, Pencil, Check } from 'lucide-react'
import VsMark from './icons/VsMark'
import { useMarketTick } from '../hooks/useMarketTick'
import { loadDiscoveryCatalog, subscribeDiscoveryCatalog, saveDiscoveryCatalog, ensureDiscoveryThumbnails } from '../data/discoveryStore'
import { getPromotionProgress } from '../utils/wagerPromotion'
import type {
  Batch,
  MarketSortKey,
  Wager,
  WagerSortKey
} from '../types/discovery'
import MarketRow from './discovery/MarketRow'
import WagerRow from './discovery/WagerRow'
import './Panel.css'
import './DiscoveryPanel.css'

interface DiscoveryPanelProps {
  onCreateWager?: () => void
  injectWager?: Wager | null
  onWagerInjected?: () => void
  onOpenMarket?: (marketId: string) => void
  onExecuteTrade?: (params: {
    marketId: string
    marketName: string
    side: 'yes' | 'no'
    usdAmount: number
    price: number
  }) => void
  onViewProfile?: (handle: string) => void
  walletBalance?: number
  isVisible?: boolean
}
const LIST_CONTAINER_VARIANTS = {
  hidden: { opacity: 1 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.04, delayChildren: 0.04 }
  }
}

const DISCOVERY_QUICK_BUY_KEY = 'betski.discoveryQuickBuyPresets.v1'
const DEFAULT_QUICK_BUY_PRESETS = [10, 25, 50, 100]

const normalizeQuickBuy = (raw: string, fallback: number) => {
  const n = Math.round(Number(String(raw).replace(/[^\d]/g, '')))
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(10_000, n)
}

const loadQuickBuyPresets = (): number[] => {
  try {
    const raw = localStorage.getItem(DISCOVERY_QUICK_BUY_KEY)
    if (!raw) return [...DEFAULT_QUICK_BUY_PRESETS]
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length !== DEFAULT_QUICK_BUY_PRESETS.length) {
      return [...DEFAULT_QUICK_BUY_PRESETS]
    }
    return parsed.map((value, i) =>
      normalizeQuickBuy(String(value ?? ''), DEFAULT_QUICK_BUY_PRESETS[i] ?? 10)
    )
  } catch {
    return [...DEFAULT_QUICK_BUY_PRESETS]
  }
}

const saveQuickBuyPresets = (presets: number[]) => {
  try {
    localStorage.setItem(DISCOVERY_QUICK_BUY_KEY, JSON.stringify(presets))
  } catch {
    /* ignore */
  }
}

const DiscoveryPanel = ({
  onCreateWager,
  injectWager,
  onWagerInjected,
  onOpenMarket,
  onExecuteTrade,
  onViewProfile,
  isVisible = true
}: DiscoveryPanelProps) => {
  const [batches, setBatches] = useState<Batch[]>(() => loadDiscoveryCatalog().batches)
  const [wagers, setWagers] = useState<Wager[]>(() => loadDiscoveryCatalog().wagers)

  useEffect(() => {
    if (!isVisible) return
    void ensureDiscoveryThumbnails()
  }, [isVisible])

  useEffect(() => {
    return subscribeDiscoveryCatalog(() => {
      const catalog = loadDiscoveryCatalog()
      setBatches(catalog.batches)
      setWagers(catalog.wagers)
    })
  }, [])
  // Markets and Wagers can be toggled independently (one or both selected).
  const [showMarkets, setShowMarkets] = useState(true)
  const [showWagers, setShowWagers] = useState(false)
  const [marketSort, setMarketSort] = useState<MarketSortKey>('trending')
  const [quickBuyUsd, setQuickBuyUsd] = useState(25)
  const [buyPresets, setBuyPresets] = useState<number[]>(() => loadQuickBuyPresets())
  const [draftBuyPresets, setDraftBuyPresets] = useState<number[]>(() => loadQuickBuyPresets())
  const [editingBuyPresets, setEditingBuyPresets] = useState(false)
  const [wagerSort, setWagerSort] = useState<WagerSortKey>('active')
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const sortMenuRef = useRef<HTMLDivElement>(null)

  const toggleMarkets = () => {
    setShowMarkets(prev => {
      if (prev && !showWagers) return prev // keep at least one selected
      return !prev
    })
  }

  const toggleWagers = () => {
    setShowWagers(prev => {
      if (prev && !showMarkets) return prev // keep at least one selected
      return !prev
    })
  }

  // Close sort menu on outside click
  useEffect(() => {
    if (!sortMenuOpen) return
    const handle = (e: MouseEvent) => {
      if (!sortMenuRef.current?.contains(e.target as Node)) setSortMenuOpen(false)
    }
    window.addEventListener('mousedown', handle)
    return () => window.removeEventListener('mousedown', handle)
  }, [sortMenuOpen])

  // When the parent publishes a wager via the creation overlay, ensure Wagers is on.
  useEffect(() => {
    if (!injectWager) return
    setShowWagers(true)
    setWagerSort('newest')
    onWagerInjected?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [injectWager])

  // Persist live discovery state (sim ticks, promotions, edits) to localStorage.
  const skipPersistRef = useRef(true)
  useEffect(() => {
    if (skipPersistRef.current) {
      skipPersistRef.current = false
      return
    }
    const timer = window.setTimeout(() => {
      // Wagers belong to the promotion engine now; re-read them at write time so
      // this debounce can't flush a stale mirror over a fresher engine tick.
      saveDiscoveryCatalog({ version: 1, batches, wagers: loadDiscoveryCatalog().wagers })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [batches])

  // Slightly slower than the main heartbeat â€” discovery is a "lobby" view.
  const tick = useMarketTick(3200)

  // Evolve non-price discovery metadata without forking canonical chart history.
  useEffect(() => {
    if (tick.idx === 0) return
    setBatches(prev =>
      prev.map((b, i) => {
        const rng = tick.rng
        const vol = 0.55 + ((i * 1009 + 7) % 13) / 12 * 1.25

        let next: Batch = b

        if (rng() < 0.18 + vol * 0.16) {
          const volumeBump = Math.round(rng() * 110 * vol + (rng() < 0.1 ? rng() * 700 * vol : 0))
          next = {
            ...next,
            volume: b.volume + volumeBump,
            volume24h: b.volume24h + volumeBump
          }
        }

        // Holders drift on their own slow schedule â€” independent of the
        // price update, so even "calm" batches occasionally gain a follower.
        if (rng() < 0.06 * vol) {
          next = { ...next, holders: next.holders + (rng() < 0.7 ? 1 : 2) }
        }

        return next
      })
    )
    // tick.idx is the only stable dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick.idx])

  // Wager book growth and promotion live in `wagerPromotionEngine` so they keep
  // running when this panel is unmounted. This view just mirrors the catalog.

  const visibleBatchKey = useMemo(
    () => batches.filter((b) => !b.hidden).map((b) => b.id).join('|'),
    [batches]
  )

  // Freeze the visible order based on a snapshot taken whenever the sort or
  // visible market set changes, so live volume changes don't reshuffle rows.
  const orderedIds = useMemo(() => {
    const copy = batches.filter((b) => !b.hidden)
    if (marketSort === 'expiring') {
      copy.sort((a, b) => a.resolutionTimestamp - b.resolutionTimestamp)
    } else if (marketSort === 'newest') {
      copy.sort((a, b) => b.resolutionTimestamp - a.resolutionTimestamp)
    } else {
      copy.sort((a, b) => b.volume - a.volume)
    }
    return copy.map(b => b.id)
    // intentionally NOT depending on all of `batches` â€” re-sort only when the
    // visible set changes, not on each live tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketSort, visibleBatchKey])

  const sortedBatches = useMemo(() => {
    const byId = new Map(batches.map(b => [b.id, b]))
    return orderedIds.map(id => byId.get(id)).filter((b): b is Batch => Boolean(b))
  }, [batches, orderedIds])

  // Wager ordering is also frozen on tab/sort changes so live pool updates
  // don't make the table shuffle around. The IDs of newly-published wagers
  // (added at the top of the list) are included so they appear immediately.
  const orderedWagerIds = useMemo(() => {
    const copy = wagers.filter((w) => !w.hidden)
    if (wagerSort === 'promotion') {
      copy.sort((a, b) => getPromotionProgress(b).pct - getPromotionProgress(a).pct)
    } else if (wagerSort === 'newest') {
      copy.sort((a, b) => b.createdAtTimestamp - a.createdAtTimestamp)
    } else if (wagerSort === 'expiring') {
      copy.sort((a, b) => a.resolutionTimestamp - b.resolutionTimestamp)
    } else {
      copy.sort((a, b) => b.pool - a.pool)
    }
    return copy.map(w => w.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wagerSort, showWagers, wagers.length, injectWager?.id])

  const sortedWagers = useMemo(() => {
    const byId = new Map(wagers.map(w => [w.id, w]))
    return orderedWagerIds.map(id => byId.get(id)).filter((w): w is Wager => Boolean(w))
  }, [wagers, orderedWagerIds])

  // Both selected: weave wagers and markets into one stream.
  const mixedItems = useMemo(() => {
    const out: ({ kind: 'wager'; wager: Wager } | { kind: 'market'; batch: Batch })[] = []
    const max = Math.max(sortedWagers.length, sortedBatches.length)
    for (let i = 0; i < max; i++) {
      if (i < sortedWagers.length) out.push({ kind: 'wager', wager: sortedWagers[i] })
      if (i < sortedBatches.length) out.push({ kind: 'market', batch: sortedBatches[i] })
    }
    return out
  }, [sortedWagers, sortedBatches])

  const listItems = useMemo(() => {
    if (showWagers && !showMarkets) {
      return sortedWagers.map((wager) => ({ kind: 'wager' as const, id: wager.id, wager }))
    }
    if (showMarkets && !showWagers) {
      return sortedBatches.map((batch) => ({ kind: 'market' as const, id: batch.id, batch }))
    }
    return mixedItems.map((entry) =>
      entry.kind === 'wager'
        ? { kind: 'wager' as const, id: entry.wager.id, wager: entry.wager }
        : { kind: 'market' as const, id: entry.batch.id, batch: entry.batch }
    )
  }, [showWagers, showMarkets, sortedWagers, sortedBatches, mixedItems])

  const wagerSortOptions: { id: WagerSortKey; label: string }[] = [
    { id: 'active', label: 'Most active' },
    { id: 'promotion', label: 'Closest to promotion' },
    { id: 'newest', label: 'Newest' },
    { id: 'expiring', label: 'Expiring soon' },
  ]

  const marketSortOptions: { id: MarketSortKey; label: string }[] = [
    { id: 'trending', label: 'Trending' },
    { id: 'expiring', label: 'Expiring soon' },
    { id: 'newest', label: 'Newest' },
  ]

  // Wagers-only uses wager sort keys; markets-only and mixed use market sort.
  const isWagerSort = showWagers && !showMarkets
  const sortOptions = isWagerSort ? wagerSortOptions : marketSortOptions
  const activeSortValue: string = isWagerSort ? wagerSort : marketSort
  const activeSortLabel =
    sortOptions.find(o => o.id === activeSortValue)?.label ?? sortOptions[0].label
  const handleSortSelect = (id: string) => {
    if (isWagerSort) setWagerSort(id as WagerSortKey)
    else setMarketSort(id as MarketSortKey)
    setSortMenuOpen(false)
  }

  const quickBuyPresetIdx = buyPresets.findIndex(v => v === quickBuyUsd)
  const presetsRef = useRef<HTMLDivElement>(null)
  const [thumbPos, setThumbPos] = useState({ left: 0, width: 0 })

  useLayoutEffect(() => {
    const root = presetsRef.current
    if (!root) return

    const syncThumb = () => {
      if (editingBuyPresets || quickBuyPresetIdx < 0) return
      const pills = root.querySelectorAll<HTMLElement>(':scope > .discovery-quickbuy-pill')
      const pill = pills[quickBuyPresetIdx]
      if (!pill) return
      const next = { left: pill.offsetLeft, width: pill.offsetWidth }
      setThumbPos((prev) => (prev.left === next.left && prev.width === next.width ? prev : next))
    }

    syncThumb()
    const ro = new ResizeObserver(syncThumb)
    ro.observe(root)
    return () => ro.disconnect()
  }, [quickBuyPresetIdx, buyPresets, editingBuyPresets])

  const toggleBuyPresetEditor = () => {
    if (editingBuyPresets) {
      const next = draftBuyPresets.map((value, i) =>
        normalizeQuickBuy(String(value), DEFAULT_QUICK_BUY_PRESETS[i] ?? 10)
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

  return (
    <motion.div
      className="panel discovery-panel"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="panel-header discovery-header">
        <div className="discovery-left">
          <div className="discovery-title discovery-title--gradient">DISCOVERY</div>
          <div className="discovery-mode-toggle discovery-mode-toggle--multi" role="group" aria-label="Bet type">
            <motion.div
              className="discovery-mode-thumb"
              initial={false}
              animate={
                showMarkets && showWagers
                  ? { left: 2, width: 'calc(100% - 4px)' }
                  : showMarkets
                    ? { left: 2, width: 'calc(50% - 2px)' }
                    : { left: 'calc(50%)', width: 'calc(50% - 2px)' }
              }
              transition={{ type: 'spring', stiffness: 620, damping: 38, mass: 0.6 }}
            />
            <button
              type="button"
              aria-pressed={showMarkets}
              className={`discovery-mode-option ${showMarkets ? 'active' : ''}`}
              onClick={toggleMarkets}
            >
              <TrendingUp size={15} strokeWidth={3.4} absoluteStrokeWidth />
              <span>Markets</span>
            </button>
            <button
              type="button"
              aria-pressed={showWagers}
              className={`discovery-mode-option ${showWagers ? 'active' : ''}`}
              onClick={toggleWagers}
            >
              <VsMark className="discovery-mode-vs" />
              <span>Wagers</span>
            </button>
          </div>
        </div>
        <div className="discovery-header-tools">
          <div className="discovery-tabs discovery-tabs--wagers">
            <div className="discovery-sort" ref={sortMenuRef}>
              <button
                type="button"
                className="discovery-sort-trigger"
                onClick={() => setSortMenuOpen(prev => !prev)}
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
              >
                <span className="discovery-sort-label">Sort: </span>
                <span className="discovery-sort-value">{activeSortLabel}</span>
                <ChevronDown size={14} />
              </button>
              <AnimatePresence>
                {sortMenuOpen && (
                  <motion.ul
                    className="discovery-sort-menu"
                    role="listbox"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                  >
                    {sortOptions.map(opt => (
                      <li key={opt.id} role="option" aria-selected={activeSortValue === opt.id}>
                        <button
                          type="button"
                          className={`discovery-sort-option ${activeSortValue === opt.id ? 'active' : ''}`}
                          onClick={() => handleSortSelect(opt.id)}
                        >
                          {opt.label}
                        </button>
                      </li>
                    ))}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          </div>
          <div className="discovery-header-actions">
            {showWagers && (
              <button
                type="button"
                className="discovery-create-wager"
                onClick={() => onCreateWager?.()}
                aria-label="Create a new wager"
              >
                <Plus size={14} strokeWidth={3} />
                <span>Create wager</span>
              </button>
            )}
            <div className="discovery-quickbuy">
              <div className="discovery-quickbuy-label">Quick buy</div>
              <div className="discovery-quickbuy-pills" role="group" aria-label="Quick buy amount">
                <div ref={presetsRef} className="discovery-quickbuy-presets">
                  <div
                    className="discovery-quickbuy-thumb"
                    style={{
                      opacity: quickBuyPresetIdx >= 0 && !editingBuyPresets ? 1 : 0,
                      left: thumbPos.left,
                      width: thumbPos.width,
                    }}
                    aria-hidden
                  />
                  {(editingBuyPresets ? draftBuyPresets : buyPresets).map((v, index) =>
                    editingBuyPresets ? (
                      <label key={`edit-${index}`} className="discovery-quickbuy-pill discovery-quickbuy-pill--edit">
                        <input
                          type="text"
                          inputMode="numeric"
                          size={1}
                          maxLength={5}
                          value={v === 0 ? '' : v}
                          aria-label={`Quick buy preset ${index + 1}`}
                          onChange={(e) => {
                            const n = e.target.value.replace(/[^\d]/g, '')
                            setDraftBuyPresets((prev) => {
                              const next = [...prev]
                              next[index] = n === '' ? 0 : Number(n)
                              return next
                            })
                          }}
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
                        />
                      </label>
                    ) : (
                      <button
                        key={`preset-${index}-${v}`}
                        type="button"
                        className={`discovery-quickbuy-pill ${quickBuyUsd === v ? 'active' : ''}`}
                        onClick={() => setQuickBuyUsd(v)}
                      >
                        ${v}
                      </button>
                    )
                  )}
                </div>
                <span className="discovery-quickbuy-input-scale">
                  <input
                    className="discovery-quickbuy-input"
                    value={String(quickBuyUsd)}
                    onChange={(e) => {
                      const n = Math.max(1, Math.min(10_000, Number(e.target.value.replace(/[^\d]/g, '')) || 0))
                      setQuickBuyUsd(n)
                    }}
                    inputMode="numeric"
                    aria-label="Custom quick buy amount"
                  />
                </span>
                <button
                  type="button"
                  className="discovery-quickbuy-edit"
                  onClick={toggleBuyPresetEditor}
                  aria-label={editingBuyPresets ? 'Save quick buy amounts' : 'Edit quick buy amounts'}
                  title={editingBuyPresets ? 'Save amounts' : 'Edit amounts'}
                >
                  {editingBuyPresets ? (
                    <Check size={13} strokeWidth={2.6} aria-hidden />
                  ) : (
                    <Pencil size={12} strokeWidth={2.4} aria-hidden />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="panel-content discovery-content">
        <motion.div
          className={`discovery-list${showMarkets && showWagers ? ' discovery-list--mixed' : ''}`}
          variants={LIST_CONTAINER_VARIANTS}
          initial="hidden"
          animate="show"
        >
          <div className="discovery-list-inner">
            <AnimatePresence initial={false}>
              {listItems.map((entry) =>
                entry.kind === 'wager' ? (
                  <WagerRow
                    key={entry.id}
                    wager={entry.wager}
                    quickBuyUsd={quickBuyUsd}
                    onOpenMarket={onOpenMarket}
                    onExecuteTrade={onExecuteTrade}
                    onViewProfile={onViewProfile}
                  />
                ) : (
                  <MarketRow
                    key={entry.id}
                    batch={entry.batch}
                    quickBuyUsd={quickBuyUsd}
                    onOpenMarket={onOpenMarket}
                    onExecuteTrade={onExecuteTrade}
                    onViewProfile={onViewProfile}
                  />
                )
              )}
            </AnimatePresence>
            {listItems.length === 0 && (
              <div className="discovery-empty">
                {showWagers && !showMarkets
                  ? 'No wagers yet — be the first to launch one.'
                  : 'Nothing to show yet.'}
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </motion.div>
  )
}

export default DiscoveryPanel
