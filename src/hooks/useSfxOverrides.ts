import { useEffect, useState } from 'react'
import {
  countSfxOverrides,
  getSfxOverridesState,
  hydrateSfxOverrides,
  subscribeSfxOverrides,
  type SfxOverridesState
} from '../audio/sfxOverrides'

const snapshot = (): SfxOverridesState => {
  const current = getSfxOverridesState()
  return { version: 1, slots: { ...current.slots } }
}

export const useSfxOverrides = () => {
  const [state, setState] = useState<SfxOverridesState>(snapshot)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    void hydrateSfxOverrides().then(() => {
      if (cancelled) return
      setState(snapshot())
      setReady(true)
    })
    const unsub = subscribeSfxOverrides(() => setState(snapshot()))
    return () => {
      cancelled = true
      unsub()
    }
  }, [])

  return { state, ready, count: Object.keys(state.slots).length }
}

export const useSfxOverrideCount = (): number => {
  const [count, setCount] = useState(() => countSfxOverrides())

  useEffect(() => {
    void hydrateSfxOverrides().then(() => setCount(countSfxOverrides()))
    return subscribeSfxOverrides(() => setCount(countSfxOverrides()))
  }, [])

  return count
}
