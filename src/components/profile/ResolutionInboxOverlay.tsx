import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatUsd } from '../../utils/profileFormat'
import {
  CURRENT_USER_HANDLE,
  getUserProfile
} from '../../data/appStore'
import {
  claimPendingResolutions,
  collectPendingResolutions,
  subscribeResolutionInbox,
  type PendingResolution
} from '../../data/resolutionInbox'
import { useAppStoreSelector } from '../../hooks/useAppStore'
import { useDiscoveryCatalog } from '../../hooks/useDiscoveryCatalog'
import { playSfx, stopBetResolvedSfx } from '../../audio/sfx'
import PnlCelebrationOverlay from './PnlCelebrationOverlay'

type Phase = 'peek' | 'play'

const ResolutionInboxHost = () => {
  const catalog = useDiscoveryCatalog()
  const positions = useAppStoreSelector((s) => s.positions)
  const [items, setItems] = useState<PendingResolution[]>([])
  const [phase, setPhase] = useState<Phase>('peek')
  const [index, setIndex] = useState(0)
  const [ready, setReady] = useState(false)
  const snoozedRef = useRef(new Set<string>())
  const openIdsRef = useRef<string[]>([])

  useEffect(() => {
    const scan = () => {
      const next = collectPendingResolutions().filter((item) => !snoozedRef.current.has(item.id))
      const ids = next.map((item) => item.id)
      const prev = openIdsRef.current
      const key = ids.join('|')
      if (key === prev.join('|')) return
      openIdsRef.current = ids

      const isSubset =
        prev.length > 0 &&
        ids.length > 0 &&
        ids.length < prev.length &&
        ids.every((id) => prev.includes(id))

      setItems(next)
      if (next.length === 0) {
        setPhase('peek')
        setIndex(0)
        setReady(false)
        return
      }
      if (isSubset) {
        setIndex((i) => Math.min(i, next.length - 1))
        setReady(false)
        return
      }
      setPhase('peek')
      setIndex(0)
      setReady(false)
    }
    scan()
    return subscribeResolutionInbox(scan)
  }, [catalog, positions])

  const snooze = useCallback(() => {
    for (const item of items) snoozedRef.current.add(item.id)
    setItems([])
    setPhase('peek')
    setIndex(0)
    setReady(false)
    openIdsRef.current = []
  }, [items])

  const openPlay = useCallback(() => {
    setPhase('play')
    setReady(false)
  }, [])

  const goNext = useCallback(() => {
    setIndex((i) => {
      if (i >= items.length - 1) return i
      setReady(false)
      return i + 1
    })
  }, [items.length])

  const onReady = useCallback(() => {
    setReady(true)
  }, [])

  const current = items[Math.min(index, Math.max(0, items.length - 1))]

  const playClaimSound = useCallback(() => {
    if (!current) return
    stopBetResolvedSfx()
    if (current.payoutUsd > 0) playSfx('claimWin')
  }, [current])

  const claimCurrent = useCallback(() => {
    if (!current) return
    claimPendingResolutions([current])
    snoozedRef.current.add(current.id)
  }, [current])

  const trader = useMemo(() => {
    const profile = getUserProfile(CURRENT_USER_HANDLE)
    return {
      avatarUrl: profile?.avatar ?? '/Stems/BetskiPEFFPEE.png',
      handle: CURRENT_USER_HANDLE
    }
  }, [])

  if (typeof document === 'undefined' || items.length === 0 || !current) return null

  const payout = current.payoutUsd

  return (
    <PnlCelebrationOverlay
      row={current.row}
      place={index + 1}
      trader={trader}
      variant="resolution"
      hideNav
      onClose={snooze}
      onReady={onReady}
      onSwipeUp={index < items.length - 1 ? goNext : snooze}
      resolutionPhase={phase}
      onOpenPlay={openPlay}
      footerAction={
        phase === 'play' && ready
          ? {
              label: payout > 0 ? `Claim ${formatUsd(payout)}` : 'Claim',
              onPress: playClaimSound,
              onClick: claimCurrent
            }
          : null
      }
    />
  )
}

export default ResolutionInboxHost
