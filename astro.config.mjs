import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  integrations: [{
    name: 'exclude-build-source-archives',
    hooks: {
      'astro:build:done': ({ dir }) => {
        let removedBytes = 0;
        for (const name of ['seogbtools-new-uploaded-images.zip', 'seogbtools-batch-1-product-images.zip']) {
          const file = fileURLToPath(new URL('assets/images/site/' + name, dir));
          if (fs.existsSync(file)) {
            removedBytes += fs.statSync(file).size;
            fs.unlinkSync(file);
          }
        }
        console.log('SOURCE_ARCHIVE_DEPLOYMENT_CLEANUP', JSON.stringify({ removedBytes }));
      },
    },
  }],
  output: 'static',
  trailingSlash: 'always',
  vite: { plugins: [tailwindcss()] },
});
