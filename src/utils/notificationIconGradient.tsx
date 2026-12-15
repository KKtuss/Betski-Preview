/** Shared SVG paint for notification glyph icons (matches `--gradient-card-header`). */
export const NOTIF_ICON_STROKE = 'url(#notifSunsetStroke)'

/** Mount once near notification UI so Lucide strokes can reference the gradient. */
export const NotificationIconGradientDefs = () => (
  <svg width={0} height={0} aria-hidden style={{ position: 'absolute', overflow: 'hidden' }}>
    <defs>
      <linearGradient id="notifSunsetStroke" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ff9966" />
        <stop offset="100%" stopColor="#ff5e62" />
      </linearGradient>
    </defs>
  </svg>
)
