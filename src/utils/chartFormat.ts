import type { DataPoint, ChartTimeWindow } from '../types/chart'
import { formatChartHoverTime } from '../charts/data/transformChartData'

export const formatTime = (index: number, data: DataPoint[], timeWindow: ChartTimeWindow): string => {
  if (data.length === 0) return ''
  return formatChartHoverTime(data[index].timestamp, timeWindow)
}
