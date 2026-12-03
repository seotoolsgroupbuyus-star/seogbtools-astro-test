import fs from 'node:fs';
import path from 'node:path';

const base = path.resolve('.generated');
const retiredProducts=JSON.parse(fs.readFileSync('content/product-redirects.json','utf8'));
const expected = { products: 203, posts: 4, pages: 14 };
const failures = [];
const warnings = [];
const excluded = new Set(['/cart/', '/checkout/', '/my-account/']);
const domain = 'https://seogbtools.com';

function readJson(file) { return JSON.parse(fs.readFileSync(file,'utf8')); }
function htmlFor(route) {
  return fs.readFileSync(path.join(base, route.split('/').filter(Boolean).join('/'), 'index.html'), 'utf8');
}
function routeExists(route) {
  return fs.existsSync(path.join(base, route.split('/').filter(Boolean).join('/'), 'index.html'));
}
const all = [];
for (const [group, minimum] of Object.entries(expected)) {
  const folder=path.join('content',group);
  const files=fs.readdirSync(folder).filter(x=>x.endsWith('.json'));
  if(files.length<minimum) failures.push(group+' has '+files.length+' records, expected at least '+minimum);
  for (const file of files) {
    const item=readJson(path.join(folder,file));
    const slug=item.slug || '';
    if(group==='products' && Object.hasOwn(retiredProducts,slug))continue;
    if (!slug || !file.startsWith(slug+'.')) failures.push(group+'/'+file+': bad slug');
    if (group==='products' && !item.name) failures.push(group+'/'+file+': missing name');
    if (group!=='products' && !item.title) failures.push(group+'/'+file+': missing title');
    all.push({group,slug,item});
  }
}
if(!routeExists('/'))failures.push('Missing homepage');

// Every product image in the generated shop and product page must be a real
// local file bundled into the static site, never a dead WordPress upload URL.
const productImageMap=readJson(path.join(base,'product-image-map.json'));
const productRecords=all.filter(x=>x.group==='products');
if(Object.keys(productImageMap).length!==productRecords.length)
 failures.push('Product image map does not cover every product');
let covers=0,originals=0;
for(const {slug} of productRecords){
 const entry=productImageMap[slug];
 if(!entry||!entry.web||!entry.web.startsWith('/')){failures.push('Missing image mapping for '+slug);continue;}
 const local=path.join('public',decodeURIComponent(entry.web).replace(/^\/+/,''));
 if(!fs.existsSync(local))failures.push('Mapped product image does not exist: '+slug+' → '+entry.web);
 const deployed=path.join('dist',decodeURIComponent(entry.web).replace(/^\/+/,''));
 if(fs.existsSync('dist')&&!fs.existsSync(deployed))failures.push('Product image not copied into deploy output: '+slug+' → '+entry.web);
 if(/\/wp-content\/|google\.com\/s2\/favicons|https?:\/\//i.test(entry.web))
  failures.push('External or old image URL remains: '+slug);
 if(entry.source==='generated-labeled-cover')covers++;else originals++;
 const page=htmlFor('/'+slug+'/');
 if(!page.includes('src="'+entry.web+'"'))failures.push('Product page not using mapped local image: '+slug);
}
console.log('PRODUCT IMAGE CHECK',JSON.stringify({products:productRecords.length,localArtwork:originals,generatedLabeledCovers:covers}));

if(routeExists('/home/'))failures.push('Duplicate /home/ route must not be generated');
const redirects=fs.readFileSync('public/_redirects','utf8');
if(!redirects.includes('/sitemap_index.xml /sitemap.xml 301'))failures.push('Legacy XML sitemap URL missing permanent redirect');
for(const [old,target] of Object.entries(retiredProducts)){if(routeExists('/'+old+'/'))failures.push('Duplicate route generated: '+old);if(!routeExists('/'+target+'/'))failures.push('Missing redirect destination: '+target);if(!redirects.includes('/'+old+'/ /'+target+'/ 301'))failures.push('Missing permanent redirect: '+old);}
if(routeExists('/group/'))failures.push('Duplicate old shop route');
if(!redirects.includes('/group/ /shop-group-buy-seo/ 301'))failures.push('Missing legacy shop 301');
if(!htmlFor('/').includes('class="sgb-auth-signup"'))failures.push('Sign Up button missing');
if(!/^\/home\/\s+\/\s+301\s*$/m.test(redirects))failures.push('Legacy /home/ URL missing canonical 301 redirect');

// Imported WordPress entities must render as characters in the public shop.
if(routeExists('/shop-group-buy-seo/')){
 const html=htmlFor('/shop-group-buy-seo/');
 if(html.includes('&#8211;')||html.includes('&#8217;')||html.includes('&amp;amp;'))
   failures.push('Shop cards still display encoded WordPress text entities');
 if(html.includes('Shared &amp;amp; Private'))
   failures.push('Double-escaped product title in shop');
}

// Prevent literal JavaScript template expressions from leaking into shop cards.
const shopRoute='/shop-group-buy-seo/';
if(routeExists(shopRoute)){
  const shopHtml=htmlFor(shopRoute);
  if(shopHtml.includes('${esc(ui.product.sale)}'))failures.push('Shop Sale badge contains an unrendered template expression');
  const labels=readJson('content/ui-labels.json');
  const saleLabel=String(labels.product?.sale||'Sale!');
  const soldProducts=all.filter(x=>x.group==='products'&&x.item.onSale).length;
  if(soldProducts>0&&!shopHtml.includes('class="sgb-badge">'+saleLabel+'</span>'))
    failures.push('Shop sale badge missing CMS-configured sale label: '+saleLabel);
}

for (const {group,slug} of all) {
  if(slug==='home') continue;
  // The renderer has explicit top-level archive and utility routes.
  const route='/'+slug+'/';
  if(!routeExists(route))failures.push(group+'/'+slug+': missing generated route');
}
const sitemapPath=path.join(base,'sitemap.xml'), robotsPath=path.join(base,'robots.txt');
if(!fs.existsSync(sitemapPath))failures.push('No sitemap.xml');
if(!fs.existsSync(robotsPath))failures.push('No robots.txt');
const sitemap=fs.existsSync(sitemapPath)?fs.readFileSync(sitemapPath,'utf8'):'';
const robots=fs.existsSync(robotsPath)?fs.readFileSync(robotsPath,'utf8'):'';
// Audit every sitemap entry, not only the homepage and sample products.
const sitemapLocations=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1].replace(/&amp;/g,'&'));
const sitemapSet=new Set(sitemapLocations);
if(sitemapSet.size!==sitemapLocations.length)failures.push('Duplicate XML sitemap URLs');
for(const loc of sitemapSet){
 try{
  const u=new URL(loc);
  if(u.origin!==domain||u.search||u.hash||!u.pathname.endsWith('/')){failures.push('Noncanonical sitemap URL: '+loc);continue;}
  if(!routeExists(u.pathname)){failures.push('Sitemap URL has no rendered route: '+loc);continue;}
  const html=htmlFor(u.pathname);
  if(!html.includes('rel="canonical" href="'+loc+'"'))failures.push('Sitemap canonical mismatch: '+loc);
  if(!html.includes('name="robots" content="index,follow"'))failures.push('Nonindexable URL in sitemap: '+loc);
 }catch{failures.push('Invalid sitemap URL: '+loc);}
}
for(const {slug} of productRecords){
 const loc=domain+'/'+encodeURIComponent(slug)+'/';
 if(!sitemapSet.has(loc))failures.push('Active product absent from sitemap: '+slug);
}
const planSlugs=new Set(readJson('content/plans.json').map(p=>p.slug));
const missingFocus=productRecords.filter(x=>!planSlugs.has(x.slug)&&!String(x.item.focusKeyword||'').trim()).map(x=>x.slug);
if(missingFocus.length)warnings.push('Missing CMS focus keywords: '+missingFocus.join(', '));
console.log('SITEMAP_AND_METADATA_AUDIT',JSON.stringify({sitemapUrls:sitemapSet.size,activeProducts:productRecords.length,missingFocusKeywords:missingFocus}));
for(const old of Object.keys(retiredProducts))if(sitemap.includes('<loc>'+domain+'/'+old+'/</loc>'))failures.push('Retired product in sitemap: '+old);
if(!robots.includes('Sitemap: '+domain+'/sitemap.xml'))failures.push('Bad robots sitemap location');
for (const route of ['/','/shop-group-buy-seo/','/blog/','/ahrefs-group-buy/','/semrush-group-buy/']) {
  if(!routeExists(route)){failures.push('Missing required route '+route);continue;}
  const html=htmlFor(route);
  const canon=domain+route;
  if(!html.includes('rel="canonical" href="'+canon+'"'))failures.push('Canonical mismatch: '+route);
  if(!html.includes('name="robots" content="index,follow"'))failures.push('Public indexing disabled: '+route);
  if(!sitemap.includes('<loc>'+canon+'</loc>'))failures.push('Sitemap omission: '+route);
}
for (const [slug, target] of Object.entries({



})) {
  const html=htmlFor('/'+slug+'/');
  if (!html.includes('rel="canonical" href="'+domain+target+'"')) failures.push('Yoast canonical override mismatch: '+slug);
}
if(!htmlFor('/').includes('application/ld+json')) failures.push('Homepage structured data missing');
for(const {group,slug,item} of all){
 if(group!=='products')continue;
 const html=htmlFor('/'+slug+'/');
 const schemas=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>{try{return JSON.parse(m[1])}catch{return null}});
 const product=schemas.find(x=>x?.['@type']==='Product');
 if(!product){failures.push('Missing or invalid Product JSON-LD: '+slug);continue;}
 if(product.name!==item.name)failures.push('Product schema name mismatch: '+slug);
 if(product.url!==domain+'/'+encodeURIComponent(slug)+'/')failures.push('Product schema URL mismatch: '+slug);
 const price=String(item.salePrice||item.price||'').trim();
 if(/^\d+(?:\.\d{1,2})?$/.test(price)&&(!product.offers||product.offers.price!==price||product.offers.priceCurrency!=='USD'))failures.push('Product schema price mismatch: '+slug);
}
for(const slug of ['seo-tools','ai-tools','marketing-tools','keyword-tools']){
 const route='/product-category/'+slug+'/';
 if(!routeExists(route))failures.push('Missing product category archive: '+route);
 if(!sitemap.includes('<loc>'+domain+route+'</loc>'))failures.push('Missing category sitemap URL: '+route);
}

for(const {group,slug,item} of all){
  if(!item.seoH1 || !['products','posts'].includes(group))continue;
  const expectedH1=String(item.seoH1).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  if(!htmlFor('/'+slug+'/').includes('<h1>'+expectedH1+'</h1>'))failures.push('Custom H1 mismatch: '+slug);
}
for (const route of excluded) {
  if(!routeExists(route))continue;
  if(!htmlFor(route).includes('name="robots" content="noindex,follow"'))failures.push('Utility route should be noindex: '+route);
  if(sitemap.includes('<loc>'+domain+route+'</loc>'))failures.push('Utility route included in sitemap: '+route);
}
for (const f of ['public/assets/css/main.css','public/assets/js/main.js']) if(!fs.existsSync(f))failures.push('Missing '+f);
// Validate every editorial assignment against a rendered, crawlable category archive.
const assignments=readJson('content/category-assignments.json').products;
const allProducts=new Set(all.filter(x=>x.group==='products').map(x=>x.slug));
const archiveHTML=new Map();
for(const [slug,categories] of Object.entries(assignments)){
 if(!allProducts.has(slug)){failures.push('Category mapping references unknown product: '+slug);continue;}
 if(!Array.isArray(categories)||!categories.length){failures.push('Category mapping missing categories: '+slug);continue;}
 for(const category of categories){
  const route='/product-category/'+category+'/';
  if(!routeExists(route)){failures.push('Missing category for assigned product: '+route);continue;}
  if(!archiveHTML.has(category))archiveHTML.set(category,htmlFor(route));
  if(!archiveHTML.get(category).includes('href="/'+encodeURIComponent(slug)+'/\"'))failures.push('Assigned product absent from category: '+slug+' -> '+category);
  if(!sitemap.includes('<loc>'+domain+route+'</loc>'))failures.push('Assigned category excluded from sitemap: '+category);
  if(!archiveHTML.get(category).includes('name="robots" content="index,follow"'))failures.push('Assigned category not indexable: '+category);
 }
}

// Verify actual image elements across shop, homepage, blogs, and product pages.
const allGeneratedHtml=[];
function collectHtml(directory){
 if(!fs.existsSync(directory))return;
 for(const item of fs.readdirSync(directory,{withFileTypes:true})){
  const full=path.join(directory,item.name);
  if(item.isDirectory())collectHtml(full);
  else if(item.name.endsWith('.html'))allGeneratedHtml.push(full);
 }
}
collectHtml(base);
const llmsFile=path.join('public','llms.txt');
if(!fs.existsSync(llmsFile)||!fs.readFileSync(llmsFile,'utf8').includes(domain+'/shop-group-buy-seo/'))failures.push('Missing or incomplete llms.txt');
for(const file of allGeneratedHtml){
 const html=fs.readFileSync(file,'utf8');
 const og=html.match(/<meta property="og:image" content="([^"]+)"/i)?.[1];
 if(!og){failures.push('Missing OG image: '+path.relative(base,file));continue;}
 try{
  const u=new URL(og);
  if(u.origin!==domain||!fs.existsSync(path.join('public',decodeURIComponent(u.pathname).slice(1))))failures.push('Missing local OG image: '+path.relative(base,file));
 }catch{failures.push('Invalid OG image URL: '+path.relative(base,file));}
}

// Internal architecture and rendered heading health: every public route should
// have one primary H1, canonical internal links, and resolvable local targets.
const internalLinkIssues=[];
const titleCounts=new Map(),descriptionCounts=new Map();
for(const file of allGeneratedHtml){
 const html=fs.readFileSync(file,'utf8');
 const rel=path.relative(base,file);
 const h1Count=(html.match(/<h1\b/gi)||[]).length;
 if(h1Count!==1)failures.push('Expected exactly one primary H1, found '+h1Count+': '+rel);
 const title=html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim();
 const description=html.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i)?.[1]?.trim();
 if(title)titleCounts.set(title,(titleCounts.get(title)||0)+1);
 if(description)descriptionCounts.set(description,(descriptionCounts.get(description)||0)+1);
 for(const match of html.matchAll(/\bhref=["']([^"'<>]+)["']/gi)){
  const href=match[1].replace(/&amp;/g,'&').trim();
  if(!href||href.startsWith('#')||/^(?:mailto:|tel:|javascript:|data:)/i.test(href))continue;
  let parsed;
  try{parsed=new URL(href,domain+'/');}catch{continue;}
  if(parsed.origin!==domain)continue;
  let pathname;
  try{pathname=decodeURIComponent(parsed.pathname);}catch{pathname=parsed.pathname;}
  if(pathname==='/')pathname='/';
  if(pathname.startsWith('/assets/')||/\.(?:css|js|png|jpe?g|webp|gif|svg|ico|pdf|xml|txt|woff2?)$/i.test(pathname)){
   const assetPath=path.join('public',pathname.replace(/^\//,''));
   const generatedPath=path.join(base,pathname.replace(/^\//,''));
   if(!fs.existsSync(assetPath)&&!fs.existsSync(generatedPath))internalLinkIssues.push({from:rel,href,issue:'missing local asset'});
  }else{
   const routeFile=path.join(base,pathname.replace(/^\//,'').replace(/\/$/,''),'index.html');
   if(!fs.existsSync(routeFile))internalLinkIssues.push({from:rel,href,issue:'missing local route'});
  }
 }
}
for(const [title,count] of titleCounts)if(count>1)warnings.push('Duplicate rendered title ('+count+'): '+title);
for(const [description,count] of descriptionCounts)if(count>1)warnings.push('Duplicate rendered meta description ('+count+'): '+description);
if(internalLinkIssues.length)failures.push('Broken internal links/assets: '+JSON.stringify(internalLinkIssues.slice(0,20)));
// Verify generated structured data and legacy category redirect destinations.
let breadcrumbPages=0,articlePages=0,categoryRedirects=0;
for(const file of allGeneratedHtml){
 const html=fs.readFileSync(file,'utf8');
 const rel=path.relative(base,file);
 const route='/'+rel.replace(/index\.html$/,'').replace(/\\/g,'/');
 const canonical=domain+route;
 const schemas=[];
 for(const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)){
  try{schemas.push(JSON.parse(m[1]));}catch{failures.push('Invalid JSON-LD: '+rel);}
 }
 const slug=route.replace(/^\/|\/$/g,'');
 const isProduct=productRecords.some(p=>p.slug===slug);
 const isPost=all.some(p=>p.group==='posts'&&p.slug===slug);
 const isCategory=route.startsWith('/product-category/');
 if(isProduct||isPost||isCategory){
  const trails=schemas.filter(x=>x['@type']==='BreadcrumbList');
  if(trails.length!==1)failures.push('Expected one breadcrumb schema: '+rel);
  else{
   const items=trails[0].itemListElement||[];
   if(items.length<2||items[0]?.item!==domain+'/'||items.at(-1)?.item!==canonical||items.some((v,i)=>v.position!==i+1||!v.name||typeof v.item!=='string'||!v.item.startsWith(domain+'/')||!routeExists(v.item.slice(domain.length))))failures.push('Invalid breadcrumb hierarchy: '+rel);
   else breadcrumbPages++;
  }
 }
 if(isPost){
  const articles=schemas.filter(x=>x['@type']==='BlogPosting'||x['@type']==='Article');
  if(articles.length!==1||!articles[0].headline||articles[0].url!==canonical||articles[0].mainEntityOfPage?.['@id']!==canonical)failures.push('Invalid article schema: '+rel);
  else articlePages++;
 }
}
for(const m of redirects.matchAll(/^\/product-category\/([a-z0-9-]+)\/\s+\/product-category\/([a-z0-9-]+)\/\s+301\s*$/gm)){
 const old='/product-category/'+m[1]+'/',target='/product-category/'+m[2]+'/';
 if(routeExists(old)||!routeExists(target)||sitemapSet.has(domain+old)||!sitemapSet.has(domain+target))failures.push('Invalid category redirect: '+old+' -> '+target);
 else categoryRedirects++;
}
console.log('STRUCTURED_DATA_AND_REDIRECT_AUDIT',JSON.stringify({breadcrumbPages,articlePages,categoryRedirects}));
const legacyInternalTargets=['/shop/','/group/',...Object.keys(retiredProducts).map(slug=>'/'+slug+'/')];
for(const file of allGeneratedHtml){
 const html=fs.readFileSync(file,'utf8');
 for(const target of legacyInternalTargets){
  if(html.includes('href="'+target+'"'))failures.push('Internal link still points to redirected URL '+target+' in '+path.relative(base,file));
 }
}
console.log('INTERNAL_LINK_AUDIT',JSON.stringify({htmlPages:allGeneratedHtml.length,brokenLinks:internalLinkIssues.length,duplicateTitles:[...titleCounts].filter(([,n])=>n>1).length,duplicateDescriptions:[...descriptionCounts].filter(([,n])=>n>1).length}));
let totalImageTags=0,originalImageTags=0,unresolvedOldMedia=0;
const missingImages=[],oldMediaSamples=[];
for(const file of allGeneratedHtml){
 const page=fs.readFileSync(file,'utf8');
 const refs=page.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi);
 for(const m of refs){
  totalImageTags++;
  const src=m[1].replace(/&amp;/g,'&');
  if(src.startsWith('/assets/images/original/'))originalImageTags++;
  if(/\/wp-content\/(?:uploads|themes)\//i.test(src)){unresolvedOldMedia++;if(oldMediaSamples.length<15)oldMediaSamples.push({file:path.relative(base,file),src});}
  if(src.startsWith('/')&&!src.startsWith('//')&&!src.startsWith('/data:')){
   const local=path.join('public',decodeURIComponent(src.split(/[?#]/)[0]).replace(/^\/+/,''));
   if(!fs.existsSync(local)&&missingImages.length<30)missingImages.push({file:path.relative(base,file),src});
  }
 }
}
if(missingImages.length)failures.push('Broken local img src in built pages: '+JSON.stringify(missingImages.slice(0,6)));
console.log('ALL_PAGE_IMAGE_AUDIT',JSON.stringify({htmlPages:allGeneratedHtml.length,imageTags:totalImageTags,originalImageTags,missingLocal:missingImages.length,unresolvedOldMedia,oldMediaSamples}));

// Archive quality report: existing routes alone do not prove that taxonomy migrated.
const archiveDir=path.join(base,'product-category');
const archiveNames=fs.existsSync(archiveDir)?fs.readdirSync(archiveDir).filter(name=>routeExists('/product-category/'+name+'/')):[];
const emptyCategories=archiveNames.filter(name=>!htmlFor('/product-category/'+name+'/').includes('class="sgb-product-card"'));
const tagArchiveCount=['tag','product-tag'].reduce((sum,segment)=>sum+(fs.existsSync(path.join(base,segment))?fs.readdirSync(path.join(base,segment)).filter(name=>routeExists('/'+segment+'/'+name+'/')).length:0),0);
const taxonomyReport={categoryArchives:archiveNames.length,emptyCategories,tagArchives:tagArchiveCount};
if(emptyCategories.length)warnings.push(emptyCategories.length+' category archive(s) have no matched products: '+emptyCategories.join(', '));
if(!tagArchiveCount)warnings.push('No tag archive pages generated; taxonomy migration remains unverified.');
const duplicates=new Map();
for(const x of all){const prior=duplicates.get(x.slug);if(prior&&prior!==x.group)warnings.push('Duplicate slug across '+prior+' and '+x.group+': '+x.slug);duplicates.set(x.slug,x.group)}
console.log(JSON.stringify({counts:Object.fromEntries(Object.keys(expected).map(x=>[x,all.filter(v=>v.group===x).length])),routes:all.length,sitemapUrls:(sitemap.match(/<loc>/g)||[]).length,taxonomyReport,warnings,failures},null,2));
if(failures.length)process.exitCode=1;
