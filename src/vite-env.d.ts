/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AUTH_API_BASE?: string
  readonly VITE_SOLANA_RPC_URL?: string
  readonly VITE_MOONPAY_API_KEY?: string
  readonly VITE_MOONPAY_SIGN_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
