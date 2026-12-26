import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

type DockStyle = CSSProperties | undefined

/**
 * Fixed styles that keep a compose bar aligned to a layout slot, then jump it
 * above the soft keyboard when the visual viewport shrinks.
 * Portaled elements need this — position:fixed inside a transformed sheet is trapped.
 */
export const useKeyboardPinnedStyle = (
  slotRef: RefObject<HTMLElement | null>,
  enabled: boolean
): DockStyle => {
  const [style, setStyle] = useState<DockStyle>(undefined)

  useLayoutEffect(() => {
    if (!enabled) {
      setStyle(undefined)
      return
    }

    const sync = () => {
      const vv = window.visualViewport
      const inset = vv ? Math.max(0, window.innerHeight - vv.offsetTop - vv.height) : 0
      if (inset > 80) {
        setStyle({
          position: 'fixed',
          left: 10,
          right: 10,
          width: 'auto',
          bottom: inset + 8,
          top: 'auto',
          zIndex: 200
        })
        return
      }

      const slot = slotRef.current?.getBoundingClientRect()
      if (!slot || slot.width <= 0) {
        setStyle(undefined)
        return
      }
      setStyle({
        position: 'fixed',
        left: slot.left,
        width: slot.width,
        top: slot.top,
        bottom: 'auto',
        zIndex: 5
      })
    }

    sync()
    const vv = window.visualViewport
    window.addEventListener('resize', sync)
    vv?.addEventListener('resize', sync)
    vv?.addEventListener('scroll', sync)
    const ro = slotRef.current ? new ResizeObserver(sync) : null
    if (slotRef.current) ro?.observe(slotRef.current)
    return () => {
      window.removeEventListener('resize', sync)
      vv?.removeEventListener('resize', sync)
      vv?.removeEventListener('scroll', sync)
      ro?.disconnect()
    }
  }, [enabled, slotRef])

  return style
}
