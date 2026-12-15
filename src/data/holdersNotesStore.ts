type HoldersNotesState = {
  version: 1
  theses: Record<string, string>
  liked: Record<string, true>
}

const STORAGE_KEY = 'betski-holders-notes-v1'
const EMPTY: HoldersNotesState = { version: 1, theses: {}, liked: {} }

type Listener = () => void
const listeners = new Set<Listener>()
const notify = () => listeners.forEach((fn) => fn())

let cached: HoldersNotesState | null = null

const load = (): HoldersNotesState => {
  if (cached) return cached
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as HoldersNotesState
      if (parsed?.version === 1 && parsed.theses && parsed.liked) {
        cached = parsed
        return parsed
      }
    }
  } catch {
    /* ignore */
  }
  cached = EMPTY
  return EMPTY
}

const save = (next: HoldersNotesState) => {
  cached = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  notify()
}

export const subscribeHoldersNotes = (fn: Listener) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const loadHoldersNotes = () => load()

export const getHolderThesis = (marketId: string): string => load().theses[marketId] ?? ''

export const setHolderThesis = (marketId: string, text: string) => {
  const trimmed = text.trim()
  const prev = load()
  const theses = { ...prev.theses }
  if (trimmed) theses[marketId] = trimmed
  else delete theses[marketId]
  save({ ...prev, theses })
}

export const isThesisLiked = (holderId: string): boolean => Boolean(load().liked[holderId])

export const toggleThesisLike = (holderId: string) => {
  const prev = load()
  const liked = { ...prev.liked }
  if (liked[holderId]) delete liked[holderId]
  else liked[holderId] = true
  save({ ...prev, liked })
}
