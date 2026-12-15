import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, type PanInfo } from 'framer-motion'
import { Bell, X } from 'lucide-react'
import { loadNotificationState, markNotificationRead, subscribeNotifications } from '../data/notificationStore'
import type { AppNotification } from '../types/notifications'
import { NOTIFICATION_CATEGORY_LABELS } from '../types/notifications'
import { useToastClickOutsideDismiss } from '../hooks/useToastClickOutsideDismiss'
import { useToastInteractionMode } from '../hooks/useToastInteractionMode'
import {
  dismissToast,
  enqueueToasts,
  getVisibleToasts,
  subscribeToastQueue
} from '../utils/notificationToastQueue'
import {
  shouldDismissToastSwipe,
  shouldSuppressToastTap
} from '../utils/notificationToastInteractions'
import { NotificationRichBody, NotificationRichTitle } from '../utils/notificationMessageBody'
import { NotificationIconGradientDefs, NOTIF_ICON_STROKE } from '../utils/notificationIconGradient'
import './NotificationToastStack.css'

type ToastItem = AppNotification & { toastKey: string }

type NotificationToastStackProps = {
  onOpenNotification: (notification: AppNotification) => void
}

const NotificationToastStack = ({ onOpenNotification }: NotificationToastStackProps) => {
  const interactionMode = useToastInteractionMode()
  const isMobile = interactionMode === 'mobile'
  const stackRef = useRef<HTMLDivElement>(null)
  const swipeDismissedRef = useRef<Set<string>>(new Set())
  const dragMovedRef = useRef(false)

  const [toasts, setToasts] = useState<ToastItem[]>(() =>
    getVisibleToasts().map((n) => ({ ...n, toastKey: n.id }))
  )
  const seenIdsRef = useRef<Set<string>>(new Set(loadNotificationState().notifications.map((n) => n.id)))

  const syncVisibleToasts = useCallback(() => {
    setToasts(getVisibleToasts().map((n) => ({ ...n, toastKey: n.id })))
  }, [])

  const dismiss = useCallback((id: string) => {
    dismissToast(id)
  }, [])

  const dismissAllVisible = useCallback(() => {
    getVisibleToasts().forEach((toast) => dismissToast(toast.id))
  }, [])

  const openToast = useCallback(
    (notification: AppNotification) => {
      markNotificationRead(notification.id)
      dismiss(notification.id)
      onOpenNotification(notification)
    },
    [dismiss, onOpenNotification]
  )

  useEffect(() => subscribeToastQueue(syncVisibleToasts), [syncVisibleToasts])

  useEffect(() => {
    return subscribeNotifications(() => {
      const { notifications } = loadNotificationState()
      const fresh = notifications
        .filter((n) => !seenIdsRef.current.has(n.id))
        .sort((a, b) => a.createdAt - b.createdAt)

      if (fresh.length === 0) return

      fresh.forEach((n) => seenIdsRef.current.add(n.id))
      enqueueToasts(fresh)
    })
  }, [])

  useToastClickOutsideDismiss({
    enabled: !isMobile,
    stackRef,
    hasToasts: toasts.length > 0,
    onDismissAll: dismissAllVisible
  })

  const handleSwipeEnd = useCallback(
    (toastId: string, info: PanInfo) => {
      if (!isMobile) return
      if (!shouldDismissToastSwipe(info)) return
      swipeDismissedRef.current.add(toastId)
      dismiss(toastId)
      window.setTimeout(() => swipeDismissedRef.current.delete(toastId), 0)
    },
    [dismiss, isMobile]
  )

  const handleToastClick = useCallback(
    (toast: AppNotification) => {
      if (dragMovedRef.current) {
        dragMovedRef.current = false
        return
      }
      if (shouldSuppressToastTap(swipeDismissedRef.current.has(toast.id))) return
      openToast(toast)
    },
    [openToast]
  )

  return (
    <div ref={stackRef} className="notif-toast-stack" aria-live="polite" aria-relevant="additions">
      <NotificationIconGradientDefs />
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.button
            key={toast.toastKey}
            type="button"
            className="notif-toast"
            data-category={toast.category}
            layout
            drag={isMobile ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            dragMomentum={false}
            onDrag={(_, info) => {
              if (Math.abs(info.offset.x) > 6) dragMovedRef.current = true
            }}
            onDragEnd={(_, info) => handleSwipeEnd(toast.id, info)}
            initial={{ opacity: 0, y: -72, x: 0 }}
            animate={{
              opacity: 1,
              y: 0,
              x: 0,
              transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
            }}
            exit={{
              opacity: 0,
              x: 160,
              y: 0,
              transition: { duration: 0.26, ease: [0.4, 0, 1, 1] }
            }}
            onClick={() => handleToastClick(toast)}
          >
            <span className="notif-toast-bar">
              <span className="notif-toast-kicker">{NOTIFICATION_CATEGORY_LABELS[toast.category]}</span>
              <span
                className="notif-toast-close"
                role="presentation"
                onClick={(e) => {
                  e.stopPropagation()
                  dismiss(toast.id)
                }}
              >
                <X size={12} />
              </span>
            </span>
            <span className="notif-toast-main">
              <span className={`notif-toast-icon${toast.imageUrl ? ' has-avatar' : ''}`} aria-hidden>
                {toast.imageUrl ? (
                  <img src={toast.imageUrl} alt="" />
                ) : (
                  <Bell size={22} strokeWidth={2} color={NOTIF_ICON_STROKE} />
                )}
              </span>
              <span className="notif-toast-copy">
                <span className="notif-toast-title">
                  <NotificationRichTitle
                    notification={toast}
                    actorClassName="notif-toast-actor"
                    sideYesClassName="notif-toast-side notif-toast-side--yes"
                    sideNoClassName="notif-toast-side notif-toast-side--no"
                  />
                </span>
                <span className="notif-toast-body">
                  <NotificationRichBody
                    notification={toast}
                    actorClassName="notif-toast-actor"
                    sideYesClassName="notif-toast-side notif-toast-side--yes"
                    sideNoClassName="notif-toast-side notif-toast-side--no"
                  />
                </span>
              </span>
            </span>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  )
}

export default NotificationToastStack
