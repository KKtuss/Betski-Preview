import type { Trade } from '../types/trading'
import { PROFILE_SEEDS } from './profileRegistry'

const profiles = PROFILE_SEEDS.filter((p) => p.handle !== 'BenBetski')

export const createDefaultRecentTrades = (): Trade[] =>
  Array.from({ length: 320 }, (_, i) => {
    const isBuy = Math.random() > 0.45
    const side: 'YES' | 'NO' = Math.random() > 0.48 ? 'YES' : 'NO'
    const profile = profiles[i % profiles.length]
    const timeDate = new Date(Date.now() - i * 900 - Math.random() * 4000)
    const timeStr = timeDate.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    const price = 68.5 + Math.sin(i * 0.11) * 1.2 + (Math.random() - 0.5) * 1.2
    // Shares sized so notional stays under ~$80 (markets resolve before larger prints)
    const quantity = Math.floor(4 + Math.abs(Math.sin(i * 0.37)) * 55 + Math.random() * 18)
    return {
      id: `default-trade-${i}`,
      time: timeStr,
      timestampMs: timeDate.getTime(),
      price,
      quantity,
      type: isBuy ? 'buy' : 'sell',
      side,
      handle: profile.handle,
      avatar: profile.avatar
    }
  })
