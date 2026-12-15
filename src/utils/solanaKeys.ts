import * as naclNs from 'tweetnacl'
import { decodeBase58, encodeBase58 } from './base58'

const nacl = (naclNs as unknown as { default?: typeof naclNs }).default ?? naclNs

export const SOLANA_PUBKEY_BYTES = 32
export const SOLANA_SECRET_BYTES = 64

export type SolanaKeypair = {
  address: string
  secretKey: Uint8Array
  secretKeyBase58: string
}

export const isSolanaAddress = (value: string): boolean => {
  try {
    return decodeBase58(value.trim()).length === SOLANA_PUBKEY_BYTES
  } catch {
    return false
  }
}

export const generateSolanaKeypair = (): SolanaKeypair => {
  const pair = nacl.sign.keyPair()
  return {
    address: encodeBase58(pair.publicKey),
    secretKey: pair.secretKey,
    secretKeyBase58: encodeBase58(pair.secretKey)
  }
}

export const keypairFromSecretBase58 = (secretKeyBase58: string): SolanaKeypair => {
  const secretKey = decodeBase58(secretKeyBase58.trim())
  if (secretKey.length !== SOLANA_SECRET_BYTES) {
    throw new Error('Private key must be a 64-byte Solana secret')
  }
  const publicKey = secretKey.subarray(32)
  const derived = nacl.sign.keyPair.fromSecretKey(secretKey)
  if (!derived.publicKey.every((byte, i) => byte === publicKey[i])) {
    throw new Error('Private key does not match its public key')
  }
  return {
    address: encodeBase58(derived.publicKey),
    secretKey,
    secretKeyBase58: encodeBase58(secretKey)
  }
}

export const secretKeyToJsonArray = (secretKey: Uint8Array): string => {
  return `[${Array.from(secretKey).join(', ')}]`
}

export const signSolanaMessage = (message: Uint8Array, secretKey: Uint8Array): Uint8Array => {
  return nacl.sign.detached(message, secretKey)
}
