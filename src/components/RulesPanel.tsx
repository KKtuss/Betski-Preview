import { motion, AnimatePresence } from 'framer-motion'
import { memo, useEffect, useState } from 'react'
import type { OpenBet, WagerFill } from '../types/discovery'
import { formatCompactUsd } from '../utils/formatCompact'
import { formatUsdSigned } from '../utils/profileFormat'
import { forceToggleBondMarket } from '../data/wagerPromotionEngine'
import { addLiquidity, removeLiquidity, useLpBook } from '../data/lpBook'
import LpLiquiditySheet from './market/LpLiquiditySheet'
import './market/LpLiquidity.css'
import { useMarketSwipe } from './MarketSwipeFrame'
import RouletteStat from './shared/RouletteStat'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import './Panel.css'

export interface Rule {
  label: string
  value: string
}

export interface Holder {
  address: string
  amount: string
  percentage: string
}

export interface LpPosition {
  address: string
  liquidity: string
  share: string
  avatar?: string
}

interface RulesPanelProps {
  variant?: 'market' | 'wager'
  rules?: Rule[]
  lpPositions?: LpPosition[]
  openBets?: OpenBet[]
  wagerFills?: WagerFill[]
  poolTotal?: number
  /** Bonded market this LP book belongs to. When set, the book is live. */
  marketId?: string
  marketName?: string
  bandLow?: number
  bandHigh?: number
  youHandle?: string
  /** Skip mount slide when parent MarketSwipeFrame already owns the hop. */
  suppressMountMotion?: boolean
}

const RulesPanel = ({
  variant = 'market',
  rules: externalRules,
  lpPositions: externalLpPositions,
  openBets = [],
  wagerFills = [],
  poolTotal = 0,
  marketId,
  marketName,
  bandLow = 0,
  bandHigh = 0,
  youHandle,
  suppressMountMotion = false
}: RulesPanelProps) => {
  const isWager = variant === 'wager'
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? swipe?.marketId
  const hopDir = swipe?.dir ?? 1
  const [activeTab, setActiveTab] = useState<'rules' | 'lp' | 'pool' | 'fills'>('rules')
  const [lpSheet, setLpSheet] = useState<'add' | 'remove' | null>(null)
  const lpBook = useLpBook()
  const liveLp = marketId
    ? lpBook.positions
        .filter((row) => row.marketId === marketId && row.liquidityUsd > 0)
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    : []
  const yourLp = youHandle ? liveLp.find((row) => row.handle === youHandle) : undefined
  const poolUsd = liveLp.reduce((sum, row) => sum + row.liquidityUsd, 0)

  useEffect(() => {
    setActiveTab('rules')
  }, [variant])

  const defaultRules = [
    { label: 'Resolution', value: 'never' },
    { label: 'Liquidity', value: 'approximately' },
    { label: 'Volume (24h)', value: '$12.4K' }
  ]

  const defaultLpPositions = [
    { address: '0xB12...A901', liquidity: '$1.24M', share: '18.4%', avatar: resolveProfileAvatar('moggorrr') },
    { address: '0x9A8...2F10', liquidity: '$980k', share: '14.6%', avatar: resolveProfileAvatar('DeskWhale') },
    { address: '0x1D4...C772', liquidity: '$640k', share: '9.5%', avatar: resolveProfileAvatar('ClipQueen') },
    { address: '0x7E6...0B31', liquidity: '$420k', share: '6.3%', avatar: resolveProfileAvatar('NovaTape') },
    { address: '0x3C2...8D19', liquidity: '$310k', share: '4.7%', avatar: resolveProfileAvatar('ViralVince') }
  ]

  const rules = externalRules || defaultRules
  const lpPositions = externalLpPositions || defaultLpPositions

  const sortedBets = [...openBets].sort((a, b) => b.volume - a.volume)
const shareWidth = (value: number | string) => {
  const n = typeof value === 'number' ? value : Number(String(value).replace('%', ''))
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

  return (
    <motion.div
      className="panel rules-panel"
      initial={suppressMountMotion ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={suppressMountMotion ? { duration: 0 } : { duration: 0.5, delay: 0.3 }}
      whileHover={{ scale: 1 }}
    >
      <motion.div
        className="panel-header"
        initial={suppressMountMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={suppressMountMotion ? { duration: 0 } : { duration: 0.4, delay: 0.5 }}
      >
        <div className="panel-tabs">
          <button
            className={`panel-tab ${activeTab === 'rules' ? 'active' : ''}`}
            onClick={() => setActiveTab('rules')}
          >
            RULES
          </button>
          {isWager ? (
            <>
              <button
                className={`panel-tab ${activeTab === 'pool' ? 'active' : ''}`}
                onClick={() => setActiveTab('pool')}
              >
                POOL
              </button>
              <button
                className={`panel-tab ${activeTab === 'fills' ? 'active' : ''}`}
                onClick={() => setActiveTab('fills')}
              >
                FILLS
              </button>
            </>
          ) : (
            <button
              className={`panel-tab ${activeTab === 'lp' ? 'active' : ''}`}
              onClick={() => setActiveTab('lp')}
            >
              LP
            </button>
          )}
        </div>

        {import.meta.env.DEV && (swipe?.marketId || hopKey) ? (
          <button
            type="button"
            className="rules-dev-bond-btn"
            title={
              isWager
                ? 'DEV: bond this wager into a market'
                : 'DEV: revert this market back to a wager'
            }
            onClick={() => {
              const marketId = swipe?.marketId ?? String(hopKey).split(':')[0]
              forceToggleBondMarket(marketId)
            }}
          >
            {isWager ? 'BOND' : 'UNBOND'}
          </button>
        ) : null}
      </motion.div>
      <div className="panel-content">
        {/* initial={false}: skip enter on market remount; tab switches still animate. */}
        <AnimatePresence mode="wait" initial={false}>
          {activeTab === 'rules' && (
            <motion.div
              key="rules"
              className="rules-list rules-tab-content"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              transition={{ duration: 0.2 }}
            >
              {rules.map((rule, index) => (
                <div key={rule.label} className="rule-item">
                  <span className="rule-label">{rule.label} :</span>
                  <span className="rule-value" title={rule.value}>
                    <RouletteStat
                      value={rule.value}
                      shuffleKey={hopKey}
                      spinDir={hopDir}
                      delayMs={index * 45}
                      onHop="fade"
                    />
                  </span>
                </div>
              ))}
            </motion.div>
          )}

          {activeTab === 'pool' && isWager && (
            <motion.div
              key="pool"
              className="rules-list rules-book"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2 }}
            >
              {sortedBets.map((bet, index) => {
                const share = poolTotal > 0 ? Math.round((bet.volume / poolTotal) * 100) : 0
                return (
                  <div key={bet.yesOdds} className="rules-book-row">
                    <span className="rules-book-id">
                      <RouletteStat
                        value={bet.yesOdds}
                        format={(v) => `${Math.round(Number(v))}¢ / ${100 - Math.round(Number(v))}¢`}
                        shuffleKey={hopKey}
                        spinDir={hopDir}
                        delayMs={index * 40}
                        spinMs={760}
                        onHop="fade"
                      />
                    </span>
                    <span className="rules-book-share">
                      <RouletteStat
                        value={share}
                        format={(v) => (poolTotal > 0 ? `${Math.round(Number(v))}%` : '—')}
                        shuffleKey={hopKey}
                        spinDir={hopDir}
                        delayMs={index * 40 + 60}
                        spinMs={760}
                        onHop="fade"
                      />
                    </span>
                    <span className="rules-book-amt">
                      <RouletteStat
                        value={bet.volume}
                        format={(v) => formatCompactUsd(Number(v))}
                        shuffleKey={hopKey}
                        spinDir={hopDir}
                        delayMs={index * 40 + 30}
                        spinMs={760}
                        onHop="fade"
                      />
                    </span>
                    <span className="rules-book-bar" aria-hidden>
                      <span style={{ width: `${shareWidth(share)}%` }} />
                    </span>
                  </div>
                )
              })}
            </motion.div>
          )}

          {activeTab === 'fills' && isWager && (
            <motion.div
              key="fills"
              className="rules-list wager-rules-fills"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2 }}
            >
              {wagerFills.length === 0 ? (
                <div className="wager-fills-empty">No individual fills recorded yet.</div>
              ) : (
                wagerFills.slice(0, 24).map((fill, index) => (
                  <div key={fill.id} className="wager-rules-fill-row">
                    <span className="wager-rules-fill-handle">@{fill.handle}</span>
                    <span className={`wager-fill-side wager-fill-side--${fill.side === 'YES' ? 'yes' : 'no'}`}>
                      {fill.side}
                    </span>
                    <span>
                      <RouletteStat
                        value={fill.yesOdds}
                        format={(v) => `${Math.round(Number(v))}¢`}
                        shuffleKey={hopKey}
                        spinDir={hopDir}
                        delayMs={Math.min(index, 8) * 35 + 20}
                        spinMs={720}
                        onHop="fade"
                      />
                    </span>
                    <span>
                      <RouletteStat
                        value={fill.usdAmount}
                        format={(v) => formatCompactUsd(Number(v))}
                        shuffleKey={hopKey}
                        spinDir={hopDir}
                        delayMs={Math.min(index, 8) * 35 + 50}
                        spinMs={720}
                        onHop="fade"
                      />
                    </span>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {activeTab === 'lp' && !isWager && (
            <motion.div
              key="lp"
              className="rules-list rules-book"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2 }}
            >
              {marketId ? (
                <div className="rules-lp">
                  <div className="rules-lp-summary">
                    <div>
                      <span>Pool</span>
                      <strong>{formatCompactUsd(poolUsd)}</strong>
                    </div>
                    <div>
                      <span>Your share</span>
                      <strong>{yourLp ? `${yourLp.sharePct.toFixed(1)}%` : '—'}</strong>
                    </div>
                    <div>
                      <span>Fees</span>
                      <strong>{yourLp ? formatUsdSigned(yourLp.feesUsd) : '—'}</strong>
                    </div>
                  </div>
                  <p className="rules-lp-note">
                    LPs are the stakes that bonded this market, plus anyone who adds after.
                  </p>
                  <div className="rules-lp-actions">
                    <button type="button" onClick={() => setLpSheet('add')}>Add liquidity</button>
                    <button type="button" disabled={!yourLp} onClick={() => setLpSheet('remove')}>Remove</button>
                  </div>
                  {liveLp.length === 0 ? (
                    <p className="rules-lp-note">No liquidity in this market yet.</p>
                  ) : (
                    liveLp.map((lp) => {
                      const yours = lp.handle === youHandle
                      return (
                        <div key={lp.id} className={`rules-book-row rules-book-row--lp${yours ? ' is-you' : ''}`}>
                          <img
                            className="rules-book-avatar"
                            src={lp.avatar || resolveProfileAvatar(lp.handle)}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={onAvatarError}
                          />
                          <span className="rules-book-id">
                            <span className="is-mono" title={lp.handle}>
                              {yours ? 'You' : `@${lp.handle}`}
                            </span>
                            <span className="rules-book-bar" aria-hidden>
                              <span style={{ width: `${shareWidth(lp.sharePct)}%` }} />
                            </span>
                          </span>
                          <span className="rules-book-stats">
                            <span className="rules-book-share">{`${lp.sharePct.toFixed(1)}%`}</span>
                            <span className="rules-book-amt">{formatCompactUsd(lp.liquidityUsd)}</span>
                          </span>
                        </div>
                      )
                    })
                  )}
                </div>
              ) : (
                lpPositions.map((lp, index) => (
                  <div key={`${lp.address}-${index}`} className="rules-book-row rules-book-row--lp">
                    <img
                      className="rules-book-avatar"
                      src={lp.avatar || resolveProfileAvatar(lp.address.replace(/^@/, ''))}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={onAvatarError}
                    />
                    <span className="rules-book-id">
                      <span className="is-mono" title={lp.address}>
                        {lp.address}
                      </span>
                      <span className="rules-book-bar" aria-hidden>
                        <span style={{ width: `${shareWidth(lp.share)}%` }} />
                      </span>
                    </span>
                    <span className="rules-book-stats">
                      <span className="rules-book-share">
                        <RouletteStat
                          value={lp.share}
                          shuffleKey={hopKey}
                          spinDir={hopDir}
                          delayMs={index * 40 + 50}
                          spinMs={760}
                          onHop="fade"
                        />
                      </span>
                      <span className="rules-book-amt">
                        <RouletteStat
                          value={lp.liquidity}
                          shuffleKey={hopKey}
                          spinDir={hopDir}
                          delayMs={index * 40 + 20}
                          spinMs={760}
                          onHop="fade"
                        />
                      </span>
                    </span>
                  </div>
                ))
              )}
              {lpSheet && marketId ? (
                <LpLiquiditySheet
                  mode={lpSheet}
                  marketName={marketName || 'Market'}
                  bandLow={bandLow}
                  bandHigh={bandHigh}
                  availableUsd={yourLp?.liquidityUsd ?? 0}
                  onClose={() => setLpSheet(null)}
                  onConfirm={(usd) => {
                    if (!youHandle) return
                    if (lpSheet === 'add') addLiquidity(marketId, youHandle, usd)
                    else removeLiquidity(marketId, youHandle, usd)
                  }}
                />
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

export default memo(RulesPanel)
