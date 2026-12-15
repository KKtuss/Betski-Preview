export interface Order {
  price: number
  quantity: number
}

export interface Trade {
  /** Stable identifier so animated lists can key safely after prepending */
  id?: string
  time: string
  /** Unix ms when the print executed — used for live age labels */
  timestampMs?: number
  price: number
  quantity: number
  type: 'buy' | 'sell'
  /** Outcome side this print is on (YES / NO). */
  side?: 'YES' | 'NO'
  handle?: string
  avatar?: string
}
