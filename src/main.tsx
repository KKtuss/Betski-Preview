import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './styles/typography.css'
import './charts/theme/chartTheme.css'

const VIEWPORT_BASE = 'width=device-width, initial-scale=1.0, viewport-fit=cover'

const setInteractiveWidget = (mode: 'overlays-content' | 'resizes-content') => {
  const meta = document.querySelector('meta[name="viewport"]')
  if (!meta) return
  meta.setAttribute('content', `${VIEWPORT_BASE}, interactive-widget=${mode}`)
}

const isTextEntry = (el: EventTarget | null): el is HTMLElement => {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'hidden', 'range', 'color'].includes(el.type)
  }
  return el instanceof HTMLTextAreaElement || el.isContentEditable
}

/** Search and the trade sheet stay put; other fields can lift above the keyboard. */
const syncKeyboardViewport = () => {
  const active = document.activeElement
  if (!isTextEntry(active)) {
    setInteractiveWidget('overlays-content')
    return
  }
  const overlay =
    active.classList.contains('search-input') || Boolean(active.closest('.mts-sheet'))
  setInteractiveWidget(overlay ? 'overlays-content' : 'resizes-content')
}

document.addEventListener('focusin', syncKeyboardViewport)
document.addEventListener('focusout', () => {
  requestAnimationFrame(syncKeyboardViewport)
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
