import { proxiedThumbnailUrl } from './thumbnailProxy'

export type LinkPreviewResult = {
  thumbnailUrl: string
  title?: string
  views?: number
  likes?: number
  saves?: number
  shares?: number
  comments?: number
  videoUrl?: string
  embedUrl?: string
  authorName?: string
  authorHandle?: string
  authorAvatarUrl?: string
}

type OembedResponse = {
  thumbnail_url?: string
  title?: string
  author_name?: string
  author_url?: string
}

type TikTokAuthor = {
  nickname?: string
  uniqueId?: string
  avatarMedium?: string
  avatarLarger?: string
  avatarThumb?: string
}

type TikTokStruct = {
  desc?: string
  id?: string
  author?: TikTokAuthor
  video?: {
    cover?: string
    originCover?: string
    dynamicCover?: string
    playAddr?: string
    downloadAddr?: string
  }
  stats?: Record<string, unknown>
  statsV2?: Record<string, unknown>
}

function parseStatValue(v: unknown): number | undefined {
  if (v == null || v === '') return undefined
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v)
  return Number.isFinite(n) ? n : undefined
}

function extractTikTokStats(
  struct: TikTokStruct,
  html?: string
): { playCount?: number; diggCount?: number; shareCount?: number; commentCount?: number; collectCount?: number } | undefined {
  const raw = struct.stats ?? struct.statsV2
  if (raw) {
    const playCount = parseStatValue(raw.playCount)
    const diggCount = parseStatValue(raw.diggCount)
    const shareCount = parseStatValue(raw.shareCount)
    const commentCount = parseStatValue(raw.commentCount)
    const collectCount = parseStatValue(raw.collectCount)
    if (playCount != null || diggCount != null || shareCount != null || commentCount != null || collectCount != null) {
      return { playCount, diggCount, shareCount, commentCount, collectCount }
    }
  }
  if (!html) return undefined
  const playCount = parseStatValue(html.match(/"playCount"\s*:\s*"?(\d+)"?/)?.[1])
  const diggCount = parseStatValue(html.match(/"diggCount"\s*:\s*"?(\d+)"?/)?.[1])
  const shareCount = parseStatValue(html.match(/"shareCount"\s*:\s*"?(\d+)"?/)?.[1])
  const commentCount = parseStatValue(html.match(/"commentCount"\s*:\s*"?(\d+)"?/)?.[1])
  const collectCount = parseStatValue(html.match(/"collectCount"\s*:\s*"?(\d+)"?/)?.[1])
  if (playCount != null || diggCount != null || shareCount != null || commentCount != null || collectCount != null) {
    return { playCount, diggCount, shareCount, commentCount, collectCount }
  }
  return undefined
}

function extractHandleFromUrl(url?: string): string | undefined {
  if (!url) return undefined
  const match = url.match(/tiktok\.com\/@([^/?#]+)/i)
  return match?.[1] ? decodeURIComponent(match[1]) : undefined
}

function extractTikTokAuthor(struct: TikTokStruct): {
  authorName?: string
  authorHandle?: string
  authorAvatarUrl?: string
} {
  const author = struct.author
  if (!author) return {}
  return {
    authorName: author.nickname || undefined,
    authorHandle: author.uniqueId || undefined,
    authorAvatarUrl: author.avatarMedium || author.avatarLarger || author.avatarThumb || undefined
  }
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

/** Instagram serves like and comment counts to link unfurlers, not to a normal browser. */
const UNFURL_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'

function extractYoutubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') return parsed.pathname.slice(1).split('/')[0] || null
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname.startsWith('/watch')) return parsed.searchParams.get('v')
      const parts = parsed.pathname.split('/').filter(Boolean)
      const si = parts.indexOf('shorts')
      if (si >= 0 && parts[si + 1]) return parts[si + 1]
      const ei = parts.indexOf('embed')
      if (ei >= 0 && parts[ei + 1]) return parts[ei + 1]
    }
  } catch { /* ignore */ }
  return null
}

async function fetchOembed(endpoint: string): Promise<OembedResponse | null> {
  try {
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json', 'User-Agent': 'BetskiUI/1.0' },
      signal: AbortSignal.timeout(8000)
    })
    if (!res.ok) return null
    return (await res.json()) as OembedResponse
  } catch {
    return null
  }
}

async function fetchPageHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000)
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

function extractOgMeta(html: string): OembedResponse | null {
  const image =
    html.match(/property=["']og:image(?::url)?["']\s+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/content=["']([^"']+)["']\s+property=["']og:image(?::url)?["']/i)?.[1]
  const title =
    html.match(/property=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/content=["']([^"']+)["']\s+property=["']og:title["']/i)?.[1]
  if (!image) return null
  return {
    thumbnail_url: decodeBasicEntities(image),
    title: title ? decodeBasicEntities(title) : undefined
  }
}

function extractTikTokVideoId(url: string): string | null {
  const videoMatch = url.match(/\/video\/(\d+)/)
  if (videoMatch) return videoMatch[1]
  const vMatch = url.match(/\/v\/(\d+)/)
  if (vMatch) return vMatch[1]
  try {
    const parsed = new URL(url)
    const fromQuery = parsed.searchParams.get('share_item_id') ?? parsed.searchParams.get('video_id')
    if (fromQuery && /^\d+$/.test(fromQuery)) return fromQuery
  } catch {
    // ignore
  }
  return null
}

function extractInstagramMedia(url: string): { id: string; kind: 'reel' | 'p' | 'tv' } | null {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '')
    if (host !== 'instagram.com' && host !== 'instagr.am') return null
    const parts = parsed.pathname.split('/').filter(Boolean)
    const kindIdx = parts.findIndex((p) =>
      ['reel', 'reels', 'p', 'tv'].includes(p.toLowerCase())
    )
    if (kindIdx < 0 || !parts[kindIdx + 1]) return null
    const rawKind = parts[kindIdx].toLowerCase()
    const id = parts[kindIdx + 1]
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return null
    const kind = rawKind === 'p' ? 'p' : rawKind === 'tv' ? 'tv' : 'reel'
    return { id, kind }
  } catch {
    return null
  }
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function readJsonCount(html: string, key: string): number | undefined {
  const match = html.match(new RegExp(`(?<![A-Za-z_])"${key}":(\\d+)`))
  if (!match) return undefined
  const n = Number(match[1])
  return Number.isFinite(n) ? n : undefined
}

function extractInstagramPublic(html: string): {
  likes?: number
  comments?: number
  authorHandle?: string
  title?: string
} {
  const countsHidden = /"like_and_view_counts_disabled":true/.test(html)
  const descriptionRaw =
    html.match(/property=["']og:description["']\s+content=["']([^"']*)["']/i)?.[1] ??
    html.match(/content=["']([^"']*)["']\s+property=["']og:description["']/i)?.[1]
  const description = descriptionRaw ? decodeBasicEntities(descriptionRaw) : ''
  const authorHandle =
    description.match(/-\s([A-Za-z0-9._]+)\s+on\s/)?.[1] ??
    html.match(/"ig_artist":\{"username":"([^"]+)"/)?.[1]
  const titleRaw =
    html.match(/property=["']og:title["']\s+content=["']([^"']*)["']/i)?.[1] ??
    html.match(/content=["']([^"']*)["']\s+property=["']og:title["']/i)?.[1]
  const title = titleRaw ? decodeBasicEntities(titleRaw) : undefined
  return {
    likes: countsHidden ? undefined : readJsonCount(html, 'like_count'),
    comments: readJsonCount(html, 'comment_count'),
    authorHandle,
    title
  }
}

async function fetchUnfurlHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UNFURL_UA, Accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000)
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

function getInstagramEmbedUrl(ref: { id: string; kind: 'reel' | 'p' | 'tv' }): string {
  return `https://www.instagram.com/${ref.kind}/${ref.id}/embed/`
}

function getTikTokEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({
    autoplay: '1',
    loop: '1',
    muted: '0',
    music_info: '0',
    description: '0',
    controls: '0',
    progress_bar: '0',
    play_button: '0',
    volume_control: '1',
    fullscreen_button: '0',
    timestamp: '0',
    rel: '0',
    closed_caption: '0',
    native_context_menu: '0'
  })
  return `https://www.tiktok.com/player/v1/${videoId}?${params.toString()}`
}

async function resolveTikTokCanonicalUrl(url: string): Promise<string> {
  const lower = url.toLowerCase()
  if (!lower.includes('vm.tiktok.com') && !lower.includes('/t/') && extractTikTokVideoId(url)) {
    // Strip tracking query/hash so TikTok oembed accepts the URL.
    try {
      const parsed = new URL(url)
      parsed.search = ''
      parsed.hash = ''
      return parsed.toString()
    } catch {
      return url
    }
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000)
    })
    const resolved = res.url || url
    try {
      const parsed = new URL(resolved)
      parsed.search = ''
      parsed.hash = ''
      return parsed.toString()
    } catch {
      return resolved
    }
  } catch {
    return url
  }
}

function extractTikTokFromPage(html: string): {
  thumb: OembedResponse
  stats?: ReturnType<typeof extractTikTokStats>
  author?: ReturnType<typeof extractTikTokAuthor>
  videoUrl?: string
  videoId?: string
} | null {
  const universalMatch = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/
  )
  if (universalMatch) {
    try {
      const data = JSON.parse(universalMatch[1]) as {
        __DEFAULT_SCOPE__?: { 'webapp.video-detail'?: { itemInfo?: { itemStruct?: TikTokStruct } } }
      }
      const struct = data.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct
      if (struct?.video) {
        const cover = struct.video.cover ?? struct.video.originCover ?? struct.video.dynamicCover
        const videoUrl = struct.video.playAddr ?? struct.video.downloadAddr
        if (cover) {
          return {
            thumb: { thumbnail_url: cover, title: struct.desc },
            stats: extractTikTokStats(struct, html),
            author: extractTikTokAuthor(struct),
            videoUrl: videoUrl || undefined,
            videoId: struct.id
          }
        }
      }
    } catch { /* try SIGI_STATE next */ }
  }

  const sigiMatch = html.match(/<script id="SIGI_STATE" type="application\/json">([\s\S]*?)<\/script>/)
  if (sigiMatch) {
    try {
      const sigi = JSON.parse(sigiMatch[1]) as {
        ItemModule?: Record<string, TikTokStruct & { video?: TikTokStruct['video']; desc?: string }>
      }
      const items = sigi.ItemModule ? Object.values(sigi.ItemModule) : []
      const item = items.find(i => i?.video?.cover || i?.video?.originCover)
      if (item?.video) {
        const cover = item.video.cover ?? item.video.originCover ?? item.video.dynamicCover
        if (cover) {
          return {
            thumb: { thumbnail_url: cover, title: item.desc },
            stats: extractTikTokStats(item, html),
            author: extractTikTokAuthor(item),
            videoUrl: item.video.playAddr ?? item.video.downloadAddr,
            videoId: item.id
          }
        }
      }
    } catch { /* fall through */ }
  }

  const scraped = extractTikTokStats({}, html)
  if (scraped?.playCount != null) {
    const og = extractOgMeta(html)
    if (og?.thumbnail_url) {
      return { thumb: og, stats: scraped }
    }
  }

  return null
}

async function fetchYoutubeStats(videoId: string): Promise<Pick<LinkPreviewResult, 'views' | 'likes' | 'shares'> | null> {
  const apiKey = process.env.YOUTUBE_API_KEY ?? process.env.VITE_YOUTUBE_API_KEY
  if (!apiKey) return null
  try {
    const endpoint =
      `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}` +
      `&part=statistics&key=${encodeURIComponent(apiKey)}`
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const data = (await res.json()) as {
      items?: { statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[]
    }
    const stats = data.items?.[0]?.statistics
    if (!stats) return null
    return {
      views: Number(stats.viewCount) || 0,
      likes: Number(stats.likeCount) || 0,
      shares: 0
    }
  } catch {
    return null
  }
}

function proxiedVideoUrl(original: string): string {
  if (!original || original.startsWith('/api/')) return original
  return `/api/video-proxy?url=${encodeURIComponent(original)}`
}

function withProxiedMedia(result: LinkPreviewResult): LinkPreviewResult {
  return {
    ...result,
    thumbnailUrl: proxiedThumbnailUrl(result.thumbnailUrl),
    authorAvatarUrl: result.authorAvatarUrl ? proxiedThumbnailUrl(result.authorAvatarUrl) : undefined,
    videoUrl: result.videoUrl ? proxiedVideoUrl(result.videoUrl) : undefined
  }
}

export async function resolveLinkPreview(targetUrl: string): Promise<LinkPreviewResult | null> {
  const encoded = encodeURIComponent(targetUrl)
  const lower = targetUrl.toLowerCase()

  if (lower.includes('youtube') || lower.includes('youtu.be')) {
    const videoId = extractYoutubeVideoId(targetUrl)
    if (videoId) {
      const ytStats = await fetchYoutubeStats(videoId)
      const ytOembed = await fetchOembed(`https://www.youtube.com/oembed?url=${encoded}&format=json`)
      return withProxiedMedia({
        thumbnailUrl: ytOembed?.thumbnail_url ?? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        title: ytOembed?.title,
        views: ytStats?.views,
        likes: ytStats?.likes,
        shares: ytStats?.shares,
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&controls=0&playsinline=1`
      })
    }
  }

  if (lower.includes('tiktok')) {
    const canonicalUrl = await resolveTikTokCanonicalUrl(targetUrl)
    const tiktokId =
      extractTikTokVideoId(canonicalUrl) ?? extractTikTokVideoId(targetUrl)

    const htmlPromise = fetchPageHtml(canonicalUrl)
    const oembedPromise = fetchOembed(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`
    )
    const [html, tiktokOembed] = await Promise.all([htmlPromise, oembedPromise])
    const parsed = html ? extractTikTokFromPage(html) : null

    const thumbUrl = parsed?.thumb.thumbnail_url ?? tiktokOembed?.thumbnail_url
    const og = html && !thumbUrl ? extractOgMeta(html) : null
    const s = parsed?.stats ?? (html ? extractTikTokStats({}, html) : undefined)
    const handle =
      parsed?.author?.authorHandle ||
      extractHandleFromUrl(tiktokOembed?.author_url) ||
      extractHandleFromUrl(canonicalUrl)

    if (thumbUrl || og?.thumbnail_url) {
      return withProxiedMedia({
        thumbnailUrl: thumbUrl ?? og?.thumbnail_url ?? '',
        title: parsed?.thumb.title ?? tiktokOembed?.title ?? og?.title,
        views: s?.playCount,
        likes: s?.diggCount,
        saves: s?.collectCount,
        shares: s?.shareCount,
        comments: s?.commentCount,
        authorName: parsed?.author?.authorName || tiktokOembed?.author_name || undefined,
        authorHandle: handle,
        authorAvatarUrl: parsed?.author?.authorAvatarUrl,
        videoUrl: parsed?.videoUrl,
        embedUrl: tiktokId ? getTikTokEmbedUrl(tiktokId) : undefined
      })
    }

    // Embed still works without a scrapeable cover — don't fake a picsum "thumb".
    if (tiktokId) {
      return {
        thumbnailUrl: '',
        embedUrl: getTikTokEmbedUrl(tiktokId),
        title: tiktokOembed?.title,
        authorName: tiktokOembed?.author_name || undefined,
        authorHandle: handle
      }
    }
  }

  if (lower.includes('instagram')) {
    const media = extractInstagramMedia(targetUrl)
    const html = (await fetchUnfurlHtml(targetUrl)) ?? (await fetchPageHtml(targetUrl))
    if (html) {
      const ogVideo =
        html.match(/property=["']og:video(?::url)?["']\s+content=["']([^"']+)["']/i)?.[1] ??
        html.match(/content=["']([^"']+)["']\s+property=["']og:video(?::url)?["']/i)?.[1]
      const og = extractOgMeta(html)
      const pub = extractInstagramPublic(html)
      const embedUrl = media ? getInstagramEmbedUrl(media) : undefined
      if (og?.thumbnail_url || embedUrl || pub.likes != null) {
        return withProxiedMedia({
          thumbnailUrl: og?.thumbnail_url ?? '',
          title: pub.title ?? og?.title,
          likes: pub.likes,
          comments: pub.comments,
          authorHandle: pub.authorHandle,
          // Prefer official embed in the feed (CDN MP4s expire / get blocked).
          embedUrl,
          videoUrl: ogVideo ? proxiedVideoUrl(ogVideo) : undefined
        })
      }
    }
    // Scrape blocked — embed still works in-browser when we have a shortcode.
    if (media) {
      return {
        thumbnailUrl: '',
        embedUrl: getInstagramEmbedUrl(media)
      }
    }
  }

  const noembed = await fetchOembed(`https://noembed.com/embed?url=${encoded}`)
  if (noembed?.thumbnail_url) {
    return withProxiedMedia({ thumbnailUrl: noembed.thumbnail_url, title: noembed.title })
  }

  return null
}

export async function fetchThumbnailBuffer(imgUrl: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cleaned = imgUrl.replace(/&amp;/g, '&')
  const parsed = new URL(cleaned)
  if (!['http:', 'https:'].includes(parsed.protocol)) return null

  const host = parsed.hostname.toLowerCase()
  const instagramCdn = host.includes('cdninstagram') || host.includes('fbcdn') || host.includes('instagram')
  const upstream = await fetch(cleaned, {
    headers: {
      'User-Agent': instagramCdn ? UNFURL_UA : BROWSER_UA,
      Referer: host.includes('tiktok')
        ? 'https://www.tiktok.com/'
        : instagramCdn
          ? 'https://www.instagram.com/'
          : parsed.origin + '/',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000)
  })

  if (!upstream.ok) return null

  const contentType = upstream.headers.get('content-type') ?? 'image/jpeg'
  if (!contentType.startsWith('image/')) return null
  const buffer = Buffer.from(await upstream.arrayBuffer())
  return { buffer, contentType }
}
