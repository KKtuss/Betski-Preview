import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, type PanInfo } from 'framer-motion'
import './MobileTradeSheet.css'

type SheetPage = 0 | 1 | 2

interface MobileTradeSheetProps {
  open: boolean
  /** 0 = Rules / market stats, 1 = Trade, 2 = Activity */
  initialPage?: SheetPage
  /** Bump to re-apply initialPage while the sheet is already open. */
  pageRequest?: number
  onClose: () => void
  rules: ReactNode
  trade: ReactNode
  activity: ReactNode
  tradeLabel?: string
}

const PAGES: { key: SheetPage; label: string }[] = [
  { key: 0, label: 'Rules' },
  { key: 1, label: 'Trade' },
  { key: 2, label: 'Activity' }
]

type SheetFrame = { top: number; height: number }

const readSheetFrame = (): SheetFrame => {
  const vv = window.visualViewport
  const visible = vv?.height ?? window.innerHeight
  const offset = vv?.offsetTop ?? 0
  return { top: offset + visible * 0.22, height: visible * 0.78 }
}

const isSheetTextEntry = (el: EventTarget | null): el is HTMLElement => {
  if (!(el instanceof HTMLElement) || !el.closest('.mts-sheet')) return false
  if (el instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'hidden', 'range', 'color'].includes(
      el.type
    )
  }
  return el instanceof HTMLTextAreaElement || el.isContentEditable
}

const visualViewportBottom = () => {
  const vv = window.visualViewport
  return vv ? vv.offsetTop + vv.height : window.innerHeight
}

/**
 * Phone-only bottom sheet that slides up to ~2/3 of the screen (TikTok/Instagram
 * comments style). Horizontally swipeable between Rules · Trade · Activity, and
 * dismissible by dragging the grab handle down or tapping the backdrop.
 */
const MobileTradeSheet = ({
  open,
  initialPage = 1,
  pageRequest = 0,
  onClose,
  rules,
  trade,
  activity,
  tradeLabel
}: MobileTradeSheetProps) => {
  const [page, setPage] = useState<SheetPage>(initialPage)
  const [width, setWidth] = useState(0)
  const [aligned, setAligned] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef(initialPage)
  const prevPageRef = useRef(initialPage)
  const prevWidthRef = useRef(0)
  const snapOnOpenRef = useRef(true)
  const blockSwipeRef = useRef(false)
  const touchAxisRef = useRef<'x' | 'y' | null>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const x = useMotionValue(0)
  const frameRef = useRef<SheetFrame | null>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const [sheetFrame, setSheetFrame] = useState<SheetFrame | null>(null)
  const [composeDock, setComposeDock] = useState<{ left: number; width: number; bottom: number } | null>(
    null
  )

  useLayoutEffect(() => {
    if (!open) {
      frameRef.current = null
      setSheetFrame(null)
      return
    }

    const apply = (force: boolean) => {
      const next = readSheetFrame()
      const prev = frameRef.current
      // Keyboard (or in-app browser chrome) shrinks the visual viewport.
      // Keep the last full frame so the sheet doesn't crush with the keys.
      if (!force && prev && next.height < prev.height - 64) return
      frameRef.current = next
      setSheetFrame(next)
    }

    apply(true)
    const vv = window.visualViewport
    const onChange = () => apply(false)
    window.addEventListener('resize', onChange)
    vv?.addEventListener('resize', onChange)
    vv?.addEventListener('scroll', onChange)
    return () => {
      window.removeEventListener('resize', onChange)
      vv?.removeEventListener('resize', onChange)
      vv?.removeEventListener('scroll', onChange)
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      setComposeDock(null)
      return
    }

    const syncComposeDock = () => {
      const active = document.activeElement
      if (!isSheetTextEntry(active)) {
        setComposeDock(null)
        return
      }
      const sheet = sheetRef.current
      if (!sheet) return
      const vv = window.visualViewport
      const keyboardOpen = Boolean(vv && window.innerHeight - (vv.height + vv.offsetTop) > 80)
      if (!keyboardOpen) {
        setComposeDock(null)
        return
      }
      const sheetRect = sheet.getBoundingClientRect()
      setComposeDock({
        left: sheetRect.left + 10,
        width: Math.max(0, sheetRect.width - 20),
        bottom: Math.max(8, Math.round(window.innerHeight - visualViewportBottom() + 8))
      })
    }

    syncComposeDock()
    const vv = window.visualViewport
    window.addEventListener('resize', syncComposeDock)
    vv?.addEventListener('resize', syncComposeDock)
    vv?.addEventListener('scroll', syncComposeDock)
    document.addEventListener('focusin', syncComposeDock)
    const onFocusOut = () => requestAnimationFrame(syncComposeDock)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      window.removeEventListener('resize', syncComposeDock)
      vv?.removeEventListener('resize', syncComposeDock)
      vv?.removeEventListener('scroll', syncComposeDock)
      document.removeEventListener('focusin', syncComposeDock)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [open])

  useEffect(() => {
    pageRef.current = page
  }, [page])

  useLayoutEffect(() => {
    if (!open) {
      snapOnOpenRef.current = true
      setAligned(false)
      pageRef.current = initialPage
      prevPageRef.current = initialPage
      setPage(initialPage)
      return
    }

    const el = viewportRef.current
    if (!el) return

    const applySize = (snapToInitial: boolean) => {
      const w = el.clientWidth
      if (w <= 0) return
      setWidth((prev) => (prev === w ? prev : w))
      if (snapToInitial) {
        pageRef.current = initialPage
        prevPageRef.current = initialPage
        prevWidthRef.current = w
        setPage(initialPage)
        x.set(-initialPage * w)
        snapOnOpenRef.current = false
        setAligned(true)
        return
      }
      x.set(-pageRef.current * w)
    }

    applySize(snapOnOpenRef.current)
    const ro = new ResizeObserver(() => applySize(false))
    ro.observe(el)
    return () => ro.disconnect()
  }, [open, initialPage, x])

  useEffect(() => {
    if (!open || !aligned || width <= 0) return
    if (initialPage === pageRef.current) return
    setPage(initialPage)
  }, [pageRequest, open, aligned, width, initialPage])

  useEffect(() => {
    if (!aligned || width <= 0) return
    const target = -page * width
    const resized = prevWidthRef.current !== width
    const pageChanged = prevPageRef.current !== page
    prevPageRef.current = page
    prevWidthRef.current = width
    if (resized || !pageChanged) {
      x.set(target)
      return
    }
    const controls = animate(x, target, {
      type: 'spring',
      stiffness: 420,
      damping: 40
    })
    return () => controls.stop()
  }, [aligned, page, width, x])

  // Nested overflow-y regions (trade form, lists) steal the gesture after a few
  // pixels and fire pointercancel — horizontal swipe dies ~20% in. When the
  // first move is clearly horizontal, preventDefault so the sheet keeps the drag.
  // Skip entirely for controls marked [data-sheet-no-swipe] (e.g. balance slider).
  useEffect(() => {
    const el = viewportRef.current
    if (!el || !open) return

    const isNoSwipeTarget = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-sheet-no-swipe]'))

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      if (isNoSwipeTarget(e.target)) {
        blockSwipeRef.current = true
        touchStartRef.current = null
        touchAxisRef.current = null
        return
      }
      blockSwipeRef.current = false
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      touchAxisRef.current = null
    }

    const onTouchMove = (e: TouchEvent) => {
      if (blockSwipeRef.current) return
      if (e.touches.length !== 1 || !touchStartRef.current) return
      const dx = e.touches[0].clientX - touchStartRef.current.x
      const dy = e.touches[0].clientY - touchStartRef.current.y
      if (!touchAxisRef.current) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        // Prefer horizontal slightly so sheet paging wins over scroll jitter.
        touchAxisRef.current = Math.abs(dx) > Math.abs(dy) * 0.85 ? 'x' : 'y'
      }
      if (touchAxisRef.current === 'x') {
        e.preventDefault()
      }
    }

    const onTouchEnd = () => {
      touchStartRef.current = null
      touchAxisRef.current = null
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [open, width])

  const snapToPage = (target: SheetPage) => {
    if (target === pageRef.current) {
      if (width <= 0) return
      animate(x, -target * width, {
        type: 'spring',
        stiffness: 420,
        damping: 40
      })
      return
    }
    setPage(target)
  }

  const handleHorizontalDragEnd = (_e: unknown, info: PanInfo) => {
    if (width <= 0) return
    const currentPage = pageRef.current
    if (blockSwipeRef.current) {
      blockSwipeRef.current = false
      snapToPage(currentPage)
      return
    }

    const threshold = Math.max(40, width * 0.18)
    const wentNext =
      (info.offset.x <= -threshold || info.velocity.x < -450) && currentPage < 2
    const wentPrev =
      (info.offset.x >= threshold || info.velocity.x > 450) && currentPage > 0

    if (wentNext) {
      snapToPage((currentPage + 1) as SheetPage)
      return
    }
    if (wentPrev) {
      snapToPage((currentPage - 1) as SheetPage)
      return
    }
    snapToPage(currentPage)
  }

  const handleVerticalDragEnd = (_e: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 700) onClose()
  }

  const labelFor = (key: SheetPage) => (key === 1 && tradeLabel ? tradeLabel : PAGES[key].label)
  const pageWidth = width > 0 ? width : undefined
  const sheetStyle: CSSProperties = {
    ...(sheetFrame ? { top: sheetFrame.top, height: sheetFrame.height, bottom: 'auto' } : null),
    ...(composeDock
      ? {
          ['--mts-compose-left' as string]: `${composeDock.left}px`,
          ['--mts-compose-width' as string]: `${composeDock.width}px`,
          ['--mts-compose-bottom' as string]: `${composeDock.bottom}px`
        }
      : null)
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="mts-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            ref={sheetRef}
            className={`mts-sheet${composeDock ? ' is-keyboard' : ''}`}
            role="dialog"
            aria-modal="true"
            style={sheetStyle}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
          >
            <motion.div
              className="mts-handle-zone"
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={handleVerticalDragEnd}
            >
              <div className="mts-grab" aria-hidden="true" />
              <div className="mts-dots" role="tablist" aria-label="Sheet panels">
                {PAGES.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    role="tab"
                    aria-selected={page === p.key}
                    aria-label={labelFor(p.key)}
                    className={`mts-dot${page === p.key ? ' is-active' : ''}`}
                    onClick={() => setPage(p.key)}
                  />
                ))}
              </div>
            </motion.div>

            <div
              className="mts-viewport"
              ref={viewportRef}
              onPointerDownCapture={(e) => {
                blockSwipeRef.current =
                  e.target instanceof Element &&
                  Boolean(e.target.closest('[data-sheet-no-swipe]'))
              }}
            >
              {aligned && pageWidth ? (
                <motion.div
                  className="mts-track"
                  style={{ x }}
                  drag="x"
                  dragConstraints={{ left: -2 * pageWidth, right: 0 }}
                  dragElastic={0.12}
                  onDragStart={(e) => {
                    blockSwipeRef.current =
                      e.target instanceof Element &&
                      Boolean(e.target.closest('[data-sheet-no-swipe]'))
                  }}
                  onDrag={(_e, _info) => {
                    if (blockSwipeRef.current && width > 0) {
                      x.set(-pageRef.current * width)
                    }
                  }}
                  onDragEnd={handleHorizontalDragEnd}
                >
                  <div className="mts-page" style={{ width: pageWidth }}>
                    {rules}
                  </div>
                  <div className="mts-page" style={{ width: pageWidth }}>
                    {trade}
                  </div>
                  <div className="mts-page" style={{ width: pageWidth }}>
                    {activity}
                  </div>
                </motion.div>
              ) : null}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

export default MobileTradeSheet
