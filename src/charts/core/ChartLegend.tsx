type ChartLegendItem = {
  id: string
  label: string
  color: string
  dashed?: boolean
}

type ChartLegendProps = {
  items: ChartLegendItem[]
  className?: string
  /** When set, legend items become toggles. Pass `null`/empty for none active. */
  activeId?: string | null
  /** Multi-select. Checked ids stay on together; the chart sums them. */
  activeIds?: readonly string[]
  onSelect?: (id: string) => void
  /** Accessible name for the legend as a tablist when interactive. */
  ariaLabel?: string
}

export const ChartLegend = ({
  items,
  className = '',
  activeId,
  activeIds,
  onSelect,
  ariaLabel = 'Chart series'
}: ChartLegendProps) => {
  const interactive = typeof onSelect === 'function'
  const multiple = activeIds != null

  return (
    <div
      className={`chart-legend${interactive ? ' chart-legend--interactive' : ''} ${className}`.trim()}
      role={interactive ? (multiple ? 'group' : 'tablist') : undefined}
      aria-label={interactive ? ariaLabel : undefined}
    >
      {items.map((item) => {
        const active = multiple ? activeIds.includes(item.id) : activeId === item.id
        if (!interactive) {
          return (
            <div key={item.id} className="chart-legend-item">
              <span
                className="chart-legend-swatch"
                style={{
                  background: item.dashed ? 'transparent' : item.color,
                  border: item.dashed ? `1px dashed ${item.color}` : undefined
                }}
              />
              <span>{item.label}</span>
            </div>
          )
        }

        return (
          <button
            key={item.id}
            type="button"
            role={multiple ? 'checkbox' : 'tab'}
            aria-checked={multiple ? active : undefined}
            aria-selected={multiple ? undefined : active}
            className={`chart-legend-item chart-legend-item--btn${active ? ' is-active' : ''}`}
            onClick={() => onSelect(item.id)}
          >
            <span
              className="chart-legend-swatch"
              style={{
                background: item.dashed && !active ? 'transparent' : item.color,
                border: item.dashed ? `1px dashed ${item.color}` : undefined
              }}
            />
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
