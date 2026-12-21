import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { playStatsRolling } from '../../audio/sfx'
import { createReelMotion, reelBlurPx } from './rouletteMotion'
import { measureRowHeight, type DigitCol } from './rouletteReel'
import { sequentialDigitColumns } from './rouletteSequence'
import './RouletteStat.css'

type RouletteStatProps = {
  value: number | string
  format?: (value: number | string) => string
  /** Market hop id — the full reel runs only when this changes. */
  shuffleKey?: number | string
  /** +1 = dest drops from above (top→bottom); -1 = rises from below. */
  spinDir?: -1 | 1
  /**
   * Live tick direction. Defaults to `spinDir` so odds/stats match a hop.
   * Countdown seconds keep the opposite roll (they were already correct).
   */
  tickDir?: -1 | 1
  delayMs?: number
  className?: string
  spinMs?: number
  steps?: number
  /**
   * Shared slot so a remount (market ↔ wager) can keep rolling from the
   * previous panel's last value in the same header / stat cell.
   */
  slot?: string
  /** Full casino reel on hop (default), or a light fade for rules copy. */
  onHop?: 'reel' | 'fade'
  /** Extra delay between each digit so they roll one after another. */
  staggerMs?: number
  /**
   * How a live value change (not a market hop) lands.
   * `reel` uses the same DigitReel as a hop (default); `fade` slides the label.
   */
  onTick?: 'fade' | 'reel'
}

type SpinState = {
  id: number
  items: string[]
  rowH: number
  fromY: number
  toY: number
  streak: boolean
  toLabel: string
  toValue: number | string
  delayMs: number
  spinMs: number
}

type TickState = {
  id: number
  cols: DigitCol[]
  toLabel: string
  toValue: number | string
  ms: number
  delayMs: number
  hop: boolean
  streak: boolean
  /** +1 = dest drops from above (top→bottom); -1 = rises from below. */
  dir: -1 | 1
}

type FadeState = {
  id: number
  fromLabel: string
  toLabel: string
  dir: -1 | 1
  delayMs: number
}

type SlotMemory = { value: number | string; label: string }

let hopEpochKey: string | number | null = null
let hopEpochFrom: string | number | null = null
const slotMemory = new Map<string, SlotMemory>()

/** Active writers (heatmap during bond) can seed the shared hero before payoff. */
export const rememberRouletteSlot = (
  slot: string,
  value: number | string,
  label: string
): void => {
  slotMemory.set(slot, { value, label })
}

/** First caller in a shuffleKey change records the previous key; siblings reuse it. */
const noteShuffleKey = (key: string | number) => {
  if (hopEpochKey !== key) {
    hopEpochFrom = hopEpochKey
    hopEpochKey = key
  }
  return hopEpochFrom
}

const BLUR_FADE_MS = 220
const SHARED_BLUR_ID = 'betski-roulette-blur'
let sharedBlurReady = false

/** Y-only gaussian — a vertical motion streak, not an isotropic CSS blur. */
const ensureSharedBlurFilter = () => {
  if (sharedBlurReady || typeof document === 'undefined') return SHARED_BLUR_ID
  if (document.getElementById(SHARED_BLUR_ID)) {
    sharedBlurReady = true
    return SHARED_BLUR_ID
  }
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('roulette-stat-fx')
  const filter = document.createElementNS(ns, 'filter')
  filter.setAttribute('id', SHARED_BLUR_ID)
  filter.setAttribute('x', '-40%')
  filter.setAttribute('y', '-90%')
  filter.setAttribute('width', '180%')
  filter.setAttribute('height', '280%')
  filter.setAttribute('color-interpolation-filters', 'sRGB')
  const blur = document.createElementNS(ns, 'feGaussianBlur')
  blur.setAttribute('in', 'SourceGraphic')
  blur.setAttribute('stdDeviation', '0 1.35')
  filter.appendChild(blur)
  svg.appendChild(filter)
  document.body.appendChild(svg)
  sharedBlurReady = true
  return SHARED_BLUR_ID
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
      <span
        key={i}
        className={`roulette-digit is-static${/\d/.test(ch) ? ' is-num' : ''}`}
      >
        {ch === ' ' ? '\u00a0' : ch}
      </span>
    ))}
  </span>
)

type ReelHandle = {
  sharp: HTMLSpanElement | null
  blur: SVGFEGaussianBlurElement | null
}

/** Same curve, blur, and edge fade as the lab reel. */
const REEL_ACCEL = 0.32
const REEL_DECEL = 5
const REEL_BLUR = 2

const digitColumns = (fromLabel: string, toLabel: string, dir: -1 | 1, ms: number, staggerMs: number) =>
  sequentialDigitColumns(fromLabel, toLabel, {
    laps: 0,
    dir,
    ms,
    staggerMs
  })

/** One-line slot reel. Digits occupy 1ch so suffixes like % stay planted. */
export const RouletteStat = ({
  value,
  format = (v) => String(v),
  shuffleKey,
  spinDir = 1,
  tickDir,
  delayMs = 0,
  className,
  spinMs = 820,
  steps = 6,
  slot,
  onHop = 'reel',
  staggerMs = 0,
  onTick = 'reel'
}: RouletteStatProps) => {
  const finalLabel = format(value)
  const [settledLabel, setSettledLabel] = useState(finalLabel)
  const [rowH, setRowH] = useState(0)
  const [spin, setSpin] = useState<SpinState | null>(null)
  const [tick, setTick] = useState<TickState | null>(null)
  const [fade, setFade] = useState<FadeState | null>(null)
  const [liveKick, setLiveKick] = useState(0)

  const sizerRef = useRef<HTMLSpanElement>(null)
  const settledLabelRef = useRef(finalLabel)
  const settledValueRef = useRef<number | string>(value)
  const prevShuffleRef = useRef<string | number | null>(null)
  const hoppingRef = useRef(false)
  const pendingHopRef = useRef(false)
  const hopFromLabelRef = useRef(finalLabel)
  const hopToLabelRef = useRef(finalLabel)
  const hopRetargetsRef = useRef(0)
  const beginHopRef = useRef<(fromLabel: string, retarget?: boolean) => void>(() => {})
  const spinIdRef = useRef(0)
  const tickIdRef = useRef(0)
  const delayTimerRef = useRef<number | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const streakTimerRef = useRef<number | null>(null)
  const reelHandles = useRef<ReelHandle[]>([])
  const reelUid = useId().replace(/:/g, '')

  const formatRef = useRef(format)
  const valueRef = useRef(value)
  const labelRef = useRef(finalLabel)
  const spinDirRef = useRef(spinDir)
  const tickDirRef = useRef(tickDir ?? spinDir)
  const delayMsRef = useRef(delayMs)
  const stepsRef = useRef(steps)
  const spinMsRef = useRef(spinMs)
  const rowHRef = useRef(rowH)
  const slotRef = useRef(slot)
  const shuffleKeyRef = useRef(shuffleKey)
  const onHopRef = useRef(onHop)
  const staggerMsRef = useRef(staggerMs)
  const onTickRef = useRef(onTick)
  formatRef.current = format
  valueRef.current = value
  labelRef.current = finalLabel
  spinDirRef.current = spinDir
  tickDirRef.current = tickDir ?? spinDir
  delayMsRef.current = delayMs
  stepsRef.current = steps
  spinMsRef.current = spinMs
  rowHRef.current = rowH
  slotRef.current = slot
  shuffleKeyRef.current = shuffleKey
  onHopRef.current = onHop
  staggerMsRef.current = staggerMs
  onTickRef.current = onTick

  const clearDelay = () => {
    if (delayTimerRef.current != null) {
      window.clearTimeout(delayTimerRef.current)
      delayTimerRef.current = null
    }
  }

  const clearSettle = () => {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
    if (streakTimerRef.current != null) {
      window.clearTimeout(streakTimerRef.current)
      streakTimerRef.current = null
    }
  }

  const beginFade = (fromLabel: string, retarget = false) => {
    hoppingRef.current = true
    pendingHopRef.current = false
    if (!retarget) hopRetargetsRef.current = 0
    clearDelay()
    clearSettle()
    const toLabel = labelRef.current
    hopToLabelRef.current = toLabel
    const id = ++spinIdRef.current
    const wait = delayMsRef.current
    setSpin(null)
    setTick(null)
    setFade({
      id,
      fromLabel,
      toLabel,
      dir: spinDirRef.current,
      delayMs: wait
    })
    settleTimerRef.current = window.setTimeout(() => {
      if (id !== spinIdRef.current) return
      hoppingRef.current = false
      const latestLabel = labelRef.current
      const latestValue = valueRef.current
      settledLabelRef.current = latestLabel
      settledValueRef.current = latestValue
      setSettledLabel(latestLabel)
      setFade(null)
      setLiveKick((n) => n + 1)
    }, wait + 420)
  }

  beginHopRef.current = (fromLabel: string, retarget = false) => {
    const toLabel = labelRef.current
    const toValue = valueRef.current
    // Same glyphs must stay put. A fade still swaps the 1ch row for a
    // proportional string and slides it, so "99%" shifts on a market swipe.
    if (fromLabel === toLabel) {
      hoppingRef.current = false
      pendingHopRef.current = false
      clearDelay()
      clearSettle()
      setSpin(null)
      setTick(null)
      setFade(null)
      settledLabelRef.current = toLabel
      settledValueRef.current = toValue
      setSettledLabel(toLabel)
      return
    }
    if (onHopRef.current === 'fade') {
      beginFade(fromLabel, retarget)
      return
    }
    hoppingRef.current = true
    pendingHopRef.current = false
    if (!retarget) hopRetargetsRef.current = 0
    clearDelay()
    clearSettle()
    setSpin(null)
    setFade(null)

    hopToLabelRef.current = toLabel
    const wait = delayMsRef.current
    const duration = spinMsRef.current
    const key = shuffleKeyRef.current
    const cols = digitColumns(fromLabel, toLabel, spinDirRef.current, duration, staggerMsRef.current)
    const hasSpin = cols.some((col) => col.kind === 'spin')
    if (!hasSpin) {
      beginFade(fromLabel)
      return
    }
    const id = ++tickIdRef.current
    const lastDelay = cols.reduce(
      (max, col) => (col.kind === 'spin' ? Math.max(max, col.delayMs ?? 0) : max),
      0
    )
    if (key != null) {
      playStatsRolling(key, duration + lastDelay)
    }
    setTick({
      id,
      cols,
      toLabel,
      toValue,
      ms: duration,
      delayMs: wait,
      hop: true,
      streak: false,
      dir: spinDirRef.current
    })
    settleTimerRef.current = window.setTimeout(() => {
      if (id !== tickIdRef.current) return
      hoppingRef.current = false
      const latestLabel = labelRef.current
      const latestValue = valueRef.current
      settledLabelRef.current = latestLabel
      settledValueRef.current = latestValue
      setSettledLabel(latestLabel)
      setTick(null)
      setLiveKick((n) => n + 1)
    }, wait + lastDelay + Math.max(duration, BLUR_FADE_MS) + 24)
  }

  useLayoutEffect(() => {
    const el = sizerRef.current
    if (!el) return
    const measure = () => {
      const h = measureRowHeight(el, 0)
      if (h > 0) setRowH((prev) => (prev === h ? prev : h))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [finalLabel])

  useLayoutEffect(() => {
    if (shuffleKey == null) {
      prevShuffleRef.current = null
      hoppingRef.current = false
      pendingHopRef.current = false
      clearDelay()
      clearSettle()
      setSpin(null)
      setTick(null)
      setFade(null)
      // Keep the last active figures. Snapping to the dormant series planted
      // the wager's generated odds as the next hop destination.
      return
    }

    const prevShuffle = prevShuffleRef.current
    // Same key again is Strict Mode replaying this effect. The cleanup below
    // clears the hop flags, so arm it once more from the label already chosen.
    // Do not read slot memory here — that value is not the number on screen.
    if (prevShuffle === shuffleKey) {
      if (!pendingHopRef.current && !hoppingRef.current) pendingHopRef.current = true
      return () => {
        clearDelay()
        clearSettle()
        hoppingRef.current = false
        pendingHopRef.current = false
      }
    }

    noteShuffleKey(shuffleKey)
    const mem = slotRef.current ? slotMemory.get(slotRef.current) : undefined
    // Slot memory only seeds a brand-new reel (panel swap). A later market
    // hop must leave from the figures currently shown, or the number clicks
    // to the stored value and only then rolls.
    const fromLabel =
      prevShuffle == null ? (mem?.label ?? settledLabelRef.current) : settledLabelRef.current
    const fromValue =
      prevShuffle == null ? (mem?.value ?? settledValueRef.current) : settledValueRef.current
    hopFromLabelRef.current = fromLabel
    settledLabelRef.current = fromLabel
    settledValueRef.current = fromValue
    setSettledLabel(fromLabel)
    prevShuffleRef.current = shuffleKey
    pendingHopRef.current = true

    return () => {
      clearDelay()
      clearSettle()
      hoppingRef.current = false
      pendingHopRef.current = false
    }
  }, [shuffleKey])

  useLayoutEffect(() => {
    return () => {
      const key = slotRef.current
      if (!key) return
      // Dormant prewarm (shuffleKey unset) must not clobber the visible
      // heatmap’s $ slots on unmount — that was the post-hop “click” to
      // the real volume/odds after a wager ↔ market swipe.
      if (shuffleKeyRef.current == null) return
      slotMemory.set(key, {
        value: settledValueRef.current,
        label: settledLabelRef.current
      })
    }
  }, [slot])

  useLayoutEffect(() => {
    if (shuffleKey == null) return

    if (pendingHopRef.current) {
      const fromLabel = hopFromLabelRef.current
      const toLabel = labelRef.current
      if (toLabel === fromLabel) {
        const waitId = window.setTimeout(() => {
          if (!pendingHopRef.current || shuffleKeyRef.current == null) return
          pendingHopRef.current = false
          beginHopRef.current(hopFromLabelRef.current)
        }, 32)
        return () => window.clearTimeout(waitId)
      }
      pendingHopRef.current = false
      beginHopRef.current(fromLabel)
      return
    }

    if (hoppingRef.current) {
      // One retarget per hop: the first paint can still hold the previous
      // market. Later live ticks must not restart the reel.
      if (
        labelRef.current !== hopToLabelRef.current &&
        hopRetargetsRef.current < 1
      ) {
        hopRetargetsRef.current += 1
        beginHopRef.current(hopFromLabelRef.current, true)
      }
      return
    }

    if (settledLabelRef.current === finalLabel) return

    const fromLabel = settledLabelRef.current
    const toLabel = finalLabel
    const toValue = value
    clearSettle()
    setSpin(null)

    if (onTickRef.current === 'reel') {
      const duration = Math.min(340, spinMsRef.current)
      const cols = digitColumns(fromLabel, toLabel, tickDirRef.current, duration, 0)
      if (!cols.some((col) => col.kind === 'spin')) {
        settledLabelRef.current = toLabel
        settledValueRef.current = toValue
        setSettledLabel(toLabel)
        setTick(null)
        setFade(null)
        return
      }
      const id = ++tickIdRef.current
      setFade(null)
      setTick({
        id,
        cols,
        toLabel,
        toValue,
        ms: duration,
        delayMs: 0,
        hop: false,
        streak: false,
        dir: tickDirRef.current
      })
      settleTimerRef.current = window.setTimeout(() => {
        if (id !== tickIdRef.current) return
        settledLabelRef.current = toLabel
        settledValueRef.current = toValue
        setSettledLabel(toLabel)
        setTick(null)
      }, duration + 24)
      return () => {
        if (id === tickIdRef.current) clearSettle()
      }
    }

    const id = ++spinIdRef.current
    setTick(null)
    setFade({
      id,
      fromLabel,
      toLabel,
      dir: spinDirRef.current,
      delayMs: 0
    })
    settleTimerRef.current = window.setTimeout(() => {
      if (id !== spinIdRef.current) return
      settledLabelRef.current = toLabel
      settledValueRef.current = toValue
      setSettledLabel(toLabel)
      setFade(null)
    }, 400)
    return () => {
      if (id === spinIdRef.current) clearSettle()
    }
  }, [finalLabel, value, liveKick, shuffleKey])

  useLayoutEffect(() => {
    const current = tick
    if (!current) return
    const motion = createReelMotion(REEL_ACCEL, REEL_DECEL)
    const t0 = performance.now()
    let raf = 0
    let stopped = false

    const apply = (elapsed: number) => {
      const h = measureRowHeight(sizerRef.current, 0)
      if (h <= 0) return
      current.cols.forEach((col, index) => {
        if (col.kind !== 'spin') return
        const handle = reelHandles.current[index]
        if (!handle?.sharp) return
        const steps = Math.max(0, col.items.length - 1)
        const fromBottom = current.dir >= 0
        const origin = fromBottom ? -steps * h : 0
        const dest = fromBottom ? 0 : -steps * h
        const delay = current.delayMs + (col.delayMs ?? 0)
        const local = elapsed - delay
        let u = 0
        if (local <= 0) u = 0
        else if (col.ms <= 0 || local >= col.ms) u = 1
        else u = local / col.ms
        const eased = u >= 1 ? 1 : motion.ease(u)
        const y = origin + (dest - origin) * eased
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
          ;(items[j] as HTMLElement).style.opacity = opacity.toFixed(3)
        }
        const dpr = window.devicePixelRatio || 1
        const snapped = Math.round(y * dpr) / dpr
        handle.sharp.style.transform = `translate3d(0, ${snapped}px, 0)`
        const rowsPerSec = u <= 0 || u >= 1 ? 0 : (motion.velocity(u) * steps) / (col.ms / 1000)
        const px = reelBlurPx(rowsPerSec, h, REEL_BLUR)
        handle.sharp.style.filter = px >= 0.35 ? `url(#${reelUid}-b${index})` : 'none'
        if (handle.blur) handle.blur.setAttribute('stdDeviation', `0 ${px.toFixed(2)}`)
      })
    }

    apply(0)
    const frame = (now: number) => {
      if (stopped) return
      apply(now - t0)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
    }
  }, [tick, reelUid])

  const activeRowH = spin?.rowH || rowH
  const rowStyle =
    activeRowH > 0
      ? ({
          ['--roulette-item-h']: `${activeRowH}px`
        } as CSSProperties)
      : undefined

  if (spin || tick?.hop) ensureSharedBlurFilter()

  const spinStripStyle =
    spin == null
      ? undefined
      : ({
          ['--from-y']: `${spin.fromY}px`,
          ['--to-y']: `${spin.toY}px`,
          ['--spin-ms']: `${spin.spinMs}ms`,
          ['--delay-ms']: `${spin.delayMs}ms`
        } as CSSProperties)

  return (
    <span
      className={`roulette-stat${spin ? ' is-spinning' : ''}${tick ? ' is-ticking' : ''}${tick?.hop ? ' is-hopping' : ''}${fade ? ' is-fading' : ''}${className ? ` ${className}` : ''}`}
      style={rowStyle}
    >
      <CharSlots
        sizerRef={sizerRef}
        label={finalLabel}
        className="roulette-stat-sizer roulette-digits"
        hidden
      />
      <span className="roulette-stat-window">
        {spin ? (
          <span className={`roulette-stat-reel${spin.streak ? ' is-streaking' : ''}`}>
            <span className="roulette-stat-strip is-rolling" style={spinStripStyle}>
              {spin.items.map((label, i) => (
                <span
                  key={i}
                  className="roulette-stat-item"
                  style={{ height: spin.rowH, flex: `0 0 ${spin.rowH}px` }}
                >
                  {label}
                </span>
              ))}
            </span>
            <span
              className="roulette-stat-strip is-rolling roulette-stat-strip--smear"
              style={spinStripStyle}
              aria-hidden
            >
              {spin.items.map((label, i) => (
                <span
                  key={i}
                  className="roulette-stat-item"
                  style={{ height: spin.rowH, flex: `0 0 ${spin.rowH}px` }}
                >
                  {label}
                </span>
              ))}
            </span>
          </span>
        ) : fade ? (
          <span
            className={`roulette-stat-fade${fade.dir >= 0 ? ' is-next' : ' is-prev'}`}
            style={{ ['--delay-ms']: `${fade.delayMs}ms` } as CSSProperties}
          >
            <span className="roulette-stat-fade-from">{fade.fromLabel}</span>
            <span className="roulette-stat-fade-to">{fade.toLabel}</span>
          </span>
        ) : tick ? (
          <span
            className="roulette-digits"
            style={
              {
                ['--delay-ms']: `${tick.delayMs}ms`,
                ['--spin-ms']: `${tick.ms}ms`
              } as CSSProperties
            }
          >
            {(() => {
              const renderCol = (
                col: (typeof tick.cols)[number],
                i: number
              ) => {
                if (col.kind === 'static') {
                  return (
                    <span
                      key={i}
                      className={`roulette-digit is-static${/\d/.test(col.ch) ? ' is-num' : ''}`}
                    >
                      {col.ch === ' ' ? '\u00a0' : col.ch}
                    </span>
                  )
                }
                const mark = col.numeric === false
                const lock = mark ? col.items[col.items.length - 1] || col.items[0] : ''
                return (
                  <span
                    key={i}
                    className={`roulette-digit is-spinning${mark ? ' is-mark' : ' is-num'}${col.exit ? ' is-exiting' : ''}`}
                    style={
                      {
                        ['--digit-ms']: `${col.ms}ms`,
                        ['--digit-delay']: `${(col.delayMs ?? 0) + tick.delayMs}ms`
                      } as CSSProperties
                    }
                  >
                    {lock ? (
                      <span className="roulette-digit-lock" aria-hidden>
                        {lock}
                      </span>
                    ) : null}
                    <span className="roulette-digit-reel">
                      <span
                        className="roulette-digit-strip is-fluid"
                        style={{
                          transform: `translate3d(0, ${
                            tick.dir >= 0 ? -Math.max(0, col.items.length - 1) * (activeRowH || 0) : 0
                          }px, 0)`
                        }}
                        ref={(node) => {
                          const handle = (reelHandles.current[i] ??= { sharp: null, blur: null })
                          handle.sharp = node
                        }}
                      >
                        {(tick.dir >= 0 ? [...col.items].reverse() : col.items).map((digit, j) => (
                          <span key={j} className="roulette-digit-item">
                            {digit}
                          </span>
                        ))}
                      </span>
                    </span>
                  </span>
                )
              }

              const slots: { ghosts: { col: (typeof tick.cols)[number]; index: number }[]; col: (typeof tick.cols)[number] | null; index: number | null }[] = []
              let ghosts: { col: (typeof tick.cols)[number]; index: number }[] = []
              tick.cols.forEach((col, index) => {
                if (col.kind === 'spin' && col.exit) {
                  ghosts.push({ col, index })
                  return
                }
                slots.push({ ghosts, col, index })
                ghosts = []
              })
              if (ghosts.length) slots.push({ ghosts, col: null, index: null })

              return slots.map((slot, slotIndex) => (
                <span key={slot.index ?? `ghost-${slotIndex}`} className="roulette-digit-slot">
                  {slot.ghosts.length > 0 ? (
                    <span className="roulette-digit-ghosts">
                      {slot.ghosts.map(({ col, index }) => renderCol(col, index))}
                    </span>
                  ) : null}
                  {slot.col && slot.index != null ? renderCol(slot.col, slot.index) : null}
                </span>
              ))
            })()}
          </span>
        ) : (
          <CharSlots label={settledLabel} className="roulette-digits" />
        )}
      </span>
      {tick ? (
        <svg className="roulette-stat-fx" aria-hidden="true">
          {tick.cols.map((col, index) =>
            col.kind === 'spin' ? (
              <filter
                id={`${reelUid}-b${index}`}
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
                    const handle = (reelHandles.current[index] ??= { sharp: null, blur: null })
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

export default RouletteStat
