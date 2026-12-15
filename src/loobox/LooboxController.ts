import { useEffect, useRef, useSyncExternalStore } from 'react'
import { AnimationController, type AnimationEvent } from './AnimationController'
import { DEFAULT_LOOBOX_CONFIG, type LooboxConfig } from './LooboxConfig'
import { createInitialState, reduceLoobox, type LooboxEvent, type LooboxState } from './LooboxStateMachine'
import type { Point } from './types'

export class LooboxController {
  private state: LooboxState
  private generation = 0
  private listeners = new Set<() => void>()
  readonly animation: AnimationController

  constructor(private config: LooboxConfig = DEFAULT_LOOBOX_CONFIG) {
    this.state = createInitialState()
    this.animation = new AnimationController({
      intro: config.introMs,
      screenLightUp: config.lightUpMs,
      shatter: config.shatterMs,
      prizeReveal: config.revealMs,
      collect: config.collectMs
    })
  }

  getState(): LooboxState {
    return this.state
  }

  getConfig(): LooboxConfig {
    return this.config
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  start(): void {
    this.play('intro', { type: 'INTRO_FINISHED' })
  }

  tap(point: Point): void {
    const before = this.state.phase
    if (before !== 'IDLE' && before !== 'SCREEN_LIGHT_UP' && before !== 'TAP_INTERACTION') {
      this.animation.note('tap:ignored', before)
      return
    }
    const accepted = this.dispatch({ type: 'TAP', point })
    if (!accepted) {
      this.animation.note('tap:ignored', before)
      return
    }
    this.animation.note(
      'tap:accepted',
      `valid ${this.state.validTaps} cracks ${this.state.crackTaps} ${this.state.rarity} upgraded ${this.state.lastTapUpgraded}`
    )
    if (before === 'IDLE' && this.state.phase === 'SCREEN_LIGHT_UP') {
      this.play('screenLightUp', { type: 'LIGHT_FINISHED' })
    }
    if (this.state.phase === 'SHATTERING') {
      this.play('shatter', { type: 'SHATTER_FINISHED' }, () => {
        this.play('prizeReveal', { type: 'REVEAL_FINISHED' })
      })
    }
  }

  collect(): void {
    const accepted = this.dispatch({ type: 'COLLECT' })
    if (!accepted) {
      this.animation.note('collect:ignored', this.state.collected ? 'already collected' : this.state.phase)
      return
    }
    this.animation.note('collect', this.state.reward?.id ?? 'none')
    this.play('collect', { type: 'COLLECT_FINISHED' })
  }

  reset(): void {
    this.generation += 1
    this.animation.cancelAll()
    this.animation.resetLog()
    this.dispatch({ type: 'RESET' })
    this.start()
  }

  dispose(): void {
    this.generation += 1
    this.animation.cancelAll()
    this.animation.resetLog()
  }

  private play(name: Parameters<AnimationController['play']>[0], event: LooboxEvent, after?: () => void): void {
    const generation = this.generation
    this.animation.play(name, () => {
      if (generation !== this.generation) return
      this.dispatch(event)
      after?.()
    })
  }

  private dispatch(event: LooboxEvent): boolean {
    const previous = this.state
    const next = reduceLoobox(previous, event, this.config)
    if (next === previous) return false
    this.state = next
    if (next.phase !== previous.phase) {
      this.animation.note('phase', `${previous.phase} -> ${next.phase}`)
    }
    this.listeners.forEach((listener) => listener())
    return true
  }
}

export function useLooboxController(config: LooboxConfig = DEFAULT_LOOBOX_CONFIG): {
  controller: LooboxController
  state: LooboxState
  events: readonly AnimationEvent[]
} {
  const ref = useRef<LooboxController | null>(null)
  if (!ref.current) ref.current = new LooboxController(config)
  const controller = ref.current
  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
    () => controller.getState()
  )
  const events = useSyncExternalStore(
    (listener) => controller.animation.subscribe(listener),
    () => controller.animation.getEvents(),
    () => controller.animation.getEvents()
  )

  useEffect(() => {
    controller.start()
    return () => controller.dispose()
  }, [controller])

  return { controller, state, events }
}
