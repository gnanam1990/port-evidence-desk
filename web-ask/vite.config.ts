import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Builds the "Ask the desk" panel into one ES module that the Node server
 * serves at /static/ask.js. React and OpenUI are bundled in; nothing loads
 * from a CDN at runtime.
 */
export default defineConfig({
  root: here,
  logLevel: 'warn',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: path.join(here, '..', 'src', 'ui', 'static'),
    emptyOutDir: false,
    sourcemap: false,
    minify: true,
    lib: {
      entry: path.join(here, 'src', 'main.ts'),
      formats: ['es'],
      fileName: () => 'ask.js',
    },
  },
});
