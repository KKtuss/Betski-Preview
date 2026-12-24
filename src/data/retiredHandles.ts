/** Old demo handles that must not appear in the product. */
const RETIRED_HANDLES: Record<string, string> = {
  epstein: 'Anonski',
  LootLord: '2Jolly',
  lootlord: '2Jolly'
}

export const remapRetiredHandle = (handle: string): string => {
  const trimmed = handle.trim().replace(/^@/, '')
  return RETIRED_HANDLES[trimmed] ?? RETIRED_HANDLES[trimmed.toLowerCase()] ?? handle
}

export const remapRetiredHandleDeep = <T>(value: T): T => {
  if (typeof value === 'string') return remapRetiredHandle(value) as T
  if (Array.isArray(value)) return value.map((item) => remapRetiredHandleDeep(item)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const nextKey = remapRetiredHandle(key)
      out[nextKey] = remapRetiredHandleDeep(nested)
    }
    return out as T
  }
  return value
}
