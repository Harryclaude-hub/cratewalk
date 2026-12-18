import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// The Supabase client package is replaced by an in-memory demo client.
// VITE_BASE sets the sub path when served from a project page.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  resolve: { alias: { '@supabase/supabase-js': fileURLToPath(new URL('./src/demo/client.ts', import.meta.url)) } },
  plugins: [react(), tailwindcss()],
  server: { host: true, port: 5173 },
  build: { target: 'es2022', sourcemap: false },
})
