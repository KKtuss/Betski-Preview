import { isBundledClipUrl } from '../data/localStemVideos'
import { extractInstagramMedia, extractTikTokVideoId, extractYoutubeVideoId, getInstagramEmbedUrl, getTikTokEmbedUrl, getYoutubeEmbedUrl } from './resolveContentLink'
import { getDisplayThumbnailUrl } from './thumbnailProxy'
import type { MediaSlide } from '../components/MediaCard'
import type { ContentPlatform } from './resolveContentLink'
import { detectContentPlatform } from './resolveContentLink'

export type EmbedTarget = {
  id: string
  kind: 'embed' | 'video'
  src: string
  platform: ContentPlatform
  poster: string
}

export const slideToEmbedTarget = (slide: MediaSlide | undefined | null): EmbedTarget | null => {
  if (!slide) return null
  const platform = slide.sourceUrl ? detectContentPlatform(slide.sourceUrl) : 'other'
  const poster = getDisplayThumbnailUrl(slide.thumbnailUrl)
  const bundled = isBundledClipUrl(slide.videoUrl)
    ? slide.videoUrl
    : isBundledClipUrl(slide.legacyMp4)
      ? slide.legacyMp4
      : null
  if (bundled) {
    return { id: slide.id, kind: 'video', src: bundled, platform: 'other', poster }
  }
  const videoSrc = slide.legacyMp4 ?? slide.videoUrl

  if (platform === 'tiktok' && slide.sourceUrl) {
    const id = extractTikTokVideoId(slide.sourceUrl)
    if (id) {
      return {
        id: slide.id,
        kind: 'embed',
        src: getTikTokEmbedUrl(id, { muted: true, autoplay: true }),
        platform,
        poster
      }
    }
  }
  if (platform === 'youtube' && slide.sourceUrl) {
    const id = extractYoutubeVideoId(slide.sourceUrl)
    if (id) {
      return {
        id: slide.id,
        kind: 'embed',
        src: getYoutubeEmbedUrl(id, { muted: true, autoplay: true }),
        platform,
        poster
      }
    }
  }
  if (platform === 'instagram' && slide.sourceUrl) {
    const media = extractInstagramMedia(slide.sourceUrl)
    if (media) {
      return {
        id: slide.id,
        kind: 'embed',
        src: getInstagramEmbedUrl(media),
        platform,
        poster
      }
    }
  }
  if (videoSrc) {
    return { id: slide.id, kind: 'video', src: videoSrc, platform, poster }
  }
  return null
}

export const postToTikTokPlayer = (
  iframe: HTMLIFrameElement | null,
  type: 'play' | 'pause' | 'unMute' | 'mute' | 'seekTo',
  value?: number
) => {
  iframe?.contentWindow?.postMessage(
    {
      type,
      value: type === 'seekTo' ? (value ?? 0) : undefined,
      'x-tiktok-player': true
    },
    '*'
  )
}

export const postToYoutubePlayer = (
  iframe: HTMLIFrameElement | null,
  func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute' | 'seekTo',
  args: unknown[] = []
) => {
  iframe?.contentWindow?.postMessage(
    JSON.stringify({ event: 'command', func, args }),
    '*'
  )
}
