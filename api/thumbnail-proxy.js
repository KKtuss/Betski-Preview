import { fetchThumbnailBuffer } from '../lib/linkPreviewCore.js'

/** Vercel serverless handler — proxies hotlink-blocked CDN thumbnails (TikTok, IG, etc.). */
export default async function handler(req, res) {
  const method = req.method || 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    res.status(405).end('Method not allowed')
    return
  }

  const raw = req.query?.url
  const imgUrl = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw[0] : undefined
  if (!imgUrl) {
    res.status(400).end('Missing url')
    return
  }

  try {
    const fetched = await fetchThumbnailBuffer(imgUrl)
    if (!fetched) {
      res.status(502).end('Upstream fetch failed')
      return
    }

    const body = Buffer.from(fetched.buffer)
    const contentType = fetched.contentType?.startsWith('image/') ? fetched.contentType : 'image/jpeg'
    res.statusCode = 200
    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Length', String(body.length))
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800')
    if (method === 'HEAD') {
      res.end()
      return
    }
    res.end(body)
  } catch {
    res.status(502).end('Thumbnail proxy error')
  }
}
