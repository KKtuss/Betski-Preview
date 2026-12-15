const STORAGE_KEY = 'betski-totp-v1'

export type TotpEnrollment = {
  address: string
  secretBase32: string
  enrolledAt: number
}

const readAll = (): TotpEnrollment[] => {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as TotpEnrollment[]
    return Array.isArray(parsed) ? parsed.filter((row) => row.address && row.secretBase32) : []
  } catch {
    return []
  }
}

const writeAll = (rows: TotpEnrollment[]) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(rows))
}

export const getTotpEnrollment = (address: string) =>
  readAll().find((row) => row.address === address) ?? null

export const isTotpEnrolled = (address: string) => Boolean(getTotpEnrollment(address))

export const saveTotpEnrollment = (address: string, secretBase32: string) => {
  const next = readAll().filter((row) => row.address !== address)
  next.push({ address, secretBase32, enrolledAt: Date.now() })
  writeAll(next)
}
