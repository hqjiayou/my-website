import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import App from '@/App'
import '@/assets/styles/globals.css'

// 深色模式在首帧前定版，避免闪白：用户存过的选择优先，否则跟随系统。
try {
  const saved = window.localStorage.getItem('portal.theme')
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  if (saved === 'dark' || (saved !== 'light' && prefersDark)) {
    document.documentElement.classList.add('dark')
  }
} catch {
  // 读不到就用浅色，不挡启动。
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js')
  })
}
