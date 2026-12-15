import type { Reward, RewardType } from './types'

type PrizeRevealProps = {
  reward: Reward | null
  emerging: boolean
  active: boolean
}

const PARTICLES = [
  { x: -42, y: -56 },
  { x: 48, y: -40 },
  { x: -58, y: 8 },
  { x: 62, y: 18 },
  { x: -18, y: -72 },
  { x: 16, y: 64 },
  { x: -70, y: -24 },
  { x: 36, y: -68 },
  { x: 70, y: -8 },
  { x: -28, y: 58 }
]

function PrizeGlyph({ type }: { type: RewardType }) {
  if (type === 'credits') {
    return (
      <svg viewBox="0 0 80 80" className="loobox-prize-svg" aria-hidden="true">
        <ellipse cx="40" cy="40" rx="26" ry="26" />
        <ellipse cx="40" cy="40" rx="16" ry="16" />
      </svg>
    )
  }
  if (type === 'badge') {
    return (
      <svg viewBox="0 0 80 80" className="loobox-prize-svg" aria-hidden="true">
        <polygon points="40,8 49,30 72,32 54,47 60,70 40,58 20,70 26,47 8,32 31,30" />
      </svg>
    )
  }
  if (type === 'relic') {
    return (
      <svg viewBox="0 0 80 80" className="loobox-prize-svg" aria-hidden="true">
        <polygon points="40,6 68,28 56,70 24,70 12,28" />
        <polygon points="40,20 54,32 46,58 34,58 26,32" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 80 80" className="loobox-prize-svg" aria-hidden="true">
      <polygon points="12,32 24,32 28,16 40,32 52,14 56,32 68,32 58,46 62,66 40,56 18,66 22,46" />
    </svg>
  )
}

export function PrizeReveal({ reward, emerging, active }: PrizeRevealProps) {
  if (!reward) return null
  const visible = emerging || active
  return (
    <div
      className={`loobox-prize${visible ? ' is-visible' : ''}${active ? ' is-active' : ''}`}
      data-reward-id={reward.id}
      data-reward-rarity={reward.rarity}
    >
      <div className="loobox-prize-glow" />
      <PrizeGlyph type={reward.type} />
      <p className="loobox-prize-title">{reward.metadata.title}</p>
      <p className="loobox-prize-detail">{reward.metadata.detail}</p>
      {active ? (
        <div className="loobox-particles" aria-hidden="true">
          {PARTICLES.map((particle, index) => (
            <span
              key={particle.x}
              className="loobox-particle"
              style={{
                ['--px' as string]: `${particle.x}px`,
                ['--py' as string]: `${particle.y}px`,
                animationDelay: `${index * 30}ms`
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
