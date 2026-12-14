import { defineConfig } from 'vite';
import { resolve } from 'path';
import { readFileSync } from 'fs';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

const banner = `/**
 * @license Apache-2.0
 * @name ${pkg.name}
 * @version ${pkg.version}
 * @author Softwarity (https://www.softwarity.io/)
 * @see https://github.com/softwarity/resizable
 */`;

export default defineConfig({
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      fileName: 'resizable',
      formats: ['es'],
    },
    minify: true,
    rollupOptions: {
      output: { banner },
    },
  },
  server: {
    open: '/demo/index.html',
  },
});
