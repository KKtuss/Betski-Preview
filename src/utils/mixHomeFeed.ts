/** Seeded mix for the home feed: shuffle, then break same-type clumps. */

const mulberry32 = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const mixHomeFeed = <T extends { kind: string }>(items: T[], seed: number): T[] => {
  const rng = mulberry32(seed || 1)
  const mixed = [...items]
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = mixed[i]
    mixed[i] = mixed[j]
    mixed[j] = tmp
  }
  for (let i = 1; i < mixed.length; i++) {
    if (mixed[i].kind !== mixed[i - 1].kind) continue
    const swapAt = mixed.findIndex((item, j) => j > i && item.kind !== mixed[i].kind)
    if (swapAt < 0) continue
    const tmp = mixed[i]
    mixed[i] = mixed[swapAt]
    mixed[swapAt] = tmp
  }
  return mixed
}
