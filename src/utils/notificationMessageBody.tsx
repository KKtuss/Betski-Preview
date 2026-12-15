import type { AppNotification } from '../types/notifications'

/** Group chats use the chat title as the notification title and carry the sender on `actorHandle`. */
export const isGroupMessageNotification = (notification: AppNotification): boolean =>
  notification.category === 'messages' &&
  Boolean(notification.actorHandle) &&
  notification.actorHandle !== notification.title

const TRACKED_TRADE_TITLE = /^(.+?) bought (YES|NO)$/
const WAGER_FILL_FROM_OTHER = /^(.+?) took (YES|NO) on "(.+)" — (.+)$/
const WAGER_FILL_SELF = /^(YES|NO) on "(.+)" — (.+)$/

type SideToneProps = {
  actorClassName: string
  sideYesClassName: string
  sideNoClassName: string
}

type NotificationRichTitleProps = SideToneProps & {
  notification: AppNotification
}

type NotificationRichBodyProps = SideToneProps & {
  notification: AppNotification
}

/** Title line: tracked-trade side color only; otherwise plain white title. */
export const NotificationRichTitle = ({
  notification,
  sideYesClassName,
  sideNoClassName
}: NotificationRichTitleProps) => {
  if (notification.category === 'tracked_trades') {
    const match = notification.title.match(TRACKED_TRADE_TITLE)
    if (match) {
      const [, handle, side] = match
      const sideClass = side === 'YES' ? sideYesClassName : sideNoClassName
      return (
        <>
          {handle}
          {' bought '}
          <span className={sideClass}>{side}</span>
        </>
      )
    }
  }

  return <>{notification.title}</>
}

/** Body line: group sender lockup; wager-fill side color; tracked body stays muted. */
export const NotificationRichBody = ({
  notification,
  actorClassName,
  sideYesClassName,
  sideNoClassName
}: NotificationRichBodyProps) => {
  if (isGroupMessageNotification(notification) && notification.actorHandle) {
    return (
      <>
        <strong className={actorClassName}>{notification.actorHandle}</strong>
        {' : '}
        {notification.body}
      </>
    )
  }

  if (notification.category === 'wager_fills') {
    const fromOther = notification.body.match(WAGER_FILL_FROM_OTHER)
    if (fromOther) {
      const [, handle, side, market, amount] = fromOther
      const sideClass = side === 'YES' ? sideYesClassName : sideNoClassName
      return (
        <>
          {handle}
          {' took '}
          <span className={sideClass}>{side}</span>
          {' on "'}
          {market}
          {'" — '}
          {amount}
        </>
      )
    }

    const selfFill = notification.body.match(WAGER_FILL_SELF)
    if (selfFill) {
      const [, side, market, amount] = selfFill
      const sideClass = side === 'YES' ? sideYesClassName : sideNoClassName
      return (
        <>
          <span className={sideClass}>{side}</span>
          {' on "'}
          {market}
          {'" — '}
          {amount}
        </>
      )
    }
  }

  return <>{notification.body}</>
}
