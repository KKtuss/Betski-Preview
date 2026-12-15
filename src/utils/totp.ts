const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export const encodeBase32 = (bytes: Uint8Array) => {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

export const decodeBase32 = (input: string) => {
  const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of cleaned) {
    const idx = BASE32.indexOf(ch)
    if (idx < 0) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

export const randomTotpSecret = () => {
  const bytes = new Uint8Array(20)
  crypto.getRandomValues(bytes)
  return encodeBase32(bytes)
}

export const totpAuthUrl = (secretBase32: string, account: string, issuer = 'Betski') => {
  const label = encodeURIComponent(`${issuer}:${account}`)
  const params = new URLSearchParams({
    secret: secretBase32.replace(/\s/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

const hmacSha1 = async (key: Uint8Array, data: Uint8Array) => {
  const keyBuf = Uint8Array.from(key)
  const dataBuf = Uint8Array.from(data)
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuf,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, dataBuf))
}

export const totpCodeAt = async (secretBase32: string, atMs = Date.now()) => {
  const key = decodeBase32(secretBase32)
  const counter = Math.floor(atMs / 1000 / 30)
  const msg = new Uint8Array(8)
  const view = new DataView(msg.buffer)
  view.setUint32(4, counter)
  const hmac = await hmacSha1(key, msg)
  const offset = hmac[hmac.length - 1] & 0x0f
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

export const verifyTotpCode = async (secretBase32: string, code: string) => {
  const trimmed = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(trimmed)) return false
  const now = Date.now()
  for (const step of [-1, 0, 1]) {
    const expected = await totpCodeAt(secretBase32, now + step * 30_000)
    if (expected === trimmed) return true
  }
  return false
}
