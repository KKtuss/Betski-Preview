import { CURRENT_USER_HANDLE, getUserProfile } from './appStore'
import { mockUser, shortAddress } from './authApi'
import { registerHandleWallet } from './handleWallets'
import {
  createEmbeddedWallet,
  loadEmbeddedWallet,
  saveEmbeddedWallet,
  type EmbeddedWalletRecord
} from './embeddedWallet'
import { getTotpEnrollment, isTotpEnrolled } from './authenticatorStore'
import { requestWalletAddress } from './walletConnect'
import { verifyTotpCode } from '../utils/totp'
import type { AuthIntent, SessionState, SessionUser, WalletProviderId } from '../types/session'

const STORAGE_KEY = 'betski-session-v1'

const GUEST: SessionState = {
  status: 'guest',
  sheetOpen: false,
  connecting: false,
  error: null,
  user: null,
  intent: null
}

let state: SessionState = loadPersisted()
const listeners = new Set<() => void>()

const persist = (next: SessionState) => {
  if (typeof window === 'undefined') return
  try {
    if (next.status === 'authenticated' && next.user) {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ status: next.status, user: next.user })
      )
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    /* ignore quota / private mode */
  }
}

function loadPersisted(): SessionState {
  if (typeof window === 'undefined') return GUEST
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return GUEST
    const parsed = JSON.parse(raw) as Partial<SessionState>
    if (parsed.status === 'authenticated' && parsed.user?.address && parsed.user.handle) {
      return { ...GUEST, status: 'authenticated', user: parsed.user }
    }
  } catch {
    /* ignore */
  }
  return GUEST
}

const emit = (next: SessionState) => {
  state = next
  persist(next)
  listeners.forEach((fn) => fn())
}

export const loadSession = (): SessionState => state

export const subscribeSession = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const isAuthenticated = () => state.status === 'authenticated' && Boolean(state.user)

export const getSessionUser = () => state.user

export const requestConnect = (intent: AuthIntent = { kind: 'connect' }) => {
  emit({
    ...state,
    sheetOpen: true,
    connecting: false,
    error: null,
    intent
  })
}

export const closeConnectSheet = () => {
  emit({
    ...state,
    sheetOpen: false,
    connecting: false,
    error: null,
    intent: null
  })
}

let resumeHandler: ((intent: AuthIntent | null) => void) | null = null

export const setAuthResumeHandler = (handler: ((intent: AuthIntent | null) => void) | null) => {
  resumeHandler = handler
}

export const disconnectSession = () => {
  emit({ ...GUEST })
}

const chainForProvider = (provider: WalletProviderId): SessionUser['chain'] =>
  provider === 'metamask' ? 'evm' : 'solana'

const sessionUserFromWallet = (provider: WalletProviderId, address: string): SessionUser => {
  const existing = getUserProfile(CURRENT_USER_HANDLE)
  return {
    address,
    chain: chainForProvider(provider),
    provider,
    handle: CURRENT_USER_HANDLE,
    displayName: existing?.displayName ?? CURRENT_USER_HANDLE,
    avatar: existing?.avatar
  }
}

export const updateSessionProfile = (patch: { displayName?: string; avatar?: string }) => {
  if (state.status !== 'authenticated' || !state.user) return
  const displayName = patch.displayName?.trim() || state.user.displayName
  const avatar = patch.avatar !== undefined ? patch.avatar : state.user.avatar
  emit({
    ...state,
    user: { ...state.user, displayName, avatar }
  })
}

const completeConnect = (user: SessionUser) => {
  const intent = state.intent
  if (user.chain === 'solana') registerHandleWallet(user.handle, user.address)
  emit({
    status: 'authenticated',
    sheetOpen: false,
    connecting: false,
    error: null,
    user,
    intent: null
  })
  resumeHandler?.(intent)
}

export const connectWithProvider = async (provider: WalletProviderId) => {
  if (provider === 'betski') {
    throw new Error('Sign in with Google Authenticator')
  }
  if (state.connecting) return
  emit({ ...state, connecting: true, error: null, sheetOpen: true })
  try {
    const address = await requestWalletAddress(provider)
    const created = loadEmbeddedWallet()
    if (provider === 'phantom' && created && created.address !== address) {
      throw new Error(
        `Connect the Betski wallet you created (${shortAddress(created.address)}). Import that private key in Phantom first.`
      )
    }
    completeConnect(sessionUserFromWallet(provider, address))
  } catch (err) {
    emit({
      ...state,
      connecting: false,
      error: err instanceof Error ? err.message : 'Could not connect wallet'
    })
  }
}

export const draftBetskiWallet = (): EmbeddedWalletRecord => createEmbeddedWallet()

export const confirmBetskiWallet = (draft: EmbeddedWalletRecord) => {
  saveEmbeddedWallet(draft)
}

const embeddedSessionUser = (address: string): SessionUser =>
  sessionUserFromWallet('betski', address)

/** Complete login after Authenticator setup on this device. */
export const signInEmbeddedWallet = () => {
  const wallet = loadEmbeddedWallet()
  if (!wallet) throw new Error('No Betski wallet on this device')
  if (!isTotpEnrolled(wallet.address)) {
    throw new Error('Set up Google Authenticator first')
  }
  completeConnect(embeddedSessionUser(wallet.address))
}

/** Returning login: 6-digit Google Authenticator code, no email or password. */
export const signInWithAuthenticator = async (code: string) => {
  const wallet = loadEmbeddedWallet()
  if (!wallet) throw new Error('No Betski wallet on this device')
  const enrollment = getTotpEnrollment(wallet.address)
  if (!enrollment) throw new Error('Set up Google Authenticator first')
  if (state.connecting) return
  emit({ ...state, connecting: true, error: null, sheetOpen: true })
  try {
    const ok = await verifyTotpCode(enrollment.secretBase32, code)
    if (!ok) throw new Error('Invalid authenticator code')
    completeConnect(embeddedSessionUser(wallet.address))
  } catch (err) {
    emit({
      ...state,
      connecting: false,
      error: err instanceof Error ? err.message : 'Could not sign in'
    })
  }
}

/** Sign in as the prototype user without Phantom / MetaMask — for phone and local testing. */
export const connectDevBypass = () => {
  if (state.connecting) return
  completeConnect(mockUser('phantom'))
}
