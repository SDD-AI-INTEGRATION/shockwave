import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
export default defineConfig(({mode})=>{
  const root=resolve(mode==='self-hosted'||mode==='legacy-sites'?'apps/web':'sites-v133/apps/web');
  return {
  root,
  plugins:[react(), ...(mode==='self-hosted'||mode==='legacy-sites'?[tailwindcss()]:[]), {
    // Browser util shims probe generator support with Function(). All supported
    // browsers implement generators, so emit the equivalent literal instead.
    name: 'csp-generator-probe',
    renderChunk(code) {
      return code.replace(/Function\(\s*(["'])return function\*\(\) \{\}\1\s*\)\(\)/g, '(function*(){})');
    },
  }],
  resolve:{alias:{exceljs:resolve('.generated/exceljs.mjs')}},
  build:{rollupOptions:{input:[resolve(root,'index.html'),resolve(root,'fase-1/operations.html')]},outDir:resolve('dist'),emptyOutDir:true}
};
});
