import { useState, useEffect } from 'react'
import {
  HOME_MOBILE_BREAKPOINT,
  HOME_TABLET_LAYOUT_BREAKPOINT,
  RULES_DOCK_HEIGHT_BREAKPOINT
} from '../constants/layout'
import { isIOS } from '../utils/deviceCapabilities'

const matchesHomeMobileLayout = () => {
  if (typeof window === 'undefined') return false
  if (window.matchMedia(HOME_MOBILE_BREAKPOINT).matches) return true
  if (!window.matchMedia(HOME_TABLET_LAYOUT_BREAKPOINT).matches) return false
  // iPadOS often reports a desktop UA above the phone breakpoint.
  if (isIOS()) return true
  return window.matchMedia('(pointer: coarse)').matches
}

export const useHomeMobileLayout = () => {
  const [mobile, setMobile] = useState(matchesHomeMobileLayout)
  useEffect(() => {
    const phoneMq = window.matchMedia(HOME_MOBILE_BREAKPOINT)
    const tabletMq = window.matchMedia(HOME_TABLET_LAYOUT_BREAKPOINT)
    const coarseMq = window.matchMedia('(pointer: coarse)')
    const onChange = () => setMobile(matchesHomeMobileLayout())
    onChange()
    phoneMq.addEventListener('change', onChange)
    tabletMq.addEventListener('change', onChange)
    coarseMq.addEventListener('change', onChange)
    return () => {
      phoneMq.removeEventListener('change', onChange)
      tabletMq.removeEventListener('change', onChange)
      coarseMq.removeEventListener('change', onChange)
    }
  }, [])
  return mobile
}

/** Phone layout and a short viewport — dock rules instead of stacking them. */
export const useDockedRulesPanel = () => {
  const mobile = useHomeMobileLayout()
  const [short, setShort] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(RULES_DOCK_HEIGHT_BREAKPOINT).matches
  )
  useEffect(() => {
    const mq = window.matchMedia(RULES_DOCK_HEIGHT_BREAKPOINT)
    const onChange = () => setShort(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return mobile && short
}
