import { useSyncExternalStore } from 'react'
import { loadSession, subscribeSession } from '../data/sessionStore'
import type { SessionState } from '../types/session'

export const useSession = (): SessionState =>
  useSyncExternalStore(subscribeSession, loadSession, loadSession)
