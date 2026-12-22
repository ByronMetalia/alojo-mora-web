import { mkdir,cp,rm,writeFile } from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/vendor',{recursive:true});
for(const f of ['index.html','style.css','app.js','library.js','config.js','sw.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable.png'])await cp(f,'dist/'+f);
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs'])await cp('node_modules/pdfjs-dist/build/'+f,'dist/vendor/'+f);
for(const f of ['cmaps','standard_fonts','wasm','iccs','LICENSE'])await cp('node_modules/pdfjs-dist/'+f,'dist/vendor/'+f,{recursive:true});
await cp('node_modules/jszip/dist/jszip.min.js','dist/vendor/jszip.min.js');await cp('node_modules/jszip/LICENSE.markdown','dist/vendor/JSZIP-LICENSE.md');
await writeFile('dist/.nojekyll','');
