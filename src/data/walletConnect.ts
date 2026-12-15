import type { WalletProviderId } from '../types/session'

type Eip1193Provider = {
  isMetaMask?: boolean
  providers?: Eip1193Provider[]
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>
}

type PhantomProvider = {
  isPhantom?: boolean
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString: () => string } }>
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider
    solana?: PhantomProvider
    phantom?: { solana?: PhantomProvider }
  }
}

const asError = (err: unknown, fallback: string) => {
  if (typeof err === 'object' && err && 'code' in err && (err as { code: number }).code === 4001) {
    return new Error('Connection cancelled')
  }
  if (err instanceof Error && err.message) return err
  return new Error(fallback)
}

const getPhantom = () => window.phantom?.solana ?? (window.solana?.isPhantom ? window.solana : undefined)

const getMetaMask = () => {
  const ethereum = window.ethereum
  if (!ethereum) return undefined
  if (Array.isArray(ethereum.providers) && ethereum.providers.length > 0) {
    return ethereum.providers.find((provider) => provider.isMetaMask) ?? ethereum.providers[0]
  }
  return ethereum
}

export const requestWalletAddress = async (provider: WalletProviderId): Promise<string> => {
  try {
    if (provider === 'betski') {
      throw new Error('Sign in with Google Authenticator')
    }
    if (provider === 'phantom') {
      const phantom = getPhantom()
      if (!phantom) throw new Error('Phantom is not installed')
      const response = await phantom.connect()
      const address = response?.publicKey?.toString()
      if (!address) throw new Error('Phantom did not return an address')
      return address
    }

    const metamask = getMetaMask()
    if (!metamask) throw new Error('MetaMask is not installed')
    const accounts = await metamask.request({ method: 'eth_requestAccounts' })
    if (!Array.isArray(accounts) || typeof accounts[0] !== 'string' || !accounts[0]) {
      throw new Error('MetaMask did not return an address')
    }
    return accounts[0]
  } catch (err) {
    throw asError(err, `Could not connect ${provider}`)
  }
}
