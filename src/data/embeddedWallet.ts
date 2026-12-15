import { generateSolanaKeypair, keypairFromSecretBase58 } from '../utils/solanaKeys'

const STORAGE_KEY = 'betski-embedded-wallet-v1'

export type EmbeddedWalletRecord = {
  version: 1
  address: string
  secretKeyBase58: string
  createdAt: number
}

export const loadEmbeddedWallet = (): EmbeddedWalletRecord | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<EmbeddedWalletRecord>
    if (parsed.version !== 1 || !parsed.address || !parsed.secretKeyBase58) return null
    const pair = keypairFromSecretBase58(parsed.secretKeyBase58)
    if (pair.address !== parsed.address) return null
    return {
      version: 1,
      address: pair.address,
      secretKeyBase58: pair.secretKeyBase58,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now()
    }
  } catch {
    return null
  }
}

export const saveEmbeddedWallet = (record: EmbeddedWalletRecord) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
}

export const createEmbeddedWallet = (): EmbeddedWalletRecord => {
  const pair = generateSolanaKeypair()
  return {
    version: 1,
    address: pair.address,
    secretKeyBase58: pair.secretKeyBase58,
    createdAt: Date.now()
  }
}

export const isEmbeddedWalletFor = (address?: string | null) => {
  if (!address) return false
  return loadEmbeddedWallet()?.address === address
}

export const loadEmbeddedSecret = (address: string) => {
  const record = loadEmbeddedWallet()
  if (!record || record.address !== address) return null
  return keypairFromSecretBase58(record.secretKeyBase58)
}
