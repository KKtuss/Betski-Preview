export type AnimationName = 'intro' | 'screenLightUp' | 'shatter' | 'prizeReveal' | 'collect'

export type AnimationEvent = {
  id: number
  at: number
  name: string
  detail: string
}

type Durations = Record<AnimationName, number>

/**
 * Timer-based stand-in for the future After Effects intro and Rive screen clips.
 * Callers depend on play/cancel, not on how a clip is rendered.
 */
export class AnimationController {
  private timers = new Map<AnimationName, number>()
  private nextId = 1
  private events: readonly AnimationEvent[] = []
  private listeners = new Set<() => void>()

  constructor(private durations: Durations) {}

  play(name: AnimationName, onDone: () => void): void {
    this.cancel(name)
    this.note(`${name}:start`, `${this.durations[name]}ms`)
    const timer = window.setTimeout(() => {
      this.timers.delete(name)
      this.note(`${name}:end`, 'complete')
      onDone()
    }, this.durations[name])
    this.timers.set(name, timer)
  }

  note(name: string, detail: string): void {
    this.events = [
      ...this.events.slice(-47),
      { id: this.nextId, at: Date.now(), name, detail }
    ]
    this.nextId += 1
    this.listeners.forEach((listener) => listener())
  }

  cancel(name: AnimationName): void {
    const timer = this.timers.get(name)
    if (timer === undefined) return
    window.clearTimeout(timer)
    this.timers.delete(name)
  }

  cancelAll(): void {
    this.timers.forEach((timer) => window.clearTimeout(timer))
    this.timers.clear()
  }

  resetLog(): void {
    this.events = []
    this.listeners.forEach((listener) => listener())
  }

  getEvents(): readonly AnimationEvent[] {
    return this.events
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
