import { isSolanaAddress } from '../utils/solanaKeys'
import { normalizeHandle } from './handleWallets'

const STORAGE_KEY = 'betski-send-recents-v1'
const MAX_RECENTS = 8

export type RecentSend = {
  address: string
  handle?: string
  at: number
}

type Store = {
  version: 1
  items: RecentSend[]
}

const emptyStore = (): Store => ({ version: 1, items: [] })

const readStore = (): Store => {
  if (typeof window === 'undefined') return emptyStore()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<Store>
    if (parsed.version !== 1 || !Array.isArray(parsed.items)) return emptyStore()
    return {
      version: 1,
      items: parsed.items.filter((item) => item && isSolanaAddress(item.address))
    }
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

export const listRecentSends = (): RecentSend[] => readStore().items

export const recordRecentSend = (entry: { address: string; handle?: string }) => {
  if (!isSolanaAddress(entry.address)) return
  const handle = entry.handle ? normalizeHandle(entry.handle) : undefined
  const next: RecentSend[] = [
    { address: entry.address, handle: handle || undefined, at: Date.now() },
    ...readStore().items.filter((item) => item.address !== entry.address)
  ].slice(0, MAX_RECENTS)
  writeStore({ version: 1, items: next })
}
