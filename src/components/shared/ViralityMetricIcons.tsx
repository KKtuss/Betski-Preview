import { Eye, Heart, MessageCircle, Share2, type LucideIcon } from 'lucide-react'
import type { ViralityMetricKind, ViralityTrack } from '../../types/discovery'
import {
  VIRALITY_METRIC_KINDS,
  VIRALITY_METRIC_LABELS
} from '../../utils/viralityTrack'
import './ViralityMetricIcons.css'

const METRIC_ICONS: Record<ViralityMetricKind, LucideIcon> = {
  views: Eye,
  likes: Heart,
  shares: Share2,
  comments: MessageCircle
}

type ViralityMetricIconsProps = {
  metrics?: ViralityMetricKind[] | ViralityTrack | null
  size?: number
  className?: string
  /** When true, show all four even if the track lists a subset that equals combined. */
  showCombined?: boolean
}

const resolveKinds = (
  metrics: ViralityMetricIconsProps['metrics'],
  showCombined: boolean
): ViralityMetricKind[] => {
  if (!metrics) return []
  const list = Array.isArray(metrics) ? metrics : metrics.metrics ?? []
  if (list.length === 0) return showCombined ? [...VIRALITY_METRIC_KINDS] : []
  return VIRALITY_METRIC_KINDS.filter((m) => list.includes(m))
}

export const ViralityMetricIcons = ({
  metrics,
  size = 11,
  className = '',
  showCombined = true
}: ViralityMetricIconsProps) => {
  const kinds = resolveKinds(metrics, showCombined)
  if (kinds.length === 0) return null

  const label = kinds.map((k) => VIRALITY_METRIC_LABELS[k]).join(', ')

  return (
    <span
      className={`virality-metric-icons ${className}`.trim()}
      title={`Virality metrics: ${label}`}
      aria-label={`Virality metrics: ${label}`}
    >
      {kinds.map((kind) => {
        const Icon = METRIC_ICONS[kind]
        return (
          <span key={kind} className={`virality-metric-icons__item virality-metric-icons__item--${kind}`}>
            <Icon size={size} strokeWidth={2.4} aria-hidden />
          </span>
        )
      })}
    </span>
  )
}

export default ViralityMetricIcons
