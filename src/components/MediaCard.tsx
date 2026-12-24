import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useReelStill } from '../utils/reelStill'
import {
  detectContentPlatform,
  getInstantEmbedUrl,
  resolveContentLink
} from '../utils/resolveContentLink'
import { slideToEmbedTarget, postToTikTokPlayer, postToYoutubePlayer } from '../utils/embedTarget'
import { getDisplayThumbnailUrl } from '../utils/thumbnailProxy'
import { isBundledClipUrl } from '../data/localStemVideos'
import { NO_MEDIA } from '../utils/perfFlags'
import './VideoCard.css'

export type MediaSlide = {
  id: string
  sourceUrl?: string
  thumbnailUrl?: string
  videoUrl?: string
  embedUrl?: string
  legacyMp4?: string
  title?: string
  views?: number
  likes?: number
  saves?: number
  shares?: number
  comments?: number
  authorName?: string
  authorHandle?: string
  authorAvatarUrl?: string
}

type MediaCardProps = {
  slide: MediaSlide
  isActive: boolean
  index: number
  currentIndex: number
  totalSlides: number
  soundEnabled?: boolean
  onSoundChange?: (enabled: boolean) => void
  onMediaResolved?: (id: string, patch: Partial<MediaSlide>) => void
  /** False during market hop — posters only. */
  allowLivePlayer?: boolean
}

/** iOS grants muted autoplay from the content attribute, not only the DOM property. */
export function applyClipMute(el: HTMLVideoElement, muted: boolean) {
  el.defaultMuted = muted
  el.muted = muted
  if (muted) el.setAttribute('muted', '')
  else el.removeAttribute('muted')
}

/** iOS keeps one playing video. Anything still decoding from the last bundle has to stop first. */
export function pauseSiblingClips(el: HTMLVideoElement) {
  const scope = el.closest('.video-container-wrapper') ?? el.ownerDocument
  scope.querySelectorAll('video').forEach((other) => {
    if (other !== el) other.pause()
  })
}

/** Kick playback under iOS rules: muted attr + playsinline, then play(); retry when data arrives. */
export function kickClipPlayback(el: HTMLVideoElement, muted: boolean): Promise<void> {
  el.playsInline = true
  el.setAttribute('playsinline', '')
  el.setAttribute('webkit-playsinline', '')
  applyClipMute(el, muted)
  pauseSiblingClips(el)
  return el.play().then(() => undefined)
}

const MediaCard = ({
  slide,
  isActive,
  index,
  currentIndex,
  totalSlides,
  soundEnabled = false,
  onSoundChange,
  onMediaResolved,
  allowLivePlayer = true
}: MediaCardProps) => {
  const videoRef = useRef<HTMLVideoElement | null>(null) as MutableRefObject<HTMLVideoElement | null>
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const soundRef = useRef(soundEnabled)
  soundRef.current = soundEnabled
  /** True once this player has been asked to leave the muted URL it was created with. */
  const embedSoundSent = useRef(false)
  const setVideoNode = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node
    if (!node) return
    // Attribute must exist before the first play(), or iOS treats the clip as audible and drops it.
    node.playsInline = true
    node.setAttribute('playsinline', '')
    node.setAttribute('webkit-playsinline', '')
    applyClipMute(node, !soundRef.current)
    node.autoplay = true
  }, [])
  const platform = slide.sourceUrl ? detectContentPlatform(slide.sourceUrl) : 'other'
  const instantEmbed = useMemo(
    () => slide.embedUrl ?? getInstantEmbedUrl(slide.sourceUrl),
    [slide.embedUrl, slide.sourceUrl]
  )
  const [resolved, setResolved] = useState<MediaSlide>(() => ({ ...slide, embedUrl: instantEmbed }))
  const [resolving, setResolving] = useState(false)
  const [posterFading, setPosterFading] = useState(false)
  const [letterbox, setLetterbox] = useState(false)

  useEffect(() => {
    setResolved({ ...slide, embedUrl: instantEmbed })
  }, [slide.id, slide.legacyMp4, slide.videoUrl, slide.embedUrl, slide.sourceUrl, instantEmbed])

  useEffect(() => {
    if (!isActive) return
    if (!resolved.sourceUrl) return
    if (resolving) return

    const needsMeta =
      (platform === 'tiktok' || platform === 'youtube' || platform === 'instagram') &&
      (!resolved.authorHandle || resolved.likes == null || !resolved.authorAvatarUrl)
    const needsThumb = !resolved.thumbnailUrl
    if (!needsMeta && !needsThumb) return

    let cancelled = false
    setResolving(true)
    resolveContentLink(resolved.sourceUrl)
      .then((data) => {
        if (cancelled) return
        const patch: Partial<MediaSlide> = {
          thumbnailUrl: data.thumbnailUrl || resolved.thumbnailUrl,
          videoUrl: isBundledClipUrl(resolved.videoUrl) ? resolved.videoUrl : (data.videoUrl ?? resolved.videoUrl),
          embedUrl: data.embedUrl ?? resolved.embedUrl ?? instantEmbed,
          title: data.title ?? resolved.title,
          views: data.views ?? resolved.views,
          likes: data.likes ?? resolved.likes,
          saves: data.saves ?? resolved.saves,
          shares: data.shares ?? resolved.shares,
          comments: data.comments ?? resolved.comments,
          authorName: data.authorName ?? resolved.authorName,
          authorHandle: data.authorHandle ?? resolved.authorHandle,
          authorAvatarUrl: data.authorAvatarUrl ?? resolved.authorAvatarUrl
        }
        setResolved((prev) => ({ ...prev, ...patch }))
        onMediaResolved?.(slide.id, patch)
      })
      .finally(() => {
        if (!cancelled) setResolving(false)
      })
    return () => {
      cancelled = true
    }
  }, [isActive, resolved.sourceUrl, slide.id, instantEmbed, platform])

  const target = useMemo(() => slideToEmbedTarget(resolved), [resolved])
  const livePlayer = !NO_MEDIA && allowLivePlayer && isActive
  const showVideo = livePlayer && target?.kind === 'video'
  const showEmbed = livePlayer && target?.kind === 'embed'

  // Keep the poster over cross-origin embeds until real playback. Fading on
  // rAF was revealing TikTok's cookie wall (and YT chrome) in every browser.
  useEffect(() => {
    if (!livePlayer) {
      setPosterFading(false)
      return
    }
    setPosterFading(false)

    if (showVideo) {
      const el = videoRef.current
      if (!el) return
      const reveal = () => setPosterFading(true)
      if (!el.paused && el.readyState >= 2) {
        reveal()
        return
      }
      el.addEventListener('playing', reveal)
      return () => el.removeEventListener('playing', reveal)
    }

    if (!showEmbed || !target) return
    const iframe = iframeRef.current

    if (target.platform === 'tiktok') {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe?.contentWindow) return
        if (!event.data?.['x-tiktok-player']) return
        if (event.data.type !== 'onStateChange' || event.data.value !== 1) return
        setPosterFading(true)
      }
      window.addEventListener('message', onMessage)
      return () => window.removeEventListener('message', onMessage)
    }

    const delay = target.platform === 'youtube' ? 700 : 400
    const t = window.setTimeout(() => setPosterFading(true), delay)
    return () => window.clearTimeout(t)
  }, [livePlayer, showVideo, showEmbed, target?.src, target?.platform, slide.id])

  useEffect(() => {
    if (!showEmbed || !target) return
    const iframe = iframeRef.current
    if (!iframe) return

    const kick = () => {
      // Players are created muted. Sending mute again pauses a clip that just loaded on iOS.
      if (target.platform === 'youtube') {
        postToYoutubePlayer(iframe, 'playVideo')
        if (soundRef.current) postToYoutubePlayer(iframe, 'unMute')
        return
      }
      postToTikTokPlayer(iframe, 'play')
      if (soundRef.current) postToTikTokPlayer(iframe, 'unMute')
    }

    const t1 = window.setTimeout(kick, 120)
    const t2 = window.setTimeout(kick, 500)
    const t3 = window.setTimeout(kick, 1200)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
    }
  }, [showEmbed, target?.src, target?.platform, slide.id])

  useEffect(() => {
    if (!showEmbed || !isActive || !target) return
    const iframe = iframeRef.current
    if (!iframe) return
    // A new bundle inherits the mute flag. Re-posting mute onto a player that
    // already loaded muted is what stalls the next clip on iPhone.
    if (!soundEnabled && !embedSoundSent.current) return
    embedSoundSent.current = soundEnabled
    if (target.platform === 'youtube') {
      postToYoutubePlayer(iframe, soundEnabled ? 'unMute' : 'mute')
    } else {
      postToTikTokPlayer(iframe, soundEnabled ? 'unMute' : 'mute')
    }
  }, [soundEnabled, showEmbed, isActive, target?.platform])

  useEffect(() => {
    const el = videoRef.current
    if (!el || !showVideo) {
      setLetterbox(false)
      return
    }
    const apply = () => {
      if (!el.videoWidth || !el.videoHeight) return
      const ratio = el.videoWidth / el.videoHeight
      const frame = 9 / 16
      setLetterbox(Math.abs(ratio - frame) / frame > 0.08)
    }
    if (el.readyState >= 1) apply()
    else setLetterbox(false)
    el.addEventListener('loadedmetadata', apply)
    return () => el.removeEventListener('loadedmetadata', apply)
  }, [showVideo, target?.src])

  useEffect(() => {
    const el = videoRef.current
    if (!el || !showVideo) return
    let cancelled = false
    const kick = () => {
      if (cancelled) return
      void kickClipPlayback(el, !soundRef.current).catch(() => undefined)
    }
    kick()
    el.addEventListener('loadeddata', kick)
    el.addEventListener('canplay', kick)
    // Safari sometimes drops the first muted play before bytes arrive.
    const t1 = window.setTimeout(kick, 80)
    const t2 = window.setTimeout(kick, 400)
    const t3 = window.setTimeout(kick, 1200)
    return () => {
      cancelled = true
      el.removeEventListener('loadeddata', kick)
      el.removeEventListener('canplay', kick)
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
      el.pause()
    }
  }, [showVideo, target?.src])

  useEffect(() => {
    const el = videoRef.current
    if (!el || !showVideo) return
    applyClipMute(el, !soundEnabled)
    if (!el.paused) return
    void kickClipPlayback(el, !soundEnabled).catch(() => undefined)
  }, [soundEnabled, showVideo])

  const distanceFromActive = index - currentIndex
  const isToTheRight = distanceFromActive > 0
  let zIndexValue = 1
  if (isActive) zIndexValue = totalSlides + 10
  else if (isToTheRight) zIndexValue = totalSlides - distanceFromActive
  else zIndexValue = 1

  const poster = getDisplayThumbnailUrl(target?.poster || resolved.thumbnailUrl)
  // Instagram's preview image has a play glyph in the middle. A missing
  // thumbnail (picsum never resolved) has nothing else to show. A frame from
  // the local clip covers both.
  const bundledClip = resolved.videoUrl && isBundledClipUrl(resolved.videoUrl) ? resolved.videoUrl : null
  const reelFrame = bundledClip && (platform === 'instagram' || !poster) ? bundledClip : null
  const reelStill = useReelStill(reelFrame)
  const posterImage = reelFrame ? reelStill : poster
  const embedPlatformClass =
    showEmbed && target?.platform === 'tiktok'
      ? ' media-card--tiktok'
      : showEmbed && target?.platform === 'youtube'
        ? ' media-card--youtube'
        : showEmbed && target?.platform === 'instagram'
          ? ' media-card--instagram'
          : ''

  return (
    <div
      className={`video-card media-card${isActive ? ' active' : ''}${embedPlatformClass}${posterFading ? ' is-poster-fading' : ''}${letterbox ? ' is-letterbox' : ''}`}
      style={{ zIndex: zIndexValue }}
      onClick={() => {
        const el = videoRef.current
        if (!soundEnabled) {
          onSoundChange?.(true)
          // Same tap that unmutes must call play() — iOS will not honor the later effect.
          if (el) void kickClipPlayback(el, false).catch(() => undefined)
          return
        }
        if (el?.paused) void kickClipPlayback(el, !soundEnabled).catch(() => undefined)
      }}
    >
      {letterbox && posterImage ? (
        <div className="media-poster-fill" style={{ backgroundImage: `url(${posterImage})` }} />
      ) : null}
      <div
        className="media-poster"
        style={posterImage ? { backgroundImage: `url(${posterImage})` } : undefined}
      />
      {showVideo && target ? (
        <video
          ref={setVideoNode}
          className={`video-element${letterbox ? ' is-letterbox' : ''}`}
          src={target.src}
          poster={posterImage || undefined}
          loop
          playsInline
          muted={!soundEnabled}
          preload="auto"
          autoPlay
        />
      ) : null}
      {showEmbed && target ? (
        <iframe
          key={slide.id}
          ref={iframeRef}
          className="media-embed"
          src={target.src}
          title="Social video"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          scrolling="no"
          style={{ pointerEvents: 'none' }}
          tabIndex={-1}
        />
      ) : null}
    </div>
  )
}

export default MediaCard
