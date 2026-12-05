import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const dir = path.join(root, 'public/assets/images/site');
const archive = path.join(dir, 'seogbtools-new-uploaded-images.zip');
if (!fs.existsSync(archive)) {
  console.error('Required image archive is missing:', archive);
  process.exit(1);
}
execFileSync('unzip', ['-o', archive, '-d', dir], { stdio: 'inherit' });
const batch1 = path.join(dir, 'seogbtools-batch-1-product-images.zip');
if (fs.existsSync(batch1)) {
  execFileSync('unzip', ['-o', batch1, '-d', dir], { stdio: 'inherit' });
  execFileSync('unzip', ['-l', batch1], { stdio: 'inherit' });
}
const renames = [
  ['ChatGPT Image Nov 29, 2026, 09_47_59 PM-1.png', 'ahrefs-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_02 PM-2.png', 'semrush-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_05 PM-3.png', 'moz-pro-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_07 PM-4.png', 'ubersuggest-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_10 PM-5.png', 'majestic-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_13 PM-6.png', 'kwfinder-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_15 PM-7.png', 'spyfu-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_18 PM-8.png', 'indexification-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_20 PM-9.png', 'mangools-group-buy-cover.png'],
  ['ChatGPT Image Nov 29, 2026, 09_48_23 PM-10.png', 'screaming-frog-seo-spider-cover.png']
];
for (const [source, target] of renames) {
  const from = path.join(dir, source);
  const to = path.join(dir, target);
  if (!fs.existsSync(from) && !fs.existsSync(to)) {
    console.error('Missing image in uploaded archive:', source);
    process.exit(1);
  }
  if (fs.existsSync(from)) fs.renameSync(from, to);
  console.log('Prepared', target);
}

// Extract only the approved Ahrefs master artwork from the uploaded archive.
const masterArchive=path.join(dir,'Ahrefs-Master-GitHub-Assets (2).zip');
if(fs.existsSync(masterArchive)){
 const entries=execFileSync('unzip',['-Z1',masterArchive],{encoding:'utf8'}).split(/\r?\n/);
 for(const name of ['ahrefs-master-featured.webp','ahrefs-master-keywords.webp','ahrefs-master-backlinks.webp']){
  const matches=entries.filter(e=>path.posix.basename(e)===name);
  if(matches.length!==1)throw new Error('Expected one Ahrefs image: '+name);
  const bytes=execFileSync('unzip',['-p',masterArchive,matches[0]],{maxBuffer:10*1024*1024});
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')throw new Error('Invalid WebP: '+name);
  fs.writeFileSync(path.join(dir,name),bytes);
  console.log('Prepared',name,bytes.length,'bytes');
 }
}
