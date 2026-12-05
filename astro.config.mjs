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
        for (const name of ['seogbtools-new-uploaded-images.zip', 'seogbtools-batch-1-product-images.zip', 'Ahrefs-Final-Matching-Images (1).zip']) {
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
        // Preserve original URLs; add smaller PNG candidates only to explicitly sized lazy images.
        const distRoot = fileURLToPath(dir);
        const pages = walk(distRoot).filter(file => /\.html$/i.test(file));
        const variants = new Map();
        const responsive = { pages: 0, tags: 0, variants: 0, errors: [] };
        for (const page of pages) {
          const html = fs.readFileSync(page,'utf8');
          const tags = [...html.matchAll(/<img\b[^>]*>/gi)];
          const replacements = new Map();
          for (const [tag] of tags) {
            if (!/\bloading=["']lazy["']/i.test(tag) || /\bsrcset\s*=/i.test(tag)) continue;
            const src = tag.match(/\bsrc=["'](\/assets\/images\/[^"'?#]+\.png)["']/i)?.[1];
            const width = Number(tag.match(/\bwidth=["'](\d+)["']/i)?.[1]);
            if (!src || ![320,800].includes(width)) continue;
            const key = src + ':' + width;
            if (!variants.has(key)) {
              let result = null;
              try {
                const source = path.resolve(distRoot,'.'+decodeURIComponent(src));
                if (!source.startsWith(imageRoot+path.sep) || !fs.existsSync(source)) { variants.set(key,null); continue; }
                const bytes = fs.statSync(source).size;
                if (bytes >= 250000) {
                  const meta = await sharp(source).metadata();
                  if (meta.width > width*2 && (meta.pages||1)===1 && !meta.icc && !meta.orientation && !meta.exif) {
                    const targetWidth = width*2;
                    const candidate = await sharp(source).resize({width:targetWidth,withoutEnlargement:true}).png({compressionLevel:9,adaptiveFiltering:true}).toBuffer();
                    if (candidate.length < bytes*0.85) {
                      const dest = source.replace(/\.png$/i,'.responsive-'+targetWidth+'.png');
                      if (!fs.existsSync(dest)) {
                        fs.writeFileSync(dest,candidate);
                        result = {url:src.replace(/\.png$/i,'.responsive-'+targetWidth+'.png'),width:targetWidth,originalWidth:meta.width};
                        responsive.variants++;
                      }
                    }
                  }
                }
              } catch(error) { responsive.errors.push({src,error:String(error.message)}); }
              variants.set(key,result);
            }
            const v=variants.get(key);
            if (!v) continue;
            replacements.set(tag,tag.replace(/(\s*\/?>)$/,' srcset="'+v.url+' '+v.width+'w, '+src+' '+v.originalWidth+'w" sizes="auto, '+width+'px"$1'));
          }
          if (replacements.size) {
            fs.writeFileSync(page,html.replace(/<img\b[^>]*>/gi,tag=>{if(!replacements.has(tag))return tag;responsive.tags++;return replacements.get(tag);}));
            responsive.pages++;
          }
        }
        console.log('RESPONSIVE_IMAGE_AUDIT',JSON.stringify(responsive));
        // Exclude legacy SVG from deployment only when generated text contains no references.
        const heavySvgRefs=[];
        for(const file of walk(distRoot)) {
          if (!/\.(html|css|js|json|xml|txt|svg)$/i.test(file) || /[\\/]Title-Slide\.svg$/i.test(file)) continue;
          if (/Title-Slide\.svg/i.test(fs.readFileSync(file,'utf8'))) heavySvgRefs.push(path.relative(distRoot,file));
        }
        const legacySvg = path.join(imageRoot,'site','Title-Slide.svg');
        let svgRemovedBytes = 0;
        if (heavySvgRefs.length === 0 && fs.existsSync(legacySvg)) {
          svgRemovedBytes = fs.statSync(legacySvg).size;
          fs.unlinkSync(legacySvg);
        }
        console.log('HEAVY_SVG_USAGE',JSON.stringify({file:'Title-Slide.svg',references:heavySvgRefs,removed:svgRemovedBytes>0,removedBytes:svgRemovedBytes}));


      },
    },
  }],
  output: 'static',
  trailingSlash: 'always',
  vite: { plugins: [tailwindcss()] },
});
