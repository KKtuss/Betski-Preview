export type OnrampCurrency = 'sol' | 'eth'

export const moonPayApiKey = () => (import.meta.env.VITE_MOONPAY_API_KEY as string | undefined)?.trim() ?? ''

const moonPaySignEndpoint = () =>
  (import.meta.env.VITE_MOONPAY_SIGN_URL as string | undefined)?.trim() || '/moonpay-sign'

export const moonpayBuyUrl = (
  address: string,
  currencyCode: OnrampCurrency,
  options?: { includeWallet?: boolean }
) => {
  const url = new URL('https://buy.moonpay.com')
  const apiKey = moonPayApiKey()
  if (apiKey) url.searchParams.set('apiKey', apiKey)
  url.searchParams.set('currencyCode', currencyCode)
  url.searchParams.set('baseCurrencyCode', 'usd')
  url.searchParams.set('colorCode', '#ff9966')
  url.searchParams.set('theme', 'dark')
  if (options?.includeWallet !== false) url.searchParams.set('walletAddress', address)
  return url.toString()
}

export const moonPaySigningEnabled = async () => {
  try {
    const res = await fetch(moonPaySignEndpoint(), { method: 'GET' })
    if (!res.ok) return false
    const data = (await res.json()) as { enabled?: boolean }
    return Boolean(data.enabled)
  } catch {
    return false
  }
}

export const signMoonPayWidgetUrl = async (url: string) => {
  const res = await fetch(moonPaySignEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url })
  })
  if (!res.ok) throw new Error('MoonPay URL signing failed')
  const data = (await res.json()) as { signature?: string }
  if (!data.signature) throw new Error('MoonPay URL signing failed')
  return data.signature
}

export const onramperBuyUrl = (address: string, chain: 'solana' | 'evm') => {
  const url = new URL('https://buy.onramper.com')
  if (chain === 'solana') {
    url.searchParams.set('defaultCrypto', 'sol')
    url.searchParams.set('onlyCryptos', 'sol')
    url.searchParams.set('wallets', `sol:${address}`)
  } else {
    url.searchParams.set('defaultCrypto', 'eth')
    url.searchParams.set('onlyCryptos', 'eth')
    url.searchParams.set('wallets', `eth:${address}`)
  }
  url.searchParams.set('themeName', 'dark')
  return url.toString()
}
