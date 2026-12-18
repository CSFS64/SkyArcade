// Run with esbuild available to Node. Keep originals for server-side imports.
const {transformSync}=require('esbuild');
const {readFileSync,readdirSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const root=join(__dirname,'..');
const files=['weather.mjs','game-end.mjs','flight-contact.mjs','scenery-contact.mjs','contact-assets.mjs'];
for(const dir of ['public','public/preload','public/fdm']){
 for(const file of readdirSync(join(root,dir))){
  if(/\.m?js$/.test(file)&&file!=='jsbsim.mjs')files.push(dir+'/'+file);
 }
}
const dist={};
for(const file of files){
 const text=readFileSync(join(root,file),'utf8');
 dist[file]=transformSync(text,{minify:true,charset:'utf8',target:'es2022',legalComments:'inline',
  ...(file.endsWith('.mjs')?{format:'esm'}:{})}).code;
}
writeFileSync(join(root,'client-dist.json'),JSON.stringify(dist));
console.log(files.length,'minified modules');
