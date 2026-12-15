import { useMemo } from 'react'
import { ChartStateView } from '../core/ChartStateView'
import { createSparklineProviderFromValues } from '../data/providers/sparklineProvider'
import { buildSparklineFromValues } from '../data/transformChartData'

type EngineMiniSparklineProps = {
  data: number[]
  positive?: boolean
  /** Override stroke (skips green/red from `positive`). */
  color?: string
  strokeWidth?: number
  width?: number
  height?: number
  loading?: boolean
  error?: string | null
}

export const EngineMiniSparkline = ({
  data,
  positive,
  color: colorOverride,
  strokeWidth = 1.5,
  width = 80,
  height = 28,
  loading = false,
  error = null
}: EngineMiniSparklineProps) => {
  const provider = useMemo(
    () => createSparklineProviderFromValues(data, loading, error),
    [data, loading, error]
  )
  const state = provider()
  const isPositive = positive ?? (data.length >= 2 ? data[data.length - 1] - data[0] >= 0 : true)

  const paths = useMemo(
    () =>
      buildSparklineFromValues(data, width, height, {
        paddingX: 2,
        paddingY: 2
      }),
    [data, width, height]
  )

  const color =
    colorOverride ?? (isPositive ? 'var(--chart-profit)' : 'var(--chart-loss)')

  return (
    <ChartStateView state={state} emptyLabel="">
      {() => (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
          {paths.linePath && (
            <path
              d={paths.linePath}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      )}
    </ChartStateView>
  )
}
