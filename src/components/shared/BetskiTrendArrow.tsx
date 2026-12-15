import type { HTMLAttributes } from 'react'
import './BetskiTrendArrow.css'

type BetskiTrendArrowProps = {
  direction?: 'up' | 'down'
  className?: string
} & Omit<HTMLAttributes<HTMLSpanElement>, 'children'>

/**
 * Exact Betski-logo trend mark — silhouette extracted from
 * /Stems/betskilogo.png (lower counter). Colored via currentColor mask.
 * Short = vertical flip of the same asset.
 */
export const BetskiTrendArrow = ({
  direction = 'up',
  className = '',
  ...rest
}: BetskiTrendArrowProps) => (
  <span
    className={`betski-trend-arrow${direction === 'down' ? ' betski-trend-arrow--down' : ''}${className ? ` ${className}` : ''}`}
    aria-hidden
    {...rest}
  />
)

export default BetskiTrendArrow
