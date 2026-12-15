import { playBetResolved } from '../audio/sfx'
import { CURRENT_USER_HANDLE } from '../data/appStore'
import { buildMarketCatalog } from '../data/marketCatalog'
import { addNotification, hasMarketBeenResolved, markMarketResolved } from '../data/notificationStore'
import type { AppNotification, NotificationMarketFocus, NotificationTarget } from '../types/notifications'
import type { Batch } from '../types/discovery'
import { resolveShareMarketId } from './resolveMarketShareData'

export const emitMessageNotification = (params: {
  chatId: string
  chatTitle: string
  preview: string
  senderHandle?: string
  avatarUrl?: string
}): void => {
  addNotification({
    category: 'messages',
    title: params.chatTitle,
    body: params.preview,
    target: { kind: 'socials', chatId: params.chatId },
    actorHandle: params.senderHandle,
    imageUrl: params.avatarUrl
  })
}

export const emitTrackedTradeNotification = (params: {
  id?: string
  handle: string
  marketName: string
  /** Preferred deep-link. Falls back to resolving `marketName` in the catalog. */
  marketId?: string
  side: 'YES' | 'NO'
  usdAmount: number
  price: number
  avatarUrl?: string
}): void => {
  if (params.handle === CURRENT_USER_HANDLE) return
  const priceLabel = `${Math.round(params.price * 100)}¢`
  const sizeLabel =
    params.usdAmount >= 1000 ? `$${(params.usdAmount / 1000).toFixed(1)}K` : `$${Math.round(params.usdAmount)}`
  const marketId =
    params.marketId ||
    resolveShareMarketId({ title: params.marketName }) ||
    undefined
  addNotification({
    id: params.id,
    category: 'tracked_trades',
    title: `${params.handle} bought ${params.side}`,
    body: `${params.marketName} — ${sizeLabel} @ ${priceLabel}`,
    target: marketId
      ? {
          kind: 'market',
          marketId,
          focus: {
            handle: params.handle,
            side: params.side,
            odds: Math.round(params.price * 100),
            avatarUrl: params.avatarUrl,
            usdAmount: params.usdAmount
          }
        }
      : { kind: 'profile', handle: params.handle },
    actorHandle: params.handle,
    imageUrl: params.avatarUrl
  })
}

export const emitWagerFillNotification = (params: {
  wagerId: string
  wagerName: string
  side: 'YES' | 'NO'
  usdAmount: number
  price: number
}): void => {
  const priceLabel = `${Math.round(params.price)}%`
  addNotification({
    category: 'wager_fills',
    title: 'Wager filled',
    body: `${params.side} on "${params.wagerName}" — $${Math.round(params.usdAmount)} @ ${priceLabel}`,
    target: {
      kind: 'market',
      marketId: params.wagerId,
      focus: {
        side: params.side,
        odds: Math.round(params.price),
        usdAmount: params.usdAmount
      }
    }
  })
}

export const emitWagerPromotionNotification = (params: {
  wagerId: string
  wagerName: string
  newBatchId: string
  /** Odds window that bonded the wager, e.g. "42-46¢". */
  bandLabel?: string
  /** Heaviest line in that window — the market's open price. */
  openOdds?: number
}): void => {
  const where = params.bandLabel ? ` at ${params.bandLabel}` : ''
  const opensAt = params.openOdds ? ` Opens at ${params.openOdds}¢.` : ''
  addNotification({
    category: 'wager_promotions',
    title: 'Wager promoted',
    body: `"${params.wagerName}" hit the threshold${where} — now a live market.${opensAt}`,
    target: { kind: 'market', marketId: params.newBatchId }
  })
}

/** Offered to everyone whose stake sat inside the band that bonded the market. */
export const emitWagerLpOfferNotification = (params: {
  wagerName: string
  newBatchId: string
  bandLabel: string
  stakeUsd: number
}): void => {
  addNotification({
    id: `wager-lp-offer-${params.newBatchId}`,
    category: 'wager_promotions',
    title: 'LP into the new market',
    body: `Your $${Math.round(params.stakeUsd)} at ${params.bandLabel} on "${params.wagerName}" can seed the book.`,
    target: { kind: 'market', marketId: params.newBatchId }
  })
}

export const emitMarketResolutionNotification = (params: {
  marketId: string
  marketName: string
  outcome: 'YES' | 'NO'
  pnlUsd?: number
}): void => {
  if (hasMarketBeenResolved(params.marketId)) return
  markMarketResolved(params.marketId)
  const pnlPart =
    params.pnlUsd !== undefined
      ? ` Your P&L: ${params.pnlUsd >= 0 ? '+' : ''}$${Math.round(params.pnlUsd)}.`
      : ''
  const added = addNotification({
    category: 'market_resolution',
    title: 'Market resolved',
    body: `"${params.marketName}" resolved ${params.outcome}.${pnlPart}`,
    target: { kind: 'market', marketId: params.marketId }
  })
  if (added) playBetResolved(params.pnlUsd)
}

export const emitWatchlistNotification = (params: {
  id?: string
  count: number
  preview: string
  marketId?: string
}): void => {
  addNotification({
    id: params.id,
    category: 'watchlist',
    title: params.count === 1 ? 'Watchlist alert' : `${params.count} watchlist alerts`,
    body: params.preview,
    target: params.marketId
      ? { kind: 'market', marketId: params.marketId }
      : { kind: 'socials', chatId: 'sys-2' }
  })
}

export const emitNewsNotification = (params: { title: string; body: string; marketId?: string }): void => {
  addNotification({
    category: 'news',
    title: params.title,
    body: params.body,
    target: params.marketId
      ? { kind: 'market', marketId: params.marketId }
      : { kind: 'socials', chatId: 'sys-1' }
  })
}

/** Check batches for newly passed resolution timestamps (after last-seen watermark). */
export const scanMarketResolutions = (
  batches: Batch[],
  positions: Record<string, { marketId: string; marketName: string; side: 'long' | 'short'; shares: number; avgEntry: number }>,
  options?: { now?: number; sinceMs?: number }
): void => {
  const now = options?.now ?? Date.now()
  const sinceMs = options?.sinceMs ?? 0
  for (const batch of batches) {
    if (batch.resolutionTimestamp > now) continue
    // Already resolved before the user was last caught up — skip historical noise
    if (batch.resolutionTimestamp <= sinceMs) continue
    if (hasMarketBeenResolved(batch.id)) continue
    const pos = positions[batch.id]
    if (!pos) continue
    const lastYes = batch.yesOdds
    const resolvedYes = lastYes >= 50
    const outcome: 'YES' | 'NO' = resolvedYes ? 'YES' : 'NO'
    const exitPrice = resolvedYes ? 1 : 0
    const pnlUsd =
      pos.side === 'long'
        ? (exitPrice - pos.avgEntry) * pos.shares
        : (pos.avgEntry - exitPrice) * pos.shares
    emitMarketResolutionNotification({
      marketId: batch.id,
      marketName: batch.name,
      outcome,
      pnlUsd
    })
  }
}

/** Notify when a wager the user created gets a fill from someone else — use stable ids via addNotification dedupe. */
export const notifyWagerFillFromOther = (params: {
  wagerId: string
  wagerName: string
  fillId: string
  handle: string
  side: 'YES' | 'NO'
  usdAmount: number
  yesOdds?: number
  avatarUrl?: string
}): void => {
  addNotification({
    id: `wager-fill-other-${params.wagerId}-${params.fillId}`,
    category: 'wager_fills',
    title: 'Someone filled your wager',
    body: `${params.handle} took ${params.side} on "${params.wagerName}" — $${Math.round(params.usdAmount)}`,
    target: {
      kind: 'market',
      marketId: params.wagerId,
      focus: {
        handle: params.handle,
        side: params.side,
        fillId: params.fillId,
        odds: params.yesOdds,
        avatarUrl: params.avatarUrl,
        usdAmount: params.usdAmount
      }
    },
    actorHandle: params.handle,
    imageUrl: params.avatarUrl
  })
}

/** Prefer the market a tracked trader bet on — even for older profile-linked alerts. */
export const resolveNotificationTarget = (notification: AppNotification): NotificationTarget => {
  const inferredFocus = (): NotificationMarketFocus | undefined => {
    if (notification.category === 'tracked_trades') {
      const sideMatch = notification.title.match(/\b(?:bought|sold)\s+(YES|NO)\b/i)
      const oddsMatch = notification.body.match(/@\s*(\d+)\s*¢/)
      const sizeMatch = notification.body.match(/—\s*\$([0-9.]+)\s*K?/i)
      let usdAmount: number | undefined
      if (sizeMatch) {
        const raw = Number(sizeMatch[1])
        usdAmount = /K/i.test(sizeMatch[0]) ? raw * 1000 : raw
      }
      if (!notification.actorHandle && !sideMatch) return undefined
      return {
        handle: notification.actorHandle,
        side: sideMatch ? (sideMatch[1].toUpperCase() as 'YES' | 'NO') : undefined,
        odds: oddsMatch ? Number(oddsMatch[1]) : undefined,
        avatarUrl: notification.imageUrl,
        usdAmount
      }
    }
    if (notification.category === 'wager_fills') {
      const tookMatch = notification.body.match(/^(\S+)\s+took\s+(YES|NO)\b/i)
      const sizeMatch = notification.body.match(/\$([0-9.]+)/)
      return {
        handle: notification.actorHandle ?? tookMatch?.[1],
        side: tookMatch ? (tookMatch[2].toUpperCase() as 'YES' | 'NO') : undefined,
        avatarUrl: notification.imageUrl,
        usdAmount: sizeMatch ? Number(sizeMatch[1]) : undefined
      }
    }
    return undefined
  }

  const withFocus = (
    target: Extract<NotificationTarget, { kind: 'market' }>
  ): NotificationTarget => {
    if (target.focus?.handle || target.focus?.fillId) return target
    const focus = { ...inferredFocus(), ...target.focus }
    return focus.handle || focus.side || focus.odds || focus.fillId
      ? { ...target, focus }
      : target
  }

  if (notification.target.kind === 'market') return withFocus(notification.target)

  if (notification.category !== 'tracked_trades') return notification.target

  const marketName = notification.body.split(' — ')[0]?.trim()
  if (!marketName) return notification.target

  const marketId =
    resolveShareMarketId({ title: marketName }) ||
    buildMarketCatalog().find(
      (market) =>
        market.name === marketName ||
        market.name.startsWith(marketName) ||
        marketName.startsWith(market.name.replace(/\s*\?+\s*$/, '').trim())
    )?.id

  if (!marketId) return notification.target
  return withFocus({ kind: 'market', marketId })
}

export const parseNotificationTargetRoute = (
  target: NotificationTarget
): { tab: 'main' | 'socials' | 'discovery' | 'profile' | 'notifications'; marketId?: string; handle?: string; chatId?: string } => {
  switch (target.kind) {
    case 'market':
      return { tab: 'main', marketId: target.marketId }
    case 'profile':
      return { tab: 'profile', handle: target.handle }
    case 'socials':
      return { tab: 'socials', chatId: target.chatId }
    case 'discovery':
      return { tab: 'discovery' }
    case 'trade':
      return { tab: 'main', marketId: target.marketId }
    case 'notifications':
      return { tab: 'notifications' }
  }
}
