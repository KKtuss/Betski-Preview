import type { Point } from './types'

export const FRACTURE_VIEW = { width: 200, height: 360 }

export type FractureBranch = {
  id: string
  /** 1-based crack tap that introduced this branch. */
  tap: number
  points: Point[]
  d: string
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

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function saneImpact(point: Point): Point {
  const x = Number.isFinite(point.x) ? point.x : FRACTURE_VIEW.width / 2
  const y = Number.isFinite(point.y) ? point.y : FRACTURE_VIEW.height / 2
  return {
    x: clamp(x, 8, FRACTURE_VIEW.width - 8),
    y: clamp(y, 8, FRACTURE_VIEW.height - 8)
  }
}

function pathFrom(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
}

function grow(origin: Point, angle: number, length: number, steps: number, rand: () => number): Point[] {
  const points: Point[] = [origin]
  let x = origin.x
  let y = origin.y
  for (let step = 1; step <= steps; step += 1) {
    const wobble = (rand() - 0.5) * 0.85
    const distance = length / steps
    x = clamp(x + Math.cos(angle + wobble) * distance, 3, FRACTURE_VIEW.width - 3)
    y = clamp(y + Math.sin(angle + wobble) * distance, 3, FRACTURE_VIEW.height - 3)
    points.push({ x, y })
  }
  return points
}

/**
 * Full fracture for the given impacts, in tap order.
 * Rebuilding with a longer impact list keeps every earlier path string unchanged
 * and appends new branches. It does not fade or replace older cracks.
 */
export function buildFractureGeometry(
  impacts: readonly Point[],
  seed: number,
  branchesPerTap: number,
  forksPerBranch: number
): FractureBranch[] {
  const branches: FractureBranch[] = []
  const endpoints: Point[] = []
  const rays = Math.max(1, Math.round(branchesPerTap))
  const forks = Math.max(0, Math.round(forksPerBranch))

  impacts.forEach((raw, index) => {
    const rand = mulberry32((seed + index * 9973) >>> 0)
    const tap = index + 1
    const origin = saneImpact(raw)

    for (let ray = 0; ray < rays; ray += 1) {
      const angle = (Math.PI * 2 * ray) / rays + (rand() - 0.5) * 0.5
      const length = 36 + rand() * 46 + index * 7
      const points = grow(origin, angle, length, 3, rand)
      branches.push({ id: `tap${tap}-ray${ray}`, tap, points, d: pathFrom(points) })
      endpoints.push(points[points.length - 1])

      for (let fork = 0; fork < forks; fork += 1) {
        const at = points[Math.min(points.length - 1, 1 + fork)]
        const forkAngle = angle + (rand() > 0.5 ? 0.85 : -0.85)
        const forkPoints = grow(at, forkAngle, length * 0.46, 2, rand)
        branches.push({
          id: `tap${tap}-ray${ray}-fork${fork}`,
          tap,
          points: forkPoints,
          d: pathFrom(forkPoints)
        })
        endpoints.push(forkPoints[forkPoints.length - 1])
      }
    }

    if (index > 0 && endpoints.length > 0) {
      const fresh = rays * (1 + forks)
      const older = endpoints.slice(0, Math.max(0, endpoints.length - fresh))
      if (older.length > 0) {
        let nearest = older[0]
        let best = Infinity
        for (const candidate of older) {
          const dx = candidate.x - origin.x
          const dy = candidate.y - origin.y
          const dist = dx * dx + dy * dy
          if (dist < best) {
            best = dist
            nearest = candidate
          }
        }
        const mid = {
          x: clamp((origin.x + nearest.x) / 2 + (rand() - 0.5) * 18, 3, FRACTURE_VIEW.width - 3),
          y: clamp((origin.y + nearest.y) / 2 + (rand() - 0.5) * 18, 3, FRACTURE_VIEW.height - 3)
        }
        const points = [origin, mid, nearest]
        branches.push({ id: `tap${tap}-join`, tap, points, d: pathFrom(points) })
      }
    }
  })

  return branches
}

function verifyCumulativeFracture() {
  const impacts: Point[] = [
    { x: 70, y: 110 },
    { x: 140, y: 190 },
    { x: 54, y: 260 }
  ]
  let previous: string[] = []
  for (let count = 1; count <= impacts.length; count += 1) {
    const paths = buildFractureGeometry(impacts.slice(0, count), 42, 3, 1).map((branch) => branch.d)
    const preserved = previous.every((path, index) => paths[index] === path)
    if (!preserved || paths.length <= previous.length) {
      throw new Error('Fracture geometry must keep every earlier crack and add branches')
    }
    previous = paths
  }
}

verifyCumulativeFracture()
