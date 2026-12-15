import { useEffect, useRef, useState } from 'react'

/** Tick a live countdown once remaining time is inside this window. */
export const EXPIRY_CLOSE_MS = 24 * 60 * 60 * 1000
const TICK_MS = 860

const pad2 = (n: number) => n.toString().padStart(2, '0')

export type ExpiryParts = {
  days: number
  hours: number
  minutes: number
  seconds: number
}

export type ExpiryTicks = ExpiryParts

const ZERO_TICKS: ExpiryTicks = { days: 0, hours: 0, minutes: 0, seconds: 0 }

export const partsFromRemaining = (remainingMs: number): ExpiryParts => {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000))
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60
  }
}

export const formatLiveCountdown = (targetMs: number, now: number) => {
  const { days, hours, minutes, seconds } = partsFromRemaining(targetMs - now)
  if (days > 0) return `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
  return `${hours}h ${pad2(minutes)}m ${pad2(seconds)}s`
}

export const useExpiryCountdown = (resolutionTimestamp: number) => {
  const target = Number(resolutionTimestamp)
  const valid = Number.isFinite(target) && target > 0
  const [now, setNow] = useState(() => Date.now())
  const remainingMs = valid ? target - now : 0
  const isEnded = valid && remainingMs <= 0
  const isClose = valid && remainingMs > 0 && remainingMs <= EXPIRY_CLOSE_MS
  const parts = partsFromRemaining(Math.max(0, remainingMs))
  const [ticks, setTicks] = useState<ExpiryTicks>(ZERO_TICKS)
  const prevParts = useRef<ExpiryParts | null>(null)

  useEffect(() => {
    if (!valid) return
    let timer = 0
    const remaining = target - Date.now()
    if (remaining <= 0) {
      setNow(Date.now())
      return
    }
    if (remaining > EXPIRY_CLOSE_MS) {
      timer = window.setTimeout(() => setNow(Date.now()), remaining - EXPIRY_CLOSE_MS + 50)
      return () => window.clearTimeout(timer)
    }
    const pulse = () => {
      setNow(Date.now())
      timer = window.setTimeout(pulse, 1000 - (Date.now() % 1000))
    }
    timer = window.setTimeout(pulse, 1000 - (Date.now() % 1000))
    return () => window.clearTimeout(timer)
  }, [valid, isClose, isEnded, target])

  useEffect(() => {
    if (!isClose) {
      prevParts.current = null
      return
    }
    const prev = prevParts.current
    prevParts.current = parts
    if (!prev) return

    const stamp = Date.now()
    const next: ExpiryTicks = { ...ZERO_TICKS }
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
  }, [isClose, parts.days, parts.hours, parts.minutes, parts.seconds])

  return {
    valid,
    isClose,
    isEnded,
    remainingMs: Math.max(0, remainingMs),
    parts,
    ticks,
    liveLabel: isEnded ? 'Ended' : formatLiveCountdown(target, now)
  }
}

export type ExpiryCountdown = ReturnType<typeof useExpiryCountdown>
