import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // Native and large runtime deps stay in node_modules; workspace packages are bundled.
  packages: 'external',
  alias: { '@meetdo/shared': '../../packages/shared/src/index.ts' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
cpSync('drizzle', 'dist/drizzle', { recursive: true });
console.log('server built to dist/');
