/**
 * 0 below ~$25, 1 around $1M. Log so $500, $5k and $500k each step up,
 * with no cliff near $1,000.
 */
export const usdHype = (value: number) => {
  const abs = Math.abs(value)
  if (!Number.isFinite(abs) || abs < 25) return 0
  const t = (Math.log10(abs) - Math.log10(25)) / (Math.log10(1_000_000) - Math.log10(25))
  return Math.min(1, Math.max(0, t))
}

export const hypeStyle = (hype: number) => ({
  ['--tf-hype' as string]: hype.toFixed(3),
  ['--tf-bump' as string]: (1.04 + hype * 0.12).toFixed(3),
  ['--tf-glow-blur' as string]: `${(6 + hype * 20).toFixed(1)}px`,
  ['--tf-glow-alpha' as string]: (hype * 0.62).toFixed(3)
})
