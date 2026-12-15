import { chartTheme } from '../theme/chartTheme'
import type { ChartViewport } from '../data/types'

type ChartGridProps = {
  viewport: ChartViewport
  values?: number[]
  minY?: number
  maxY?: number
}

export const ChartGrid = ({
  viewport,
  values,
  minY = 0,
  maxY = 100
}: ChartGridProps) => {
  const range = maxY - minY || 1
  const tickValues = values ?? [0, 25, 50, 75, 100]

  return (
    <>
      {tickValues.map((value) => {
        const ratio = (value - minY) / range
        const yPos = viewport.paddingTop + viewport.plotHeight - ratio * viewport.plotHeight
        return (
          <line
            key={`grid-${value}`}
            x1={viewport.paddingLeft}
            y1={yPos}
            x2={viewport.paddingLeft + viewport.plotWidth}
            y2={yPos}
            stroke={chartTheme.gridSoft}
            strokeWidth="1"
            strokeLinecap="butt"
            strokeDasharray="5 4"
          />
        )
      })}
    </>
  )
}
