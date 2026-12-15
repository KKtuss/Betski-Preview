import { useLayoutEffect, useRef } from 'react'
import { chartTheme } from '../theme/chartTheme'
import { formatPercentTick } from '../data/transformChartData'
import type { ChartViewport } from '../data/types'
import { EASE_CEREMONY, gsap, prefersReducedMotion, useGSAP } from '../../motion/gsapRuntime'

type XTick = {
  key: string
  label: string
  x: number
  textAnchor: 'start' | 'middle' | 'end'
}

type ChartAxisProps = {
  xTicks: XTick[]
  viewport: ChartViewport
  yTicks: number[]
  minY: number
  maxY: number
  fontSize?: number
  /** When false, labels stay off-stage (ceremony pre-axes beat). */
  visible?: boolean
  /**
   * When set, odds % + time labels swipe up from below — once per key.
   * Omit for live charts (no enter motion).
   */
  enterKey?: string | number | null
}

const ENTER_MS = 520
const ENTER_Y = 28

const xPercent = (anchor: XTick['textAnchor']) => {
  if (anchor === 'start') return 0
  if (anchor === 'end') return -100
  return -50
}

export const ChartAxis = ({
  xTicks,
  viewport,
  yTicks,
  minY,
  maxY,
  fontSize = 11,
  visible = true,
  enterKey = null
}: ChartAxisProps) => {
  const range = maxY - minY || 1
  const rootRef = useRef<HTMLDivElement>(null)
  const playedKeyRef = useRef<string | number | null>(null)
  const enteringRef = useRef(false)

  useGSAP(
    () => {
      const root = rootRef.current
      if (!root) return

      const yEls = gsap.utils.toArray<HTMLElement>('.chart-axis-label--y', root)
      const xEls = gsap.utils.toArray<HTMLElement>('.chart-axis-label--x', root)
      const duration = prefersReducedMotion() ? 0 : ENTER_MS / 1000

      const parkRest = () => {
        gsap.set(yEls, { xPercent: 0, yPercent: -50, y: 0, opacity: 1 })
        xEls.forEach((el) => {
          const anchor = (el.dataset.anchor as XTick['textAnchor']) || 'middle'
          gsap.set(el, { xPercent: xPercent(anchor), yPercent: -100, y: 0, opacity: 1 })
        })
      }

      const parkOffstage = () => {
        gsap.killTweensOf([...yEls, ...xEls])
        gsap.set(yEls, { xPercent: 0, yPercent: -50, y: ENTER_Y, opacity: 0 })
        xEls.forEach((el) => {
          const anchor = (el.dataset.anchor as XTick['textAnchor']) || 'middle'
          gsap.set(el, { xPercent: xPercent(anchor), yPercent: -100, y: ENTER_Y, opacity: 0 })
        })
      }

      if (enterKey == null) {
        enteringRef.current = false
        playedKeyRef.current = null
        parkRest()
        return
      }

      if (!visible) {
        enteringRef.current = false
        parkOffstage()
        return
      }

      if (playedKeyRef.current === enterKey) {
        if (!enteringRef.current) parkRest()
        return
      }

      playedKeyRef.current = enterKey
      enteringRef.current = true
      parkOffstage()

      yEls.forEach((el, i) => {
        gsap.to(el, {
          y: 0,
          opacity: 1,
          duration,
          delay: (i * 30) / 1000,
          ease: EASE_CEREMONY
        })
      })
      xEls.forEach((el, i) => {
        gsap.to(el, {
          y: 0,
          opacity: 1,
          duration,
          delay: (50 + i * 36) / 1000,
          ease: EASE_CEREMONY,
          onComplete: i === xEls.length - 1
            ? () => {
                if (playedKeyRef.current !== enterKey) return
                enteringRef.current = false
                parkRest()
              }
            : undefined
        })
      })
    },
    { dependencies: [visible, enterKey], revertOnUpdate: false, scope: rootRef }
  )

  // After enter, tick/viewport churn only updates position — not transform.
  useLayoutEffect(() => {
    if (enterKey != null && (playedKeyRef.current !== enterKey || enteringRef.current)) return
    const root = rootRef.current
    if (!root) return
    root.querySelectorAll<HTMLElement>('.chart-axis-label--y').forEach((el) => {
      if (!el.style.opacity) {
        gsap.set(el, { xPercent: 0, yPercent: -50, y: 0, opacity: 1 })
      }
    })
    root.querySelectorAll<HTMLElement>('.chart-axis-label--x').forEach((el) => {
      if (!el.style.opacity) {
        const anchor = (el.dataset.anchor as XTick['textAnchor']) || 'middle'
        gsap.set(el, { xPercent: xPercent(anchor), yPercent: -100, y: 0, opacity: 1 })
      }
    })
  }, [yTicks, xTicks, viewport.plotWidth, viewport.plotHeight, enterKey])

  return (
    <div
      ref={rootRef}
      className={`chart-axis-overlay${visible ? ' is-visible' : ''}${enterKey != null ? ' is-enter' : ''}`}
      aria-hidden
    >
      {yTicks.map((value) => {
        const ratio = (value - minY) / range
        const y = viewport.paddingTop + viewport.plotHeight - ratio * viewport.plotHeight
        return (
          <span
            key={`y-${value}`}
            className="chart-axis-label chart-axis-label--y"
            style={{
              top: y,
              left: viewport.paddingLeft + viewport.plotWidth + 6,
              width: Math.max(28, viewport.paddingRight - 8),
              fontSize,
              fontFamily: chartTheme.axisFont
            }}
          >
            {formatPercentTick(value)}
          </span>
        )
      })}
      {xTicks.map((tick) => (
        <span
          key={tick.key}
          className="chart-axis-label chart-axis-label--x"
          data-anchor={tick.textAnchor}
          style={{
            left: tick.x,
            top: viewport.height - 2,
            fontSize,
            fontFamily: chartTheme.axisFont
          }}
        >
          {tick.label}
        </span>
      ))}
    </div>
  )
}
