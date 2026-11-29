import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// The demo shows the controls from src, or, built for the site, the package published (PACKAGE, its unpacked folder).
// GitHub Pages serves it from /three-ue-controls/.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/three-ue-controls/' : '/',
  resolve: {
    alias: {
      'three-ue-controls': process.env.PACKAGE ?? fileURLToPath(new URL('../src/UEControls.ts', import.meta.url)),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
}))
