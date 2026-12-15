import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  MARKET_FADE_TRANSITION,
  MARKET_SWIPE_TRANSITION,
  marketPanelFadeVariants,
  marketPanelSwipeVariants
} from '../motion/marketSwipe'
import './MarketSwipeFrame.css'

type MarketSwipeStyle = 'swipe' | 'fade' | 'hold'

type MarketSwipeFrameProps = {
  marketId: string
  /** +1 next market, -1 previous. Ignored when style is `fade` / `hold`. */
  dir: -1 | 1
  /**
   * `swipe` = vertical feed hop.
   * `fade` = opacity crossfade (right column on promote).
   * `hold` = stay put — children swap in place (chart slot for bar→open morph).
   */
  style?: MarketSwipeStyle
  className?: string
  children: ReactNode
}

type MarketSwipeScopeValue = {
  marketId: string
  /**
   * Changes on vertical hops *and* click-open (profile / home / socials),
   * so planted stats can reel even when the market id is unchanged.
   */
  hopKey: string
  dir: -1 | 1
  style: Exclude<MarketSwipeStyle, 'hold'>
}

const MarketSwipeContext = createContext<MarketSwipeScopeValue | null>(null)

export const useMarketSwipe = () => useContext(MarketSwipeContext)

type MarketSwipeScopeProps = {
  marketId: string
  hopKey?: string
  dir: -1 | 1
  style?: Exclude<MarketSwipeStyle, 'hold'>
  className?: string
  children: ReactNode
}

/** Plants the panel stack. Inner `MarketSwipeBody` hops only the infos. */
export const MarketSwipeScope = ({
  marketId,
  hopKey,
  dir,
  style = 'swipe',
  className,
  children
}: MarketSwipeScopeProps) => {
  const value = useMemo(
    () => ({ marketId, hopKey: hopKey ?? marketId, dir, style }),
    [marketId, hopKey, dir, style]
  )
  return (
    <MarketSwipeContext.Provider value={value}>
      <div className={`market-swipe-host is-hold${className ? ` ${className}` : ''}`}>
        {children}
      </div>
    </MarketSwipeContext.Provider>
  )
}

/** Swipes market-bound copy inside a planted panel shell. */
export const MarketSwipeBody = ({
  children,
  className
}: {
  children: ReactNode
  className?: string
}) => {
  const ctx = useContext(MarketSwipeContext)
  if (!ctx) return <>{children}</>
  return (
    <MarketSwipeFrame
      marketId={ctx.marketId}
      dir={ctx.dir}
      style={ctx.style}
      className={`market-swipe-host--body${className ? ` ${className}` : ''}`}
    >
      {children}
    </MarketSwipeFrame>
  )
}

/**
 * Soft directional slide-crossfade for market-bound side panels (chart, rules, orderbook).
 * Parent owns the transition — children should not remount-animate.
 */
const MarketSwipeFrame = ({
  marketId,
  dir,
  style = 'swipe',
  className,
  children
}: MarketSwipeFrameProps) => {
  if (style === 'hold') {
    return (
      <div className={`market-swipe-host is-hold${className ? ` ${className}` : ''}`}>
        <div className="market-swipe-frame">{children}</div>
      </div>
    )
  }

  const fade = style === 'fade'

  return (
    <div className={`market-swipe-host${className ? ` ${className}` : ''}${fade ? ' is-fade' : ''}`}>
      <AnimatePresence mode="sync" initial={false} custom={dir}>
        <motion.div
          key={marketId}
          className="market-swipe-frame"
          custom={dir}
          variants={fade ? marketPanelFadeVariants : marketPanelSwipeVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={fade ? MARKET_FADE_TRANSITION : MARKET_SWIPE_TRANSITION}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

export default MarketSwipeFrame
