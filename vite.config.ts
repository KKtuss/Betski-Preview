import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { linkPreviewApiPlugin } from './vite-plugins/linkPreviewApi'
import { moonpaySignPlugin } from './vite-plugins/moonpaySign'

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), linkPreviewApiPlugin(), moonpaySignPlugin()],
  server: {
    host: true,
    proxy: {
      '/solana-rpc': {
        target: 'https://solana-rpc.publicnode.com',
        changeOrigin: true,
        rewrite: () => '/'
      }
    }
  },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: 'js/[name]-[hash].js',
        chunkFileNames: 'js/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          const name = assetInfo.name ?? ''
          return name.endsWith('.css') ? 'css/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'
        },
        manualChunks(id) {
          if (id.includes('node_modules/@moonpay')) return 'moonpay'
          if (id.includes('node_modules/framer-motion')) return 'motion'
          if (id.includes('node_modules/lucide-react')) return 'icons'
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) return 'react'
        }
      }
    }
  }
})
