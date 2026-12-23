import { defineConfig } from 'vite'

// In Docker, file change events do not cross from the host into the container, so the watcher has to poll.
const watch = process.env.WATCH_POLL ? { chokidar: { usePolling: true } } : null

export default defineConfig({
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', watch },
  server: { proxy: { '/api': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } } },
})
