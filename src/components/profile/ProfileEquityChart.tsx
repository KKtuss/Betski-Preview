import { useId, useMemo, useState } from 'react'
import { PROFILE_TIME_WINDOWS, type ProfileTimeWindow } from '../../data/profileConstants'
import type { ProfileTrade } from '../../data/profileMock'
import { ChartContainer } from '../../charts/core/ChartContainer'
import { ChartCrosshair } from '../../charts/core/ChartCrosshair'
import { ChartLegend } from '../../charts/core/ChartLegend'
import { ChartStateView } from '../../charts/core/ChartStateView'
import { ChartSvg } from '../../charts/core/ChartSvg'
import { ChartTooltip, ChartTooltipRow } from '../../charts/core/ChartTooltip'
import { buildProfileEquityChartData, createProfileEquityProvider } from '../../charts/data/providers/profileEquityProvider'
import type { ProfileEquitySelection } from '../../charts/data/types'
import { chartTheme } from '../../charts/theme/chartTheme'
import { formatUsdSigned } from '../../utils/profileFormat'
import './ProfileEquityChart.css'

type ProfileEquityChartProps = {
  trades: ProfileTrade[]
  profileTimeWindow: ProfileTimeWindow
  onProfileTimeWindowChange?: (window: ProfileTimeWindow) => void
  /** Hide the "PNL" title when embedded under a parent panel switch. */
  hideTitle?: boolean
  /** LP fee and remove marks. When present, they replace the synthetic LP line. */
  lpMarks?: { timestampMs: number; pnlUsd: number }[]
}

/** Same Tier-2 stops as highlight sparklines (`EngineTradeSparkline`). */
const SUNSET_PINK = 'var(--betski-chart-from, #ff528c)'
const SUNSET_AMBER = 'var(--betski-chart-to, #ff8f32)'

const LAYER_META = {
  pool: { label: 'Pool trading', color: chartTheme.series.trading },
  wager: { label: 'Wagering', color: chartTheme.series.wager },
  lp: { label: 'LP Providing', color: chartTheme.series.lp }
} as const

type LayerId = keyof typeof LAYER_META

const ProfileEquityChart = ({
  trades,
  profileTimeWindow,
  onProfileTimeWindowChange,
  hideTitle = false,
  lpMarks = []
}: ProfileEquityChartProps) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const strokeGradId = `profilePnlStroke-${uid}`
  const fillGradId = `profilePnlFill-${uid}`
  const [selection, setSelection] = useState<ProfileEquitySelection>({
    pool: true,
    wager: true,
    lp: false
  })
  const [hoveredChartPoint, setHoveredChartPoint] = useState<{
    svgX: number
    pctX: number
    value: number
    pool: number
    wager: number
    lp: number
    label: string
  } | null>(null)

  const formatHoverTime = (ms: number) => {
    const d = new Date(ms)
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    if (profileTimeWindow === '1d') return `${hh}:${mm}`
    const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    if (profileTimeWindow === '7d' || profileTimeWindow === '30d') return `${day} ${hh}:${mm}`
    return `${day} ${hh}:${mm}`
  }

  const provider = useMemo(
    () => createProfileEquityProvider(trades, profileTimeWindow),
    [trades, profileTimeWindow]
  )
  const state = provider()

  const legendItems = (Object.keys(LAYER_META) as LayerId[]).map((id) => ({
    id,
    label: LAYER_META[id].label,
    color: LAYER_META[id].color,
    dashed: id === 'lp'
  }))
  const activeIds = (Object.keys(selection) as LayerId[]).filter((id) => selection[id])
  const combinedStroke = `url(#${strokeGradId})`
  const toggleLayer = (id: string) => {
    if (!(id in LAYER_META)) return
    const key = id as LayerId
    setSelection((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      if (!next.pool && !next.wager && !next.lp) return prev
      return next
    })
    setHoveredChartPoint(null)
  }

  return (
    <div className={`profile-charts${hideTitle ? ' profile-charts--embedded' : ''}`}>
      <div className="profile-chart-head">
        {(!hideTitle || onProfileTimeWindowChange) && (
          <div className="profile-chart-head-top">
            {!hideTitle && <div className="profile-section-title">PNL</div>}
            {onProfileTimeWindowChange && (
              <div className="time-selector profile-chart-time-selector" role="tablist" aria-label="Chart time window">
                {PROFILE_TIME_WINDOWS.map(({ id, label }) => {
                  const active = profileTimeWindow === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`time-btn ${active ? 'active' : ''}`}
                      onClick={() => onProfileTimeWindowChange(id)}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
        <ChartLegend
          items={legendItems}
          className="profile-chart-legend"
          activeIds={activeIds}
          ariaLabel="PnL layers"
          onSelect={toggleLayer}
        />
      </div>
      <div className="profile-chart-surface">
        <ChartStateView state={state} emptyLabel="No PnL data yet">
          {() => (
            <ChartContainer>
              {(viewport) => {
                const chart = buildProfileEquityChartData(
                  trades,
                  profileTimeWindow,
                  Math.max(1, Math.floor(viewport.width)),
                  Math.max(1, Math.floor(viewport.height)),
                  8,
                  'trading',
                  0,
                  lpMarks,
                  selection
                )
                const onlyLp = selection.lp && !selection.pool && !selection.wager
                const single =
                  activeIds.length === 1 ? LAYER_META[activeIds[0]].color : null
                const stroke = single ?? combinedStroke
                const dashed = onlyLp
                const fillTop = single ?? SUNSET_AMBER
                const fillBottom = activeIds.length > 1 ? SUNSET_PINK : fillTop
                const toChartY = (value: number) => {
                  const { minY, maxY, height, padding } = chart
                  return padding + (1 - (value - minY) / Math.max(1, maxY - minY)) * (height - padding * 2)
                }

                const dataMax = chart.activeSeries.length ? Math.max(...chart.activeSeries) : 0
                const dataMin = chart.activeSeries.length ? Math.min(...chart.activeSeries) : 0
                const isFlatEmptyWindow =
                  profileTimeWindow !== 'max' &&
                  Math.abs(dataMax - dataMin) < 1e-6 &&
                  Math.abs(dataMax) < 1e-6
                const padX = chart.paddingX
                const padY = chart.padding
                const plotW = chart.width - padX * 2
                const plotH = chart.height - padY * 2

                const hoverFromClientX = (clientX: number, target: Element) => {
                  const rect = target.getBoundingClientRect()
                  const mouseX = clientX - rect.left
                  const pctX = mouseX / Math.max(1, rect.width)
                  const svgMouseX = pctX * chart.width
                  const n = chart.activeSeries.length
                  if (n < 1 || chart.timestamps.length < 1) {
                    setHoveredChartPoint(null)
                    return
                  }
                  const plotFrac = Math.max(
                    0,
                    Math.min(1, (svgMouseX - padX) / Math.max(1, plotW))
                  )
                  const idx = Math.max(0, Math.min(n - 1, Math.round(plotFrac * (n - 1))))
                  const svgX = padX + (idx / Math.max(1, n - 1)) * plotW
                  const t0 = chart.timestamps[0]
                  const t1 = chart.timestamps[chart.timestamps.length - 1] ?? t0
                  const cursorMs =
                    chart.timestamps.length > 1 ? t0 + plotFrac * (t1 - t0) : (chart.timestamps[idx] ?? t0)
                  setHoveredChartPoint({
                    svgX,
                    pctX: svgX / chart.width,
                    value: chart.activeSeries[idx],
                    pool: chart.poolSeries[idx],
                    wager: chart.wagerSeries[idx],
                    lp: chart.lpSeries[idx],
                    label: formatHoverTime(cursorMs)
                  })
                }

                return (
                  <>
                    <ChartSvg
                      viewportWidth={chart.width}
                      viewportHeight={chart.height}
                      preserveStretch
                      className="profile-chart-svg"
                      style={{
                        cursor: 'crosshair',
                        width: '100%',
                        height: '100%',
                        touchAction: 'pan-y'
                      }}
                      onPointerMove={(e) => hoverFromClientX(e.clientX, e.currentTarget)}
                      onPointerLeave={() => setHoveredChartPoint(null)}
                      onPointerCancel={() => setHoveredChartPoint(null)}
                    >
                      <defs>
                        <linearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor={SUNSET_PINK} />
                          <stop offset="100%" stopColor={SUNSET_AMBER} />
                        </linearGradient>
                        <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={fillTop} stopOpacity="0.26" />
                          <stop offset="100%" stopColor={fillBottom} stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <line
                        x1={padX}
                        x2={chart.width - padX}
                        y1={chart.y0}
                        y2={chart.y0}
                        stroke={chartTheme.grid}
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      {chart.paths.activeArea ? (
                        <path d={chart.paths.activeArea} fill={`url(#${fillGradId})`} />
                      ) : null}
                      <path
                        d={chart.paths.active}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={activeIds.length > 1 ? 2 : 1.75}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={dashed ? '4 4' : undefined}
                        vectorEffect="non-scaling-stroke"
                      />
                      {hoveredChartPoint && (
                        <ChartCrosshair
                          viewport={{
                            ...viewport,
                            width: chart.width,
                            height: chart.height,
                            paddingLeft: padX,
                            paddingRight: padX,
                            paddingTop: padY,
                            paddingBottom: padY,
                            plotWidth: plotW,
                            plotHeight: plotH
                          }}
                          x={hoveredChartPoint.svgX}
                          y={toChartY(hoveredChartPoint.value)}
                          color={chartTheme.crosshair}
                        />
                      )}
                    </ChartSvg>
                    {!hoveredChartPoint && dataMax !== dataMin && (
                      <>
                        <span
                          className={`profile-chart-scale profile-chart-scale--max${Math.abs(dataMax) >= 500 ? ' is-hype' : ''}${dataMax < 0 ? ' is-neg' : ''}`}
                        >
                          {formatUsdSigned(Math.round(dataMax))}
                        </span>
                        <span className="profile-chart-scale profile-chart-scale--min">
                          {formatUsdSigned(Math.round(dataMin))}
                        </span>
                      </>
                    )}
                    {isFlatEmptyWindow && !hoveredChartPoint && (
                      <div className="profile-chart-empty-hint">No PnL change in this window</div>
                    )}
                    {hoveredChartPoint && (
                      <>
                        <div
                          className="profile-chart-scrub-time"
                          style={{
                            left: `${Math.max(8, Math.min(92, hoveredChartPoint.pctX * 100))}%`
                          }}
                        >
                          {hoveredChartPoint.label}
                        </div>
                        <ChartTooltip
                          left={`${hoveredChartPoint.pctX * 100}%`}
                          top="10px"
                          transform={
                            hoveredChartPoint.pctX > 0.58
                              ? 'translateX(calc(-100% - 8px))'
                              : 'translateX(8px)'
                          }
                          className="profile-chart-tooltip"
                        >
                          {activeIds.length > 1 ? (
                            <ChartTooltipRow
                              label="Total"
                              swatchColor={SUNSET_AMBER}
                              value={formatUsdSigned(Math.round(hoveredChartPoint.value))}
                            />
                          ) : null}
                          {activeIds.map((id) => (
                            <ChartTooltipRow
                              key={id}
                              label={LAYER_META[id].label}
                              swatchColor={LAYER_META[id].color}
                              value={formatUsdSigned(Math.round(hoveredChartPoint[id]))}
                            />
                          ))}
                        </ChartTooltip>
                      </>
                    )}
                  </>
                )
              }}
            </ChartContainer>
          )}
        </ChartStateView>
      </div>
    </div>
  )
}

export default ProfileEquityChart
