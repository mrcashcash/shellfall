import { existsSync, readdirSync, rmSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// In Docker, file change events do not cross from the host into the container, so the watcher has to poll.
const watch = process.env.WATCH_POLL ? { chokidar: { usePolling: true } } : null

/** Every file under `dir`, as forward-slash paths relative to it. */
function listFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
  )
}

/**
 * Stands in for `emptyOutDir`. Vite empties the output folder by deleting its subfolders and making them again, and
 * `wrangler dev`'s watcher on Windows then sometimes misses the files written into the new `assets` folder: it keeps
 * its old file list and answers the request for the new script with index.html (a blank page until it is restarted).
 * So the folders stay in place, the build writes over them, and this deletes only the files the build did not produce.
 */
function pruneStaleOutput(): Plugin {
  let root = ''
  let publicDir = ''
  return {
    name: 'prune-stale-output',
    apply: 'build',
    configResolved(config) {
      root = config.root
      publicDir = config.publicDir
    },
    writeBundle(options, bundle) {
      if (!options.dir) return
      const outDir = resolve(root, options.dir)
      // Same rule Vite applies before emptying: never delete in a folder outside the project.
      const fromRoot = relative(root, outDir)
      if (!fromRoot || fromRoot.startsWith('..') || isAbsolute(fromRoot)) return
      const keep = new Set([...Object.keys(bundle), ...listFiles(publicDir)])
      for (const file of listFiles(outDir)) {
        if (!keep.has(file) && !file.startsWith('.git/')) rmSync(join(outDir, file), { force: true })
      }
    },
  }
}

export default defineConfig({
  plugins: [pruneStaleOutput()],
  build: {
    outDir: 'dist',
    // Not emptied: see pruneStaleOutput.
    emptyOutDir: false,
    target: 'es2022',
    watch,
    // Every browser that can run the es2022 output understands <link rel="modulepreload"> or loads fine without it.
    modulePreload: { polyfill: false },
    // The game chunk is well under this; the Three.js chunk is larger but rarely changes.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        // Three.js (core and addons) goes in its own file, so a game-code change leaves its hashed name, and the browser's cached copy, alone.
        codeSplitting: { groups: [{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ }] },
      },
    },
  },
  server: { proxy: { '/api': 'http://localhost:8787', '/ws': { target: 'ws://localhost:8787', ws: true } } },
})
