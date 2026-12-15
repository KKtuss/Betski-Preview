import { resolveProfileAvatar } from '../utils/avatarUrl'
import { isSolanaAddress } from '../utils/solanaKeys'
import { CURRENT_USER_HANDLE } from './appStore'
import {
  FRIENDSKI_PROFILES,
  PROFILE_BY_HANDLE,
  PROFILE_SEEDS,
  isFriendskiHandle,
  type ProfileSeed
} from './profileRegistry'

const STORAGE_KEY = 'betski-handle-wallets-v1'

type Store = {
  version: 1
  wallets: Record<string, string>
}

export type HandleRecipient = {
  handle: string
  displayName: string
  avatar: string
  address: string | null
  isFriendski: boolean
}

export type SendTarget =
  | { kind: 'empty' }
  | { kind: 'address'; address: string }
  | {
      kind: 'handle'
      handle: string
      displayName: string
      avatar: string
      address: string | null
      error?: string
    }
  | { kind: 'invalid'; error: string }

const HANDLE_RE = /^[A-Za-z0-9._]{2,24}$/

export const normalizeHandle = (value: string) => value.trim().replace(/^@/, '')

const emptyStore = (): Store => ({ version: 1, wallets: {} })

const readStore = (): Store => {
  if (typeof window === 'undefined') return emptyStore()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<Store>
    if (parsed.version !== 1 || !parsed.wallets || typeof parsed.wallets !== 'object') return emptyStore()
    return { version: 1, wallets: parsed.wallets }
  } catch {
    return emptyStore()
  }
}

const writeStore = (store: Store) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    /* ignore quota / private mode */
  }
}

const profileByHandle = (handle: string): ProfileSeed | undefined => {
  const exact = PROFILE_BY_HANDLE[handle]
  if (exact) return exact
  const needle = handle.toLowerCase()
  return PROFILE_SEEDS.find((profile) => profile.handle.toLowerCase() === needle)
}

export const registerHandleWallet = (handle: string, address: string) => {
  const key = normalizeHandle(handle)
  if (!key || !isSolanaAddress(address)) return
  const store = readStore()
  if (store.wallets[key] === address) return
  store.wallets[key] = address
  writeStore(store)
}

export const lookupHandleWallet = (handle: string): string | null => {
  const key = normalizeHandle(handle)
  if (!key) return null
  const store = readStore()
  const direct = store.wallets[key]
  if (direct && isSolanaAddress(direct)) return direct
  const profile = profileByHandle(key)
  if (!profile) return null
  const aliased = store.wallets[profile.handle]
  return aliased && isSolanaAddress(aliased) ? aliased : null
}

export const listHandleRecipients = (excludeHandle?: string): HandleRecipient[] => {
  const exclude = normalizeHandle(excludeHandle ?? CURRENT_USER_HANDLE).toLowerCase()
  const seen = new Set<string>()
  const out: HandleRecipient[] = []

  const add = (profile: ProfileSeed, friendski: boolean) => {
    const key = profile.handle
    const id = key.toLowerCase()
    if (!key || id === exclude || seen.has(id)) return
    seen.add(id)
    out.push({
      handle: key,
      displayName: profile.displayName,
      avatar: resolveProfileAvatar(key, profile.avatar),
      address: lookupHandleWallet(key),
      isFriendski: friendski
    })
  }

  for (const profile of FRIENDSKI_PROFILES) add(profile, true)
  for (const profile of PROFILE_SEEDS) add(profile, isFriendskiHandle(profile.handle))
  return out
}

export const resolveSendTarget = (raw: string, selfHandle?: string, selfAddress?: string): SendTarget => {
  const trimmed = raw.trim()
  if (!trimmed) return { kind: 'empty' }

  if (isSolanaAddress(trimmed)) {
    if (selfAddress && trimmed === selfAddress) {
      return { kind: 'invalid', error: 'That’s your own wallet' }
    }
    return { kind: 'address', address: trimmed }
  }

  const handle = normalizeHandle(trimmed)
  if (!HANDLE_RE.test(handle)) {
    return { kind: 'invalid', error: 'Enter a Solana address or @handle' }
  }

  const profile = profileByHandle(handle)
  const resolvedHandle = profile?.handle ?? handle
  if (selfHandle && resolvedHandle.toLowerCase() === normalizeHandle(selfHandle).toLowerCase()) {
    return {
      kind: 'handle',
      handle: resolvedHandle,
      displayName: profile?.displayName ?? resolvedHandle,
      avatar: resolveProfileAvatar(resolvedHandle, profile?.avatar),
      address: null,
      error: 'That’s your own handle'
    }
  }

  const address = lookupHandleWallet(resolvedHandle)
  if (!profile && !address) {
    return {
      kind: 'handle',
      handle: resolvedHandle,
      displayName: resolvedHandle,
      avatar: resolveProfileAvatar(resolvedHandle),
      address: null,
      error: `No Betski user named ${resolvedHandle}`
    }
  }

  return {
    kind: 'handle',
    handle: resolvedHandle,
    displayName: profile?.displayName ?? resolvedHandle,
    avatar: resolveProfileAvatar(resolvedHandle, profile?.avatar),
    address,
    error: address ? undefined : `${resolvedHandle} has no Betski wallet yet`
  }
}
