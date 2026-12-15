import { useEffect, useState } from 'react'
import { MoonPayBuyWidget, MoonPayProvider } from '@moonpay/moonpay-react'
import {
  moonPayApiKey,
  moonPaySigningEnabled,
  signMoonPayWidgetUrl,
  type OnrampCurrency
} from '../../data/onramp'

type MoonPayTopupProps = {
  address: string
  currency: OnrampCurrency
}

const MoonPayTopup = ({ address, currency }: MoonPayTopupProps) => {
  const apiKey = moonPayApiKey()
  const [ready, setReady] = useState(false)
  const [lockWallet, setLockWallet] = useState(false)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (!cancelled) setReady(true)
    }, 1600)

    void moonPaySigningEnabled()
      .then((enabled) => {
        if (cancelled) return
        setLockWallet(enabled)
        setReady(true)
      })
      .catch(() => {
        if (!cancelled) setReady(true)
      })

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  if (!apiKey) return null

  if (!ready) {
    return <div className="profile-wallet-moonpay profile-wallet-moonpay-loading">Loading MoonPay…</div>
  }

  return (
    <MoonPayProvider apiKey={apiKey}>
      <div className="profile-wallet-moonpay">
        <MoonPayBuyWidget
          key={lockWallet ? 'locked' : 'open'}
          variant="embedded"
          visible
          theme="dark"
          colorCode="#ff9966"
          baseCurrencyCode="usd"
          defaultCurrencyCode={currency}
          currencyCode={currency}
          className="profile-wallet-moonpay-widget"
          style={{ width: '100%', height: '100%', minHeight: 280 }}
          {...(lockWallet
            ? { walletAddress: address, onUrlSignatureRequested: signMoonPayWidgetUrl }
            : {})}
        />
      </div>
    </MoonPayProvider>
  )
}

export default MoonPayTopup
