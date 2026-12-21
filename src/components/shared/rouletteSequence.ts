import { splitRuns, type DigitCol } from './rouletteReel'

export type SequenceOptions = {
  /** Extra full turns on the rightmost digit that actually travels. */
  laps: number
  dir: -1 | 1
  ms: number
  staggerMs: number
  /** Reel digits that already match, then bring them back. */
  spinMatchedDigits?: boolean
}

const wrapDigit = (n: number) => ((n % 10) + 10) % 10

const buildStrip = (start: number, steps: number, step: number) => {
  const items = [String(wrapDigit(start))]
  let cur = wrapDigit(start)
  for (let i = 0; i < steps; i++) {
    cur = wrapDigit(cur + step)
    items.push(String(cur))
  }
  return items
}

type DigitSlot = {
  kind: 'digit'
  fromCh: string
  toCh: string
  /** Leave the column. The strip ends on a blank instead of wrapping to another digit. */
  exit?: boolean
  numeric?: boolean
  /** Exact glyphs, already in travel order. Skips the 0–9 walk. */
  reel?: string[]
}
type Slot = { kind: 'static'; ch: string } | DigitSlot

const SCALE = ['', 'K', 'M', 'B']
const SIMPLE_PREFIX = /^[$€£¥+\-]*$/

const parseCompact = (label: string) => {
  const match = /^([^0-9]*)(\d*)(?:\.(\d*))?([^0-9]*)$/.exec(label)
  if (!match || (!match[2] && !match[3])) return null
  const prefix = match[1]
  const suffix = match[4]
  if (!SIMPLE_PREFIX.test(prefix) || suffix.length > 1) return null
  return { prefix, int: match[2], frac: match[3] ?? '', suffix }
}

/** Walk the magnitude ladder (K → M passes M, never the alphabet). */
const scaleReel = (from: string, to: string) => {
  const start = SCALE.indexOf(from)
  const end = SCALE.indexOf(to)
  if (start < 0 || end < 0 || start === end) return null
  const step = start < end ? 1 : -1
  const items: string[] = []
  for (let i = start; i !== end; i += step) items.push(SCALE[i])
  items.push(SCALE[end])
  return items
}

const pushReel = (
  slots: Slot[],
  from: string,
  to: string,
  numeric: boolean,
  exit: boolean,
  reel?: string[]
) => {
  slots.push({
    kind: 'digit',
    fromCh: from,
    toCh: to,
    numeric,
    exit,
    reel: reel ?? [from, to]
  })
}

/** Decimal-aligned columns. A unit change rolls the letter; digits that fall off roll away. */
const compactSlots = (fromLabel: string, toLabel: string): Slot[] | null => {
  const from = parseCompact(fromLabel)
  const to = parseCompact(toLabel)
  if (!from || !to || from.prefix !== to.prefix) return null

  const slots: Slot[] = []
  for (const ch of from.prefix) slots.push({ kind: 'static', ch })

  const intWidth = Math.max(from.int.length, to.int.length)
  const fromInt = from.int.padStart(intWidth, ' ')
  const toInt = to.int.padStart(intWidth, ' ')
  for (let i = 0; i < intWidth; i++) {
    const a = fromInt[i]
    const b = toInt[i]
    if (a === ' ' && b === ' ') continue
    if (b === ' ') pushReel(slots, a, '', true, true)
    else slots.push({ kind: 'digit', fromCh: a, toCh: b, numeric: true })
  }

  const fracWidth = Math.max(from.frac.length, to.frac.length)
  if (fracWidth > 0) {
    const fromDot = from.frac.length > 0
    const toDot = to.frac.length > 0
    if (fromDot && toDot) slots.push({ kind: 'static', ch: '.' })
    else if (toDot) pushReel(slots, '', '.', false, false)
    else pushReel(slots, '.', '', false, true)

    const fromFrac = from.frac.padEnd(fracWidth, ' ')
    const toFrac = to.frac.padEnd(fracWidth, ' ')
    for (let i = 0; i < fracWidth; i++) {
      const a = fromFrac[i]
      const b = toFrac[i]
      if (a === ' ' && b === ' ') continue
      if (b === ' ') pushReel(slots, a, '', true, true)
      else slots.push({ kind: 'digit', fromCh: a, toCh: b, numeric: true })
    }
  }

  if (from.suffix === to.suffix) {
    if (from.suffix) slots.push({ kind: 'static', ch: from.suffix })
  } else {
    pushReel(slots, from.suffix, to.suffix, false, to.suffix === '', scaleReel(from.suffix, to.suffix) ?? undefined)
  }

  return slots
}

/**
 * Same run alignment as the live reel, but each digit walks 0–9 in order
 * and stops on the real destination. Unchanged digits stay put.
 * The rightmost digit that moves gets `laps` extra revolutions; each digit
 * to its left gets one fewer, so the roll reads as one wheel losing speed
 * rather than every column fluttering.
 */
export const sequentialDigitColumns = (
  fromLabel: string,
  toLabel: string,
  options: SequenceOptions
): DigitCol[] => {
  const aligned = compactSlots(fromLabel, toLabel)
  const fromRuns = aligned ? [] : splitRuns(fromLabel)
  const toRuns = aligned ? [] : splitRuns(toLabel)
  const n = Math.max(fromRuns.length, toRuns.length)
  const slots: Slot[] = aligned ?? []

  for (let i = 0; i < n; i++) {
    const fr = fromRuns[i]
    const tr = toRuns[i]
    if (!tr) continue
    if (tr.kind === 't') {
      for (const ch of tr.text) slots.push({ kind: 'static', ch })
      continue
    }
    const fromDigits = fr?.kind === 'd' ? fr.text : ''
    const width = Math.max(fromDigits.length, tr.text.length)
    const fromPad = fromDigits.padStart(width, ' ')
    const toPad = tr.text.padStart(width, ' ')
    for (let j = 0; j < width; j++) {
      const a = fromPad[j]
      const b = toPad[j]
      if (b === ' ') continue
      if (!/\d/.test(b)) {
        slots.push({ kind: 'static', ch: b })
        continue
      }
      slots.push({ kind: 'digit', fromCh: a, toCh: b })
    }
  }

  const step = options.dir >= 0 ? 1 : -1
  const laps = Math.max(0, Math.round(options.laps))
  const digitIndexes = slots.flatMap((slot, index) => (slot.kind === 'digit' ? [index] : []))

  const travel = new Map<number, string[]>()
  let placeFromRight = 0
  for (let cursor = digitIndexes.length - 1; cursor >= 0; cursor--) {
    const index = digitIndexes[cursor]
    const slot = slots[index] as DigitSlot
    if (slot.reel) {
      if (slot.reel.length <= 1) continue
      travel.set(index, slot.reel)
      placeFromRight += 1
      continue
    }
    const to = Number(slot.toCh)
    const fromKnown = /\d/.test(slot.fromCh)
    const start = fromKnown ? Number(slot.fromCh) : wrapDigit(to - step)
    const distance = fromKnown
      ? step === 1
        ? (to - start + 10) % 10
        : (start - to + 10) % 10
      : 1
    const matched = distance === 0
    if (matched && !options.spinMatchedDigits) continue
    const extra = Math.max(0, laps - placeFromRight)
    const steps = distance + 10 * extra
    if (steps <= 0) continue
    travel.set(index, buildStrip(start, steps, step))
    placeFromRight += 1
  }

  const cols: DigitCol[] = []
  let spinIndex = 0
  slots.forEach((slot, index) => {
    if (slot.kind === 'static') {
      cols.push({ kind: 'static', ch: slot.ch })
      return
    }
    const items = travel.get(index)
    if (!items) {
      if (slot.toCh) cols.push({ kind: 'static', ch: slot.toCh })
      return
    }
    // Settle time plus a bit of travel per intermediate digit, capped by the hop budget.
    // A one-step tick stays short; a long reel uses the full duration.
    const steps = Math.max(0, items.length - 1)
    const ms = Math.min(options.ms, Math.round(70 * steps + 260))
    cols.push({
      kind: 'spin',
      items,
      ms,
      delayMs: spinIndex * options.staggerMs,
      exit: slot.exit,
      numeric: slot.numeric !== false
    })
    spinIndex += 1
  })
  return cols
}
