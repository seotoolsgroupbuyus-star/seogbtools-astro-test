import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  integrations: [{
    name: 'exclude-build-source-archives',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        let removedBytes = 0;
        for (const name of ['seogbtools-new-uploaded-images.zip', 'seogbtools-batch-1-product-images.zip']) {
          const file = fileURLToPath(new URL('assets/images/site/' + name, dir));
          if (fs.existsSync(file)) {
            removedBytes += fs.statSync(file).size;
            fs.unlinkSync(file);
          }
        }
        console.log('SOURCE_ARCHIVE_DEPLOYMENT_CLEANUP', JSON.stringify({ removedBytes }));
        // Recompress large deployed PNGs without changing their pixels, format or URLs.
        // Never modify the original public directory or source archives.
        const imageRoot = fileURLToPath(new URL('assets/images/', dir));
        const walk = folder => fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(folder,e.name)) : e.isFile() ? [path.join(folder,e.name)] : []) : [];
        const report = { checked: 0, optimized: 0, savedBytes: 0, skipped: [], heavyRemaining: [] };
        for (const file of walk(imageRoot)) {
          const bytes = fs.statSync(file).size;
          if (bytes < 1000000 || !/\.(png|webp|svg)$/i.test(file)) continue;
          const relative = path.relative(imageRoot,file);
          if (/\.png$/i.test(file)) {
            report.checked++;
            try {
              const original = fs.readFileSync(file);
              const meta = await sharp(original).metadata();
              if ((meta.pages || 1) > 1 || meta.depth !== 'uchar' || meta.icc || meta.orientation || meta.exif) { report.skipped.push({file:relative,reason:'special metadata or image format'}); }
              else {
                const candidate = await sharp(original).png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }).toBuffer();
                if (candidate.length < original.length) {
                  const before = await sharp(original).ensureAlpha().raw().toBuffer({resolveWithObject:true});
                  const after = await sharp(candidate).ensureAlpha().raw().toBuffer({resolveWithObject:true});
                  if (before.info.width === after.info.width && before.info.height === after.info.height && before.data.equals(after.data)) {
                    fs.writeFileSync(file,candidate);
                    report.optimized++;
                    report.savedBytes += original.length-candidate.length;
                  } else report.skipped.push({file:relative,reason:'pixel comparison failed'});
                }
              }
            } catch (error) { report.skipped.push({file:relative,reason:String(error.message)}); }
          }
          const remaining=fs.statSync(file).size;
          if(remaining>=1000000)report.heavyRemaining.push({file:relative,bytes:remaining});
        }
        console.log('LOSSLESS_IMAGE_OPTIMIZATION', JSON.stringify(report));

      },
    },
  }],
  output: 'static',
  trailingSlash: 'always',
  vite: { plugins: [tailwindcss()] },
});
