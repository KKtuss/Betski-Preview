import { useId, useMemo } from 'react'
import { ChartContainer, ChartSvg, trendFromValues } from '../charts'
import {
  buildMarketSeriesPaths,
  downsampleDataPoints,
  seriesAxisScale
} from '../charts/data/transformChartData'
import type { DataPoint } from '../types/chart'
import type { MarketHolder } from '../types/holders'
import { onAvatarError } from '../utils/avatarUrl'
import { formatCompactUsd } from '../utils/formatCompact'
import {
  holderFocusDomain,
  mapHolderFillsToChartPins,
  seriesForSelectedHolder
} from '../utils/holderChartPins'

const PREVIEW_PAD = { left: 8, right: 10, top: 18, bottom: 18 }

type HolderFillPreviewProps = {
  holder: MarketHolder
  series: DataPoint[]
}

export const HolderFillPreview = ({ holder, series }: HolderFillPreviewProps) => {
  const uid = useId().replace(/:/g, '')
  const focusSource = series
  const focusDomain = useMemo(() => holderFocusDomain(holder, focusSource), [holder, focusSource])
  const plotted = useMemo(() => {
    const focused = focusDomain
      ? seriesForSelectedHolder(holder, focusSource, focusSource)
      : focusSource
    return downsampleDataPoints(focused, 72)
  }, [focusDomain, holder, focusSource])

  if (plotted.length < 2) return null

  const color = trendFromValues(plotted[0].value, plotted[plotted.length - 1].value)
  const gradientId = `holders-preview-fill-${uid}`
  const domain = focusDomain ?? {
    start: plotted[0].timestamp,
    end: plotted[plotted.length - 1].timestamp
  }

  return (
    <div
      className="holders-preview"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <ChartContainer className="holders-preview-chart" padding={PREVIEW_PAD}>
        {(viewport) => {
          if (viewport.plotWidth < 8 || viewport.plotHeight < 8) return null
          const yScale = seriesAxisScale(plotted, viewport.plotHeight)
          const paths = buildMarketSeriesPaths(
            plotted,
            viewport,
            yScale.minY,
            yScale.maxY,
            domain
          )
          const pins = mapHolderFillsToChartPins(holder, plotted, paths, viewport, domain)
          const last = paths.points[paths.points.length - 1]

          return (
            <div className="holders-preview-plot">
              <ChartSvg
                viewportWidth={viewport.width}
                viewportHeight={viewport.height}
                className="holders-preview-svg"
                preserveStretch
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity="0.16" />
                    <stop offset="100%" stopColor={color} stopOpacity="0" />
                  </linearGradient>
                </defs>
                {paths.areaPath ? (
                  <path d={paths.areaPath} fill={`url(#${gradientId})`} stroke="none" />
                ) : null}
                {paths.linePath ? (
                  <path
                    d={paths.linePath}
                    fill="none"
                    stroke={color}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
                {last ? <circle cx={last.x} cy={last.y} r="2.4" fill={color} /> : null}
                {pins.map((pin) => (
                  <circle
                    key={`dot-${pin.id}`}
                    cx={pin.x}
                    cy={pin.y}
                    r="2.4"
                    fill={pin.kind === 'entry' ? 'rgba(45, 213, 110, 0.95)' : 'rgba(255, 148, 128, 0.95)'}
                  />
                ))}
              </ChartSvg>
              {pins.map((pin) => (
                <div
                  key={pin.id}
                  className={`holders-preview-pin holders-preview-pin--${pin.kind}${
                    pin.flipDown ? ' is-below' : ''
                  }`}
                  style={{
                    left: `${(pin.x / viewport.width) * 100}%`,
                    top: `${(pin.y / viewport.height) * 100}%`,
                    ['--pin-shift-x' as string]: `${pin.shiftX}px`,
                    ['--stem-h' as string]: `${Math.max(8, pin.stemH)}px`
                  }}
                >
                  <div className="holders-preview-bubble">
                    <img
                      src={holder.avatar}
                      alt=""
                      className="holders-preview-pfp"
                      onError={onAvatarError}
                    />
                    <span className="holders-preview-kind">
                      {pin.kind === 'entry' ? 'IN' : 'OUT'} {pin.cents}¢
                    </span>
                    <span className="holders-preview-size">{formatCompactUsd(pin.sizeUsd)}</span>
                  </div>
                  <span className="holders-preview-stem" aria-hidden />
                </div>
              ))}
            </div>
          )
        }}
      </ChartContainer>
    </div>
  )
}
