const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export const encodeBase58 = (bytes: Uint8Array): string => {
  if (bytes.length === 0) return ''
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1
  const size = (((bytes.length - zeros) * 138) / 100 + 1) | 0
  const b58 = new Uint8Array(size)
  let length = 0
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i]
    let j = 0
    for (let k = size - 1; (carry !== 0 || j < length) && k !== -1; k -= 1, j += 1) {
      carry += 256 * b58[k]
      b58[k] = carry % 58
      carry = (carry / 58) | 0
    }
    length = j
  }
  let it = size - length
  while (it < size && b58[it] === 0) it += 1
  let str = '1'.repeat(zeros)
  for (; it < size; it += 1) str += ALPHABET[b58[it]]
  return str
}

export const decodeBase58 = (str: string): Uint8Array => {
  if (!str) return new Uint8Array(0)
  let zeros = 0
  while (zeros < str.length && str[zeros] === '1') zeros += 1
  const size = (((str.length - zeros) * 733) / 1000 + 1) | 0
  const bytes = new Uint8Array(size)
  let length = 0
  for (let i = zeros; i < str.length; i += 1) {
    const val = ALPHABET.indexOf(str[i])
    if (val === -1) throw new Error('Invalid base58 character')
    let carry = val
    let j = 0
    for (let k = size - 1; (carry !== 0 || j < length) && k !== -1; k -= 1, j += 1) {
      carry += 58 * bytes[k]
      bytes[k] = carry & 0xff
      carry >>= 8
    }
    length = j
  }
  let it = size - length
  while (it < size && bytes[it] === 0) it += 1
  const out = new Uint8Array(zeros + (size - it))
  out.set(bytes.subarray(it), zeros)
  return out
}
