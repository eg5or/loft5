import { build } from 'esbuild'

// The CLI drives this isolated browser-only bundle without a server.
await build({
  entryPoints: ['tools/diagnostics.mjs'],
  bundle: true,
  minify: true,
  format: 'iife',
  legalComments: 'inline',
  target: 'es2022',
  outfile: 'dist/diagnostics.js',
})
