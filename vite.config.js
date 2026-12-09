import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Relative asset paths, so the build works from any GitHub Pages sub-path.
  base: './',
  plugins: [react()],
  server: { port: 5183, strictPort: true },
})
