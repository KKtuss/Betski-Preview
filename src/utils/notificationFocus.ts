import type { MarketHolder } from '../types/holders'
import type { NotificationMarketFocus } from '../types/notifications'
import { isFriendskiHandle } from '../data/profileRegistry'
import { resolveProfileAvatar } from './avatarUrl'

export const normalizeNotiHandle = (handle: string) => handle.replace(/^@/, '').toLowerCase()

export const findHolderForNotification = (
  yesHolders: MarketHolder[],
  noHolders: MarketHolder[],
  focus: NotificationMarketFocus
): MarketHolder | undefined => {
  if (!focus.handle) return undefined
  const handle = normalizeNotiHandle(focus.handle)
  const preferred = focus.side === 'NO' ? noHolders : yesHolders
  const other = focus.side === 'NO' ? yesHolders : noHolders
  return (
    preferred.find((holder) => normalizeNotiHandle(holder.handle) === handle) ??
    other.find((holder) => normalizeNotiHandle(holder.handle) === handle)
  )
}

export const synthesizeFocusHolder = (focus: NotificationMarketFocus): MarketHolder | null => {
  if (!focus.handle) return null
  const side = focus.side ?? 'YES'
  const cents = Math.max(1, Math.min(99, Math.round(focus.odds ?? 50)))
  const size = Math.max(10, Math.round(focus.usdAmount ?? 100))
  return {
    id: `noti-${side.toLowerCase()}-${focus.handle}`,
    handle: focus.handle,
    avatar: focus.avatarUrl || resolveProfileAvatar(focus.handle),
    side,
    holdingsUsd: size,
    holdDurationLabel: 'now',
    initialSizeUsd: size,
    entryCents: cents,
    changePct: 0,
    changeUsd: 0,
    isFriendski: isFriendskiHandle(focus.handle),
    fills: [
      {
        id: `noti-${focus.handle}-in`,
        kind: 'entry',
        timestampMs: Date.now() - 60_000,
        cents,
        sizeUsd: size
      }
    ]
  }
}
