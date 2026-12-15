import type { SyntheticEvent } from 'react'
import { PROFILE_AVATARS, PROFILE_BY_HANDLE } from '../data/profileRegistry'

export const DEFAULT_AVATAR = '/Stems/BetskiPEFFPEE.png'

/** Map retired placeholder paths and empty values to a valid avatar URL. */
export function normalizeAvatarUrl(url?: string | null): string {
  const trimmed = url?.trim()
  if (!trimmed || trimmed.includes('betskuu.png')) return DEFAULT_AVATAR
  return trimmed
}

/** Prefer a saved custom avatar; otherwise the canonical registry image. */
export function resolveProfileAvatar(handle: string, url?: string | null): string {
  const registryAvatar = PROFILE_BY_HANDLE[handle]?.avatar ?? PROFILE_AVATARS[handle]
  const trimmed = url?.trim() ?? ''
  const normalized = normalizeAvatarUrl(trimmed)
  const registryNorm = normalizeAvatarUrl(registryAvatar)
  const isCustom =
    Boolean(trimmed) &&
    normalized !== registryNorm &&
    !trimmed.includes('betskuu.png')
  if (isCustom) return normalized
  return normalizeAvatarUrl(registryAvatar ?? url)
}

/** Square, transparent-friendly data URL for profile photo uploads. */
export function readProfileAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Choose an image'))
      return
    }
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const size = 256
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('Could not process image'))
        return
      }
      const scale = Math.min(size / Math.max(img.width, 1), size / Math.max(img.height, 1))
      const w = img.width * scale
      const h = img.height * scale
      ctx.clearRect(0, 0, size, size)
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not read image'))
    }
    img.src = objectUrl
  })
}

export const onAvatarError = (e: SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget
  if (img.src.includes('BetskiPEFFPEE.png')) return
  img.onerror = null
  img.src = DEFAULT_AVATAR
}
