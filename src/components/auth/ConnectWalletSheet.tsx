import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Copy, Eye, EyeOff } from 'lucide-react'
import {
  closeConnectSheet,
  confirmBetskiWallet,
  connectDevBypass,
  connectWithProvider,
  draftBetskiWallet,
  signInEmbeddedWallet,
  signInWithAuthenticator
} from '../../data/sessionStore'
import { isTotpEnrolled, saveTotpEnrollment } from '../../data/authenticatorStore'
import { loadEmbeddedWallet, type EmbeddedWalletRecord } from '../../data/embeddedWallet'
import { shortAddress } from '../../data/authApi'
import { useSession } from '../../hooks/useSession'
import { randomTotpSecret } from '../../utils/totp'
import type { WalletProviderId } from '../../types/session'
import AuthenticatorSetup from './AuthenticatorSetup'
import './ConnectWalletSheet.css'

const PROVIDERS: Array<{
  id: Exclude<WalletProviderId, 'betski'>
  name: string
  chain: string
  blurb: string
  logo: string
}> = [
  {
    id: 'phantom',
    name: 'Phantom',
    chain: 'Solana',
    blurb: 'Optional — only if you imported this key there',
    logo: '/assets/wallets/phantom.svg'
  },
  {
    id: 'metamask',
    name: 'MetaMask',
    chain: 'EVM',
    blurb: 'Sign in with an existing EVM wallet',
    logo: '/assets/wallets/metamask.svg'
  }
]

const intentCopy = (kind: string | undefined) => {
  if (kind === 'create-wager') return 'Sign in to publish a wager'
  if (kind === 'trade' || kind === 'discovery-trade') return 'Sign in to place this trade'
  if (kind === 'profile') return 'Sign in to open your profile'
  if (kind === 'socials') return 'Sign in to use Socials'
  return 'No email or password'
}

const copyText = async (value: string) => {
  await navigator.clipboard.writeText(value)
}

type SheetStep = 'menu' | 'backup' | 'totp'

const ConnectWalletSheet = () => {
  const session = useSession()
  const [walletTick, setWalletTick] = useState(0)
  const existingWallet = useMemo(() => loadEmbeddedWallet(), [walletTick])
  const totpReady = Boolean(existingWallet && isTotpEnrolled(existingWallet.address))
  const [backup, setBackup] = useState<EmbeddedWalletRecord | null>(null)
  const [totpSecret, setTotpSecret] = useState<string | null>(null)
  const [step, setStep] = useState<SheetStep>('menu')
  const [savedKey, setSavedKey] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const [copied, setCopied] = useState<'address' | 'secret' | null>(null)
  const [createError, setCreateError] = useState<string | null>(null)
  const [loginCode, setLoginCode] = useState('')

  useEffect(() => {
    if (!session.sheetOpen) {
      setBackup(null)
      setTotpSecret(null)
      setStep('menu')
      setSavedKey(false)
      setShowSecret(false)
      setCopied(null)
      setCreateError(null)
      setLoginCode('')
    }
  }, [session.sheetOpen])

  useEffect(() => {
    if (!session.sheetOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || session.connecting) return
      if (step !== 'menu') return
      closeConnectSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session.sheetOpen, session.connecting, step])

  const markCopied = (field: 'address' | 'secret') => {
    setCopied(field)
    window.setTimeout(() => setCopied((current) => (current === field ? null : current)), 1400)
  }

  const startCreateWallet = () => {
    setCreateError(null)
    if (existingWallet) return
    try {
      setBackup(draftBetskiWallet())
      setSavedKey(false)
      setShowSecret(false)
      setStep('backup')
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create wallet')
    }
  }

  const startProtectExisting = () => {
    if (!existingWallet) return
    setBackup(existingWallet)
    setSavedKey(true)
    setTotpSecret(randomTotpSecret())
    setStep('totp')
  }

  const goToAuthenticator = () => {
    if (!backup || !savedKey) return
    setTotpSecret(randomTotpSecret())
    setStep('totp')
  }

  const finishAuthenticator = () => {
    if (!backup || !totpSecret) return
    confirmBetskiWallet(backup)
    saveTotpEnrollment(backup.address, totpSecret)
    setBackup(null)
    setTotpSecret(null)
    setSavedKey(false)
    setShowSecret(false)
    setWalletTick((n) => n + 1)
    signInEmbeddedWallet()
  }

  return (
    <AnimatePresence>
      {session.sheetOpen ? (
        <motion.div
          className="connect-wallet-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => {
            if (!session.connecting && step === 'menu') closeConnectSheet()
          }}
        >
          <motion.div
            className="connect-wallet-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-wallet-title"
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            {step === 'backup' && backup ? (
              <>
                <div className="connect-wallet-head">
                  <span className="chart-eyebrow" id="connect-wallet-title">
                    Save this key
                  </span>
                  <span className="connect-wallet-intent">Backup only</span>
                </div>
                <p className="connect-wallet-copy">
                  This is a recovery key, not your login. You will sign in with Google Authenticator.
                  Copy it now — Betski cannot recover it.
                </p>
                <div className="connect-wallet-backup-warn" role="alert">
                  I saved this private key and understand losing it or exposing it to a third party might lead to losses
                </div>
                <label className="connect-wallet-secret-block">
                  <span>Receive address</span>
                  <div className="connect-wallet-secret-row">
                    <code title={backup.address}>{shortAddress(backup.address)}</code>
                    <button
                      type="button"
                      onClick={() => void copyText(backup.address).then(() => markCopied('address'))}
                    >
                      {copied === 'address' ? <Check size={14} /> : <Copy size={14} />}
                      {copied === 'address' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </label>
                <label className="connect-wallet-secret-block">
                  <span>Private key</span>
                  <div className="connect-wallet-secret-row">
                    <code>
                      {showSecret ? backup.secretKeyBase58 : '•'.repeat(28)}
                    </code>
                    <button type="button" onClick={() => setShowSecret((open) => !open)}>
                      {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                      {showSecret ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(backup.secretKeyBase58).then(() => markCopied('secret'))}
                    >
                      {copied === 'secret' ? <Check size={14} /> : <Copy size={14} />}
                      {copied === 'secret' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </label>
                <p className="connect-wallet-hint">
                  Next you scan a QR in Google Authenticator. That app is how you log in, send funds, and
                  reveal this key later.
                </p>
                <label className="connect-wallet-check">
                  <input
                    type="checkbox"
                    checked={savedKey}
                    onChange={(e) => setSavedKey(e.target.checked)}
                  />
                  I saved this private key and understand it can drain the wallet
                </label>
                <div className="connect-wallet-backup-actions">
                  <button
                    type="button"
                    className="connect-wallet-guest"
                    onClick={() => {
                      setBackup(null)
                      setSavedKey(false)
                      setShowSecret(false)
                      setStep('menu')
                    }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="connect-wallet-confirm"
                    disabled={!savedKey}
                    onClick={goToAuthenticator}
                  >
                    Set up Authenticator
                  </button>
                </div>
              </>
            ) : step === 'totp' && backup && totpSecret ? (
              <>
                <div className="connect-wallet-head">
                  <span className="chart-eyebrow" id="connect-wallet-title">
                    Google Authenticator
                  </span>
                  <span className="connect-wallet-intent">Login + funds</span>
                </div>
                <p className="connect-wallet-copy">
                  Scan this QR in Google Authenticator. You will need a code from this app to sign in,
                  withdraw, or show your private key.
                </p>
                <AuthenticatorSetup
                  account={shortAddress(backup.address)}
                  secretBase32={totpSecret}
                  verifyLabel="Verify & sign in"
                  onVerified={finishAuthenticator}
                  onBack={() => {
                    setTotpSecret(null)
                    setStep(existingWallet ? 'menu' : 'backup')
                  }}
                />
              </>
            ) : (
              <>
                <div className="connect-wallet-head">
                  <span className="chart-eyebrow" id="connect-wallet-title">
                    Sign in
                  </span>
                  <span className="connect-wallet-intent">{intentCopy(session.intent?.kind)}</span>
                </div>

                <p className="connect-wallet-copy">
                  Betski uses Google Authenticator instead of email and password. The same codes protect
                  withdrawals and your private key.
                </p>

                {totpReady && existingWallet ? (
                  <section className="connect-wallet-class" aria-labelledby="auth-login-class">
                    <div className="connect-wallet-class-head">
                      <h3 id="auth-login-class">Google Authenticator</h3>
                      <span>Sign in</span>
                    </div>
                    <div className="connect-wallet-created">
                      <strong>Wallet on this device</strong>
                      <em>{shortAddress(existingWallet.address)}</em>
                    </div>
                    <label className="connect-wallet-secret-block">
                      <span>6-digit code</span>
                      <input
                        className="connect-wallet-totp"
                        value={loginCode}
                        onChange={(e) => setLoginCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && loginCode.length === 6 && !session.connecting) {
                            void signInWithAuthenticator(loginCode)
                          }
                        }}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="000000"
                        aria-label="Authenticator code"
                        autoFocus
                      />
                    </label>
                    <button
                      type="button"
                      className="connect-wallet-confirm connect-wallet-confirm--full"
                      disabled={loginCode.length !== 6 || session.connecting}
                      onClick={() => void signInWithAuthenticator(loginCode)}
                    >
                      {session.connecting ? 'Checking…' : 'Sign in'}
                    </button>
                  </section>
                ) : existingWallet ? (
                  <section className="connect-wallet-class" aria-labelledby="auth-protect-class">
                    <div className="connect-wallet-class-head">
                      <h3 id="auth-protect-class">Protect this wallet</h3>
                      <span>Required</span>
                    </div>
                    <div className="connect-wallet-created">
                      <strong>Wallet created on this device</strong>
                      <em>
                        {shortAddress(existingWallet.address)} — set up Google Authenticator to sign in and
                        move funds.
                      </em>
                    </div>
                    <button
                      type="button"
                      className="connect-wallet-confirm connect-wallet-confirm--full"
                      disabled={session.connecting}
                      onClick={startProtectExisting}
                    >
                      Set up Authenticator
                    </button>
                  </section>
                ) : (
                  <section className="connect-wallet-class" aria-labelledby="create-wallet-class">
                    <div className="connect-wallet-class-head">
                      <h3 id="create-wallet-class">Create account</h3>
                      <span>Betski</span>
                    </div>
                    <button
                      type="button"
                      className="connect-wallet-option connect-wallet-option--create"
                      disabled={session.connecting}
                      onClick={startCreateWallet}
                    >
                      <span className="connect-wallet-option-icon is-betski" aria-hidden />
                      <span className="connect-wallet-option-copy">
                        <strong>Create wallet</strong>
                        <em>Generate a Solana wallet, then scan Google Authenticator to sign in.</em>
                      </span>
                      <span className="connect-wallet-option-chain">Solana</span>
                    </button>
                  </section>
                )}

                <section className="connect-wallet-class" aria-labelledby="connect-wallet-class">
                  <div className="connect-wallet-class-head">
                    <h3 id="connect-wallet-class">Other wallets</h3>
                    <span>Optional</span>
                  </div>
                  <div className="connect-wallet-list">
                    {PROVIDERS.map((provider) => (
                      <button
                        key={provider.id}
                        type="button"
                        className="connect-wallet-option"
                        disabled={session.connecting}
                        onClick={() => void connectWithProvider(provider.id)}
                      >
                        <span className={`connect-wallet-option-icon is-${provider.id}`} aria-hidden>
                          <img src={provider.logo} alt="" />
                        </span>
                        <span className="connect-wallet-option-copy">
                          <strong>{provider.name}</strong>
                          <em>{provider.blurb}</em>
                        </span>
                        <span className="connect-wallet-option-chain">{provider.chain}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      className="connect-wallet-option connect-wallet-option--bypass"
                      disabled={session.connecting}
                      onClick={connectDevBypass}
                    >
                      <span className="connect-wallet-option-icon is-bypass" aria-hidden>
                        DEV
                      </span>
                      <span className="connect-wallet-option-copy">
                        <strong>Continue without wallet</strong>
                        <em>Skip sign-in to browse the rest of the app</em>
                      </span>
                      <span className="connect-wallet-option-chain">Skip</span>
                    </button>
                  </div>
                </section>

                {session.connecting ? (
                  <p className="connect-wallet-status">Checking authenticator…</p>
                ) : null}
                {session.error || createError ? (
                  <p className="connect-wallet-error">{session.error || createError}</p>
                ) : null}

                <button
                  type="button"
                  className="connect-wallet-guest"
                  disabled={session.connecting}
                  onClick={closeConnectSheet}
                >
                  Keep browsing
                </button>
              </>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

export default ConnectWalletSheet
