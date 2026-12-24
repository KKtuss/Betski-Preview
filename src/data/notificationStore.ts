import {
  BUILTIN_NOTIFICATION_PROFILES,
  DEFAULT_ACTIVE_PROFILE_ID,
  getBuiltinProfile,
  getQuickPresetById,
  type NotificationQuickPresetId
} from './notificationProfiles'
import { buildMarketCatalog } from './marketCatalog'
import { remapRetiredHandle } from './retiredHandles'
import type {
  AppNotification,
  CategoryPreferences,
  NotificationCategory,
  NotificationProfile,
  NotificationTarget
} from '../types/notifications'
import { resolveShareMarketId } from '../utils/resolveMarketShareData'

const STORAGE_KEY = 'betski-notifications-v1'
const MAX_NOTIFICATIONS = 200

export type NotificationState = {
  version: 1
  activeProfileId: string
  customProfiles: NotificationProfile[]
  notifications: AppNotification[]
  pushPermissionRequested: boolean
  resolvedMarketIds: string[]
  demoAlertsEnabled: boolean
  /** Only watcher events after this ms are eligible to notify. 0 = not initialized. */
  watcherCaughtUpAt: number
  /** Last watchlist batch-id signature we already alerted for. */
  lastWatchlistKey: string
}

type Listener = () => void
const listeners = new Set<Listener>()
const notify = () => listeners.forEach((fn) => fn())

let cachedState: NotificationState | null = null

const seedNotifications = (): AppNotification[] => {
  const now = Date.now()
  const hour = 60 * 60 * 1000
  return [
    {
      id: 'seed-watchlist-1',
      category: 'watchlist',
      title: 'Watchlist alert',
      body: '2 markets near resolution — French protests batch closes in 4h.',
      target: { kind: 'socials', chatId: 'sys-2' },
      createdAt: now - 2 * hour,
      read: false
    },
    {
      id: 'seed-watchlist-2',
      category: 'watchlist',
      title: 'Resolution window',
      body: 'Triple T going 10x is 14d from expiry — still 6.9x / 10x on views.',
      target: { kind: 'market', marketId: 'batch-1' },
      createdAt: now - 4 * hour,
      read: true
    },
    {
      id: 'seed-watchlist-3',
      category: 'watchlist',
      title: 'Price alert',
      body: 'French protests dipped to 26¢ YES — you marked this for the close.',
      target: { kind: 'market', marketId: 'batch-3' },
      createdAt: now - 70 * 60 * 1000,
      read: false
    },
    {
      id: 'seed-trade-lootlord-1',
      category: 'tracked_trades',
      title: '2Jolly bought YES',
      body: 'Fiona the hippo going 5x more viral — $1.8K @ 54¢',
      target: { kind: 'market', marketId: 'batch-4' },
      createdAt: now - 35 * 60 * 1000,
      read: false,
      actorHandle: '2Jolly',
      imageUrl: '/Stems/Anonski transparent.png'
    },
    {
      id: 'seed-trade-1',
      category: 'tracked_trades',
      title: 'MarkDiTob bought YES',
      body: 'Triple T going 10x more viral — $2.4K @ 62¢',
      target: { kind: 'market', marketId: 'batch-1' },
      createdAt: now - 5 * hour,
      read: false,
      actorHandle: 'MarkDiTob',
      imageUrl: '/Stems/moggorrr transparent.png'
    },
    {
      id: 'seed-trade-moggorrr-1',
      category: 'tracked_trades',
      title: 'moggorrr bought NO',
      body: 'Huang EDITS going 2x more viral — $960 @ 41¢',
      target: { kind: 'market', marketId: 'batch-5' },
      createdAt: now - 6 * hour,
      read: false,
      actorHandle: 'moggorrr',
      imageUrl: '/Stems/moggorrr transparent.png'
    },
    {
      id: 'seed-trade-desk-1',
      category: 'tracked_trades',
      title: 'DeskWhale sold YES',
      body: 'French protests going 3x more viral — +$3.1K',
      target: { kind: 'market', marketId: 'batch-3' },
      createdAt: now - 9 * hour,
      read: true,
      actorHandle: 'DeskWhale',
      imageUrl: '/Stems/BetskiPEFFPEE.png'
    },
    {
      id: 'seed-trade-clip-1',
      category: 'tracked_trades',
      title: 'ClipQueen bought YES',
      body: 'Drooling cat going 10x more viral — $640 @ 58¢',
      target: { kind: 'market', marketId: 'batch-6' },
      createdAt: now - 11 * hour,
      read: true,
      actorHandle: 'ClipQueen',
      imageUrl: '/Stems/benbetski transparent.png'
    },
    {
      id: 'seed-trade-nova-1',
      category: 'tracked_trades',
      title: 'NovaTape bought NO',
      body: 'Dah Bih Gahh going 2x in virality — $1.1K @ 37¢',
      target: { kind: 'market', marketId: 'batch-2' },
      createdAt: now - 14 * hour,
      read: true,
      actorHandle: 'NovaTape',
      imageUrl: '/Stems/BetskiPEFFPEE.png'
    },
    {
      id: 'seed-news-1',
      category: 'news',
      title: 'News flow',
      body: 'French protests batch trending +18% in the last hour.',
      target: { kind: 'socials', chatId: 'sys-1' },
      createdAt: now - 8 * hour,
      read: true
    },
    {
      id: 'seed-news-2',
      category: 'news',
      title: 'Format spreading',
      body: 'Triple T stitches are leaking into sports and finance meme pages.',
      target: { kind: 'market', marketId: 'batch-1' },
      createdAt: now - 3 * hour,
      read: true
    },
    {
      id: 'seed-news-3',
      category: 'news',
      title: 'Volume spike',
      body: 'Huang EDITS printed 2.1x yesterday’s volume in 40 minutes.',
      target: { kind: 'discovery' },
      createdAt: now - 50 * 60 * 1000,
      read: false
    }
  ]
}

export const seedNotificationState = (): NotificationState => ({
  version: 1,
  activeProfileId: DEFAULT_ACTIVE_PROFILE_ID,
  customProfiles: [],
  notifications: seedNotifications(),
  pushPermissionRequested: false,
  resolvedMarketIds: [],
  demoAlertsEnabled: true,
  watcherCaughtUpAt: 0,
  lastWatchlistKey: ''
})

const mergeMissingSeedNotifications = (existing: AppNotification[]): AppNotification[] => {
  const have = new Set(existing.map((n) => n.id))
  const missing = seedNotifications().filter((n) => !have.has(n.id))
  if (missing.length === 0) return existing
  return [...missing, ...existing]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_NOTIFICATIONS)
}

const hydrateFromStorage = (): NotificationState => {
  if (typeof window === 'undefined') return seedNotificationState()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const state = seedNotificationState()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      return state
    }
    const parsed = JSON.parse(raw) as Partial<NotificationState>
    if (parsed?.version !== 1) return seedNotificationState()
    const notifications = mergeMissingSeedNotifications(parsed.notifications ?? seedNotifications())
      .filter((item) => !`${item.title} ${item.body}`.includes('Blue Bands / Larp'))
      .map((item) => ({
        ...item,
        actorHandle: item.actorHandle ? remapRetiredHandle(item.actorHandle) : item.actorHandle
      }))
    const state: NotificationState = {
      ...seedNotificationState(),
      ...parsed,
      notifications,
      customProfiles: parsed.customProfiles ?? [],
      resolvedMarketIds: parsed.resolvedMarketIds ?? [],
      demoAlertsEnabled: parsed.demoAlertsEnabled ?? true,
      watcherCaughtUpAt: parsed.watcherCaughtUpAt ?? 0,
      lastWatchlistKey: parsed.lastWatchlistKey ?? ''
    }
    if (notifications !== parsed.notifications) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    }
    return state
  } catch {
    return seedNotificationState()
  }
}

export const subscribeNotifications = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const loadNotificationState = (): NotificationState => {
  if (!cachedState) cachedState = hydrateFromStorage()
  return cachedState
}

export const saveNotificationState = (state: NotificationState): void => {
  if (typeof window === 'undefined') return
  cachedState = state
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  notify()
}

export const updateNotificationState = (
  updater: (prev: NotificationState) => NotificationState
): NotificationState => {
  const next = updater(loadNotificationState())
  saveNotificationState(next)
  return next
}

/** True when this page load performed the quiet first-time catch-up. */
let bootstrappedWatcherThisSession = false

/**
 * First watcher pass of a page load is always a quiet catch-up so mock / catalog
 * history is not replayed as a toast flood. Later passes in the same session emit.
 */
export const bootstrapWatcherWatermark = (now = Date.now()): {
  watermark: number
  quietCatchUp: boolean
} => {
  const state = loadNotificationState()
  if (!bootstrappedWatcherThisSession) {
    bootstrappedWatcherThisSession = true
    if (state.watcherCaughtUpAt <= 0) {
      updateNotificationState((s) => ({ ...s, watcherCaughtUpAt: now }))
      return { watermark: now, quietCatchUp: true }
    }
    return { watermark: state.watcherCaughtUpAt, quietCatchUp: true }
  }
  return { watermark: loadNotificationState().watcherCaughtUpAt, quietCatchUp: false }
}

export const getWatcherWatermark = (): number => loadNotificationState().watcherCaughtUpAt

export const advanceWatcherWatermark = (toMs = Date.now()): void => {
  updateNotificationState((s) => {
    if (toMs <= s.watcherCaughtUpAt) return s
    return { ...s, watcherCaughtUpAt: toMs }
  })
}

export const getLastWatchlistKey = (): string => loadNotificationState().lastWatchlistKey

export const setLastWatchlistKey = (key: string): void => {
  updateNotificationState((s) => (s.lastWatchlistKey === key ? s : { ...s, lastWatchlistKey: key }))
}

export const isWatcherQuietCatchUp = (): boolean => bootstrappedWatcherThisSession

export const getAllProfiles = (): NotificationProfile[] => [
  ...BUILTIN_NOTIFICATION_PROFILES,
  ...loadNotificationState().customProfiles
]

export const getActiveProfile = (): NotificationProfile => {
  const state = loadNotificationState()
  const profile =
    getBuiltinProfile(state.activeProfileId) ??
    state.customProfiles.find((p) => p.id === state.activeProfileId)
  return profile ?? BUILTIN_NOTIFICATION_PROFILES[0]
}

export const getCategoryPreferences = (category: NotificationCategory): CategoryPreferences =>
  getActiveProfile().preferences[category]

export const setActiveProfileId = (profileId: string): void => {
  updateNotificationState((s) => ({ ...s, activeProfileId: profileId }))
}

export const applyQuickNotificationPreset = (presetId: NotificationQuickPresetId): void => {
  const preset = getQuickPresetById(presetId)
  if (!preset) return
  setActiveProfileId(preset.profileId)
}

export const createCustomProfile = (
  name: string,
  description: string,
  baseProfileId = DEFAULT_ACTIVE_PROFILE_ID
): NotificationProfile => {
  const base = getBuiltinProfile(baseProfileId) ?? getActiveProfile()
  const profile: NotificationProfile = {
    id: `custom-${Date.now()}`,
    name,
    description,
    preferences: structuredClone(base.preferences),
    isBuiltin: false
  }
  updateNotificationState((s) => ({
    ...s,
    customProfiles: [...s.customProfiles, profile],
    activeProfileId: profile.id
  }))
  return profile
}

export const updateProfilePreferences = (
  profileId: string,
  category: NotificationCategory,
  patch: Partial<CategoryPreferences>
): void => {
  updateNotificationState((s) => {
    const builtin = getBuiltinProfile(profileId)
    if (builtin) {
      const customCopy: NotificationProfile = {
        ...structuredClone(builtin),
        id: `custom-from-${profileId}-${Date.now()}`,
        name: `${builtin.name} (custom)`,
        description: 'Customized from a preset.',
        isBuiltin: false
      }
      customCopy.preferences[category] = { ...customCopy.preferences[category], ...patch }
      return {
        ...s,
        customProfiles: [...s.customProfiles, customCopy],
        activeProfileId: customCopy.id
      }
    }
    return {
      ...s,
      customProfiles: s.customProfiles.map((p) =>
        p.id === profileId
          ? { ...p, preferences: { ...p.preferences, [category]: { ...p.preferences[category], ...patch } } }
          : p
      )
    }
  })
}

export const addNotification = (
  input: Omit<AppNotification, 'id' | 'createdAt' | 'read'> & { id?: string }
): AppNotification | null => {
  const prefs = getCategoryPreferences(input.category)
  if (!prefs.inApp && !prefs.push) return null

  const notification: AppNotification = {
    id: input.id ?? `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    read: false,
    ...input
  }

  const state = loadNotificationState()
  if (state.notifications.some((n) => n.id === notification.id)) return null

  updateNotificationState((s) => ({
    ...s,
    notifications: [notification, ...s.notifications].slice(0, MAX_NOTIFICATIONS)
  }))

  if (prefs.push) {
    void showBrowserPush(notification)
  }

  return notification
}

export const markNotificationRead = (id: string): void => {
  updateNotificationState((s) => ({
    ...s,
    notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n))
  }))
}

export const markAllNotificationsRead = (): void => {
  updateNotificationState((s) => ({
    ...s,
    notifications: s.notifications.map((n) => ({ ...n, read: true }))
  }))
}

export const clearNotifications = (): void => {
  updateNotificationState((s) => ({ ...s, notifications: [] }))
}

export const getUnreadCount = (): number =>
  loadNotificationState().notifications.filter((n) => !n.read).length

export const markMarketResolved = (marketId: string): void => {
  updateNotificationState((s) => {
    if (s.resolvedMarketIds.includes(marketId)) return s
    return { ...s, resolvedMarketIds: [...s.resolvedMarketIds, marketId] }
  })
}

export const hasMarketBeenResolved = (marketId: string): boolean =>
  loadNotificationState().resolvedMarketIds.includes(marketId)

export const setPushPermissionRequested = (): void => {
  updateNotificationState((s) => ({ ...s, pushPermissionRequested: true }))
}

export const isDemoAlertsEnabled = (): boolean => loadNotificationState().demoAlertsEnabled

export const setDemoAlertsEnabled = (enabled: boolean): void => {
  updateNotificationState((s) => ({ ...s, demoAlertsEnabled: enabled }))
}

const showBrowserPush = async (notification: AppNotification): Promise<void> => {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission === 'denied') return

  if (Notification.permission === 'default') {
    setPushPermissionRequested()
    const result = await Notification.requestPermission()
    if (result !== 'granted') return
  }

  const n = new Notification(notification.title, {
    body: notification.body,
    icon: notification.imageUrl ?? '/favicon.ico',
    tag: notification.id
  })
  n.onclick = () => {
    window.focus()
    let target = notification.target
    if (notification.category === 'tracked_trades' && target.kind !== 'market') {
      const marketName = notification.body.split(' — ')[0]?.trim()
      if (marketName) {
        const marketId =
          resolveShareMarketId({ title: marketName }) ||
          buildMarketCatalog().find(
            (market) =>
              market.name === marketName ||
              market.name.startsWith(marketName) ||
              marketName.startsWith(market.name.replace(/\s*\?+\s*$/, '').trim())
          )?.id
        if (marketId) target = { kind: 'market', marketId }
      }
    }
    const hash = buildNotificationHash(target)
    if (window.location.hash !== hash) window.location.hash = hash
    markNotificationRead(notification.id)
    n.close()
  }
}

/** Build hash route from notification target — shared with navigation hook. */
export const buildNotificationHash = (target: NotificationTarget): string => {
  switch (target.kind) {
    case 'market':
      return `#/market/${encodeURIComponent(target.marketId)}`
    case 'profile':
      return `#/profile/${encodeURIComponent(target.handle)}`
    case 'socials':
      return target.chatId ? `#/socials/${encodeURIComponent(target.chatId)}` : '#/socials'
    case 'discovery':
      return '#/discovery'
    case 'trade':
      return target.marketId
        ? `#/market/${encodeURIComponent(target.marketId)}`
        : '#/profile'
    case 'notifications':
      return '#/notifications'
  }
}
