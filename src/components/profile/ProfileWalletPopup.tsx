import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowUpRight, Check, ChevronDown, Copy, Eye, EyeOff, LogOut, QrCode, ShieldAlert, Wallet, X } from 'lucide-react'
import { shortAddress } from '../../data/authApi'
import { isEmbeddedWalletFor, loadEmbeddedSecret } from '../../data/embeddedWallet'
import { getTotpEnrollment, isTotpEnrolled, saveTotpEnrollment } from '../../data/authenticatorStore'
import { listHandleRecipients, registerHandleWallet, resolveSendTarget } from '../../data/handleWallets'
import { listRecentSends, recordRecentSend } from '../../data/sendRecents'
import { moonPayApiKey, moonpayBuyUrl } from '../../data/onramp'
import type { SessionUser } from '../../types/session'
import { isSolanaAddress, secretKeyToJsonArray } from '../../utils/solanaKeys'
import { randomTotpSecret, verifyTotpCode } from '../../utils/totp'
import { explorerAddressUrl, explorerTxUrl, fetchSolBalance, sendSolTransfer } from '../../utils/solanaRpc'
import { renderAddressQrSvg } from '../../utils/qrSvg'
import { onAvatarError } from '../../utils/avatarUrl'
import AuthenticatorSetup from '../auth/AuthenticatorSetup'
import './ProfileWalletPopup.css'

type WalletTab = 'receive' | 'send' | 'topup' | 'key'
type SendMode = 'wallet' | 'handle'

const WALLET_TABS: Array<[WalletTab, string]> = [
  ['receive', 'Receive'],
  ['send', 'Send'],
  ['topup', 'Top up'],
  ['key', 'Key']
]

const MoonPayTopup = lazy(() => import('./MoonPayTopup'))

type ProfileWalletPopupProps = {
  user: SessionUser
  onClose: () => void
  onLogout: () => void
}

const copyText = async (value: string) => {
  await navigator.clipboard.writeText(value)
}

const ProfileWalletPopup = ({ user, onClose, onLogout }: ProfileWalletPopupProps) => {
  const [tab, setTab] = useState<WalletTab>('receive')
  const [copied, setCopied] = useState<string | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [balanceError, setBalanceError] = useState<string | null>(null)
  const [toAddress, setToAddress] = useState('')
  const [sendMode, setSendMode] = useState<SendMode>('handle')
  const [amount, setAmount] = useState('')
  const [sendConfirm, setSendConfirm] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [txSig, setTxSig] = useState<string | null>(null)
  const [recentsOpen, setRecentsOpen] = useState(false)
  const [recentSends, setRecentSends] = useState(listRecentSends)
  const recentsRef = useRef<HTMLDivElement>(null)
  const [riskOne, setRiskOne] = useState(false)
  const [riskTwo, setRiskTwo] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const [keyUnlocked, setKeyUnlocked] = useState(false)
  const [keyError, setKeyError] = useState<string | null>(null)
  const [secretFormat, setSecretFormat] = useState<'base58' | 'json'>('base58')
  const [totpCode, setTotpCode] = useState('')
  const [totpEnrolled, setTotpEnrolled] = useState(() => isTotpEnrolled(user.address))
  const [enrollSecret] = useState(() => randomTotpSecret())

  const embedded = isEmbeddedWalletFor(user.address)
  const canSend = embedded && user.chain === 'solana'
  const qrSvg = useMemo(() => renderAddressQrSvg(user.address), [user.address])
  const secret = embedded ? loadEmbeddedSecret(user.address) : null
  const secretValue =
    secret && secretFormat === 'json' ? secretKeyToJsonArray(secret.secretKey) : secret?.secretKeyBase58 ?? ''
  const handleRecipients = useMemo(() => listHandleRecipients(user.handle), [user.handle])
  const sendTarget = useMemo(
    () => resolveSendTarget(toAddress, user.handle, user.address),
    [toAddress, user.handle, user.address]
  )
  const resolvedPayAddress = sendTarget.kind === 'address' || sendTarget.kind === 'handle' ? sendTarget.address : undefined
  const handleQuery = toAddress.trim().replace(/^@/, '').toLowerCase()
  const visibleHandles = handleRecipients.filter((recipient) => {
    if (!handleQuery) return recipient.isFriendski
    return (
      recipient.handle.toLowerCase().includes(handleQuery) ||
      recipient.displayName.toLowerCase().includes(handleQuery)
    )
  })

  useEffect(() => {
    if (user.chain === 'solana') registerHandleWallet(user.handle, user.address)
  }, [user.address, user.chain, user.handle])

  useEffect(() => {
    if (user.chain !== 'solana') return
    let cancelled = false
    setBalanceError(null)
    fetchSolBalance(user.address)
      .then((sol) => {
        if (!cancelled) setBalance(sol)
      })
      .catch((err: unknown) => {
        if (!cancelled) setBalanceError(err instanceof Error ? err.message : 'Could not load SOL balance')
      })
    return () => {
      cancelled = true
    }
  }, [user.address, user.chain, txSig])

  useEffect(() => {
    if (!recentsOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!recentsRef.current?.contains(event.target as Node)) setRecentsOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [recentsOpen])

  const markCopied = (id: string) => {
    setCopied(id)
    window.setTimeout(() => setCopied((current) => (current === id ? null : current)), 1400)
  }

  const submitSend = async () => {
    if (!secret || !sendConfirm || !resolvedPayAddress) return
    const enrollment = getTotpEnrollment(user.address)
    if (!enrollment) {
      setSendError('Set up Google Authenticator before sending.')
      return
    }
    const totpOk = await verifyTotpCode(enrollment.secretBase32, totpCode)
    if (!totpOk) {
      setSendError('Invalid authenticator code.')
      return
    }
    setSendError(null)
    setSending(true)
    try {
      const signature = await sendSolTransfer({
        fromAddress: user.address,
        toAddress: resolvedPayAddress,
        solAmount: Number(amount),
        secretKey: secret.secretKey
      })
      recordRecentSend({
        address: resolvedPayAddress,
        handle: sendTarget.kind === 'handle' ? sendTarget.handle : undefined
      })
      setRecentSends(listRecentSends())
      setTxSig(signature)
      setAmount('')
      setToAddress('')
      setTotpCode('')
      setSendConfirm(false)
      setRecentsOpen(false)
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Send failed')
    } finally {
      setSending(false)
    }
  }

  const revealPrivateKey = async () => {
    if (keyUnlocked) {
      setShowSecret((open) => !open)
      return
    }
    const enrollment = getTotpEnrollment(user.address)
    if (!enrollment) {
      setKeyError('Set up Google Authenticator before revealing the key.')
      return
    }
    const totpOk = await verifyTotpCode(enrollment.secretBase32, totpCode)
    if (!totpOk) {
      setKeyError('Invalid authenticator code.')
      return
    }
    setKeyError(null)
    setKeyUnlocked(true)
    setShowSecret(true)
  }

  const onrampCurrency = user.chain === 'evm' ? 'eth' : 'sol'
  const moonPayKey = moonPayApiKey()
  const sendReady =
    canSend &&
    totpEnrolled &&
    totpCode.length === 6 &&
    sendConfirm &&
    Boolean(resolvedPayAddress) &&
    resolvedPayAddress !== user.address &&
    Number(amount) > 0 &&
    !sending

  return (
    <div className="profile-notif-settings-overlay" role="presentation" onClick={onClose}>
      <div
        id="profile-wallet-popup"
        className="profile-notif-settings-popup profile-wallet-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-wallet-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-wallet-header">
          <div className="profile-wallet-header-main">
            <Wallet size={16} strokeWidth={2} />
            <h3 id="profile-wallet-heading">Wallet</h3>
          </div>
          <div className="profile-wallet-header-actions">
            <button type="button" className="profile-wallet-logout" onClick={onLogout}>
              <LogOut size={14} strokeWidth={2} />
              Log out
            </button>
            <button type="button" className="notif-settings-close" onClick={onClose} aria-label="Close wallet">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="profile-wallet-summary">
          <span className="profile-wallet-provider">
            {user.provider === 'betski' ? 'Betski wallet' : user.provider === 'phantom' ? 'Phantom' : 'MetaMask'}
            <em>{user.chain === 'evm' ? 'EVM' : 'Solana'}</em>
          </span>
          {user.chain === 'solana' ? (
            <span className="profile-wallet-balance" title={balanceError ?? undefined}>
              {balance == null ? (balanceError ? 'Balance unavailable' : 'Loading…') : `${balance.toFixed(4)} SOL`}
            </span>
          ) : (
            <span className="profile-wallet-balance">On-chain send uses your EVM wallet</span>
          )}
        </div>

        <div className="profile-wallet-tabs" role="tablist" aria-label="Wallet actions">
          <motion.div
            className="profile-wallet-tabs-thumb"
            animate={{ x: `${Math.max(0, WALLET_TABS.findIndex(([id]) => id === tab)) * 100}%` }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          {WALLET_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`profile-wallet-tab${tab === id ? ' active' : ''}`}
              onClick={() => {
                setTab(id)
                if (id === 'send') {
                  setSendMode('handle')
                  setRecentsOpen(false)
                }
                if (id !== 'key') {
                  setShowSecret(false)
                  setKeyUnlocked(false)
                  setKeyError(null)
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={`profile-wallet-body${moonPayKey ? ' profile-wallet-body-onramp' : ''}`}>
        {tab === 'receive' ? (
          <section className="profile-wallet-section" aria-label="Receive">
            <div className="profile-wallet-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <p className="profile-wallet-note">Scan to receive {user.chain === 'evm' ? 'ETH' : 'SOL'} at this address.</p>
            <div className="profile-wallet-address-row">
              <code>{user.address}</code>
              <button
                type="button"
                onClick={() => void copyText(user.address).then(() => markCopied('address'))}
              >
                {copied === 'address' ? <Check size={14} /> : <Copy size={14} />}
                {copied === 'address' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <a className="profile-wallet-link" href={user.chain === 'evm' ? `https://etherscan.io/address/${user.address}` : explorerAddressUrl(user.address)} target="_blank" rel="noreferrer">
              {user.chain === 'evm' ? 'View on Etherscan' : 'View on Solscan'}
              <ArrowUpRight size={12} />
            </a>
          </section>
        ) : null}

        {tab === 'send' ? (
          <section className="profile-wallet-section profile-wallet-section-send" aria-label="Send">
            {canSend && !totpEnrolled ? (
              <>
                <p className="profile-wallet-note">
                  Google Authenticator is required before any send or withdrawal.
                </p>
                <AuthenticatorSetup
                  account={shortAddress(user.address)}
                  secretBase32={enrollSecret}
                  onVerified={() => {
                    saveTotpEnrollment(user.address, enrollSecret)
                    setTotpEnrolled(true)
                  }}
                />
              </>
            ) : canSend ? (
              <>
                <div className="profile-wallet-field">
                  <div className="profile-wallet-field-head">
                    <span>Recipient</span>
                    <div className="profile-wallet-mode" role="tablist" aria-label="Send to">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sendMode === 'handle'}
                        className={sendMode === 'handle' ? 'is-active' : ''}
                        onClick={() => {
                          setSendMode('handle')
                          setRecentsOpen(false)
                        }}
                      >
                        Handle
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sendMode === 'wallet'}
                        className={sendMode === 'wallet' ? 'is-active' : ''}
                        onClick={() => {
                          setSendMode('wallet')
                        }}
                      >
                        Wallet
                      </button>
                    </div>
                  </div>
                  <input
                    value={toAddress}
                    onChange={(e) => {
                      const next = e.target.value.trim()
                      setToAddress(next)
                      if (next.startsWith('@')) setSendMode('handle')
                      else if (isSolanaAddress(next)) setSendMode('wallet')
                    }}
                    placeholder={sendMode === 'handle' ? 'Friendski' : 'Solana address'}
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
                {sendMode === 'handle' ? (
                  <div className="profile-wallet-friends" role="listbox" aria-label="Friendskis">
                    {visibleHandles.length === 0 ? (
                      <p className="profile-wallet-note">No matching friendskis.</p>
                    ) : (
                      visibleHandles.map((recipient) => (
                        <button
                          key={recipient.handle}
                          type="button"
                          role="option"
                          aria-selected={sendTarget.kind === 'handle' && sendTarget.handle === recipient.handle}
                          className={`profile-wallet-friend${
                            sendTarget.kind === 'handle' && sendTarget.handle === recipient.handle ? ' is-selected' : ''
                          }`}
                          onClick={() => {
                            setSendMode('handle')
                            setToAddress(recipient.handle)
                          }}
                        >
                          <img src={recipient.avatar} alt="" onError={onAvatarError} />
                          <span>{recipient.handle}</span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
                {sendTarget.kind === 'handle' && sendTarget.handle && sendTarget.error ? (
                  <p className="profile-wallet-note is-warn">{sendTarget.error}</p>
                ) : sendTarget.kind === 'invalid' ? (
                  <p className="profile-wallet-note is-warn">{sendTarget.error}</p>
                ) : sendTarget.kind === 'address' ? (
                  <p className="profile-wallet-note">Pays {shortAddress(sendTarget.address)}</p>
                ) : null}
                {sendMode === 'wallet' ? (
                <div className="profile-wallet-recents" ref={recentsRef}>
                  <button
                    type="button"
                    className="profile-wallet-recents-btn"
                    aria-expanded={recentsOpen}
                    aria-haspopup="listbox"
                    onClick={() => setRecentsOpen((open) => !open)}
                  >
                    <span>Previous addresses</span>
                    <ChevronDown size={14} strokeWidth={2} className={recentsOpen ? 'is-open' : ''} />
                  </button>
                  {recentsOpen ? (
                    <div className="profile-wallet-recents-menu" role="listbox" aria-label="Previous addresses">
                      {recentSends.length === 0 ? (
                        <p className="profile-wallet-note">No previous sends yet.</p>
                      ) : (
                        recentSends.map((recent) => (
                          <button
                            key={`${recent.address}-${recent.at}`}
                            type="button"
                            role="option"
                            className="profile-wallet-recents-item"
                            onClick={() => {
                              setSendMode('wallet')
                              setToAddress(recent.address)
                              setRecentsOpen(false)
                            }}
                          >
                            <span>{shortAddress(recent.address)}</span>
                            <em>{recent.address}</em>
                          </button>
                        ))
                      )}
                    </div>
                  ) : null}
                </div>
                ) : null}
                <div className="profile-wallet-field">
                  <span>Google Authenticator</span>
                  <input
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6-digit code"
                    aria-label="Authenticator code"
                    className="profile-wallet-totp"
                  />
                </div>
                <div className="profile-wallet-send-foot">
                <label className="profile-wallet-check">
                  <input
                    type="checkbox"
                    checked={sendConfirm}
                    onChange={(e) => setSendConfirm(e.target.checked)}
                  />
                  I understand this send cannot be reversed
                </label>
                {sendError ? <p className="profile-wallet-error">{sendError}</p> : null}
                {txSig ? (
                  <a className="profile-wallet-link" href={explorerTxUrl(txSig)} target="_blank" rel="noreferrer">
                    Sent · view transaction
                    <ArrowUpRight size={12} />
                  </a>
                ) : null}
                <div className="profile-wallet-send-bar">
                  <label className="profile-wallet-send-amount">
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.00"
                      aria-label="Amount in SOL"
                    />
                    <em>SOL</em>
                  </label>
                  <button
                    type="button"
                    className="profile-wallet-primary"
                    disabled={!sendReady}
                    onClick={() => void submitSend()}
                  >
                    {sending
                      ? 'Sending…'
                      : sendTarget.kind === 'handle' && sendTarget.handle
                        ? `Send ${sendTarget.handle}`
                        : 'Send'}
                  </button>
                </div>
                </div>
              </>
            ) : (
              <p className="profile-wallet-note">
                In-app send is for Betski-created Solana wallets. {user.provider === 'phantom'
                  ? 'Send from Phantom if you connected that wallet.'
                  : 'Send from MetaMask if you connected that wallet.'}
              </p>
            )}
          </section>
        ) : null}

        {tab === 'topup' ? (
          <section
            className={`profile-wallet-section${moonPayKey ? ' profile-wallet-section-topup' : ''}`}
            aria-label="Top up"
          >
            {moonPayKey ? (
              <>
                <Suspense fallback={<div className="profile-wallet-moonpay profile-wallet-moonpay-loading">Loading MoonPay…</div>}>
                  <MoonPayTopup address={user.address} currency={onrampCurrency} />
                </Suspense>
                <div className="profile-wallet-onramp-fallback">
                  <a href={moonpayBuyUrl(user.address, onrampCurrency, { includeWallet: false })} target="_blank" rel="noreferrer">
                    Open MoonPay in a new tab
                  </a>
                  <button type="button" onClick={() => setTab('receive')}>
                    Send from CEX / wallet
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="profile-wallet-topup-hero">
                  <img
                    className="profile-wallet-moonpay-logo"
                    src="/assets/wallets/moonpay-lockup.png"
                    alt="MoonPay"
                  />
                  <p className="profile-wallet-note">
                    Buy {onrampCurrency.toUpperCase()} with a card and it arrives at {shortAddress(user.address)}.
                    You complete KYC with the provider, not inside Betski.
                  </p>
                </div>
                <div className="profile-wallet-actions">
                  <a
                    className="profile-wallet-primary profile-wallet-primary-link"
                    href={moonpayBuyUrl(user.address, onrampCurrency, { includeWallet: false })}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Top up with MoonPay
                  </a>
                  <button type="button" className="profile-wallet-secondary" onClick={() => setTab('receive')}>
                    Send from CEX / wallet
                  </button>
                </div>
              </>
            )}
          </section>
        ) : null}

        {tab === 'key' ? (
          <section className="profile-wallet-section" aria-label="Private key">
            {secret && !totpEnrolled ? (
              <>
                <p className="profile-wallet-note">
                  Google Authenticator is required before you can show or copy this private key.
                </p>
                <AuthenticatorSetup
                  account={shortAddress(user.address)}
                  secretBase32={enrollSecret}
                  onVerified={() => {
                    saveTotpEnrollment(user.address, enrollSecret)
                    setTotpEnrolled(true)
                  }}
                />
              </>
            ) : secret ? (
              <>
                <div className={`profile-wallet-secret-well${showSecret && keyUnlocked && riskOne && riskTwo ? ' is-revealed' : ''}`}>
                  {showSecret && keyUnlocked && riskOne && riskTwo ? (
                    <>
                      <code className="profile-wallet-secret">{secretValue}</code>
                      <button
                        type="button"
                        className="profile-wallet-secondary"
                        onClick={() => void copyText(secretValue).then(() => markCopied('secret'))}
                      >
                        {copied === 'secret' ? <Check size={14} /> : <Copy size={14} />}
                        {copied === 'secret' ? 'Copied' : 'Copy private key'}
                      </button>
                    </>
                  ) : (
                    <p className="profile-wallet-note">
                      Private key hidden. Confirm below and enter Google Authenticator to reveal it.
                    </p>
                  )}
                </div>
                <div className="profile-wallet-danger" role="alert">
                  <ShieldAlert size={22} strokeWidth={2} />
                  <div>
                    Anyone with this key can have complete access to your funds. Never share it, never paste it into a site,
                    and don’t screenshot it on a shared screen.
                  </div>
                </div>
                <div className="profile-wallet-field">
                  <span>Google Authenticator</span>
                  <input
                    value={totpCode}
                    onChange={(e) => {
                      setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      setKeyUnlocked(false)
                      setShowSecret(false)
                      setKeyError(null)
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6-digit code"
                    aria-label="Authenticator code"
                    className="profile-wallet-totp"
                  />
                </div>
                <div className="profile-wallet-actions">
                  <label className="profile-wallet-check">
                    <input type="checkbox" checked={riskOne} onChange={(e) => setRiskOne(e.target.checked)} />
                    I understand this key is the wallet
                  </label>
                  <label className="profile-wallet-check">
                    <input type="checkbox" checked={riskTwo} onChange={(e) => setRiskTwo(e.target.checked)} />
                    Nobody else can see my screen right now
                  </label>
                  {keyError ? <p className="profile-wallet-error">{keyError}</p> : null}
                  <div className="profile-wallet-key-actions">
                    <button
                      type="button"
                      className="profile-wallet-secondary"
                      disabled={!riskOne || !riskTwo || (!keyUnlocked && totpCode.length !== 6)}
                      onClick={() => void revealPrivateKey()}
                    >
                      {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                      {showSecret ? 'Hide key' : 'Reveal key'}
                    </button>
                    <button
                      type="button"
                      className={`profile-wallet-format${secretFormat === 'base58' ? ' is-active' : ''}`}
                      onClick={() => setSecretFormat('base58')}
                    >
                      Base58
                    </button>
                    <button
                      type="button"
                      className={`profile-wallet-format${secretFormat === 'json' ? ' is-active' : ''}`}
                      onClick={() => setSecretFormat('json')}
                    >
                      JSON
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <p className="profile-wallet-note">
                Betski does not hold a private key for {user.provider === 'phantom' ? 'Phantom' : 'MetaMask'}.
                Export it from that wallet if you need a backup.
              </p>
            )}
          </section>
        ) : null}
        </div>

        <p className="profile-wallet-footnote">
          <QrCode size={11} /> {shortAddress(user.address)}
        </p>
      </div>
    </div>
  )
}

export default ProfileWalletPopup
