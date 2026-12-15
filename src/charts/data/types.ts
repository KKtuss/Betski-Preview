import type { ChartTimeWindow, DataPoint } from '../../types/chart'

export type ChartDataState<T> =
  | { status: 'loading' }
  | { status: 'empty'; reason?: string }
  | { status: 'error'; message: string }
  | { status: 'success'; data: T }

export type ChartViewport = {
  width: number
  height: number
  plotWidth: number
  plotHeight: number
  paddingLeft: number
  paddingRight: number
  paddingTop: number
  paddingBottom: number
}

export type ChartSeriesPaths = {
  linePath: string
  areaPath: string
  points: { x: number; y: number; index: number }[]
}

export type SparklinePaths = ChartSeriesPaths & {
  color: string
  isPositive: boolean
}

export type MarketChartData = {
  dataByWindow: Partial<Record<ChartTimeWindow, DataPoint[]>>
  activeWindow: ChartTimeWindow
  series: DataPoint[]
}

export type ProfileEquityFocus = 'combined' | 'trading' | 'lp' | 'mc'

/** Which PnL layers are drawn. Pool + wagering together is the trading total. */
export type ProfileEquitySelection = {
  pool: boolean
  wager: boolean
  lp: boolean
}

export type ProfileEquityChartData = {
  width: number
  height: number
  /** Vertical inset — keeps stroke/scale clear of the edges. */
  padding: number
  /** Horizontal inset — 0 = line reaches both sides. */
  paddingX: number
  minY: number
  maxY: number
  y0: number
  focus: ProfileEquityFocus
  tradingSeries: number[]
  poolSeries: number[]
  wagerSeries: number[]
  lpSeries: number[]
  marketSeries: number[]
  combinedSeries: number[]
  activeSeries: number[]
  /** Sample timestamps (ms) — hover formats these for the scrubber / tooltip. */
  timestamps: number[]
  labels: string[]
  paths: {
    trading: string
    lp: string
    marketCreating: string
    combined: string
    active: string
    /** Area under the active line, closed at the zero axis. */
    activeArea: string
  }
}

export type SparklineChartData = {
  series: number[]
  buyIdx?: number
  sellIdx?: number
  isPositive: boolean
}

export type ChartProviderResult<T> = ChartDataState<T>

export type ChartProvider<T> = () => ChartProviderResult<T>
