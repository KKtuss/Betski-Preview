import type { LooboxConfig } from './LooboxConfig'

export function crackProgress(crackTaps: number, config: LooboxConfig): number {
  const target = Math.max(1, config.crackTapsToShatter)
  return Math.min(1, Math.max(0, crackTaps) / target)
}

export function isShatterReached(crackTaps: number, config: LooboxConfig): boolean {
  return crackTaps >= Math.max(1, config.crackTapsToShatter)
}
