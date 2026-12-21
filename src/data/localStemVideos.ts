/**
 * Preset clips live in Stems/Videos/<bundle>/.
 * One folder per content bundle. Drop a new folder in to add a bundle.
 * Playback matches a TikTok id (`…_<id>.mp4`), an Instagram shortcode (`<code>.mp4`),
 * or a numbered slot (`1.mp4`, `2.mp4`, …).
 */
const stemUrls = import.meta.glob('../../Stems/Videos/**/*.mp4', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

/** New URL each dev reload so a replaced mp4 is not stuck on the previous file. */
const clipRev = import.meta.env.DEV ? String(Date.now()) : ''

function freshClipUrl(url: string): string {
  if (!clipRev) return url
  return `${url}${url.includes('?') ? '&' : '?'}v=${clipRev}`
}

const byVideoId = new Map<string, string>()
/** Instagram reel file named with the shortcode: `Crane/DaYHuCoq6qB.mp4`. */
const byShortcode = new Map<string, string>()
/** Numbered files in a bundle folder: `Pord/1.mp4` is slot 1. */
const bySlot = new Map<string, string>()
for (const [path, url] of Object.entries(stemUrls)) {
  if (typeof url !== 'string') continue
  const served = freshClipUrl(url)
  const normalized = path.replace(/\\/g, '/')
  const id = normalized.match(/_(\d+)\.mp4$/)?.[1]
  if (id) byVideoId.set(id, served)
  const stem = normalized.match(/\/([^/]+)\.mp4$/)?.[1]
  if (stem && !/^\d+$/.test(stem)) byShortcode.set(stem, served)
  const slot = normalized.match(/\/Videos\/([^/]+)\/(\d+)\.mp4$/)
  if (slot) bySlot.set(`${slot[1]}/${Number(slot[2])}`, served)
}

/** `index` is 1-based, matching `1.mp4`, `2.mp4`, … in the bundle folder. */
export function localBundleClipUrl(folder: string, index: number): string | undefined {
  return bySlot.get(`${folder}/${index}`)
}

export function localStemVideoUrl(sourceUrl?: string | null): string | undefined {
  if (!sourceUrl) return undefined
  const id = sourceUrl.match(/\/video\/(\d+)/)?.[1]
  if (id) {
    const byId = byVideoId.get(id)
    if (byId) return byId
  }
  const shortcode = sourceUrl.match(/instagram\.com\/(?:reel|p)\/([^/?#]+)/i)?.[1]
  if (shortcode) return byShortcode.get(shortcode)
  return undefined
}

/** Prefer a fresh local file over a catalog URL that was saved before the mp4 was replaced. */
export function resolveLocalClip(sourceUrl?: string | null, videoUrl?: string | null): string | undefined {
  const fromSource = localStemVideoUrl(sourceUrl)
  if (fromSource) return fromSource
  if (!videoUrl) return undefined
  const slot = videoUrl.replace(/\\/g, '/').match(/\/Videos\/([^/?]+)\/(\d+)\.mp4/)
  if (slot) return localBundleClipUrl(slot[1], Number(slot[2])) ?? videoUrl
  return videoUrl
}

/**
 * First-party file URL. Dev serves `/Stems/Videos/…`. The production build uses
 * `base: './'`, so Vite turns those into `new URL('…mp4', import.meta.url).href`
 * — an absolute URL on this site. Remote pages and the video proxy stay embeds.
 */
export function isBundledClipUrl(url?: string | null): boolean {
  if (!url) return false
  let parsed: URL
  try {
    parsed = new URL(url, typeof window !== 'undefined' ? window.location.href : 'http://localhost/')
  } catch {
    return false
  }
  if (parsed.pathname.startsWith('/api/')) return false
  if (!/^https?:\/\//i.test(url)) return true
  if (typeof window === 'undefined') return false
  return parsed.origin === window.location.origin
}
