import { crackProgress } from './CrackProgression'
import { buildFractureGeometry } from './FractureGeometry'
import { useLooboxController } from './LooboxController'
import { PhoneRig } from './PhoneRig'
import './LooboxPrototype.css'

type LooboxPrototypeProps = {
  onBack: () => void
}

export default function LooboxPrototype({ onBack }: LooboxPrototypeProps) {
  const { controller, state, events } = useLooboxController()
  const config = controller.getConfig()
  const progress = crackProgress(state.crackTaps, config)
  const branchCount = buildFractureGeometry(
    state.impacts,
    config.fractureSeed,
    config.branchesPerTap,
    config.forksPerBranch
  ).length
  const startedAt = events[0]?.at ?? 0

  return (
    <div
      className="loobox-lab"
      data-phase={state.phase}
      data-rarity={state.rarity}
      data-crack-taps={state.crackTaps}
      data-valid-taps={state.validTaps}
      data-upgraded={state.lastTapUpgraded ? 'yes' : 'no'}
      data-reward-id={state.reward?.id ?? ''}
      data-reward-locked={state.rewardLocked ? 'yes' : 'no'}
      data-collected={state.collected ? 'yes' : 'no'}
      data-branch-count={branchCount}
    >
      <div className="loobox-main">
        <header className="loobox-top">
          <div>
            <p className="loobox-kicker">Loobox</p>
            <h1>Tap the screen until it shatters</h1>
          </div>
          <button type="button" className="loobox-text-btn" onClick={onBack}>
            Back
          </button>
        </header>
        <PhoneRig state={state} config={config} onTap={(point) => controller.tap(point)} />
        {state.phase === 'RESULT' || state.phase === 'COLLECTING' ? (
          <div className="loobox-collect">
            <p>
              {state.reward?.metadata.title} · {state.reward?.rarity}
            </p>
            <button
              type="button"
              className="loobox-collect-btn"
              onClick={() => controller.collect()}
              disabled={state.phase !== 'RESULT' || state.collected}
            >
              {state.collected ? 'Collected' : 'Collect'}
            </button>
          </div>
        ) : (
          <p className="loobox-hint">
            {state.phase === 'INTRO'
              ? 'The phone is turning toward you.'
              : state.phase === 'IDLE'
                ? 'Tap the dark screen to wake it.'
                : state.phase === 'SCREEN_LIGHT_UP'
                  ? 'Screen lighting.'
                  : state.phase === 'TAP_INTERACTION'
                    ? 'Keep tapping. Cracks stay, and rarity can rise.'
                    : 'Screen shattering.'}
          </p>
        )}
      </div>
      <aside className="loobox-dev">
        <h2>Development</h2>
        <dl>
          <div>
            <dt>Lifecycle</dt>
            <dd>{state.phase}</dd>
          </div>
          <div>
            <dt>Crack progression</dt>
            <dd>
              {state.crackTaps}/{config.crackTapsToShatter} ({Math.round(progress * 100)}%) · {branchCount}{' '}
              branches
            </dd>
          </div>
          <div>
            <dt>Valid taps</dt>
            <dd>{state.validTaps}</dd>
          </div>
          <div>
            <dt>Rarity</dt>
            <dd data-dev-rarity={state.rarity}>{state.rarity}</dd>
          </div>
          <div>
            <dt>Latest tap upgraded</dt>
            <dd>{state.lastTapUpgraded ? 'Yes' : 'No'}</dd>
          </div>
          <div>
            <dt>Reward</dt>
            <dd>
              {state.reward
                ? `${state.reward.metadata.title} (${state.reward.rarity})${state.rewardLocked ? ' locked' : ''}`
                : 'Not selected'}
            </dd>
          </div>
        </dl>
        <p className="loobox-config">
          Shatter at {config.crackTapsToShatter} crack taps. Rarity upgrades on crack taps{' '}
          {config.rarityUpgradeOnCrackTaps.join(', ')}. Fracture seed {config.fractureSeed},{' '}
          {config.branchesPerTap} branches, {config.forksPerBranch} fork each.
        </p>
        <button type="button" className="loobox-reset" onClick={() => controller.reset()}>
          Reset
        </button>
        <h3>Animation log</h3>
        <ol className="loobox-log">
          {events.map((event) => (
            <li key={event.id}>
              <span>{startedAt ? `+${((event.at - startedAt) / 1000).toFixed(1)}s` : '0.0s'}</span>
              <strong>{event.name}</strong>
              {event.detail}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  )
}
