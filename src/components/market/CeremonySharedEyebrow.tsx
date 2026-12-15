type CeremonySharedEyebrowProps = {
  /** clear→ignite: WM. payoff: animate to MO. Reduced / settled: MO. */
  mode: 'wm' | 'reel' | 'mo'
}

/**
 * Title above both dual-mount layers. Crossfade — never an overflow reel.
 * `background-clip: text` + overflow/transform was cutting MARKET OVERVIEW in
 * half until the ceremony ended and the plain panel label remounted.
 */
export const CeremonySharedEyebrow = ({ mode }: CeremonySharedEyebrowProps) => {
  const showMo = mode === 'reel' || mode === 'mo'
  const animate = mode === 'reel'

  return (
    <div
      className={[
        'ceremony-shared-eyebrow',
        showMo ? 'is-mo' : 'is-wm',
        animate ? 'is-animating' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      aria-live="polite"
    >
      <span className="ceremony-shared-eyebrow-label ceremony-shared-eyebrow-wm" aria-hidden={showMo}>
        WAGER MATCHING
      </span>
      <span className="ceremony-shared-eyebrow-label ceremony-shared-eyebrow-mo">
        MARKET OVERVIEW
      </span>
    </div>
  )
}

export default CeremonySharedEyebrow
