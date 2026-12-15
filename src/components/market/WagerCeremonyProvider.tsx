import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { subscribeWagerPromotions } from '../../data/wagerPromotionEngine'
import { playSfx } from '../../audio/sfx'
import {
  CEREMONY_COMMIT_PHASE,
  CEREMONY_PHASES,
  CEREMONY_PHASE_SFX,
  ceremonyAtOrPast,
  ceremonyPhaseDurations,
  isFullCeremonyForced,
  type CeremonyPhase,
  type CeremonyState
} from '../../motion/wagerCeremony'
import type { PromotionBand } from '../../utils/wagerPromotion'
import type { Wager } from '../../types/discovery'

type CeremonySubject = {
  wagerId: string
  wagerName: string
  /** Frozen book for the strip to keep animating after the catalog swap. */
  wager: Wager
  band: PromotionBand
  bandLabel: string
  openOdds: number
  userBandStake: number
}

type CeremonyValue = {
  phase: CeremonyState
  subject: CeremonySubject | null
  /** True from the first beat until the market has settled. */
  isRunning: boolean
  /** Fills and navigation are refused while the book is being sealed. */
  isLocked: boolean
  reducedMotion: boolean
  /** True once the catalog swap has landed and the chart owns the slot. */
  hasCommitted: boolean
  /** Heatmap stays mounted until ignite. */
  holdHeatmap: boolean
  /** Wager fill / rules stay until payoff, then market chrome fades in. */
  holdWagerSides: boolean
  atOrPast: (phase: CeremonyPhase) => boolean
}

const IDLE: CeremonyValue = {
  phase: 'idle',
  subject: null,
  isRunning: false,
  isLocked: false,
  reducedMotion: false,
  hasCommitted: false,
  holdHeatmap: false,
  holdWagerSides: false,
  atOrPast: () => false
}

const CeremonyContext = createContext<CeremonyValue>(IDLE)

export const useWagerCeremony = (): CeremonyValue => useContext(CeremonyContext)

const prefersReducedMotion = (): boolean => {
  if (isFullCeremonyForced()) return false
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

type ProviderProps = {
  /** The market on screen. Only its own promotion is worth a ceremony. */
  activeMarketId: string
  /** The ceremony is a market-shell event; elsewhere the swap just lands. */
  isMarketTabActive: boolean
  children: ReactNode
}

/**
 * Claims the promotion of the wager the user is watching and holds the catalog
 * swap until the heatmap has collapsed onto the winning tick.
 */
export const WagerCeremonyProvider = ({
  activeMarketId,
  isMarketTabActive,
  children
}: ProviderProps) => {
  const [phase, setPhase] = useState<CeremonyState>('idle')
  const [subject, setSubject] = useState<CeremonySubject | null>(null)
  const [hasCommitted, setHasCommitted] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)

  const commitRef = useRef<(() => void) | null>(null)
  const timersRef = useRef<number[]>([])

  const activeMarketIdRef = useRef(activeMarketId)
  activeMarketIdRef.current = activeMarketId
  const isMarketTabActiveRef = useRef(isMarketTabActive)
  isMarketTabActiveRef.current = isMarketTabActive

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id)
    timersRef.current = []
  }, [])

  const settle = useCallback(() => {
    clearTimers()
    commitRef.current?.()
    commitRef.current = null
    setPhase('idle')
    setSubject(null)
    setHasCommitted(false)
  }, [clearTimers])

  useEffect(() => {
    return subscribeWagerPromotions((announcement) => {
      if (announcement.wagerId !== activeMarketIdRef.current) return
      if (!isMarketTabActiveRef.current) return
      if (commitRef.current) return

      const reduced = prefersReducedMotion()
      const commit = announcement.claim()
      commitRef.current = commit

      setReducedMotion(reduced)
      setHasCommitted(false)
      setSubject({
        wagerId: announcement.wagerId,
        wagerName: announcement.wagerName,
        wager: announcement.wager,
        band: announcement.band,
        bandLabel: announcement.bandLabel,
        openOdds: announcement.openOdds,
        userBandStake: announcement.userBandStake
      })
      // Start the first beat immediately so the strip doesn't wait a frame on idle.
      const durations = ceremonyPhaseDurations(reduced)
      const phases = CEREMONY_PHASES.filter(
        (entry) => durations[entry] > 0 || entry === CEREMONY_COMMIT_PHASE
      )
      if (phases[0]) {
        setPhase(phases[0])
        const firstSfx = CEREMONY_PHASE_SFX[phases[0]]
        if (firstSfx && !reduced) playSfx(firstSfx)
        if (phases[0] === CEREMONY_COMMIT_PHASE) {
          commit()
          commitRef.current = null
          setHasCommitted(true)
        }
      }

      let elapsed = durations[phases[0]] ?? 0

      for (const next of phases.slice(1)) {
        const at = elapsed
        timersRef.current.push(
          window.setTimeout(() => {
            setPhase(next)
            const sfx = CEREMONY_PHASE_SFX[next]
            if (sfx && !reduced) playSfx(sfx)
            if (next === CEREMONY_COMMIT_PHASE) {
              commitRef.current?.()
              commitRef.current = null
              setHasCommitted(true)
            }
          }, at)
        )
        elapsed += durations[next]
      }

      timersRef.current.push(
        window.setTimeout(() => {
          clearTimers()
          setPhase('idle')
          setSubject(null)
          setHasCommitted(false)
        }, elapsed)
      )
    })
  }, [clearTimers])

  useEffect(() => {
    if (phase === 'idle') return
    if (subject && activeMarketId === subject.wagerId && isMarketTabActive) return
    settle()
  }, [activeMarketId, isMarketTabActive, phase, subject, settle])

  useEffect(() => clearTimers, [clearTimers])

  const value = useMemo<CeremonyValue>(() => {
    const running = phase !== 'idle'
    return {
      phase,
      subject,
      isRunning: running,
      isLocked: running && !ceremonyAtOrPast(phase, 'payoff'),
      reducedMotion,
      hasCommitted,
      holdHeatmap: running && Boolean(subject) && !ceremonyAtOrPast(phase, 'payoff'),
      holdWagerSides: running && Boolean(subject) && !ceremonyAtOrPast(phase, 'payoff'),
      atOrPast: (target: CeremonyPhase) => ceremonyAtOrPast(phase, target)
    }
  }, [phase, subject, reducedMotion, hasCommitted])

  return <CeremonyContext.Provider value={value}>{children}</CeremonyContext.Provider>
}
