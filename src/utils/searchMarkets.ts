import { buildMarketCatalog, type Market } from '../data/marketCatalog'
import {
  extractInstagramMedia,
  extractTikTokVideoId,
  extractYoutubeVideoId
} from './resolveContentLink'

const MAX_RESULTS = 8

const looksLikeVideoUrl = (raw: string): boolean => {
  const q = raw.trim().toLowerCase()
  if (!q) return false
  if (/^https?:\/\//i.test(q)) return true
  return (
    q.includes('tiktok.com') ||
    q.includes('vm.tiktok') ||
    q.includes('instagram.com') ||
    q.includes('instagr.am') ||
    q.includes('youtube.com') ||
    q.includes('youtu.be')
  )
}

/** Strip protocol, www, query, hash, trailing slash for fuzzy URL compare. */
export const normalizeVideoUrl = (raw: string): string | null => {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(withProtocol)
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
    const path = parsed.pathname.replace(/\/+$/, '') || ''
    return `${host}${path}`.toLowerCase()
  } catch {
    return trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split(/[?#]/)[0]
      .replace(/\/+$/, '')
      .toLowerCase()
  }
}

type VideoFingerprint = {
  normalized: string | null
  tiktokId: string | null
  youtubeId: string | null
  instagramId: string | null
}

const fingerprintUrl = (url: string): VideoFingerprint => ({
  normalized: normalizeVideoUrl(url),
  tiktokId: extractTikTokVideoId(url),
  youtubeId: extractYoutubeVideoId(url),
  instagramId: extractInstagramMedia(url)?.id ?? null
})

const fingerprintsMatch = (a: VideoFingerprint, b: VideoFingerprint): boolean => {
  if (a.tiktokId && b.tiktokId && a.tiktokId === b.tiktokId) return true
  if (a.youtubeId && b.youtubeId && a.youtubeId === b.youtubeId) return true
  if (a.instagramId && b.instagramId && a.instagramId === b.instagramId) return true
  if (a.normalized && b.normalized && a.normalized === b.normalized) return true
  return false
}

const marketSourceUrls = (market: Market): string[] => {
  const urls: string[] = []
  for (const preview of market.previews) {
    const src = preview.sourceUrl?.trim()
    if (src) urls.push(src)
  }
  if (market.legacyVideoUrl?.trim()) urls.push(market.legacyVideoUrl.trim())
  return urls
}

const marketMatchesVideo = (market: Market, queryFp: VideoFingerprint): boolean => {
  for (const url of marketSourceUrls(market)) {
    if (fingerprintsMatch(queryFp, fingerprintUrl(url))) return true
  }
  return false
}

const marketMatchesName = (market: Market, needle: string): boolean => {
  const fields = [market.name, market.question, market.creatorHandle]
  return fields.some((field) => field && field.toLowerCase().includes(needle))
}

/**
 * Live search over discovery markets and wagers.
 * - Name mode: substring match on name / question / creatorHandle
 * - Link mode: match any preview (or legacy) source URL for that video
 */
export const searchMarkets = (query: string): Market[] => {
  const trimmed = query.trim()
  if (!trimmed) return []

  const catalog = buildMarketCatalog().filter((m) => m.type !== 'legacy')

  if (looksLikeVideoUrl(trimmed)) {
    const queryFp = fingerprintUrl(trimmed)
    return catalog.filter((m) => marketMatchesVideo(m, queryFp)).slice(0, MAX_RESULTS)
  }

  const needle = trimmed.toLowerCase()
  return catalog.filter((m) => marketMatchesName(m, needle)).slice(0, MAX_RESULTS)
}
