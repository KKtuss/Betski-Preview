import { CURRENT_USER_HANDLE, getUserProfile, getWalletBalance } from './appStore'
import type { SessionUser, WalletProviderId } from '../types/session'

const AUTH_API_BASE = (import.meta.env.VITE_AUTH_API_BASE as string | undefined)?.replace(/\/$/, '') ?? ''

type NonceResponse = { nonce: string }
type VerifyResponse = { token: string; user: SessionUser }
type MeResponse = { user: SessionUser; balanceUsd: number }

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

const mockAddress = (provider: WalletProviderId) => {
  if (provider === 'metamask') return '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
  return '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
}

export const mockUser = (provider: WalletProviderId): SessionUser => {
  const existing = getUserProfile(CURRENT_USER_HANDLE)
  return {
    address: mockAddress(provider),
    chain: provider === 'metamask' ? 'evm' : 'solana',
    provider,
    handle: CURRENT_USER_HANDLE,
    displayName: existing?.displayName ?? CURRENT_USER_HANDLE,
    avatar: existing?.avatar
  }
}

const postJson = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(`${AUTH_API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw new Error(`Auth ${path} failed (${res.status})`)
  return (await res.json()) as T
}

const getJson = async <T>(path: string, token?: string): Promise<T> => {
  const res = await fetch(`${AUTH_API_BASE}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined
  })
  if (!res.ok) throw new Error(`Auth ${path} failed (${res.status})`)
  return (await res.json()) as T
}

export const fetchAuthNonce = async (address: string): Promise<NonceResponse> => {
  if (!AUTH_API_BASE) {
    await delay(180)
    return { nonce: `betski-${address.slice(0, 8)}-${Date.now()}` }
  }
  return postJson<NonceResponse>('/auth/nonce', { address })
}

export const verifyWalletSignature = async (params: {
  provider: WalletProviderId
  address: string
  nonce: string
  signature: string
}): Promise<VerifyResponse> => {
  if (!AUTH_API_BASE) {
    await delay(280)
    return { token: `mock.${params.address}.${params.nonce}`, user: mockUser(params.provider) }
  }
  return postJson<VerifyResponse>('/auth/verify', params)
}

export const fetchSessionMe = async (token: string, provider: WalletProviderId): Promise<MeResponse> => {
  if (!AUTH_API_BASE) {
    await delay(120)
    return { user: mockUser(provider), balanceUsd: getWalletBalance() }
  }
  return getJson<MeResponse>('/me', token)
}

/** Prototype stand-in until a real wallet adapter signs the nonce. */
export const mockSignNonce = async (nonce: string, provider: WalletProviderId): Promise<string> => {
  await delay(160)
  return `sig.${provider}.${nonce}`
}

export const shortAddress = (address: string) => {
  if (address.length <= 10) return address
  return `${address.slice(0, 4)}…${address.slice(-4)}`
}
