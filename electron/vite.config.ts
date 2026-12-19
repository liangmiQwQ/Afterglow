import { defineConfig } from 'vite-plus'

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/electron',
    target: 'node24',
    lib: {
      entry: {
        main: 'electron/main.ts',
        preload: 'electron/preload.ts',
        guest: 'electron/guest.ts'
      },
      formats: ['cjs'],
      fileName: (_format, name) => `${name}.cjs`
    },
    rolldownOptions: { external: ['electron', /^node:/] }
  }
})
