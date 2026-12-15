import { RollingCountdown } from '../chart/ChartCountdown'
import type { ExpiryCountdown } from './useExpiryCountdown'

const DiscoveryCountdown = ({
  id,
  expiry
}: {
  id: string
  expiry: ExpiryCountdown
}) => {
  if (expiry.isEnded) return <>Ended</>
  if (!expiry.isClose) return null

  return (
    <span className="discovery-countdown" aria-label={`Resolves in ${expiry.liveLabel}`}>
      <span aria-hidden>
        <RollingCountdown
          parts={expiry.parts}
          hopKey={id}
          spinDir={1}
          ticks={expiry.ticks}
          layout="units"
          slotPrefix={`${id}-`}
        />
      </span>
    </span>
  )
}

export default DiscoveryCountdown
