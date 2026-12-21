import { useEffect, useMemo, useRef, useState } from 'react'
import RouletteStat from '../shared/RouletteStat'
import FluidRouletteStat from '../shared/FluidRouletteStat'
import { createReelMotion } from '../shared/rouletteMotion'
import { formatCompactUsd } from '../../utils/formatCompact'
import './RouletteLabPreview.css'

type RouletteLabPreviewProps = {
  onBack: () => void
}

type Preset = {
  id: string
  label: string
  from: number
  to: number
  step: number
  dir: -1 | 1
  format: (value: number | string) => string
}

const clock = (value: number | string) => {
  const total = Math.max(0, Math.round(Number(value)))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

const PRESETS: Preset[] = [
  {
    id: 'odds',
    label: 'Odds',
    from: 42,
    to: 67,
    step: 1,
    dir: 1,
    format: (value) => `${Math.round(Number(value))}¢`
  },
  {
    id: 'volume',
    label: 'Volume',
    from: 1280,
    to: 4860,
    step: 140,
    dir: 1,
    format: (value) => formatCompactUsd(Number(value))
  },
  {
    id: 'pnl',
    label: 'PnL',
    from: 240,
    to: 1284,
    step: 25,
    dir: 1,
    format: (value) => `+$${Math.round(Number(value)).toLocaleString('en-US')}`
  },
  {
    id: 'percent',
    label: 'Percent',
    from: 12.4,
    to: 18.9,
    step: 0.4,
    dir: 1,
    format: (value) => `${Number(value).toFixed(1)}%`
  },
  {
    id: 'clock',
    label: 'Clock',
    from: 90,
    to: 14,
    step: 1,
    dir: -1,
    format: clock
  }
]

type Phase = 'idle' | 'armed' | 'showing'

const useRoll = (initialFrom: number, initialTo: number) => {
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [generation, setGeneration] = useState(0)
  const [phase, setPhase] = useState<Phase>('idle')

  useEffect(() => {
    if (phase !== 'armed') return
    const id = window.setTimeout(() => setPhase('showing'), 48)
    return () => window.clearTimeout(id)
  }, [phase, generation])

  const value = phase === 'showing' ? to : from
  const shuffleKey = phase === 'showing' ? generation : null

  const roll = (nextFrom: number, nextTo: number) => {
    setFrom(nextFrom)
    setTo(nextTo)
    setGeneration((g) => g + 1)
    setPhase('armed')
  }

  const snap = (nextFrom: number, nextTo: number) => {
    setFrom(nextFrom)
    setTo(nextTo)
    setGeneration((g) => g + 1)
    setPhase('idle')
  }

  const step = (delta: number) => {
    if (phase === 'showing') {
      setTo((current) => current + delta)
      return
    }
    setTo(from + delta)
    setGeneration((current) => current + 1)
    setPhase('armed')
  }

  return { from, to, value, shuffleKey, generation, phase, roll, snap, step }
}

const EaseChart = ({ split, power }: { split: number; power: number }) => {
  const motion = useMemo(() => createReelMotion(split, power), [split, power])
  const points = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40
    const x = (8 + t * 184).toFixed(2)
    const y = (78 - motion.ease(t) * 64).toFixed(2)
    return `${x},${y}`
  }).join(' ')
  return (
    <svg className="roulette-lab-ease" viewBox="0 0 200 88" aria-hidden>
      <polyline points={points} />
    </svg>
  )
}

const RouletteLabPreview = ({ onBack }: RouletteLabPreviewProps) => {
  const [presetId, setPresetId] = useState(PRESETS[0].id)
  const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0]
  const hero = useRoll(preset.from, preset.to)
  const trio = useRoll(42, 67)
  const [draftFrom, setDraftFrom] = useState(String(preset.from))
  const [draftTo, setDraftTo] = useState(String(preset.to))
  const [spinMs, setSpinMs] = useState(920)
  const [laps, setLaps] = useState(0)
  const [staggerMs, setStaggerMs] = useState(0)
  const [accelSplit, setAccelSplit] = useState(0.32)
  const [decelPower, setDecelPower] = useState(5)
  const [blur, setBlur] = useState(1)
  const [spinDir, setSpinDir] = useState<-1 | 1>(1)
  const [sequence, setSequence] = useState<'ordered' | 'random'>('ordered')
  const [spinMatched, setSpinMatched] = useState(false)

  const format = preset.format

  const choosePreset = (next: Preset) => {
    setPresetId(next.id)
    setDraftFrom(String(next.from))
    setDraftTo(String(next.to))
    setSpinDir(next.dir)
    hero.snap(next.from, next.to)
  }

  const roll = () => {
    const from = Number(draftFrom)
    const to = Number(draftTo)
    if (!Number.isFinite(from) || !Number.isFinite(to)) return
    hero.roll(from, to)
    trio.roll(42, 67)
  }

  const rollRef = useRef(roll)
  rollRef.current = roll

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (event.code === 'Space') {
        event.preventDefault()
        rollRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const fluidProps = {
    format,
    spinDir,
    spinMs,
    staggerMs,
    laps,
    accelSplit,
    decelPower,
    blur,
    sequence,
    spinMatchedDigits: spinMatched,
    animate: 'always' as const
  }

  return (
    <div className="roulette-lab">
      <div className="roulette-lab-top">
        <div>
          <h1>Roulette reel lab</h1>
          <p className="roulette-lab-lead">
            Isolated preview of the refined reel. The market still uses the current component.
            Digits travel through each intermediate value, pick up speed, then settle on the
            destination with no bounce. Blur tracks speed and drops out as the number locks.
          </p>
        </div>
        <button type="button" className="roulette-lab-back" onClick={onBack}>
          Back to app
        </button>
      </div>

      <div className="roulette-lab-stage">
        <article className="roulette-lab-card">
          <header>
            <span>Current</span>
            <span>Live market reel</span>
          </header>
          <div className="roulette-lab-figure" data-roulette="classic-hero">
            <RouletteStat
              key={hero.generation}
              value={hero.value}
              format={format}
              shuffleKey={hero.shuffleKey ?? undefined}
              spinDir={spinDir}
              spinMs={spinMs}
            />
          </div>
        </article>
        <article className="roulette-lab-card">
          <header>
            <span>Refined</span>
            <span>{sequence === 'ordered' ? 'Ordered travel' : 'Current decoys, new motion'}</span>
          </header>
          <div className="roulette-lab-figure" data-roulette="fluid-hero">
            <FluidRouletteStat
              key={hero.generation}
              value={hero.value}
              shuffleKey={hero.shuffleKey}
              {...fluidProps}
            />
          </div>
        </article>
      </div>

      <div className="roulette-lab-row">
        <article className="roulette-lab-card">
          <header>
            <span>Current · market size</span>
            <span>29px odds, 15px stats</span>
          </header>
          <div className="roulette-lab-figure is-market">
            <RouletteStat
              key={`c-${trio.generation}`}
              value={trio.value}
              format={(value) => `${Math.round(Number(value))}¢`}
              shuffleKey={trio.shuffleKey ?? undefined}
              spinMs={spinMs}
            />
          </div>
          <div className="roulette-lab-stats">
            <div className="roulette-lab-stat">
              <span>Volume</span>
              <b>
                <RouletteStat
                  key={`cv-${trio.generation}`}
                  value={trio.phase === 'showing' ? 4860 : 1280}
                  format={(value) => formatCompactUsd(Number(value))}
                  shuffleKey={trio.shuffleKey ?? undefined}
                  spinMs={spinMs}
                />
              </b>
            </div>
            <div className="roulette-lab-stat">
              <span>Change</span>
              <b>
                <RouletteStat
                  key={`cp-${trio.generation}`}
                  value={trio.phase === 'showing' ? 18.9 : 12.4}
                  format={(value) => `${Number(value).toFixed(1)}%`}
                  shuffleKey={trio.shuffleKey ?? undefined}
                  spinMs={spinMs}
                />
              </b>
            </div>
          </div>
        </article>
        <article className="roulette-lab-card">
          <header>
            <span>Refined · market size</span>
            <span>Same timing budget</span>
          </header>
          <div className="roulette-lab-figure is-market" data-roulette="fluid-market">
            <FluidRouletteStat
              key={`f-${trio.generation}`}
              value={trio.value}
              format={(value) => `${Math.round(Number(value))}¢`}
              shuffleKey={trio.shuffleKey}
              spinMs={spinMs}
              staggerMs={staggerMs}
              laps={laps}
              accelSplit={accelSplit}
              decelPower={decelPower}
              blur={blur}
              sequence={sequence}
              spinMatchedDigits={spinMatched}
              animate="always"
            />
          </div>
          <div className="roulette-lab-stats">
            <div className="roulette-lab-stat">
              <span>Volume</span>
              <b>
                <FluidRouletteStat
                  key={`fv-${trio.generation}`}
                  value={trio.phase === 'showing' ? 4860 : 1280}
                  format={(value) => formatCompactUsd(Number(value))}
                  shuffleKey={trio.shuffleKey}
                  spinMs={spinMs}
                  laps={laps}
                  accelSplit={accelSplit}
                  decelPower={decelPower}
                  blur={blur}
                  sequence={sequence}
                  spinMatchedDigits={spinMatched}
                  staggerMs={staggerMs}
                  animate="always"
                />
              </b>
            </div>
            <div className="roulette-lab-stat">
              <span>Change</span>
              <b>
                <FluidRouletteStat
                  key={`fp-${trio.generation}`}
                  value={trio.phase === 'showing' ? 18.9 : 12.4}
                  format={(value) => `${Number(value).toFixed(1)}%`}
                  shuffleKey={trio.shuffleKey}
                  spinMs={spinMs}
                  laps={laps}
                  accelSplit={accelSplit}
                  decelPower={decelPower}
                  blur={blur}
                  sequence={sequence}
                  spinMatchedDigits={spinMatched}
                  staggerMs={staggerMs}
                  animate="always"
                />
              </b>
            </div>
          </div>
        </article>
      </div>

      <div className="roulette-lab-controls">
        <section className="roulette-lab-panel">
          <div className="roulette-lab-presets">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === preset.id ? 'is-on' : undefined}
                onClick={() => choosePreset(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="roulette-lab-fields">
            <label>
              From
              <input
                type="number"
                value={draftFrom}
                onChange={(event) => setDraftFrom(event.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="number"
                value={draftTo}
                onChange={(event) => setDraftTo(event.target.value)}
              />
            </label>
          </div>
          <div className="roulette-lab-actions">
            <button type="button" className="is-primary" onClick={roll}>
              Roll
            </button>
            <button type="button" onClick={() => hero.step(preset.step)}>
              Step +{preset.step}
            </button>
            <button type="button" onClick={() => hero.step(preset.step * 6)}>
              Step +{Number((preset.step * 6).toFixed(2))}
            </button>
            <button
              type="button"
              className={sequence === 'ordered' ? 'is-on' : undefined}
              onClick={() => setSequence((current) => (current === 'ordered' ? 'random' : 'ordered'))}
            >
              {sequence === 'ordered' ? 'Sequence: ordered' : 'Sequence: random decoys'}
            </button>
            <button
              type="button"
              className={spinMatched ? 'is-on' : undefined}
              onClick={() => setSpinMatched((on) => !on)}
            >
              {spinMatched ? 'Matched digits spin' : 'Matched digits hold'}
            </button>
            <button type="button" onClick={() => setSpinDir((dir) => (dir === 1 ? -1 : 1))}>
              {spinDir === 1 ? 'Direction: downward' : 'Direction: upward'}
            </button>
          </div>
          <div className="roulette-lab-sliders">
            <label>
              Duration cap {spinMs}ms
              <input
                type="range"
                min={360}
                max={1800}
                step={20}
                value={spinMs}
                onChange={(event) => setSpinMs(Number(event.target.value))}
              />
            </label>
            <label>
              Extra turns {laps}
              <input
                type="range"
                min={0}
                max={3}
                step={1}
                value={laps}
                onChange={(event) => setLaps(Number(event.target.value))}
              />
            </label>
            <label>
              Stagger {staggerMs}ms
              <input
                type="range"
                min={0}
                max={120}
                step={4}
                value={staggerMs}
                onChange={(event) => setStaggerMs(Number(event.target.value))}
              />
            </label>
            <label>
              Blur {blur.toFixed(2)}
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={blur}
                onChange={(event) => setBlur(Number(event.target.value))}
              />
            </label>
            <label>
              Acceleration {(accelSplit * 100).toFixed(0)}%
              <input
                type="range"
                min={0.18}
                max={0.5}
                step={0.01}
                value={accelSplit}
                onChange={(event) => setAccelSplit(Number(event.target.value))}
              />
            </label>
            <label>
              Settle power {decelPower.toFixed(1)}
              <input
                type="range"
                min={2}
                max={8}
                step={0.5}
                value={decelPower}
                onChange={(event) => setDecelPower(Number(event.target.value))}
              />
            </label>
          </div>
        </section>
        <section className="roulette-lab-panel">
          <header style={{ marginBottom: 0 }}>
            <span style={{ letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: 11 }}>
              Spin curve
            </span>
          </header>
          <EaseChart split={accelSplit} power={decelPower} />
          <p className="roulette-lab-note">
            Speed starts and ends at rest. The curve never passes the destination, so the last
            digit does not bounce. Space rolls the pair. Step changes the landed value without a
            full hop, the way a live price tick does.
          </p>
        </section>
      </div>
    </div>
  )
}

export default RouletteLabPreview
