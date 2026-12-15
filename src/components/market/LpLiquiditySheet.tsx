import { useState } from 'react'
import { SlideToLock } from '../shared/SlideToLock'
import { formatUsd } from '../../utils/profileFormat'
import './LpLiquidity.css'

type LpLiquiditySheetProps = {
  mode: 'add' | 'remove'
  marketName: string
  bandLow: number
  bandHigh: number
  availableUsd: number
  onClose: () => void
  onConfirm: (usd: number) => void
}

const PRESETS = [100, 250, 500, 1000]

const LpLiquiditySheet = ({
  mode,
  marketName,
  bandLow,
  bandHigh,
  availableUsd,
  onClose,
  onConfirm
}: LpLiquiditySheetProps) => {
  const [raw, setRaw] = useState(mode === 'remove' ? String(Math.min(250, availableUsd) || '') : '250')
  const amount = Math.round(Number(raw) || 0)
  const capped = mode === 'remove' ? Math.min(amount, availableUsd) : amount
  const ready = capped > 0

  return (
    <div className="lp-sheet-backdrop" role="presentation" onClick={onClose}>
      <div
        className="lp-sheet"
        role="dialog"
        aria-label={mode === 'add' ? 'Add liquidity' : 'Remove liquidity'}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="lp-sheet-head">
          <div className="lp-sheet-title">{mode === 'add' ? 'Add liquidity' : 'Remove liquidity'}</div>
          <button type="button" className="lp-sheet-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="lp-sheet-market">{marketName}</div>
        <div className="lp-sheet-band">
          Range {Math.round(bandLow)}¢ – {Math.round(bandHigh)}¢
        </div>
        <label className="lp-sheet-field">
          <span>Amount</span>
          <input
            inputMode="decimal"
            value={raw}
            onChange={(event) => setRaw(event.target.value.replace(/[^\d.]/g, ''))}
          />
        </label>
        <div className="lp-sheet-presets">
          {(mode === 'remove' ? [25, 50, 75, 100] : PRESETS).map((preset) => {
            const value = mode === 'remove' ? Math.round((availableUsd * preset) / 100) : preset
            return (
              <button key={preset} type="button" onClick={() => setRaw(String(value))}>
                {mode === 'remove' ? `${preset}%` : formatUsd(preset)}
              </button>
            )
          })}
        </div>
        <div className="lp-sheet-preview">
          {mode === 'add'
            ? `${formatUsd(capped)} joins this band. Fees start accruing on the next trades.`
            : `${formatUsd(capped)} comes back, including the fees already earned on that slice.`}
        </div>
        <SlideToLock
          label={mode === 'add' ? 'Slide to add' : 'Slide to remove'}
          armedLabel={ready ? formatUsd(capped) : 'Enter an amount'}
          disabled={!ready}
          tone="brand"
          onConfirm={() => {
            onConfirm(capped)
            onClose()
          }}
        />
      </div>
    </div>
  )
}

export default LpLiquiditySheet
