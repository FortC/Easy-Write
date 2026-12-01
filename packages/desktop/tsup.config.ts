import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['electron/main.ts', 'electron/preload.ts'],
  format: ['cjs'],
  outDir: 'dist-electron',
  target: 'node20',
  platform: 'node',
  clean: true,
  bundle: true,
  external: ['electron'],
  noExternal: [/^(?!electron$).*/],
  splitting: false,
});
