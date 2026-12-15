import { useMemo } from 'react'
import { FRACTURE_VIEW, buildFractureGeometry } from './FractureGeometry'
import { buildGlassShards } from './GlassShatterAnimation'
import type { LooboxConfig } from './LooboxConfig'
import type { LooboxState } from './LooboxStateMachine'
import { phoneIntroAnimation } from './PhoneRotation'
import { PrizeReveal } from './PrizeReveal'
import { screenLightForPhase } from './ScreenLightUp'
import type { Point } from './types'

type PhoneRigProps = {
  state: LooboxState
  config: LooboxConfig
  onTap: (point: Point) => void
}

export function PhoneRig({ state, config, onTap }: PhoneRigProps) {
  const light = screenLightForPhase(state.phase)
  const cracking = state.phase === 'TAP_INTERACTION'
  const shattered =
    state.phase === 'SHATTERING' ||
    state.phase === 'PRIZE_REVEAL' ||
    state.phase === 'RESULT' ||
    state.phase === 'COLLECTING'
  const canTap = state.phase === 'IDLE' || state.phase === 'SCREEN_LIGHT_UP' || cracking
  const branches = useMemo(
    () =>
      buildFractureGeometry(
        state.impacts,
        config.fractureSeed,
        config.branchesPerTap,
        config.forksPerBranch
      ),
    [config.branchesPerTap, config.forksPerBranch, config.fractureSeed, state.impacts]
  )
  const shards = useMemo(
    () => (shattered ? buildGlassShards(branches, config.fractureSeed) : []),
    [branches, config.fractureSeed, shattered]
  )
  const branchIds = branches.map((branch) => branch.id).join(' ')

  const tapAt = (clientX: number, clientY: number, rect: DOMRect) => {
    if (rect.width <= 0 || rect.height <= 0) {
      onTap({ x: FRACTURE_VIEW.width / 2, y: FRACTURE_VIEW.height / 2 })
      return
    }
    onTap({
      x: ((clientX - rect.left) / rect.width) * FRACTURE_VIEW.width,
      y: ((clientY - rect.top) / rect.height) * FRACTURE_VIEW.height
    })
  }

  return (
    <div className="loobox-stage" data-rarity={state.rarity}>
      <div
        key={state.introEpoch}
        className="loobox-yaw"
        style={{ animation: phoneIntroAnimation(config.introMs) }}
      >
        <div className="loobox-phone-body" data-rarity={state.rarity}>
          <div className="loobox-phone-back" />
          <div className="loobox-phone-front">
            <div className="loobox-notch" />
            <div className={`loobox-screen is-${light}`} data-rarity={state.rarity}>
              <PrizeReveal
                reward={state.reward}
                emerging={state.phase === 'SHATTERING'}
                active={
                  state.phase === 'PRIZE_REVEAL' ||
                  state.phase === 'RESULT' ||
                  state.phase === 'COLLECTING'
                }
              />
              <div className={`loobox-glass-pane${shattered ? ' is-gone' : ''}`} />
              {branches.length > 0 && !shattered ? (
                <svg
                  className="loobox-cracks"
                  viewBox={`0 0 ${FRACTURE_VIEW.width} ${FRACTURE_VIEW.height}`}
                  preserveAspectRatio="none"
                  data-branch-count={branches.length}
                  data-branch-ids={branchIds}
                >
                  {branches.map((branch) => (
                    <path
                      key={branch.id}
                      d={branch.d}
                      data-tap={branch.tap}
                      className={branch.tap === state.crackTaps ? 'is-new' : undefined}
                    />
                  ))}
                </svg>
              ) : null}
              <div className={`loobox-flash${state.phase === 'SHATTERING' ? ' is-on' : ''}`} />
              <button
                type="button"
                className="loobox-tap"
                aria-label="Tap the phone screen"
                aria-disabled={!canTap}
                data-can-tap={canTap ? 'yes' : 'no'}
                onPointerDown={(event) => {
                  if (event.button !== 0) return
                  event.preventDefault()
                  tapAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  tapAt(0, 0, new DOMRect(0, 0, 0, 0))
                }}
              />
            </div>
            {shards.length > 0 ? (
              <div className="loobox-glass-escape">
                <svg
                  viewBox={`0 0 ${FRACTURE_VIEW.width} ${FRACTURE_VIEW.height}`}
                  preserveAspectRatio="none"
                >
                  {shards.map((shard) => (
                    <polygon
                      key={shard.id}
                      className="loobox-shard"
                      points={shard.points}
                      style={{
                        ['--dx' as string]: `${shard.dx}px`,
                        ['--dy' as string]: `${shard.dy}px`,
                        ['--rot' as string]: `${shard.rot}deg`,
                        animationDelay: `${shard.delay}s`,
                        animationDuration: `${config.shatterMs}ms`
                      }}
                    />
                  ))}
                </svg>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
