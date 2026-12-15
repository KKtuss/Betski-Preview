import { useEffect, useRef, useState } from 'react'
import { useMarketSwipe } from '../MarketSwipeFrame'
import RouletteStat from '../shared/RouletteStat'

const pad2 = (n: number) => n.toString().padStart(2, '0')
const TICK_MS = 860

export type CountdownParts = {
  days: number
  hours: number
  minutes: number
  seconds: number
}

export const getCountdownParts = (targetTimestamp: number, now: number): CountdownParts => {
  const diffMs = Math.max(0, targetTimestamp - now)
  const totalSeconds = Math.floor(diffMs / 1000)
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60
  }
}

export const formatCountdownAria = (parts: CountdownParts) => {
  const { days, hours, minutes, seconds } = parts
  if (days > 0) {
    return `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
  }
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
}

type TickFlags = {
  days: number
  hours: number
  minutes: number
  seconds: number
}

const asInt = (v: number | string) => Math.max(0, Math.round(Number(v)))
const asPad2 = (v: number | string) => pad2(asInt(v))

const CountdownGroup = ({
  value,
  format,
  unit,
  hopKey,
  spinDir,
  slot,
  tickKey
}: {
  value: number
  format: (v: number | string) => string
  unit?: string
  hopKey?: string | number
  spinDir: -1 | 1
  slot: string
  tickKey: number
}) => (
  <span className={`chart-countdown__group${tickKey ? ' is-tick' : ''}`}>
    <RouletteStat
      value={value}
      format={format}
      shuffleKey={hopKey}
      spinDir={spinDir}
      spinMs={720}
      delayMs={0}
      slot={slot}
      onTick="reel"
      tickDir={1}
      steps={4}
    />
    {unit ? <span className="chart-countdown__unit">{unit}</span> : null}
  </span>
)

export const RollingCountdown = ({
  parts,
  hopKey,
  spinDir,
  ticks,
  layout = 'auto',
  slotPrefix = ''
}: {
  parts: CountdownParts
  hopKey?: string | number
  spinDir: -1 | 1
  ticks: TickFlags
  layout?: 'auto' | 'units'
  slotPrefix?: string
}) => {
  const { days, hours, minutes, seconds } = parts
  const slot = (name: string) => `${slotPrefix}${name}`
  const useUnits = layout === 'units' || days > 0

  if (useUnits) {
    return (
      <span className="chart-countdown__value">
        {days > 0 ? (
          <CountdownGroup
            value={days}
            format={(v) => String(asInt(v))}
            unit="d"
            hopKey={hopKey}
            spinDir={spinDir}
            slot={slot('countdown-days')}
            tickKey={ticks.days}
          />
        ) : null}
        <CountdownGroup
          value={hours}
          format={days > 0 ? asPad2 : (v) => String(asInt(v))}
          unit="h"
          hopKey={hopKey}
          spinDir={spinDir}
          slot={slot('countdown-hours')}
          tickKey={ticks.hours}
        />
        <CountdownGroup
          value={minutes}
          format={asPad2}
          unit="m"
          hopKey={hopKey}
          spinDir={spinDir}
          slot={slot('countdown-minutes')}
          tickKey={ticks.minutes}
        />
        <CountdownGroup
          value={seconds}
          format={asPad2}
          unit="s"
          hopKey={hopKey}
          spinDir={spinDir}
          slot={slot('countdown-seconds')}
          tickKey={ticks.seconds}
        />
      </span>
    )
  }

  return (
    <span className="chart-countdown__value">
      <CountdownGroup
        value={hours}
        format={asPad2}
        hopKey={hopKey}
        spinDir={spinDir}
        slot="countdown-hours"
        tickKey={ticks.hours}
      />
      <span className="chart-countdown__colon">:</span>
      <CountdownGroup
        value={minutes}
        format={asPad2}
        hopKey={hopKey}
        spinDir={spinDir}
        slot="countdown-minutes"
        tickKey={ticks.minutes}
      />
      <span className="chart-countdown__colon">:</span>
      <CountdownGroup
        value={seconds}
        format={asPad2}
        hopKey={hopKey}
        spinDir={spinDir}
        slot="countdown-seconds"
        tickKey={ticks.seconds}
      />
    </span>
  )
}

type ChartCountdownDisplayProps = {
  resolutionTimestamp?: number
  timeLeftLabel?: string
}

const ZERO_TICKS: TickFlags = { days: 0, hours: 0, minutes: 0, seconds: 0 }

/** Header countdown used by market chart and wager matching. */
export const ChartCountdownDisplay = ({
  resolutionTimestamp,
  timeLeftLabel
}: ChartCountdownDisplayProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? swipe?.marketId
  const spinDir = swipe?.dir ?? 1
  const [now, setNow] = useState(() => Date.now())
  const [ticks, setTicks] = useState<TickFlags>(ZERO_TICKS)
  const prevParts = useRef<CountdownParts | null>(null)
  const target = Number(resolutionTimestamp)
  const hasTarget = Number.isFinite(target) && target > 0

  useEffect(() => {
    if (!hasTarget) return
    let timer = 0
    const pulse = () => {
      setNow(Date.now())
      timer = window.setTimeout(pulse, 1000 - (Date.now() % 1000))
    }
    pulse()
    return () => window.clearTimeout(timer)
  }, [hasTarget, target])

  const parts = hasTarget ? getCountdownParts(target, now) : null

  useEffect(() => {
    if (!parts) return
    const prev = prevParts.current
    prevParts.current = parts
    if (!prev) return

    const stamp = Date.now()
    const next: TickFlags = { ...ZERO_TICKS }
    if (parts.days !== prev.days) {
      next.days = stamp
      next.hours = stamp
      next.minutes = stamp
      next.seconds = stamp
    } else if (parts.hours !== prev.hours) {
      next.hours = stamp
      next.minutes = stamp
      next.seconds = stamp
    } else if (parts.minutes !== prev.minutes) {
      next.minutes = stamp
      next.seconds = stamp
    } else if (parts.seconds !== prev.seconds) {
      next.seconds = stamp
    } else {
      return
    }
    setTicks(next)
    const clear = window.setTimeout(() => setTicks(ZERO_TICKS), TICK_MS)
    return () => window.clearTimeout(clear)
  }, [parts?.days, parts?.hours, parts?.minutes, parts?.seconds])

  const aria = parts ? formatCountdownAria(parts) : timeLeftLabel ?? null
  if (!aria) return null

  return (
    <div className="chart-countdown" aria-label={`Resolves in ${aria}`}>
      {parts ? (
        <RollingCountdown parts={parts} hopKey={hopKey} spinDir={spinDir} ticks={ticks} />
      ) : (
        <span className="chart-countdown__value chart-countdown__value--static">{aria}</span>
      )}
    </div>
  )
}
