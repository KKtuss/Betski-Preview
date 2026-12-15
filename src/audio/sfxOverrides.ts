import { DEFAULT_SFX_SRC, SFX_IDS, type SfxId } from './sfxCatalog'

const STORAGE_KEY = 'betski-sfx-overrides-v1'
const DB_NAME = 'betski-sfx-overrides'
const DB_VERSION = 1
const STORE = 'uploads'

export type SfxSlotOverride =
  | { kind: 'file'; sfxId: SfxId }
  | { kind: 'upload'; name: string }

export type SfxOverridesState = {
  version: 1
  slots: Partial<Record<SfxId, SfxSlotOverride>>
}

type Listener = () => void

const listeners = new Set<Listener>()
const blobUrls = new Map<SfxId, string>()
let state: SfxOverridesState = { version: 1, slots: {} }
let hydrated = false
let hydratePromise: Promise<void> | null = null

const notify = () => {
  listeners.forEach((fn) => fn())
}

const emptyState = (): SfxOverridesState => ({ version: 1, slots: {} })

const isSfxId = (value: unknown): value is SfxId =>
  typeof value === 'string' && (SFX_IDS as string[]).includes(value)

const parseState = (raw: string | null): SfxOverridesState => {
  if (!raw) return emptyState()
  try {
    const parsed = JSON.parse(raw) as SfxOverridesState
    if (!parsed || parsed.version !== 1 || typeof parsed.slots !== 'object' || parsed.slots == null) {
      return emptyState()
    }
    const slots: SfxOverridesState['slots'] = {}
    for (const id of SFX_IDS) {
      const slot = parsed.slots[id]
      if (!slot) continue
      if (slot.kind === 'file' && isSfxId(slot.sfxId) && slot.sfxId !== id) {
        slots[id] = { kind: 'file', sfxId: slot.sfxId }
      } else if (slot.kind === 'upload' && typeof slot.name === 'string' && slot.name.length > 0) {
        slots[id] = { kind: 'upload', name: slot.name }
      }
    }
    return { version: 1, slots }
  } catch {
    return emptyState()
  }
}

const persistState = () => {
  if (typeof window === 'undefined') return
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

const revokeBlob = (id: SfxId) => {
  const url = blobUrls.get(id)
  if (!url) return
  URL.revokeObjectURL(url)
  blobUrls.delete(id)
}

const setBlob = (id: SfxId, blob: Blob) => {
  revokeBlob(id)
  blobUrls.set(id, URL.createObjectURL(blob))
}

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'))
  })

const idbGet = async (id: SfxId): Promise<Blob | null> => {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id)
      req.onsuccess = () => {
        const value = req.result
        resolve(value instanceof Blob ? value : null)
      }
      req.onerror = () => reject(req.error ?? new Error('indexedDB get failed'))
    })
  } finally {
    db.close()
  }
}

const idbPut = async (id: SfxId, blob: Blob): Promise<void> => {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const req = db.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, id)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error ?? new Error('indexedDB put failed'))
    })
  } finally {
    db.close()
  }
}

const idbDelete = async (id: SfxId): Promise<void> => {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const req = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error ?? new Error('indexedDB delete failed'))
    })
  } finally {
    db.close()
  }
}

const dropSlot = async (id: SfxId) => {
  revokeBlob(id)
  delete state.slots[id]
  try {
    await idbDelete(id)
  } catch {
    /* browser may block IDB in private mode */
  }
}

export const getSfxOverridesState = (): SfxOverridesState => state

export const countSfxOverrides = (): number => Object.keys(state.slots).length

export const getSfxSlotOverride = (id: SfxId): SfxSlotOverride | undefined => state.slots[id]

export const getResolvedSfxSrc = (id: SfxId): string => {
  const slot = state.slots[id]
  if (!slot) return DEFAULT_SFX_SRC[id]
  if (slot.kind === 'file') return DEFAULT_SFX_SRC[slot.sfxId]
  return blobUrls.get(id) ?? DEFAULT_SFX_SRC[id]
}

export const subscribeSfxOverrides = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const hydrateSfxOverrides = (): Promise<void> => {
  if (hydrated) return Promise.resolve()
  if (hydratePromise) return hydratePromise
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    hydrated = true
    return Promise.resolve()
  }

  hydratePromise = (async () => {
    state = parseState(localStorage.getItem(STORAGE_KEY))
    const missing: SfxId[] = []
    for (const id of SFX_IDS) {
      const slot = state.slots[id]
      if (!slot || slot.kind !== 'upload') continue
      try {
        const blob = await idbGet(id)
        if (!blob) {
          missing.push(id)
          continue
        }
        setBlob(id, blob)
      } catch {
        missing.push(id)
      }
    }
    if (missing.length > 0) {
      missing.forEach((id) => {
        revokeBlob(id)
        delete state.slots[id]
      })
      persistState()
    }
    hydrated = true
    notify()
  })().catch(() => {
    state = emptyState()
    hydrated = true
    notify()
  })

  return hydratePromise
}

export const setSfxFileOverride = async (id: SfxId, sourceId: SfxId): Promise<void> => {
  await hydrateSfxOverrides()
  if (sourceId === id) {
    await dropSlot(id)
  } else {
    revokeBlob(id)
    try {
      await idbDelete(id)
    } catch {
      /* ignore */
    }
    state.slots[id] = { kind: 'file', sfxId: sourceId }
  }
  persistState()
  notify()
}

export const setSfxUploadOverride = async (id: SfxId, file: File): Promise<void> => {
  await hydrateSfxOverrides()
  await idbPut(id, file)
  setBlob(id, file)
  state.slots[id] = { kind: 'upload', name: file.name }
  persistState()
  notify()
}

export const clearSfxOverride = async (id: SfxId): Promise<void> => {
  await hydrateSfxOverrides()
  if (!state.slots[id]) return
  await dropSlot(id)
  persistState()
  notify()
}

export const resetSfxOverrides = async (): Promise<void> => {
  await hydrateSfxOverrides()
  for (const id of SFX_IDS) {
    if (state.slots[id]) await dropSlot(id)
  }
  state = emptyState()
  persistState()
  notify()
}

// ---------------------------------------------------------------------------
// Per-sound volume overrides (localStorage only — no IDB needed)
// ---------------------------------------------------------------------------

const VOLUME_OVERRIDE_KEY = 'betski-sfx-volume-v1'

let volumeOverrides: Partial<Record<SfxId, number>> = (() => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(VOLUME_OVERRIDE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Partial<Record<SfxId, number>> = {}
    for (const id of SFX_IDS) {
      const val = (parsed as Record<string, unknown>)[id]
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 1) result[id] = val
    }
    return result
  } catch {
    return {}
  }
})()

const persistVolumeOverrides = () => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(VOLUME_OVERRIDE_KEY, JSON.stringify(volumeOverrides))
  } catch { /* ignore quota / private mode */ }
}

export const getSfxVolumeOverride = (id: SfxId): number | undefined => volumeOverrides[id]

export const getAllVolumeOverrides = (): Partial<Record<SfxId, number>> => ({ ...volumeOverrides })

export const setSfxVolumeOverride = (id: SfxId, volume: number): void => {
  volumeOverrides[id] = Math.max(0, Math.min(1, volume))
  persistVolumeOverrides()
  notify()
}

export const clearSfxVolumeOverride = (id: SfxId): void => {
  delete volumeOverrides[id]
  persistVolumeOverrides()
  notify()
}

export const resetAllVolumeOverrides = (): void => {
  volumeOverrides = {}
  persistVolumeOverrides()
  notify()
}
