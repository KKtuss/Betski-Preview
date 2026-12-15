import { useMemo } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  MessageSquare,
  Newspaper,
  TrendingUp,
  Trophy,
  X,
  Zap
} from 'lucide-react'
import { useNotifications } from '../hooks/useNotifications'
import {
  clearNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from '../data/notificationStore'
import type { AppNotification, NotificationCategory } from '../types/notifications'
import { NOTIFICATION_CATEGORY_LABELS } from '../types/notifications'
import { NotificationRichBody, NotificationRichTitle } from '../utils/notificationMessageBody'
import { NotificationIconGradientDefs, NOTIF_ICON_STROKE } from '../utils/notificationIconGradient'
import './Panel.css'
import './NotificationCenterPanel.css'

const categoryIcon = (category: NotificationCategory) => {
  switch (category) {
    case 'messages':
      return MessageSquare
    case 'tracked_trades':
      return TrendingUp
    case 'market_resolution':
      return Trophy
    case 'wager_fills':
    case 'wager_promotions':
      return Zap
    case 'watchlist':
      return Bell
    case 'news':
      return Newspaper
  }
}

const formatTime = (ts: number) => {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

type NotificationCenterPanelProps = {
  onBack: () => void
  onOpenNotification: (notification: AppNotification) => void
  variant?: 'page' | 'popover'
}

const NotificationCenterPanel = ({
  onBack,
  onOpenNotification,
  variant = 'page'
}: NotificationCenterPanelProps) => {
  const isPopover = variant === 'popover'
  const state = useNotifications()

  const grouped = useMemo(() => {
    const today: AppNotification[] = []
    const earlier: AppNotification[] = []
    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)
    for (const n of state.notifications) {
      if (n.createdAt >= dayStart.getTime()) today.push(n)
      else earlier.push(n)
    }
    return { today, earlier }
  }, [state.notifications])

  const renderItem = (n: AppNotification) => {
    const Icon = categoryIcon(n.category)
    return (
      <button
        key={n.id}
        type="button"
        className={`notif-item${n.read ? '' : ' notif-item--unread'}`}
        data-category={n.category}
        onClick={() => {
          markNotificationRead(n.id)
          onOpenNotification(n)
        }}
      >
        <div className="notif-item-bar">
          <span className="notif-item-category">{NOTIFICATION_CATEGORY_LABELS[n.category]}</span>
          <span className="notif-item-time">{formatTime(n.createdAt)}</span>
          {!n.read && <span className="notif-item-dot" aria-label="Unread" />}
        </div>
        <div className="notif-item-main">
          <div className={`notif-item-icon${n.imageUrl ? ' has-avatar' : ''}`} aria-hidden>
            {n.imageUrl ? (
              <img src={n.imageUrl} alt="" className="notif-item-avatar" />
            ) : (
              <Icon size={22} strokeWidth={2} color={NOTIF_ICON_STROKE} />
            )}
          </div>
          <div className="notif-item-copy">
            <span className="notif-item-title">
              <NotificationRichTitle
                notification={n}
                actorClassName="notif-item-actor"
                sideYesClassName="notif-item-side notif-item-side--yes"
                sideNoClassName="notif-item-side notif-item-side--no"
              />
            </span>
            <p className="notif-item-text">
              <NotificationRichBody
                notification={n}
                actorClassName="notif-item-actor"
                sideYesClassName="notif-item-side notif-item-side--yes"
                sideNoClassName="notif-item-side notif-item-side--no"
              />
            </p>
          </div>
        </div>
      </button>
    )
  }

  return (
    <motion.div
      className={`panel notification-center${isPopover ? ' notification-center--popover' : ''}`}
      initial={isPopover ? { opacity: 0, y: -6, scale: 0.98 } : { opacity: 0, y: 8 }}
      animate={isPopover ? { opacity: 1, y: 0, scale: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <NotificationIconGradientDefs />
      <div className="panel-header notification-center-header">
        {!isPopover && (
          <button type="button" className="betski-back notification-back-btn" onClick={onBack} aria-label="Back">
            <ArrowLeft size={20} strokeWidth={2} />
          </button>
        )}
        <div className="notification-center-title">
          <span className="notification-center-wordmark">NOTIFICATIONS</span>
        </div>
        <div className="notification-center-actions">
          {state.notifications.length > 0 && (
            <>
              <button
                type="button"
                className="notification-action-btn"
                onClick={() => markAllNotificationsRead()}
                title="Mark all read"
                aria-label="Mark all read"
              >
                <CheckCheck size={15} />
              </button>
              <button
                type="button"
                className="notification-action-btn"
                onClick={() => clearNotifications()}
                title="Clear all"
                aria-label="Clear all"
              >
                Clear
              </button>
            </>
          )}
          {isPopover && (
            <button type="button" className="notification-close-btn" onClick={onBack} aria-label="Close">
              <X size={16} strokeWidth={2.25} />
            </button>
          )}
        </div>
      </div>

      <div className="panel-content notification-center-content">
        {state.notifications.length === 0 ? (
          <div className="notification-empty">
            <Bell size={32} strokeWidth={1.5} />
            <p>You're all caught up</p>
            <span>New alerts for messages, fills, and resolutions will show up here.</span>
          </div>
        ) : (
          <div className="notification-list">
            {grouped.today.length > 0 && (
              <section>
                <h3 className="notification-section-label">Today</h3>
                {grouped.today.map(renderItem)}
              </section>
            )}
            {grouped.earlier.length > 0 && (
              <section>
                <h3 className="notification-section-label">Earlier</h3>
                {grouped.earlier.map(renderItem)}
              </section>
            )}
          </div>
        )}
      </div>
    </motion.div>
  )
}

export default NotificationCenterPanel
