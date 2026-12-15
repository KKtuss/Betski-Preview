import { useId } from 'react'
import './VsMark.css'

type VsMarkProps = {
  className?: string
  /** Gradient SVG avoids Chromium painting `background-clip: text` + filter twice. */
  fill?: 'currentColor' | 'gradient'
}

const VsMark = ({ className, fill = 'currentColor' }: VsMarkProps) => {
  const uid = useId().replace(/:/g, '')
  const extra = className ? ` ${className}` : ''

  if (fill === 'gradient') {
    const gradId = `vs-grad-${uid}`
    const glowId = `vs-glow-${uid}`
    return (
      <svg
        className={`discovery-vs-mark discovery-vs-mark--svg${extra}`}
        viewBox="0 0 82 52"
        aria-hidden
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ff9966" />
            <stop offset="100%" stopColor="#ff5e62" />
          </linearGradient>
          {/* Glow lives in SVG — CSS filter:drop-shadow double-paints the mark in Chromium. */}
          <filter
            id={glowId}
            x="-50%"
            y="-50%"
            width="200%"
            height="200%"
            colorInterpolationFilters="sRGB"
          >
            <feDropShadow dx="0" dy="2" stdDeviation="1.4" floodColor="#000000" floodOpacity="0.72" />
            <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#ff5e62" floodOpacity="0.42" />
            <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="#ff9966" floodOpacity="0.28" />
          </filter>
        </defs>
        <g
          fill={`url(#${gradId})`}
          filter={`url(#${glowId})`}
          fontFamily="'Arial Black', 'Archivo Black', Impact, sans-serif"
          fontSize="42"
          fontWeight="400"
          transform="skewX(-8)"
        >
          <text x="30" y="28" textAnchor="middle" dy="-3">
            V
          </text>
          <text x="54" y="28" textAnchor="middle" dy="5">
            S
          </text>
        </g>
      </svg>
    )
  }

  return (
    <span className={`discovery-vs-mark${extra}`} aria-hidden>
      <span className="discovery-vs-mark__v">V</span>
      <span className="discovery-vs-mark__s">S</span>
    </span>
  )
}

export default VsMark
