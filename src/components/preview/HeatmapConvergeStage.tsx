import { useMemo, useRef } from 'react'
import type { OpenBet } from '../../types/discovery'
import { oddsToStripPercent } from '../LiquidityStrip'
import { clamp } from '../../utils/math'
import { winningOddsFromBets } from '../../utils/wagerMarketTransition'
import { EASE_HOP, gsap, useGSAP } from '../../motion/gsapRuntime'
import './HeatmapConvergeStage.css'

type HeatmapConvergeStageProps = {
  openBets: OpenBet[]
  /** false = natural strip; true = bars sliding into open */
  converging: boolean
  poolLabel: string
  poolFillPct: number
}

/** Left-panel morph: volume bars unite at the most-volume odds. */
export const HeatmapConvergeStage = ({
  openBets,
  converging,
  poolLabel,
  poolFillPct
}: HeatmapConvergeStageProps) => {
  const maxVol = useMemo(() => Math.max(1, ...openBets.map((b) => b.volume)), [openBets])
  const openOdds = useMemo(() => winningOddsFromBets(openBets), [openBets])
  const openLeftPct = oddsToStripPercent(openOdds)
  const openHeightPct = clamp((openOdds / 99) * 100, 18, 100)
  const stripRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const markerRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const strip = stripRef.current
      if (!strip) return
      const width = strip.clientWidth
      const bars = gsap.utils.toArray<HTMLElement>(':scope > .hcs-bar', strip)

      bars.forEach((el) => {
        const leftPct = Number(el.dataset.left)
        const heightPct = Number(el.dataset.height)
        const isWinner = el.dataset.winner === '1'
        const dx = ((openLeftPct - leftPct) / 100) * width
        gsap.killTweensOf(el)
        gsap.set(el, { xPercent: -50, transformOrigin: '50% 100%' })
        if (!converging) {
          gsap.set(el, { x: 0, scaleY: 1, opacity: 0.8 })
          return
        }
        gsap.to(el, {
          x: dx,
          scaleY: isWinner ? openHeightPct / Math.max(heightPct, 1) : (openHeightPct * 0.92) / Math.max(heightPct, 1),
          opacity: isWinner ? 1 : 0.15,
          duration: 0.7,
          delay: isWinner ? 0 : Math.abs(Number(el.dataset.odds) - openOdds) * 0.004,
          ease: EASE_HOP
        })
      })

      if (fillRef.current) {
        gsap.to(fillRef.current, {
          scaleX: clamp(poolFillPct, 0, 100) / 100,
          transformOrigin: '0% 50%',
          duration: 0.45,
          ease: EASE_HOP
        })
      }
      if (markerRef.current) {
        gsap.to(markerRef.current, {
          xPercent: -50,
          opacity: converging ? 1 : 0,
          duration: 0.4,
          ease: EASE_HOP
        })
      }
    },
    { dependencies: [converging, openLeftPct, openHeightPct, openOdds, poolFillPct, maxVol], revertOnUpdate: false }
  )

  return (
    <div className="panel wager-heatmap-panel hcs-panel">
      <div className="hcs-head">
        <span className="hcs-kicker">{converging ? 'Discovering open' : 'Wager pool'}</span>
        <span className="hcs-open">{openOdds}¢</span>
      </div>

      <div className="hcs-pool">
        <div className="hcs-pool-meta">
          <span>Pool</span>
          <span>{poolLabel}</span>
        </div>
        <div className="hcs-pool-track">
          <div
            ref={fillRef}
            className={`hcs-pool-fill${poolFillPct >= 80 ? ' is-hot' : ''}`}
          />
        </div>
      </div>

      <div className="hcs-strip" aria-hidden ref={stripRef}>
        <div className="hcs-strip-bg" />
        {openBets.map((bet) => {
          const isWinner = bet.yesOdds === openOdds
          const volHeight = clamp((bet.volume / maxVol) * 100, 12, 100)
          return (
            <div
              key={bet.yesOdds}
              className={`hcs-bar${isWinner ? ' is-winner' : ''}`}
              data-odds={bet.yesOdds}
              data-left={oddsToStripPercent(bet.yesOdds)}
              data-height={volHeight}
              data-winner={isWinner ? '1' : '0'}
              style={{
                left: `${oddsToStripPercent(bet.yesOdds)}%`,
                height: `${volHeight}%`
              }}
            />
          )
        })}
        <div
          ref={markerRef}
          className="hcs-marker"
          style={{ left: `${openLeftPct}%`, height: `${openHeightPct}%` }}
        />
      </div>

      <div className="hcs-axis">
        <span>1¢</span>
        <span>50¢</span>
        <span>99¢</span>
      </div>
    </div>
  )
}

export default HeatmapConvergeStage
