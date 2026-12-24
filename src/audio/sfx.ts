import {
  DEFAULT_SFX_SRC,
  DEFAULT_SFX_VOLUME,
  SFX_IDS,
  type SfxId
} from './sfxCatalog'
import { getResolvedSfxSrc, getSfxVolumeOverride, hydrateSfxOverrides, subscribeSfxOverrides } from './sfxOverrides'
import { getBetResolvedTimeline } from './betResolvedTimeline'

export type { SfxId } from './sfxCatalog'
export { DEFAULT_SFX_SRC, DEFAULT_SFX_VOLUME }

const DEFAULT_VOLUME = DEFAULT_SFX_VOLUME

/** Returns the effective volume for a slot: admin override → catalog default → 1 */
const getEffectiveSfxVolume = (id: SfxId): number =>
  getSfxVolumeOverride(id) ?? DEFAULT_VOLUME[id] ?? 1

const cache = new Map<SfxId, HTMLAudioElement>()
const loops = new Map<SfxId, HTMLAudioElement>()
let unlocked = false
let unlockBound = false
let previewNode: HTMLAudioElement | null = null
let previewGen = 0
const pendingPlays: Array<() => void> = []

/** 1-sample WAV — audible-policy unlock without a hearable blip. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

const canPlay = () => typeof window !== 'undefined' && typeof Audio !== 'undefined'

export const getSfxSrc = (id: SfxId): string => getResolvedSfxSrc(id)

const getCached = (id: SfxId): HTMLAudioElement | null => {
  if (!canPlay()) return null
  let node = cache.get(id)
  if (!node) {
    node = new Audio(getSfxSrc(id))
    node.preload = 'auto'
    node.muted = false
    cache.set(id, node)
  }
  return node
}

export const stopSfxPreview = (): void => {
  previewGen += 1
  if (!previewNode) return
  previewNode.pause()
  previewNode.currentTime = 0
  previewNode = null
}

/** Play the current (possibly overridden) file for a slot, without stacking clones. */
export const previewSfx = (id: SfxId, onEnded?: () => void): (() => void) => {
  if (!canPlay()) {
    onEnded?.()
    return () => {}
  }
  stopSfxPreview()
  const gen = previewGen
  const node = new Audio(getSfxSrc(id))
  node.muted = false
  node.volume = Math.max(0, Math.min(1, getEffectiveSfxVolume(id)))
  previewNode = node
  node.onended = () => {
    if (previewGen !== gen) return
    previewNode = null
    onEnded?.()
  }
  void node.play().then(markSfxUnlocked).catch(() => {
    if (previewGen !== gen) return
    previewNode = null
    onEnded?.()
  })
  return () => {
    if (previewGen === gen) stopSfxPreview()
  }
}

const flushPendingPlays = () => {
  const jobs = pendingPlays.splice(0)
  jobs.forEach((job) => job())
}

const markSfxUnlocked = () => {
  if (unlocked) return
  unlocked = true
  flushPendingPlays()
}

const queueBlockedPlay = (retry: () => void) => {
  if (pendingPlays.length >= 16) return
  pendingPlays.push(retry)
}

/** HTMLAudio clones copy `muted`; always force audible UI/notification playback. */
const startSfxNode = (node: HTMLAudioElement, retryOnBlock = true): void => {
  node.muted = false
  const attempt = () => {
    node.muted = false
    void node.play().then(markSfxUnlocked).catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : ''
      if (retryOnBlock && name === 'NotAllowedError') queueBlockedPlay(attempt)
    })
  }
  attempt()
}

let sfxAudioCtx: AudioContext | null = null

const primeAudioContext = () => {
  const Ctx =
    window.AudioContext ||
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return
  if (!sfxAudioCtx) sfxAudioCtx = new Ctx()
  const ctx = sfxAudioCtx
  void ctx.resume()
  try {
    const buffer = ctx.createBuffer(1, 1, 22050)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(ctx.destination)
    src.start(0)
  } catch {
    /* ignore */
  }
}

/**
 * Videos stay muted on load (autoplay policy). UI SFX must unlock with an
 * *unmuted* play during a gesture — a muted tick does not grant audible media.
 * Capture-phase listeners so the first click/swipe unlocks even if a child
 * stops propagation.
 */
export const installSfxUnlock = (): (() => void) => {
  if (!canPlay() || unlockBound) return () => {}
  unlockBound = true

  const unlock = () => {
    if (unlocked) {
      // Keep the shared context awake after backgrounding.
      if (sfxAudioCtx?.state === 'suspended') void sfxAudioCtx.resume()
      return
    }
    primeAudioContext()
    const tick = new Audio(SILENT_WAV)
    tick.muted = false
    tick.volume = 0.01
    void tick
      .play()
      .then(() => {
        tick.pause()
        markSfxUnlocked()
      })
      .catch(() => {
        /* next gesture retries */
      })
  }

  const onVisible = () => {
    if (document.visibilityState !== 'visible' || !unlocked) return
    if (sfxAudioCtx?.state === 'suspended') void sfxAudioCtx.resume()
  }

  const opts: AddEventListenerOptions = { capture: true, passive: true }
  window.addEventListener('pointerdown', unlock, opts)
  window.addEventListener('pointerup', unlock, opts)
  window.addEventListener('touchstart', unlock, opts)
  window.addEventListener('keydown', unlock, { capture: true })
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    window.removeEventListener('pointerdown', unlock, opts)
    window.removeEventListener('pointerup', unlock, opts)
    window.removeEventListener('touchstart', unlock, opts)
    window.removeEventListener('keydown', unlock, { capture: true })
    document.removeEventListener('visibilitychange', onVisible)
    unlockBound = false
  }
}

export const preloadSfx = (): void => {
  if (!canPlay()) return
  SFX_IDS.forEach((id) => {
    getCached(id)
  })
}

type PlayOpts = {
  volume?: number
  playbackRate?: number
  fadeMs?: number
}

export const playSfx = (id: SfxId, opts?: PlayOpts): void => {
  if (!canPlay()) return
  const proto = getCached(id)
  if (!proto) return

  const node = proto.cloneNode(true) as HTMLAudioElement
  node.muted = false
  node.volume = Math.max(0, Math.min(1, opts?.volume ?? getEffectiveSfxVolume(id)))
  if (opts?.playbackRate) node.playbackRate = opts.playbackRate
  node.currentTime = 0
  startSfxNode(node)
}

export const playSfxLoop = (id: SfxId, opts?: PlayOpts): (() => void) => {
  if (!canPlay()) return () => {}
  stopSfxLoop(id)
  const node = new Audio(getSfxSrc(id))
  node.loop = true
  node.preload = 'auto'
  node.muted = false
  node.volume = Math.max(0, Math.min(1, opts?.volume ?? getEffectiveSfxVolume(id)))
  loops.set(id, node)
  startSfxNode(node)
  return () => stopSfxLoop(id)
}

export const stopSfxLoop = (id: SfxId): void => {
  const node = loops.get(id)
  if (!node) return
  node.pause()
  node.currentTime = 0
  loops.delete(id)
}

type TimedPlayback = {
  node: HTMLAudioElement
  key: string | number
  startedAt: number
  endsAt: number
  stopTimer: number | null
  fadeRaf: number | null
  volume: number
  fadeMs: number
}

/** Same swipe can report several shuffle keys; treat near-simultaneous starts as one hop. */
const HOP_COALESCE_MS = 160

const timed = new Map<SfxId, TimedPlayback>()

const clearTimedTimers = (play: TimedPlayback): void => {
  if (play.stopTimer != null) {
    window.clearTimeout(play.stopTimer)
    play.stopTimer = null
  }
  if (play.fadeRaf != null) {
    window.cancelAnimationFrame(play.fadeRaf)
    play.fadeRaf = null
  }
}

const stopTimedNode = (play: TimedPlayback): void => {
  clearTimedTimers(play)
  play.node.pause()
  play.node.currentTime = 0
  play.node.volume = play.volume
}

const fadeTimedOut = (id: SfxId, play: TimedPlayback, fadeMs: number): void => {
  const startVol = play.node.volume
  const t0 = performance.now()
  const step = (now: number) => {
    const current = timed.get(id)
    if (current !== play) return
    const p = Math.min(1, (now - t0) / Math.max(16, fadeMs))
    play.node.volume = startVol * (1 - p)
    if (p < 1) {
      play.fadeRaf = window.requestAnimationFrame(step)
      return
    }
    stopTimedNode(play)
    if (timed.get(id) === play) timed.delete(id)
  }
  play.fadeRaf = window.requestAnimationFrame(step)
}

const scheduleTimedStop = (id: SfxId, play: TimedPlayback): void => {
  clearTimedTimers(play)
  const remaining = play.endsAt - Date.now()
  const fadeMs = Math.min(play.fadeMs, Math.max(40, remaining * 0.28))
  const wait = Math.max(0, remaining - fadeMs)
  play.stopTimer = window.setTimeout(() => fadeTimedOut(id, play, fadeMs), wait)
}

/** Play a long bed and cut it when `durationMs` elapses. Same key extends if a later caller runs longer. */
export const playSfxFor = (
  id: SfxId,
  durationMs: number,
  key: string | number,
  opts?: PlayOpts
): void => {
  if (!canPlay()) return
  const hold = Math.max(40, durationMs)
  const endsAt = Date.now() + hold
  const fadeMs = opts?.fadeMs ?? 110
  const existing = timed.get(id)
  const sameHop =
    existing &&
    (existing.key === key || Date.now() - existing.startedAt < HOP_COALESCE_MS)

  if (existing && sameHop) {
    if (endsAt <= existing.endsAt) return
    existing.endsAt = endsAt
    existing.key = key
    existing.fadeMs = Math.max(existing.fadeMs, fadeMs)
    scheduleTimedStop(id, existing)
    return
  }

  if (existing) stopTimedNode(existing)

  const proto = getCached(id)
  if (!proto) return
  const node = proto.cloneNode(true) as HTMLAudioElement
  const volume = Math.max(0, Math.min(1, opts?.volume ?? getEffectiveSfxVolume(id)))
  node.muted = false
  node.volume = volume
  node.currentTime = 0
  const play: TimedPlayback = {
    node,
    key,
    startedAt: Date.now(),
    endsAt,
    stopTimer: null,
    fadeRaf: null,
    volume,
    fadeMs
  }
  timed.set(id, play)
  node.muted = false
  void node.play().then(markSfxUnlocked).catch((err: unknown) => {
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError') {
      queueBlockedPlay(() => {
        if (timed.get(id) !== play) return
        node.muted = false
        void node.play().then(markSfxUnlocked).catch(() => {
          if (timed.get(id) === play) timed.delete(id)
        })
      })
      return
    }
    if (timed.get(id) === play) timed.delete(id)
  })
  scheduleTimedStop(id, play)
}

/** Cover the main reel, not the late staggered cells on the same swipe. */
const STATS_ROLL_MAX_MS = 640
/** Same-frame siblings (feed + overlay key flip) share one start. */
const STATS_ROLL_COALESCE_MS = 90
/** Cut the current bed before a new hover / swipe retrigger. */
const STATS_ROLL_CUT_FADE_MS = 55

let statsRollNode: HTMLAudioElement | null = null
let statsRollStartedAt = 0
let statsRollHopKey: string | number | null = null
let statsRollHopSuppressed = false
let statsRollStopTimer: number | null = null
let statsRollFadeRaf: number | null = null
let statsRollGen = 0

const statsRollVolume = () => getEffectiveSfxVolume('statsRolling')

const clearStatsRollTimers = (): void => {
  if (statsRollStopTimer != null) {
    window.clearTimeout(statsRollStopTimer)
    statsRollStopTimer = null
  }
  if (statsRollFadeRaf != null) {
    window.cancelAnimationFrame(statsRollFadeRaf)
    statsRollFadeRaf = null
  }
}

const resetStatsRollNode = (): void => {
  clearStatsRollTimers()
  if (!statsRollNode) return
  statsRollNode.pause()
  statsRollNode.currentTime = 0
  statsRollNode.volume = statsRollVolume()
}

let sliderClickNode: HTMLAudioElement | null = null

const sliderClickVolume = () => getEffectiveSfxVolume('sliderClick')

const resetSliderClickNode = (): void => {
  if (!sliderClickNode) return
  sliderClickNode.pause()
  sliderClickNode.currentTime = 0
  sliderClickNode = null
}

/** Retrigger the same short sample so dragging across notches stays a tick, not a stack. */
export const playSliderClick = (): void => {
  if (!canPlay()) return
  if (!sliderClickNode) {
    sliderClickNode = new Audio(getSfxSrc('sliderClick'))
    sliderClickNode.preload = 'auto'
  }
  const node = sliderClickNode
  node.muted = false
  node.volume = sliderClickVolume()
  try {
    node.currentTime = 0
  } catch {
    /* ignore */
  }
  startSfxNode(node, false)
}

export const playSliderClickBurst = (count = 8, intervalMs = 52): (() => void) => {
  const n = Math.max(1, count)
  playSliderClick()
  if (n === 1) return () => {}
  let i = 1
  const timer = window.setInterval(() => {
    playSliderClick()
    i += 1
    if (i >= n) window.clearInterval(timer)
  }, Math.max(24, intervalMs))
  return () => window.clearInterval(timer)
}

export const invalidateSfxCache = (): void => {
  stopSfxPreview()
  cache.forEach((node) => {
    node.pause()
  })
  cache.clear()
  loops.forEach((node) => {
    node.pause()
    node.currentTime = 0
  })
  loops.clear()
  resetStatsRollNode()
  statsRollNode = null
  resetSliderClickNode()
}

if (typeof window !== 'undefined') {
  void hydrateSfxOverrides()
  subscribeSfxOverrides(() => invalidateSfxCache())
}

const fadeStatsRollingOut = (fadeMs: number, onDone?: () => void): void => {
  const node = statsRollNode
  if (!node || node.paused) {
    resetStatsRollNode()
    onDone?.()
    return
  }
  clearStatsRollTimers()
  const startVol = node.volume
  const t0 = performance.now()
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / Math.max(16, fadeMs))
    node.volume = startVol * (1 - p)
    if (p < 1) {
      statsRollFadeRaf = window.requestAnimationFrame(step)
      return
    }
    resetStatsRollNode()
    onDone?.()
  }
  statsRollFadeRaf = window.requestAnimationFrame(step)
}

const beginStatsRoll = (durationMs: number): void => {
  statsRollGen += 1
  resetStatsRollNode()
  const hold = Math.min(STATS_ROLL_MAX_MS, Math.max(40, durationMs))
  const fadeMs = Math.min(200, Math.max(80, hold * 0.3))
  statsRollStartedAt = Date.now()

  if (!statsRollNode) {
    statsRollNode = new Audio(getSfxSrc('statsRolling'))
    statsRollNode.preload = 'auto'
  }
  const node = statsRollNode
  node.muted = false
  node.volume = statsRollVolume()
  node.currentTime = 0
  startSfxNode(node, true)
  statsRollStopTimer = window.setTimeout(() => fadeStatsRollingOut(fadeMs), Math.max(0, hold - fadeMs))
}

const cutOverStatsRoll = (durationMs: number): void => {
  const active = Boolean(statsRollNode && !statsRollNode.paused)
  if (!active) {
    beginStatsRoll(durationMs)
    return
  }
  const gen = ++statsRollGen
  fadeStatsRollingOut(STATS_ROLL_CUT_FADE_MS, () => {
    if (gen !== statsRollGen) return
    beginStatsRoll(durationMs)
  })
}

const hopFamily = (key: string | number) => String(key).split(':')[0]

/** Mute hop beds while Home covers chart/rules. Hover retrigger stays live. */
export const setStatsRollHopSuppressed = (suppressed: boolean): void => {
  statsRollHopSuppressed = suppressed
}

/** Reset hop coalescing so a later swipe of the same market can play a bed. */
export const clearStatsRollHop = (): void => {
  statsRollHopKey = null
}

/** Hop bed — one start per swipe. Overlay lock/unlock uses a related key and must not layer. */
export const playStatsRolling = (hopKey: string | number, durationMs: number): void => {
  if (!canPlay() || statsRollHopSuppressed) return
  const now = Date.now()
  if (statsRollHopKey != null && hopFamily(statsRollHopKey) === hopFamily(hopKey)) return
  if (now - statsRollStartedAt < STATS_ROLL_COALESCE_MS) return
  statsRollHopKey = hopKey
  cutOverStatsRoll(durationMs)
}

/** Hover / explicit retrigger — fade the current bed, then start a new one. */
export const playStatsRollingRetrigger = (durationMs: number): void => {
  if (!canPlay()) return
  statsRollHopKey = null
  cutOverStatsRoll(durationMs)
}

const betResolvedNodes: HTMLAudioElement[] = []

const detachBetResolvedNode = (node: HTMLAudioElement) => {
  const i = betResolvedNodes.indexOf(node)
  if (i >= 0) betResolvedNodes.splice(i, 1)
}

/** Cut the resolution ceremony bed (claim tap / card handoff). */
export const stopBetResolvedSfx = (): void => {
  for (const node of [...betResolvedNodes]) {
    node.pause()
    node.currentTime = 0
    detachBetResolvedNode(node)
  }
}

export const playBetResolved = (pnlUsd?: number): void => {
  if (!canPlay()) return
  stopBetResolvedSfx()
  const id = getBetResolvedTimeline(pnlUsd).sfx
  const proto = getCached(id)
  if (!proto) return
  const node = proto.cloneNode(true) as HTMLAudioElement
  node.muted = false
  node.volume = Math.max(0, Math.min(1, getEffectiveSfxVolume(id)))
  node.currentTime = 0
  node.onended = () => detachBetResolvedNode(node)
  betResolvedNodes.push(node)
  startSfxNode(node)
}

export const playQuickBuySpread = (): void => {
  playSfx('quickBuySpread')
}

export const playQuickBuySlide = (): void => {
  playSfx('quickBuySlide')
}

const LOOTBOX_CRACKS: SfxId[] = [
  'lootboxCrack1',
  'lootboxCrack2',
  'lootboxCrack3',
  'lootboxCrack4',
  'lootboxCrack5'
]

/** Crack hits, then 2nd/3rd upgrade splitters over a typical open clip. */
export const playLootboxOpenSequence = (): (() => void) => {
  const timers: number[] = []
  const stopPassive = playSfxLoop('lootboxPassive')
  LOOTBOX_CRACKS.forEach((id, i) => {
    timers.push(window.setTimeout(() => playSfx(id), 220 + i * 340))
  })
  timers.push(window.setTimeout(() => playSfx('lootboxSplitter2'), 2100))
  timers.push(window.setTimeout(() => playSfx('lootboxSplitter3'), 3400))
  return () => {
    timers.forEach((t) => window.clearTimeout(t))
    stopPassive()
  }
}
