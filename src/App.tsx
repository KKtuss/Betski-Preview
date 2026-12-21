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
const RouletteLabPreview = lazy(() => import('./components/preview/RouletteLabPreview'))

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

/** Standalone labs: `?preview=loobox`, `?preview=wager-market`, `?preview=roulette`. */
const usePreviewMode = () => {
  const read = () =>
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('preview')
  const [preview, setPreview] = useState<string | null>(read)
  useEffect(() => {
    const onPop = () => setPreview(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return preview
}

function App() {
  const stemsMode = useStemsMode()
  const adminMode = useAdminMode()
  const preview = usePreviewMode()

  const clearQueryParam = (key: string) => {
    const url = new URL(window.location.href)
    url.searchParams.delete(key)
    window.location.href = url.pathname + (url.search ? url.search : '') + url.hash
  }

  if (preview === 'loobox') {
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

  if (preview === 'wager-market') {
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

  if (preview === 'roulette') {
    return (
      <div
        style={{
          width: '100vw',
          height: '100dvh',
          overflow: 'auto',
          background: '#070707'
        }}
      >
        <Suspense fallback={null}>
          <RouletteLabPreview onBack={() => clearQueryParam('preview')} />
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
