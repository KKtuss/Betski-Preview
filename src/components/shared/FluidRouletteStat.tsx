import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { createReelMotion, reelBlurPx } from './rouletteMotion'
import { hopDigitColumns, measureRowHeight, mulberry32, type DigitCol } from './rouletteReel'
import { sequentialDigitColumns } from './rouletteSequence'
import './FluidRouletteStat.css'

export type FluidRouletteStatProps = {
  value: number | string
  format?: (value: number | string) => string
  /** Full roll when this changes. A plain value change is a shorter tick. */
  shuffleKey?: number | string | null
  /** +1 destination enters from above; -1 enters from below. */
  spinDir?: -1 | 1
  delayMs?: number
  className?: string
  /** Cap on the longest column. Short travels finish sooner. */
  spinMs?: number
  staggerMs?: number
  /** Extra full turns on the fastest digit. 0 walks only the values in between. */
  laps?: number
  /** Share of the spin spent accelerating (the rest eases out). */
  accelSplit?: number
  /** Higher settles more gently. No overshoot at any value. */
  decelPower?: number
  /** 0 hides motion blur. 1 is a light velocity streak. */
  blur?: number
  spinMatchedDigits?: boolean
  /** `ordered` counts through each digit. `random` keeps the live reel's decoys. */
  sequence?: 'ordered' | 'random'
  decoys?: number
  /** `always` plays even when the OS asks for reduced motion. The lab needs that. */
  animate?: 'auto' | 'always'
}

type Run = {
  id: number
  cols: DigitCol[]
  dir: -1 | 1
  delayMs: number
  toLabel: string
  accelSplit: number
  decelPower: number
  blur: number
}

type Handle = {
  sharp: HTMLSpanElement | null
  blur: SVGFEGaussianBlurElement | null
}

const CharSlots = ({
  label,
  className,
  sizerRef,
  hidden
}: {
  label: string
  className?: string
  sizerRef?: Ref<HTMLSpanElement>
  hidden?: boolean
}) => (
  <span ref={sizerRef} className={className} aria-hidden={hidden || undefined}>
    {Array.from(label).map((ch, i) => (
      <span key={i} className={`fluid-digit is-static${/\d/.test(ch) ? ' is-num' : ''}`}>
        {ch === ' ' ? '\u00a0' : ch}
      </span>
    ))}
  </span>
)

/**
 * Lab reel. Same digit columns and hop/tick split as RouletteStat, driven by a
 * hand-timed curve instead of a CSS cubic-bezier. Not mounted by the market.
 */
export const FluidRouletteStat = ({
  value,
  format = (v) => String(v),
  shuffleKey = null,
  spinDir = 1,
  delayMs = 0,
  className,
  spinMs = 920,
  staggerMs = 0,
  laps = 0,
  accelSplit = 0.32,
  decelPower = 5,
  blur = 1,
  spinMatchedDigits = false,
  sequence = 'ordered',
  decoys = 4,
  animate = 'auto'
}: FluidRouletteStatProps) => {
  const finalLabel = format(value)
  const [settled, setSettled] = useState(finalLabel)
  const [rowH, setRowH] = useState(0)
  const [run, setRun] = useState<Run | null>(null)

  const rootRef = useRef<HTMLSpanElement>(null)
  const sizerRef = useRef<HTMLSpanElement>(null)
  const handles = useRef<Handle[]>([])
  const settledRef = useRef(finalLabel)
  const prevShuffleRef = useRef<string | number | null>(null)
  const hopLockRef = useRef(false)
  const runIdRef = useRef(0)
  const startRef = useRef<(fromLabel: string, hop: boolean) => void>(() => {})

  const propsRef = useRef({
    value,
    format,
    spinDir,
    delayMs,
    spinMs,
    staggerMs,
    laps,
    accelSplit,
    decelPower,
    blur,
    spinMatchedDigits,
    sequence,
    decoys
  })
  propsRef.current = {
    value,
    format,
    spinDir,
    delayMs,
    spinMs,
    staggerMs,
    laps,
    accelSplit,
    decelPower,
    blur,
    spinMatchedDigits,
    sequence,
    decoys
  }

  const uid = useId().replace(/:/g, '')

  const settle = (id: number, toLabel: string) => {
    if (id !== runIdRef.current) return
    hopLockRef.current = false
    settledRef.current = toLabel
    setSettled(toLabel)
    setRun(null)
  }

  startRef.current = (fromLabel: string, hop: boolean) => {
    const p = propsRef.current
    const toLabel = p.format(p.value)
    const cap = hop ? p.spinMs : Math.min(460, p.spinMs)
    const cols =
      p.sequence === 'random'
        ? hopDigitColumns(
            fromLabel,
            toLabel,
            Math.max(1, Math.round(p.decoys)),
            mulberry32(
              (toLabel.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) * 1009 +
                runIdRef.current * 17) |
                0
            ),
            cap,
            hop ? p.staggerMs : 0
          )
        : sequentialDigitColumns(fromLabel, toLabel, {
            laps: hop ? p.laps : 0,
            dir: p.spinDir,
            ms: cap,
            staggerMs: hop ? p.staggerMs : 0,
            spinMatchedDigits: hop && p.spinMatchedDigits
          })

    if (!cols.some((col) => col.kind === 'spin')) {
      hopLockRef.current = false
      settledRef.current = toLabel
      setSettled(toLabel)
      setRun(null)
      return
    }

    hopLockRef.current = hop
    handles.current = []
    const id = ++runIdRef.current
    setRun({
      id,
      cols,
      dir: p.spinDir,
      delayMs: hop ? p.delayMs : 0,
      toLabel,
      accelSplit: p.accelSplit,
      decelPower: p.decelPower,
      blur: p.blur
    })
  }

  useLayoutEffect(() => {
    const el = sizerRef.current
    if (!el) return
    const measure = () => {
      const h = measureRowHeight(el, 0)
      if (h <= 0) return
      setRowH((prev) => (prev === h ? prev : h))
      rootRef.current?.style.setProperty('--roulette-item-h', `${h}px`)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [finalLabel])

  useLayoutEffect(() => {
    if (shuffleKey == null) {
      prevShuffleRef.current = null
      hopLockRef.current = false
      return
    }
    const prev = prevShuffleRef.current
    if (prev != null && prev === shuffleKey) return
    const from = settledRef.current
    prevShuffleRef.current = shuffleKey
    startRef.current(from, true)
    return () => {
      prevShuffleRef.current = prev
    }
  }, [shuffleKey])

  useLayoutEffect(() => {
    if (hopLockRef.current) return
    if (settledRef.current === finalLabel) return
    startRef.current(settledRef.current, false)
  }, [finalLabel, shuffleKey])

  useLayoutEffect(() => {
    const current = run
    if (!current) return
    const reduce =
      animate !== 'always' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      settle(current.id, current.toLabel)
      return
    }

    const motion = createReelMotion(current.accelSplit, current.decelPower)
    const t0 = performance.now()
    let raf = 0
    let stopped = false

    const apply = (elapsed: number) => {
      const h = measureRowHeight(sizerRef.current, 0)
      if (h <= 0) return false
      let done = true
      current.cols.forEach((col, index) => {
        if (col.kind !== 'spin') return
        const handle = handles.current[index]
        if (!handle?.sharp) {
          done = false
          return
        }
        const steps = Math.max(0, col.items.length - 1)
        const fromBottom = current.dir >= 0
        const origin = fromBottom ? -steps * h : 0
        const dest = fromBottom ? 0 : -steps * h
        const delay = current.delayMs + (col.delayMs ?? 0)
        const local = elapsed - delay
        let u = 0
        if (local <= 0) {
          u = 0
          done = false
        } else if (col.ms <= 0 || local >= col.ms) {
          u = 1
        } else {
          u = local / col.ms
          done = false
        }
        const eased = u >= 1 ? 1 : motion.ease(u)
        const y = origin + (dest - origin) * eased
        // Digits fade as they leave the center row, so the one that was just
        // replaced dissolves instead of popping off at the edge.
        const fadeStart = h * 0.42
        const fadeEnd = h * 0.98
        const items = handle.sharp.children
        for (let j = 0; j < items.length; j++) {
          const dist = Math.abs(y + j * h)
          let opacity = 1
          if (dist >= fadeEnd) opacity = 0
          else if (dist > fadeStart) {
            const t = (dist - fadeStart) / (fadeEnd - fadeStart)
            opacity = 1 - t * t * (3 - 2 * t)
          }
          const item = items[j] as HTMLElement
          item.style.opacity = opacity.toFixed(3)
        }
        // Snap to the device pixel. A fractional baseline is what leaves the
        // bright hairline under the glyphs.
        const dpr = window.devicePixelRatio || 1
        const snapped = Math.round(y * dpr) / dpr
        const transform = `translate3d(0, ${snapped}px, 0)`
        handle.sharp.style.transform = transform

        const rowsPerSec = u <= 0 || u >= 1 ? 0 : (motion.velocity(u) * steps) / (col.ms / 1000)
        const px = reelBlurPx(rowsPerSec, h, current.blur)
        // One strip, blurred only while it's moving, so the glyph never fades out
        // or doubles. Filter is removed at rest — a zero-radius SVG filter still softens type.
        const streak = px >= 0.35
        handle.sharp.style.opacity = '1'
        handle.sharp.style.filter = streak ? `url(#${uid}-b${index})` : 'none'
        if (handle.blur) handle.blur.setAttribute('stdDeviation', `0 ${px.toFixed(2)}`)
      })
      return done
    }

    apply(0)
    const frame = (now: number) => {
      if (stopped) return
      if (apply(now - t0)) {
        raf = requestAnimationFrame(() => {
          if (!stopped) settle(current.id, current.toLabel)
        })
        return
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
    }
  }, [run, uid, animate])

  const rowStyle =
    rowH > 0
      ? ({ ['--roulette-item-h']: `${rowH}px` } as CSSProperties)
      : undefined

  return (
    <span
      ref={rootRef}
      className={`fluid-roulette${run ? ' is-rolling' : ''}${className ? ` ${className}` : ''}`}
      style={rowStyle}
      data-phase={run ? 'rolling' : 'settled'}
      data-label={finalLabel}
      aria-label={finalLabel}
    >
      <CharSlots sizerRef={sizerRef} label={finalLabel} className="fluid-roulette-sizer fluid-digits" hidden />
      <span className="fluid-roulette-window" aria-hidden>
        {run ? (
          <span className="fluid-digits">
            {run.cols.map((col, index) => {
              if (col.kind === 'static') {
                return (
                  <span
                    key={index}
                    className={`fluid-digit is-static${/\d/.test(col.ch) ? ' is-num' : ''}`}
                  >
                    {col.ch === ' ' ? '\u00a0' : col.ch}
                  </span>
                )
              }
              const ordered = run.dir >= 0 ? [...col.items].reverse() : col.items
              const steps = Math.max(0, ordered.length - 1)
              const origin = run.dir >= 0 ? -steps * (rowH || 0) : 0
              const stripStyle = { transform: `translate3d(0, ${origin}px, 0)` }
              return (
                <span
                  key={index}
                  className={`fluid-digit is-spinning${col.numeric === false ? '' : ' is-num'}${col.exit ? ' is-exiting' : ''}`}
                  style={
                    {
                      ['--digit-ms']: `${col.ms}ms`,
                      ['--digit-delay']: `${col.delayMs ?? 0}ms`
                    } as CSSProperties
                  }
                >
                  <span className="fluid-digit-reel">
                    <span
                      className="fluid-digit-strip"
                      style={stripStyle}
                      ref={(node) => {
                        const handle = (handles.current[index] ??= {
                          sharp: null,
                          blur: null
                        })
                        handle.sharp = node
                      }}
                    >
                      {ordered.map((digit, j) => (
                        <span key={j} className="fluid-digit-item">
                          {digit}
                        </span>
                      ))}
                    </span>
                  </span>
                </span>
              )
            })}
          </span>
        ) : (
          <CharSlots label={settled} className="fluid-digits" />
        )}
      </span>
      {run ? (
        <svg className="fluid-roulette-fx" aria-hidden="true">
          {run.cols.map((col, index) =>
            col.kind === 'spin' ? (
              <filter
                id={`${uid}-b${index}`}
                key={index}
                x="-30%"
                y="-40%"
                width="180%"
                height="180%"
                colorInterpolationFilters="sRGB"
              >
                <feGaussianBlur
                  in="SourceGraphic"
                  stdDeviation="0 0"
                  ref={(node) => {
                    const handle = (handles.current[index] ??= {
                      sharp: null,
                      blur: null
                    })
                    handle.blur = node
                  }}
                />
              </filter>
            ) : null
          )}
        </svg>
      ) : null}
    </span>
  )
}

export default FluidRouletteStat
