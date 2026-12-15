import { Suspense, lazy, useEffect, useState } from 'react'
import Layout from './components/Layout'
import './App.css'

const DiscoveryStemsPanel = lazy(() => import('./components/DiscoveryStemsPanel'))
const DiscoveryAdminPanel = lazy(() => import('./components/DiscoveryAdminPanel'))
const SoundsAdminPanel = lazy(() => import('./components/SoundsAdminPanel'))
const WagerMarketTransitionPreview = lazy(
  () => import('./components/preview/WagerMarketTransitionPreview')
)
const LooboxPrototype = lazy(() => import('./loobox/LooboxPrototype'))

/**
 * Internal: append `?stems=1` (or `?stems=discovery`) to the URL to render a
 * standalone, hardcoded Discovery page used purely for capturing presentation
 * stems. Removing the query string returns to the normal app.
 */
const useStemsMode = () => {
  const [enabled, setEnabled] = useState(() => {
    if (typeof window === 'undefined') return false
    const v = new URLSearchParams(window.location.search).get('stems')
    return v === '1' || v === 'discovery'
  })
  useEffect(() => {
    const onPop = () => {
      const v = new URLSearchParams(window.location.search).get('stems')
      setEnabled(v === '1' || v === 'discovery')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return enabled
}

/** Internal labs: `?admin=1` (discovery) or `?admin=sounds` (SFX). */
type AdminMode = 'discovery' | 'sounds' | null

const parseAdminMode = (): AdminMode => {
  if (typeof window === 'undefined') return null
  const v = new URLSearchParams(window.location.search).get('admin')
  if (v === 'sounds' || v === 'sfx') return 'sounds'
  if (v === '1' || v === 'discovery') return 'discovery'
  return null
}

const useAdminMode = (): AdminMode => {
  const [mode, setMode] = useState<AdminMode>(() => parseAdminMode())
  useEffect(() => {
    const onPop = () => setMode(parseAdminMode())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return mode
}

/** Standalone Loobox lab: `?preview=loobox` */
const useLooboxPreview = () => {
  const [enabled, setEnabled] = useState(() => {
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('preview') === 'loobox'
  })
  useEffect(() => {
    const onPop = () => {
      setEnabled(new URLSearchParams(window.location.search).get('preview') === 'loobox')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return enabled
}

/** Standalone wager→market transition lab: `?preview=wager-market` */
const useWagerMarketPreview = () => {
  const [enabled, setEnabled] = useState(() => {
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('preview') === 'wager-market'
  })
  useEffect(() => {
    const onPop = () => {
      setEnabled(new URLSearchParams(window.location.search).get('preview') === 'wager-market')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return enabled
}

function App() {
  const stemsMode = useStemsMode()
  const adminMode = useAdminMode()
  const looboxPreview = useLooboxPreview()
  const wagerMarketPreview = useWagerMarketPreview()

  const clearQueryParam = (key: string) => {
    const url = new URL(window.location.href)
    url.searchParams.delete(key)
    window.location.href = url.pathname + (url.search ? url.search : '') + url.hash
  }

  if (looboxPreview) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100dvh',
          overflow: 'auto',
          background: '#07080c'
        }}
      >
        <Suspense fallback={null}>
          <LooboxPrototype onBack={() => clearQueryParam('preview')} />
        </Suspense>
      </div>
    )
  }

  if (wagerMarketPreview) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100dvh',
          overflow: 'hidden',
          background: '#050505'
        }}
      >
        <Suspense fallback={null}>
          <WagerMarketTransitionPreview onBack={() => clearQueryParam('preview')} />
        </Suspense>
      </div>
    )
  }

  if (adminMode) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100dvh',
          overflow: 'hidden',
          background: '#050505',
          padding: 'clamp(8px, 1vw, 12px)',
          boxSizing: 'border-box'
        }}
      >
        <Suspense fallback={null}>
          {adminMode === 'sounds' ? (
            <SoundsAdminPanel onBack={() => clearQueryParam('admin')} />
          ) : (
            <DiscoveryAdminPanel onBack={() => clearQueryParam('admin')} />
          )}
        </Suspense>
      </div>
    )
  }

  if (stemsMode) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100dvh',
          overflow: 'hidden',
          background: '#050505',
          padding: 'clamp(8px, 1vw, 12px)',
          boxSizing: 'border-box'
        }}
      >
        <Suspense fallback={null}>
          <DiscoveryStemsPanel onBack={() => clearQueryParam('stems')} />
        </Suspense>
      </div>
    )
  }

  return <Layout />
}

export default App
