import { useEffect, useState } from 'react'

const reelStillCache = new Map<string, string>()

/** A pile of hidden videos never starts loading, so only a couple run at once. */
const pending: Array<() => void> = []
let active = 0
const MAX_ACTIVE = 2

function pump() {
  while (active < MAX_ACTIVE && pending.length) {
    active += 1
    const start = pending.shift()
    start?.()
  }
}

/** One still from a local reel, so a thumbnail is an image and not a paused video. */
export function useReelStill(src: string | null): string | null {
  const [url, setUrl] = useState<string | null>(() => (src ? reelStillCache.get(src) ?? null : null))

  useEffect(() => {
    if (!src) {
      setUrl(null)
      return
    }
    const cached = reelStillCache.get(src)
    if (cached) {
      setUrl(cached)
      return
    }

    let cancelled = false
    let captured = false
    let started = false
    let video: HTMLVideoElement | null = null

    const release = () => {
      if (!started) return
      started = false
      active = Math.max(0, active - 1)
      pump()
    }

    const finish = () => {
      if (!video || cancelled || captured || reelStillCache.has(src)) return
      const width = video.videoWidth
      const height = video.videoHeight
      if (!width || !height) return
      captured = true
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(video, 0, 0, width, height)
      const el = video
      canvas.toBlob((blob) => {
        el.src = ''
        release()
        if (!blob || cancelled) return
        const objectUrl = URL.createObjectURL(blob)
        reelStillCache.set(src, objectUrl)
        setUrl(objectUrl)
      }, 'image/jpeg', 0.86)
    }

    const start = () => {
      started = true
      if (cancelled) {
        release()
        return
      }
      video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'auto'
      video.src = src
      video.addEventListener('loadeddata', finish)
      video.addEventListener('canplay', finish)
    }

    pending.push(start)
    pump()

    return () => {
      cancelled = true
      const index = pending.indexOf(start)
      if (index >= 0) pending.splice(index, 1)
      if (video) {
        video.removeEventListener('loadeddata', finish)
        video.removeEventListener('canplay', finish)
        video.src = ''
      }
      if (started && !captured) release()
    }
  }, [src])

  return url
}
