import { mkdir,cp,rm,writeFile,readFile } from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/vendor',{recursive:true});
for(const f of ['index.html','style.css','app.js','master-catalog.js','master-cache.js','master-drive.js','master-publish.js','library.js','series-metadata.js','movie-metadata.js','tmdb.js','book-metadata.js','video-player.js','legacy-player.js','legacy-video-core.js','legacy-video-worker.js','video-recovery.js','music.js','music-ui.js','native-player.js','player-comfort.js','config.js','sw.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable.png','brand.svg','intro.mp4'])await cp(f,'dist/'+f);
for(const f of ['pdf.min.mjs','pdf.worker.min.mjs'])await cp('node_modules/pdfjs-dist/build/'+f,'dist/vendor/'+f);
for(const f of ['cmaps','standard_fonts','wasm','iccs','LICENSE'])await cp('node_modules/pdfjs-dist/'+f,'dist/vendor/'+f,{recursive:true});
await cp('node_modules/jszip/dist/jszip.min.js','dist/vendor/jszip.min.js');await cp('node_modules/jszip/LICENSE.markdown','dist/vendor/JSZIP-LICENSE.md');
await cp('node_modules/mediabunny/dist/bundles/mediabunny.min.mjs','dist/vendor/mediabunny.min.mjs');
await cp('node_modules/mediabunny/LICENSE','dist/vendor/MEDIABUNNY-LICENSE');
for(const name of ['ac3','dts']){
 const dir='node_modules/@mediabunny/'+name,base='mediabunny-'+name;
 const code=await readFile(dir+'/dist/bundles/'+base+'.min.mjs','utf8');
 await writeFile('dist/vendor/'+base+'.min.mjs',code.replace(/from\s*["']mediabunny["']/g,'from"./mediabunny.min.mjs"'));
 await cp(dir+'/dist/bundles/'+base+'.worker.js','dist/vendor/'+base+'.worker.js');
 await cp(dir+'/LICENSE','dist/vendor/'+base+'-LICENSE');
 await cp(dir+'/licenses','dist/vendor/'+base+'-licenses',{recursive:true});
}
await writeFile('dist/.nojekyll','');

await mkdir('dist/vendor/ffmpeg',{recursive:true});
for(const f of ['ffmpeg-core.js','ffmpeg-core.wasm'])await cp('node_modules/@ffmpeg/core/dist/esm/'+f,'dist/vendor/ffmpeg/'+f);
for(const f of ['FFMPEG-GPL-2.txt','FFMPEG-NOTICE.txt'])await cp('licenses/'+f,'dist/vendor/ffmpeg/'+f);
