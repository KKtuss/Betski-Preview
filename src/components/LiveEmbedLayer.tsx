import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MediaSlide } from './MediaCard'
import {
  postToTikTokPlayer,
  postToYoutubePlayer,
  slideToEmbedTarget,
  type EmbedTarget
} from '../utils/embedTarget'
import { NO_MEDIA } from '../utils/perfFlags'
import { getDisplayThumbnailUrl } from '../utils/thumbnailProxy'
import './VideoCard.css'

type LiveEmbedLayerProps = {
  slide: MediaSlide
  warmSlide?: MediaSlide | null
  parked: boolean
  soundEnabled: boolean
}

const pauseSlot = (iframe: HTMLIFrameElement | null, platform: EmbedTarget['platform']) => {
  if (platform === 'youtube') {
    postToYoutubePlayer(iframe, 'pauseVideo')
    postToYoutubePlayer(iframe, 'mute')
    return
  }
  postToTikTokPlayer(iframe, 'pause')
  postToTikTokPlayer(iframe, 'mute')
}

const playMuted = (iframe: HTMLIFrameElement | null, platform: EmbedTarget['platform']) => {
  if (platform === 'youtube') {
    postToYoutubePlayer(iframe, 'mute')
    postToYoutubePlayer(iframe, 'playVideo')
    return
  }
  postToTikTokPlayer(iframe, 'mute')
  postToTikTokPlayer(iframe, 'play')
}

/**
 * Two persistent iframes. Hop is CSS-only (no src / play / pause).
 * The spare slot warms the next market while idle so land can promote a
 * player that's already decoding.
 */
const LiveEmbedLayer = ({
  slide,
  warmSlide,
  parked,
  soundEnabled
}: LiveEmbedLayerProps) => {
  const settledSlideRef = useRef(slide)
  if (!parked) settledSlideRef.current = slide

  const loadTarget = slideToEmbedTarget(settledSlideRef.current)
  const idleWarm = slideToEmbedTarget(warmSlide)
  const [front, setFront] = useState<0 | 1>(0)
  const [slots, setSlots] = useState<[string, string]>(['', ''])
  const [slotMeta, setSlotMeta] = useState<[EmbedTarget | null, EmbedTarget | null]>([null, null])
  const readySrcs = useRef(new Set<string>())
  const [, bumpReady] = useState(0)
  const iframe0 = useRef<HTMLIFrameElement>(null)
  const iframe1 = useRef<HTMLIFrameElement>(null)
  const iframeRefs = [iframe0, iframe1] as const
  const videoRef = useRef<HTMLVideoElement>(null)
  const soundRef = useRef(soundEnabled)
  soundRef.current = soundEnabled
  const frontRef = useRef(front)
  frontRef.current = front
  const slotsRef = useRef(slots)
  slotsRef.current = slots
  const parkedRef = useRef(parked)
  parkedRef.current = parked

  const desiredSrc = !NO_MEDIA && loadTarget?.kind === 'embed' ? loadTarget.src : ''
  const poster = getDisplayThumbnailUrl(loadTarget?.poster || slide.thumbnailUrl)
  const platform = loadTarget?.platform ?? 'other'
  const isVideo = loadTarget?.kind === 'video'
  const isReady = Boolean(desiredSrc && readySrcs.current.has(desiredSrc))

  const markReady = (src: string) => {
    if (!src || readySrcs.current.has(src)) return
    readySrcs.current.add(src)
    if (!parkedRef.current) bumpReady((n) => n + 1)
  }

  const assignSrc = (src: string, meta: EmbedTarget) => {
    if (parkedRef.current) return
    setSlots((prev) => {
      if (prev[0] === src || prev[1] === src) return prev
      const back: 0 | 1 = frontRef.current === 0 ? 1 : 0
      const next: [string, string] = [prev[0], prev[1]]
      next[back] = src
      return next
    })
    setSlotMeta((prev) => {
      if (prev[0]?.src === src || prev[1]?.src === src) return prev
      const back: 0 | 1 = frontRef.current === 0 ? 1 : 0
      const next: [EmbedTarget | null, EmbedTarget | null] = [prev[0], prev[1]]
      next[back] = meta
      return next
    })
  }

  useLayoutEffect(() => {
    if (parked || !desiredSrc) return
    if (slots[0] === desiredSrc) {
      if (front !== 0) setFront(0)
    } else if (slots[1] === desiredSrc) {
      if (front !== 1) setFront(1)
    } else if (loadTarget) {
      assignSrc(desiredSrc, loadTarget)
    }
  }, [parked, desiredSrc, slots, front, loadTarget])

  useEffect(() => {
    if (parked || !idleWarm || idleWarm.kind !== 'embed') return
    if (idleWarm.src === slots[0] || idleWarm.src === slots[1]) return
    const t = window.setTimeout(() => assignSrc(idleWarm.src, idleWarm), 160)
    return () => window.clearTimeout(t)
  }, [idleWarm?.src, parked, slots, desiredSrc])

  // Parked: pause only the outgoing front. Never pause the warm slot, never
  // retarget src, never postMessage the incoming player.
  useEffect(() => {
    if (isVideo) return
    const iframe = iframeRefs[front].current
    const meta = slotMeta[front]
    if (!iframe || !meta) return
    if (parked) {
      pauseSlot(iframe, meta.platform)
      return
    }
    playMuted(iframe, meta.platform)
    if (soundRef.current) {
      if (meta.platform === 'youtube') postToYoutubePlayer(iframe, 'unMute')
      else postToTikTokPlayer(iframe, 'unMute')
    }
  }, [parked, front, isVideo])

  useEffect(() => {
    if (isVideo || parked) return
    const back: 0 | 1 = front === 0 ? 1 : 0
    const iframe = iframeRefs[back].current
    const meta = slotMeta[back]
    if (!iframe || !meta) return
    const t1 = window.setTimeout(() => playMuted(iframe, meta.platform), 120)
    const t2 = window.setTimeout(() => playMuted(iframe, meta.platform), 500)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [front, slots, parked, isVideo, slotMeta])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.data?.['x-tiktok-player']) return
      if (event.data.type !== 'onStateChange' || event.data.value !== 1) return
      const current = slotsRef.current
      ;([0, 1] as const).forEach((i) => {
        if (event.source === iframeRefs[i].current?.contentWindow && current[i]) {
          markReady(current[i])
        }
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (isVideo || parked) return
    const timers: number[] = []
    ;([0, 1] as const).forEach((i) => {
      const meta = slotMeta[i]
      if (!meta || (meta.platform !== 'youtube' && meta.platform !== 'instagram')) return
      if (!slots[i]) return
      timers.push(window.setTimeout(() => markReady(slots[i]), 400))
    })
    return () => {
      for (const t of timers) window.clearTimeout(t)
    }
  }, [slots, slotMeta, parked, isVideo])

  useEffect(() => {
    if (parked || isVideo) return
    const iframe = iframeRefs[front].current
    const meta = slotMeta[front]
    if (!iframe || !meta) return
    if (meta.platform === 'youtube') {
      postToYoutubePlayer(iframe, soundEnabled ? 'unMute' : 'mute')
    } else {
      postToTikTokPlayer(iframe, soundEnabled ? 'unMute' : 'mute')
    }
  }, [soundEnabled, front, parked, isVideo, slotMeta])

  useEffect(() => {
    const el = videoRef.current
    if (!el || !isVideo || !loadTarget) return
    if (parked) {
      el.pause()
      return
    }
    el.muted = !soundEnabled
    void el.play().catch(() => undefined)
  }, [isVideo, loadTarget, parked, soundEnabled, desiredSrc])

  if (NO_MEDIA || !loadTarget) return null

  const platformClass =
    platform === 'tiktok'
      ? ' media-card--tiktok'
      : platform === 'youtube'
        ? ' media-card--youtube'
        : platform === 'instagram'
          ? ' media-card--instagram'
          : ''

  return (
    <div
      className={`video-live-embed${parked ? ' is-parked' : ''}${platformClass}`}
      aria-hidden
    >
      {isVideo ? (
        <video
          ref={videoRef}
          className="video-element"
          src={loadTarget.src}
          poster={poster || undefined}
          loop
          playsInline
          muted={!soundEnabled}
          preload="auto"
        />
      ) : (
        ([0, 1] as const).map((i) =>
          slots[i] ? (
            <iframe
              key={`slot-${i}`}
              ref={iframeRefs[i]}
              className={`media-embed video-live-embed-slot${i === front ? ' is-front' : ' is-back'}`}
              src={slots[i]}
              title=""
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              tabIndex={-1}
            />
          ) : null
        )
      )}
      {!isVideo && !isReady && poster ? (
        <div
          className="media-boot-veil"
          style={{ backgroundImage: `url(${poster})` }}
        />
      ) : null}
    </div>
  )
}

export default LiveEmbedLayer
