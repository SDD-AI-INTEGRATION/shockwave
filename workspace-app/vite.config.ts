import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
export default defineConfig({
  root:resolve('apps/web'),
  plugins:[react(), {
    // Browser util shims probe generator support with Function(). All supported
    // browsers implement generators, so emit the equivalent literal instead.
    name: 'csp-generator-probe',
    renderChunk(code) {
      return code.replace(/Function\(\s*(["'])return function\*\(\) \{\}\1\s*\)\(\)/g, '(function*(){})');
    },
  }],
  resolve:{alias:{exceljs:resolve('.generated/exceljs.mjs')}},
  build:{rollupOptions:{input:[resolve('apps/web/index.html'),resolve('apps/web/fase-1/operations.html')]},outDir:resolve('dist'),emptyOutDir:true}
});
