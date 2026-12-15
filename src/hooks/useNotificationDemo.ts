import { useEffect } from 'react'
import { isDemoAlertsEnabled } from '../data/notificationStore'
import { fireDemoNotification } from '../utils/notificationDemo'
import { useNotifications } from './useNotifications'
import { useSession } from './useSession'

const INTERVAL_MS = 60_000

/**
 * Periodically emits demo notifications while the app is open.
 * Controlled by Profile → Push & alerts → Live demo alerts.
 * Skips an on-load burst so opening the app stays quiet.
 */
export const useNotificationDemo = () => {
  const { demoAlertsEnabled } = useNotifications()
  const session = useSession()
  const isGuest = session.status !== 'authenticated'

  useEffect(() => {
    if (isGuest || !isDemoAlertsEnabled()) return

    const interval = window.setInterval(() => {
      if (isDemoAlertsEnabled()) fireDemoNotification()
    }, INTERVAL_MS)

    return () => {
      window.clearInterval(interval)
    }
  }, [demoAlertsEnabled, isGuest])
}
