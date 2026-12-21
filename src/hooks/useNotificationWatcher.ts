import { useEffect, useRef } from 'react'
import { useAppStore } from './useAppStore'
import { useDiscoveryCatalog } from './useDiscoveryCatalog'
import { useSession } from './useSession'
import { CURRENT_USER_HANDLE } from '../data/appStore'
import { isFriendskiHandle } from '../data/profileRegistry'
import {
  advanceWatcherWatermark,
  bootstrapWatcherWatermark,
  getLastWatchlistKey,
  setLastWatchlistKey
} from '../data/notificationStore'
import {
  emitTrackedTradeNotification,
  emitWatchlistNotification,
  notifyWagerFillFromOther,
  scanMarketResolutions
} from '../utils/notificationEmitter'
import { resolveShareMarketId } from '../utils/resolveMarketShareData'
import { getWagerFills } from '../utils/wagerFills'

/**
 * Background watcher that emits notifications for market resolutions,
 * friend tracked trades, and live fills that matched a line you posted.
 *
 * Uses a persisted last-seen watermark so opening the app does not replay
 * historical catalog/mock events as a toast flood.
 */
export const useNotificationWatcher = () => {
  const appState = useAppStore()
  const catalog = useDiscoveryCatalog()
  const session = useSession()
  const lastFriendTradeRef = useRef<Record<string, number>>({})
  // Keep the latest catalog in a ref so a live price tick (new batches array
  // identity, same resolutions / fills) does not re-run the full scan.
  const catalogRef = useRef(catalog)
  catalogRef.current = catalog

  useEffect(() => {
    if (session.status !== 'authenticated') return
    const { watermark, quietCatchUp } = bootstrapWatcherWatermark()
    const now = Date.now()
    const { batches, wagers } = catalogRef.current

    const soon = batches.filter(
      (b) => b.resolutionTimestamp > now && b.resolutionTimestamp - now < 6 * 60 * 60 * 1000
    )
    const watchlistKey = soon
      .map((b) => b.id)
      .sort()
      .join('|')

    // First scan this session: mark history as seen, seed watchlist signature, emit nothing.
    if (quietCatchUp) {
      if (watchlistKey) setLastWatchlistKey(watchlistKey)
      advanceWatcherWatermark(now)
      return
    }

    scanMarketResolutions(batches, appState.positions, { now, sinceMs: watermark })

    let newest = watermark
    for (const wager of wagers) {
      const fills = getWagerFills(wager, appState.trades)
      const mine = fills.filter((fill) => fill.handle === CURRENT_USER_HANDLE)
      if (mine.length === 0) continue
      const myIds = new Set(mine.map((fill) => fill.id))
      for (const fill of fills) {
        if (fill.handle === CURRENT_USER_HANDLE) continue
        // Seeded book history is not a live fill of the user's line.
        if (fill.id.includes('-seed-')) continue
        if (fill.timestamp <= watermark || fill.timestamp > now) continue
        const filledMine =
          Boolean(fill.pairedFillId && myIds.has(fill.pairedFillId)) ||
          mine.some((own) => own.pairedFillId === fill.id)
        if (!filledMine) continue
        newest = Math.max(newest, fill.timestamp)
        notifyWagerFillFromOther({
          wagerId: wager.id,
          wagerName: wager.name,
          fillId: fill.id,
          handle: fill.handle,
          side: fill.side,
          usdAmount: fill.usdAmount,
          yesOdds: fill.yesOdds,
          avatarUrl: fill.avatar
        })
      }
    }

    for (const user of Object.values(appState.users)) {
      if (user.handle === CURRENT_USER_HANDLE) continue
      if (!isFriendskiHandle(user.handle)) continue
      if (user.trades.length === 0) continue

      const latest = user.trades.reduce((best, trade) =>
        trade.timestampMs > best.timestampMs ? trade : best
      )
      const lastSeen = Math.max(lastFriendTradeRef.current[user.handle] ?? 0, watermark)
      if (latest.timestampMs <= lastSeen) continue
      lastFriendTradeRef.current[user.handle] = latest.timestampMs
      if (now - latest.timestampMs > 6 * 60 * 60 * 1000) continue

      newest = Math.max(newest, latest.timestampMs)
      emitTrackedTradeNotification({
        id: `tracked-trade-${user.handle}-${latest.id}`,
        handle: user.handle,
        marketName: latest.market,
        marketId: resolveShareMarketId({ title: latest.market }),
        side: latest.outcome,
        usdAmount: latest.sizeUsd,
        price: latest.price,
        avatarUrl: user.avatar
      })
    }

    if (soon.length > 0) {
      const hasPosition = soon.some((b) => Boolean(appState.positions[b.id]))
      if ((hasPosition || soon.length >= 2) && watchlistKey !== getLastWatchlistKey()) {
        setLastWatchlistKey(watchlistKey)
        emitWatchlistNotification({
          id: `watchlist-${watchlistKey}`,
          count: soon.length,
          preview:
            soon.length === 1
              ? `${soon[0].name} closes in ${Math.max(1, Math.round((soon[0].resolutionTimestamp - now) / 3600000))}h.`
              : `${soon.length} markets near resolution.`,
          marketId: soon[0]?.id
        })
      }
    }

    // Mark this scan complete so the next open only sees events after now.
    advanceWatcherWatermark(Math.max(newest, now))
    // Catalog is read via catalogRef — live price ticks must not re-trigger this.
  }, [session.status, appState.positions, appState.trades, appState.users])
}
