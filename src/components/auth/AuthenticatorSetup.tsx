import { useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { totpAuthUrl, verifyTotpCode } from '../../utils/totp'
import { renderAddressQrSvg } from '../../utils/qrSvg'
import './AuthenticatorSetup.css'

type AuthenticatorSetupProps = {
  account: string
  secretBase32: string
  onVerified: () => void
  onBack?: () => void
  verifyLabel?: string
}

const copyText = async (value: string) => {
  await navigator.clipboard.writeText(value)
}

const AuthenticatorSetup = ({
  account,
  secretBase32,
  onVerified,
  onBack,
  verifyLabel = 'Verify'
}: AuthenticatorSetupProps) => {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const qrSvg = useMemo(
    () => renderAddressQrSvg(totpAuthUrl(secretBase32, account)),
    [account, secretBase32]
  )

  const submit = async () => {
    setError(null)
    setBusy(true)
    try {
      const ok = await verifyTotpCode(secretBase32, code)
      if (!ok) {
        setError('That code is not valid. Try the next one from Google Authenticator.')
        return
      }
      onVerified()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="authenticator-setup">
      <div className="authenticator-setup-qr" aria-hidden dangerouslySetInnerHTML={{ __html: qrSvg }} />
      <div className="authenticator-setup-secret">
        <code>{secretBase32}</code>
        <button
          type="button"
          onClick={() =>
            void copyText(secretBase32).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1400)
            })
          }
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <input
        className="authenticator-setup-code"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        aria-label="Authenticator code"
      />
      {error ? <p className="authenticator-setup-error">{error}</p> : null}
      <div className="authenticator-setup-actions">
        {onBack ? (
          <button type="button" onClick={onBack}>
            Back
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="is-primary"
          disabled={code.length !== 6 || busy}
          onClick={() => void submit()}
        >
          {busy ? 'Checking…' : verifyLabel}
        </button>
      </div>
    </div>
  )
}

export default AuthenticatorSetup
