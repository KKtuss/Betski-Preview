import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronDown,
  Heart,
  UserPlus,
  Users
} from 'lucide-react'
import { PROFILE_TIME_WINDOWS, type ProfileTimeWindow } from '../../data/profileConstants'
import type { ProfileTrade } from '../../data/profileMock'
import { buildProfileEquityChartData } from '../../charts/data/providers/profileEquityProvider'
import { formatUsd, formatUsdSigned } from '../../utils/profileFormat'
import './ProfileAnalyticsPanel.css'

type ProfileAnalyticsPanelProps = {
  followers: number
  following: number
  likes: number
  totalPnl: number
  balance: number
  buyVolume: number
  sellVolume: number
  winRate: number
  pairCount: number
  avgPnl: number
  bestTrade: number
  worstTrade: number
  lpPnl?: number
  trades: ProfileTrade[]
  timeWindow: ProfileTimeWindow
  onTimeWindowChange?: (window: ProfileTimeWindow) => void
  /** Inside the phone trading shell, which already supplies the card. */
  embedded?: boolean
  /** Own-profile Trading Data: same performance card, no social strip. */
  hideSocial?: boolean
}

const ProfileAnalyticsPanel = ({
  followers,
  following,
  likes,
  totalPnl,
  balance,
  buyVolume,
  sellVolume,
  winRate,
  pairCount,
  avgPnl,
  bestTrade,
  worstTrade,
  trades,
  timeWindow,
  onTimeWindowChange,
  embedded = false,
  hideSocial = false
}: ProfileAnalyticsPanelProps) => {
  const positive = totalPnl >= 0
  const [windowOpen, setWindowOpen] = useState(false)
  const windowRef = useRef<HTMLDivElement>(null)
  const windowLabel = PROFILE_TIME_WINDOWS.find((row) => row.id === timeWindow)?.label ?? '30D'

  useEffect(() => {
    if (!windowOpen) return
    const onPointer = (event: PointerEvent) => {
      if (windowRef.current && !windowRef.current.contains(event.target as Node)) {
        setWindowOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [windowOpen])

  const windowChange = useMemo(() => {
    const data = buildProfileEquityChartData(trades, timeWindow, 160, 72, 4, 'trading', 0)
    const series = data.tradingSeries
    const periodPnl = series.length ? series[series.length - 1] : totalPnl
    const startEquity = balance - periodPnl
    const changePct = Math.abs(startEquity) < 1 ? null : (periodPnl / Math.abs(startEquity)) * 100
    return { changePct, rising: periodPnl >= 0 }
  }, [trades, timeWindow, balance, totalPnl])

  return (
    <section className={`profile-analytics${embedded ? ' is-embedded' : ''}${hideSocial ? ' is-trading-only' : ''}${positive ? ' is-up' : ' is-down'}`}>
      {hideSocial ? null : (
      <header className="profile-analytics__head">
        <div className="profile-analytics__title">
          <span className="profile-section-title">Analytics</span>
        </div>
      </header>
      )}

      {hideSocial ? null : (
      <div className="profile-analytics__block">
        <div className="profile-analytics__kicker">Social</div>
        <div className="profile-analytics__social">
          <div className="profile-analytics__social-stat">
            <Users className="profile-analytics__ico profile-analytics__ico--followers" size={28} strokeWidth={1.9} />
            <div className="profile-analytics__social-copy">
              <span className="profile-analytics__social-v">{followers.toLocaleString()}</span>
              <span className="profile-analytics__social-k">Followers</span>
            </div>
          </div>
          <div className="profile-analytics__social-stat">
            <UserPlus className="profile-analytics__ico profile-analytics__ico--following" size={28} strokeWidth={1.9} />
            <div className="profile-analytics__social-copy">
              <span className="profile-analytics__social-v">{following.toLocaleString()}</span>
              <span className="profile-analytics__social-k">Following</span>
            </div>
          </div>
          <div className="profile-analytics__social-stat">
            <Heart className="profile-analytics__ico profile-analytics__ico--likes" size={28} strokeWidth={1.9} />
            <div className="profile-analytics__social-copy">
              <span className="profile-analytics__social-v">{likes.toLocaleString()}</span>
              <span className="profile-analytics__social-k">Likes</span>
            </div>
          </div>
        </div>
      </div>
      )}

      <div className="profile-analytics__block profile-analytics__block--perf">
        <div className="profile-analytics__block-head">
          <div className="profile-analytics__kicker">Trading Performance</div>
          {onTimeWindowChange ? (
            <div className="profile-analytics__window" ref={windowRef}>
              <button
                type="button"
                className="profile-analytics__window-btn"
                aria-haspopup="listbox"
                aria-expanded={windowOpen}
                aria-label={`Time window ${windowLabel}`}
                onClick={() => setWindowOpen((open) => !open)}
              >
                {windowLabel}
                <ChevronDown size={11} strokeWidth={2.4} />
              </button>
              {windowOpen ? (
                <ul className="profile-analytics__window-menu" role="listbox">
                  {PROFILE_TIME_WINDOWS.map(({ id, label }) => (
                    <li key={id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={timeWindow === id}
                        className={timeWindow === id ? 'is-active' : undefined}
                        onClick={() => {
                          onTimeWindowChange(id)
                          setWindowOpen(false)
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="profile-analytics__stage-slot">
        <div className="profile-analytics__stage">
        <div className="profile-analytics__perf">
          <article className="profile-analytics__pnl">
            <div className="profile-analytics__pnl-copy">
              <div className="profile-analytics__pnl-label">Net PnL</div>
              <div className={`profile-analytics__pnl-value ${positive ? 'is-up' : 'is-down'}`}>
                {formatUsdSigned(totalPnl)}
              </div>
              {windowChange.changePct != null ? (
                <div className={`profile-analytics__chip ${windowChange.rising ? 'is-up' : 'is-down'}`}>
                  <ArrowUp size={11} strokeWidth={2.6} className={windowChange.rising ? '' : 'is-flipped'} />
                  {`${windowChange.changePct >= 0 ? '+' : ''}${windowChange.changePct.toFixed(1)}%`}
                </div>
              ) : null}
            </div>
          </article>
          <div className="profile-analytics__metrics">
            <article className={`profile-analytics__metric${winRate > 75 ? ' is-hot is-glow' : winRate > 50 ? ' is-warm' : ''}`}>
              <div className="profile-analytics__metric-k">Win Rate</div>
              <div className="profile-analytics__metric-v">{winRate.toFixed(0)}%</div>
            </article>
            <article className="profile-analytics__metric">
              <div className="profile-analytics__metric-k">Buy Volume</div>
              <div className="profile-analytics__metric-v">{formatUsd(buyVolume)}</div>
            </article>
            <article className="profile-analytics__metric">
              <div className="profile-analytics__metric-k">Sell Volume</div>
              <div className="profile-analytics__metric-v">{formatUsd(sellVolume)}</div>
            </article>
            <article className="profile-analytics__metric">
              <div className="profile-analytics__metric-k">Balance</div>
              <div className="profile-analytics__metric-v">{formatUsd(balance)}</div>
            </article>
          </div>
        </div>

      <div className="profile-analytics__foot">
        <article className="profile-analytics__foot-cell">
          <div className="profile-analytics__foot-k">Nb. Trades</div>
          <div className="profile-analytics__foot-v">{pairCount}</div>
        </article>
        <article className="profile-analytics__foot-cell">
          <div className="profile-analytics__foot-k">Avg / Trade</div>
          <div className="profile-analytics__foot-v">{formatUsdSigned(avgPnl)}</div>
        </article>
        <article className="profile-analytics__foot-cell">
          <div className="profile-analytics__foot-k">Best Trade</div>
          <div className="profile-analytics__foot-v">{formatUsdSigned(bestTrade)}</div>
        </article>
        <article className="profile-analytics__foot-cell">
          <div className="profile-analytics__foot-k">Worst Trade</div>
          <div className="profile-analytics__foot-v">{formatUsdSigned(worstTrade)}</div>
        </article>
      </div>
        </div>
        </div>
      </div>
    </section>
  )
}

export default ProfileAnalyticsPanel
