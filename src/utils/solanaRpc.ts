import { decodeBase58 } from './base58'
import { isSolanaAddress, signSolanaMessage, SOLANA_PUBKEY_BYTES } from './solanaKeys'

const SYSTEM_PROGRAM = new Uint8Array(32)
const LAMPORTS_PER_SOL = 1_000_000_000
const DEFAULT_FEE_LAMPORTS = 5_000
const TRANSFER_IX = 2

export const getSolanaRpcUrl = () => {
  const configured = import.meta.env.VITE_SOLANA_RPC_URL?.trim()
  if (configured) return configured
  if (import.meta.env.DEV) return '/solana-rpc'
  return 'https://solana-rpc.publicnode.com'
}

const concatBytes = (chunks: Uint8Array[]) => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

const u32le = (value: number) => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value, true)
  return out
}

const u64le = (value: bigint) => {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, value, true)
  return out
}

const encodeCompactU16 = (n: number) => {
  const bytes: number[] = []
  let remaining = n
  for (;;) {
    let elem = remaining & 0x7f
    remaining >>= 7
    if (remaining === 0) {
      bytes.push(elem)
      break
    }
    bytes.push(elem | 0x80)
  }
  return Uint8Array.from(bytes)
}

type RpcOk<T> = { result: T; error?: undefined }
type RpcErr = { error: { message?: string; code?: number } }

const rpc = async <T>(method: string, params: unknown[]): Promise<T> => {
  const res = await fetch(getSolanaRpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  })
  if (!res.ok) throw new Error(`Solana RPC ${method} failed (${res.status})`)
  const body = (await res.json()) as RpcOk<T> | RpcErr
  if ('error' in body && body.error) {
    throw new Error(body.error.message || `Solana RPC ${method} rejected`)
  }
  return (body as RpcOk<T>).result
}

export const solToLamports = (sol: number) => {
  if (!Number.isFinite(sol) || sol <= 0) throw new Error('Enter an amount greater than 0')
  return BigInt(Math.round(sol * LAMPORTS_PER_SOL))
}

export const lamportsToSol = (lamports: number | bigint) => Number(lamports) / LAMPORTS_PER_SOL

export const fetchSolBalance = async (address: string): Promise<number> => {
  if (!isSolanaAddress(address)) throw new Error('Not a Solana address')
  const result = await rpc<{ value: number }>('getBalance', [address])
  return lamportsToSol(result.value)
}

const fetchLatestBlockhash = async () => {
  const result = await rpc<{ value: { blockhash: string } }>('getLatestBlockhash', [
    { commitment: 'confirmed' }
  ])
  const bytes = decodeBase58(result.value.blockhash)
  if (bytes.length !== SOLANA_PUBKEY_BYTES) throw new Error('Bad blockhash from RPC')
  return { base58: result.value.blockhash, bytes }
}

const buildTransferMessage = (from: Uint8Array, to: Uint8Array, lamports: bigint, blockhash: Uint8Array) => {
  const ixData = concatBytes([u32le(TRANSFER_IX), u64le(lamports)])
  return concatBytes([
    Uint8Array.of(1, 0, 1),
    encodeCompactU16(3),
    from,
    to,
    SYSTEM_PROGRAM,
    blockhash,
    encodeCompactU16(1),
    Uint8Array.of(2),
    encodeCompactU16(2),
    Uint8Array.of(0, 1),
    encodeCompactU16(ixData.length),
    ixData
  ])
}

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

export const sendSolTransfer = async (params: {
  fromAddress: string
  toAddress: string
  solAmount: number
  secretKey: Uint8Array
}): Promise<string> => {
  const from = decodeBase58(params.fromAddress.trim())
  const to = decodeBase58(params.toAddress.trim())
  if (from.length !== SOLANA_PUBKEY_BYTES || to.length !== SOLANA_PUBKEY_BYTES) {
    throw new Error('Sender and recipient must be Solana addresses')
  }
  if (params.fromAddress === params.toAddress) throw new Error('Cannot send to the same wallet')
  const lamports = solToLamports(params.solAmount)
  const [balance, blockhash] = await Promise.all([
    rpc<{ value: number }>('getBalance', [params.fromAddress]),
    fetchLatestBlockhash()
  ])
  if (BigInt(balance.value) < lamports + BigInt(DEFAULT_FEE_LAMPORTS)) {
    throw new Error('Not enough SOL to cover this send plus network fee')
  }
  const message = buildTransferMessage(from, to, lamports, blockhash.bytes)
  const signature = signSolanaMessage(message, params.secretKey)
  const tx = concatBytes([encodeCompactU16(1), signature, message])
  const signatureBase58 = await rpc<string>('sendTransaction', [
    bytesToBase64(tx),
    { encoding: 'base64', preflightCommitment: 'confirmed' }
  ])
  return signatureBase58
}

export const explorerTxUrl = (signature: string) =>
  `https://solscan.io/tx/${encodeURIComponent(signature)}`

export const explorerAddressUrl = (address: string) =>
  `https://solscan.io/account/${encodeURIComponent(address)}`
