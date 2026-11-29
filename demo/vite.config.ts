import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// GitHub Pages serves the demo from /three-ue-controls/.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/three-ue-controls/' : '/',
  resolve: {
    alias: {
      'three-ue-controls': fileURLToPath(new URL('../src/index.ts', import.meta.url)),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
}))
