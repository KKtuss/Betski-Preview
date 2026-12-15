import { createHmac } from 'crypto'
import type { IncomingMessage } from 'http'
import { loadEnv, type Connect, type Plugin } from 'vite'

const SIGN_PATH = '/moonpay-sign'
const ALLOWED_HOSTS = new Set(['buy.moonpay.com', 'buy-sandbox.moonpay.com'])

const json = (res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s: string) => void }, status: number, body: unknown) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const readJsonBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })

const signQuery = (url: string, secret: string) => {
  const parsed = new URL(url)
  if (!ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error('Unsupported MoonPay host')
  }
  return createHmac('sha256', secret).update(parsed.search).digest('base64')
}

export const moonpaySignPlugin = (): Plugin => ({
  name: 'moonpay-sign',
  configureServer(server) {
    const env = loadEnv(server.config.mode, process.cwd(), '')
    const secret = (env.MOONPAY_SECRET_KEY || process.env.MOONPAY_SECRET_KEY || '').trim()

    const middleware: Connect.NextHandleFunction = async (req, res, next) => {
      const path = req.url?.split('?')[0]
      if (path !== SIGN_PATH) return next()

      if (req.method === 'GET' || req.method === 'HEAD') {
        json(res, 200, { enabled: Boolean(secret) })
        return
      }

      if (req.method !== 'POST') {
        json(res, 405, { error: 'Method not allowed' })
        return
      }

      if (!secret) {
        json(res, 501, { error: 'MoonPay signing is not configured', enabled: false })
        return
      }

      try {
        const body = (await readJsonBody(req)) as { url?: string }
        const url = typeof body.url === 'string' ? body.url.trim() : ''
        if (!url) {
          json(res, 400, { error: 'Missing url' })
          return
        }
        json(res, 200, { signature: signQuery(url, secret), enabled: true })
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : 'Could not sign URL' })
      }
    }

    server.middlewares.use(middleware)
  }
})
