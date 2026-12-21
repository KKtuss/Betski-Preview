export type DigitCol =
  | { kind: 'static'; ch: string }
  | {
      kind: 'spin'
      items: string[]
      ms: number
      delayMs?: number
      /** Digit or mark that is not in the destination. Its column closes as it leaves. */
      exit?: boolean
      /** 0–9 reel. Letters and punctuation size to the glyph instead of 1ch. */
      numeric?: boolean
    }

export const mulberry32 = (seed: number) => {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export const measureRowHeight = (el: HTMLElement | null, fallback: number) => {
  const h = Math.round(el?.getBoundingClientRect().height ?? 0)
  return h > 0 ? h : fallback > 0 ? fallback : 16
}

export const splitRuns = (label: string) => {
  const runs: { kind: 'd' | 't'; text: string }[] = []
  for (const ch of label) {
    const kind = /\d/.test(ch) ? 'd' : 't'
    const last = runs[runs.length - 1]
    if (last && last.kind === kind) last.text += ch
    else runs.push({ kind, text: ch })
  }
  return runs
}

/** Per-digit hop columns used by the live market reel (random decoys). */
export const hopDigitColumns = (
  fromLabel: string,
  toLabel: string,
  decoyCount: number,
  rand: () => number,
  ms: number,
  staggerMs: number
): DigitCol[] => {
  const fromRuns = splitRuns(fromLabel)
  const toRuns = splitRuns(toLabel)
  const n = Math.max(fromRuns.length, toRuns.length)
  const cols: DigitCol[] = []
  let spinIndex = 0
  for (let i = 0; i < n; i++) {
    const fr = fromRuns[i]
    const tr = toRuns[i]
    if (!tr) continue
    if (tr.kind === 't') {
      for (const ch of tr.text) cols.push({ kind: 'static', ch })
      continue
    }
    const fromDigits = fr?.kind === 'd' ? fr.text : ''
    const width = Math.max(fromDigits.length, tr.text.length)
    const fromPad = fromDigits.padStart(width, ' ')
    const toPad = tr.text.padStart(width, ' ')
    for (let j = 0; j < width; j++) {
      const a = fromPad[j]
      const b = toPad[j]
      // Don't keep a leading spacer from padStart — a 1-digit dest would
      // otherwise reel a few px right of the locked, centered glyph.
      if (b === ' ') continue
      if (!/\d/.test(b)) {
        cols.push({ kind: 'static', ch: b })
        continue
      }
      const start = /\d/.test(a) ? a : String(Math.floor(rand() * 10))
      const items = [start]
      for (let k = 0; k < decoyCount; k++) items.push(String(Math.floor(rand() * 10)))
      if (items[items.length - 1] !== b) items.push(b)
      cols.push({ kind: 'spin', items, ms, delayMs: spinIndex * staggerMs })
      spinIndex += 1
    }
  }
  return cols
}
