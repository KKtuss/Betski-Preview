import { useId, useMemo, type CSSProperties } from 'react'
import { ChartStateView } from '../core/ChartStateView'
import { buildSparklineFromValues, TRADE_PIN_LAYOUT } from '../data/transformChartData'
import type { SparklineChartData } from '../data/types'
import './EngineTradeSparkline.css'

type EngineTradeSparklineProps = {
  series: number[]
  buyIdx: number
  sellIdx: number
  width: number
  height: number
  padX?: number
  padY?: number
  isPositive: boolean
  /** `label` = B/S text (default). `pin` = soft in/out markers (highlights). */
  markerStyle?: 'label' | 'pin'
}

/** Tier 2 chart stops — lighter reward accent for sparklines. */
const SUNSET_PINK = 'var(--betski-chart-from, #ff528c)'
const SUNSET_AMBER = 'var(--betski-chart-to, #ff8f32)'
const PIN_ACCENT = 'var(--betski-amber-bright, #ff8f32)'
const LOSS = 'var(--chart-loss)'

const PinMark = ({
  kind,
  leftPct,
  topPct,
  accent
}: {
  kind: 'in' | 'out'
  leftPct: number
  topPct: number
  accent: string
}) => (
  <div
    className={`engine-trade-pin engine-trade-pin--${kind}`}
    style={
      {
        left: `${leftPct}%`,
        top: `${topPct}%`,
        '--pin-accent': accent
      } as CSSProperties
    }
    aria-hidden
  >
    {/* Origin is the chart point (dot center). Stack grows upward. */}
    <div className="engine-trade-pin-stack">
      <svg className="engine-trade-pin-chevron" viewBox="0 0 12 8" aria-hidden>
        {kind === 'in' ? (
          <path
            d="M2.5 2.2 L6 5.8 L9.5 2.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d="M2.5 5.8 L6 2.2 L9.5 5.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <span className="engine-trade-pin-stem" />
    </div>
    <span className="engine-trade-pin-dot" />
  </div>
)

export const EngineTradeSparkline = ({
  series,
  buyIdx,
  sellIdx,
  width,
  height,
  padX = 12,
  padY = 4,
  isPositive,
  markerStyle = 'label'
}: EngineTradeSparklineProps) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const strokeId = `tradeSparklineStroke-${uid}`
  const fillId = `tradeSparklineFill-${uid}`
  const state = useMemo(() => {
    if (series.length < 2) return { status: 'empty' as const, reason: 'Not enough data' }
    return {
      status: 'success' as const,
      data: { series, buyIdx, sellIdx, isPositive } satisfies SparklineChartData
    }
  }, [series, buyIdx, sellIdx, isPositive])

  const paths = useMemo(
    () =>
      buildSparklineFromValues(series, width, height, {
        paddingX: padX,
        paddingY: padY,
        // Warp X so entry/exit always sit on the same card slots.
        pinSlots: { buyIdx, sellIdx }
      }),
    [series, buyIdx, sellIdx, width, height, padX, padY]
  )
  const accent = isPositive ? PIN_ACCENT : LOSS
  const stroke = isPositive ? `url(#${strokeId})` : LOSS
  // Clamp into the plotted range — an out-of-range index must never fall back to the
  // chart's raw edge, which used to shove the exit marker off the right side of the card.
  const clampPointIndex = (idx: number) => {
    if (paths.points.length === 0) return -1
    if (!Number.isFinite(idx)) return paths.points.length - 1
    return Math.max(0, Math.min(paths.points.length - 1, Math.round(idx)))
  }
  const buyPoint = paths.points[clampPointIndex(buyIdx)]
  const sellPoint = paths.points[clampPointIndex(sellIdx)]
  // X is locked to layout slots; Y still follows the warped path at the pin index.
  const chartW = width - padX * 2
  const bx = padX + TRADE_PIN_LAYOUT.entryFrac * chartW
  const by = buyPoint?.y ?? height / 2
  const sx = padX + TRADE_PIN_LAYOUT.exitFrac * chartW
  const sy = sellPoint?.y ?? height / 2
  const baseline = height - padY

  return (
    <ChartStateView state={state} emptyLabel="">
      {() => (
        <div className="engine-trade-sparkline">
          <svg
            className="profile-highlight-chart-svg"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            <defs>
              <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={SUNSET_PINK} />
                <stop offset="100%" stopColor={SUNSET_AMBER} />
              </linearGradient>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={isPositive ? SUNSET_AMBER : LOSS} stopOpacity="0.26" />
                <stop offset="100%" stopColor={isPositive ? SUNSET_PINK : LOSS} stopOpacity="0" />
              </linearGradient>
            </defs>
            <line
              x1={padX}
              x2={width - padX}
              y1={baseline}
              y2={baseline}
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            {paths.areaPath && <path d={paths.areaPath} fill={`url(#${fillId})`} />}
            {paths.linePath && (
              <path
                d={paths.linePath}
                fill="none"
                stroke={stroke}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {markerStyle !== 'pin' ? (
              <>
                <circle cx={bx} cy={by} r="3.5" fill={isPositive ? SUNSET_AMBER : 'rgba(255,255,255,0.7)'} />
                <text className="profile-highlight-marker-label" x={bx - 5} y={by + 3.5} textAnchor="end">
                  B
                </text>
                <circle cx={sx} cy={sy} r="3.5" fill={isPositive ? 'rgba(255,255,255,0.7)' : LOSS} />
                <text className="profile-highlight-marker-label" x={sx + 5} y={sy + 3.5} textAnchor="start">
                  S
                </text>
              </>
            ) : null}
          </svg>
          {markerStyle === 'pin' ? (
            <>
              <PinMark kind="in" leftPct={(bx / width) * 100} topPct={(by / height) * 100} accent={accent} />
              <PinMark kind="out" leftPct={(sx / width) * 100} topPct={(sy / height) * 100} accent={accent} />
            </>
          ) : null}
        </div>
      )}
    </ChartStateView>
  )
}
