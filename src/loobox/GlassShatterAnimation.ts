import type { FractureBranch } from './FractureGeometry'

export type GlassShard = {
  id: string
  points: string
  dx: number
  dy: number
  rot: number
  delay: number
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Turn the accumulated crack segments into glass pieces that can leave the screen. */
export function buildGlassShards(branches: readonly FractureBranch[], seed: number): GlassShard[] {
  const rand = mulberry32(seed + 17)
  const shards: GlassShard[] = []

  branches.forEach((branch) => {
    for (let index = 0; index < branch.points.length - 1; index += 1) {
      const a = branch.points[index]
      const b = branch.points[index + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      const width = 8 + rand() * 16
      const tip = {
        x: (a.x + b.x) / 2 + nx * width,
        y: (a.y + b.y) / 2 + ny * width
      }
      const fly = 48 + rand() * 110
      shards.push({
        id: `${branch.id}-shard${index}`,
        points: `${a.x.toFixed(1)},${a.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)} ${tip.x.toFixed(1)},${tip.y.toFixed(1)}`,
        dx: nx * fly,
        dy: ny * fly - 16,
        rot: (rand() - 0.5) * 110,
        delay: rand() * 0.08
      })
    }
  })

  return shards
}
