import { createRequire } from 'node:module'
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const data = path.resolve(here, '../.data')
const evalDir = path.join(data, 'eval')
const require = createRequire(import.meta.url)
const pnpmDir = path.resolve(here, '../../frontend/node_modules/.pnpm')
const esbuildEntry = (await readdir(pnpmDir)).find(name => name.startsWith('esbuild@'))
if (!esbuildEntry) throw new Error('esbuild package not found for runtime evaluator')
const esbuild = require(path.join(pnpmDir, esbuildEntry, 'node_modules/esbuild'))
const bundlePath = path.join(evalDir, 'postprocess.bundle.mjs')
await esbuild.build({ entryPoints: [path.resolve(here, '../../frontend/src/views/goods-form/cutout/postprocess.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: bundlePath, logLevel: 'silent' })
const { analyzeCutout } = await import(pathToFileURL(bundlePath).href)

const quantile = (values, q) => { const s=[...values].sort((a,b)=>a-b); return s[Math.min(s.length-1, Math.floor((s.length-1)*q))] ?? 0 }
const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : 0
const maskIoU = (a, b) => { let inter=0, union=0; for(let i=0;i<a.length;i++){ const x=a[i]>127,y=b[i]>127; if(x&&y)inter++; if(x||y)union++ } return union?inter/union:1 }
const boundaryF = (a, b, tolerance=2) => {
  const n=512; const collect=m=>{const p=[]; for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x;if(m[i]<=127)continue;if(x===0||y===0||x===n-1||y===n-1||m[i-1]<=127||m[i+1]<=127||m[i-n]<=127||m[i+n]<=127)p.push([x,y])}return p}
  const pb=collect(a), gb=collect(b); if(!pb.length||!gb.length)return 0
  const near=(points,x,y)=>{for(const [px,py] of points)if(Math.abs(px-x)<=tolerance&&Math.abs(py-y)<=tolerance)return true;return false}
  let ph=0,gh=0;for(const [x,y] of pb)if(near(gb,x,y))ph++;for(const [x,y] of gb)if(near(pb,x,y))gh++;const precision=ph/pb.length,recall=gh/gb.length;return precision+recall?2*precision*recall/(precision+recall):0
}
const manifest={version:'eval',acceptThreshold:Number(process.env.ACCEPT_THRESHOLD||0.86)}
const index=JSON.parse(await readFile(path.join(evalDir,'runtime_index.json'),'utf8'))
const rows=[]; const byShape={}
const outputDir=path.join(evalDir,'runtime_outputs'); await mkdir(outputDir,{recursive:true})
for(const item of index){
  const dir=path.join(evalDir,'runtime_inputs'); const id=item.id
  const rgba=new Uint8ClampedArray(await readFile(path.join(dir,id+'.rgba')))
  const fb=await readFile(path.join(dir,id+'.f32')); const prob=new Float32Array(fb.buffer.slice(fb.byteOffset,fb.byteOffset+fb.byteLength))
  const target=new Uint8Array(await readFile(path.join(dir,id+'.mask')))
  const n=item.inputSize||512; const raw=new Uint8Array(512*512);
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){const mx=Math.max(0,Math.min(n-1,Math.round((x+0.5)*n/512-0.5)));const my=Math.max(0,Math.min(n-1,Math.round((y+0.5)*n/512-0.5)));raw[y*512+x]=prob[my*n+mx]>=0.5?255:0}
  const out=analyzeCutout(rgba,512,512,prob,n,manifest,0)
  if(out.kind!=='ok'){rows.push({...item,kind:out.kind,status:'empty',rawIoU:maskIoU(raw,target),iou:0,finalF:0,rawF:boundaryF(raw,target)});continue}
  await writeFile(path.join(outputDir,id+'.rgba'),Buffer.from(out.rgba.buffer,out.rgba.byteOffset,out.rgba.byteLength))
  const alpha=new Uint8Array(out.width*out.height);for(let i=0;i<alpha.length;i++)alpha[i]=out.rgba[i*4+3]
  const row={...item,kind:'ok',status:out.status,shapePredicted:out.shape,geometry:out.geometry.kind,confidence:out.confidence,issues:out.issues,rawIoU:maskIoU(raw,target),iou:maskIoU(alpha,target),rawF:boundaryF(raw,target),finalF:boundaryF(alpha,target),alphaMae:mean(Array.from({length:alpha.length},(_,i)=>Math.abs(alpha[i]-target[i])/255))}
  rows.push(row); const key=item.shape; (byShape[key]??=[]).push(row)
}
const summarize=list=>({n:list.length,accepted:list.filter(x=>x.status==='accepted').length,review:list.filter(x=>x.status==='review').length,empty:list.filter(x=>x.kind!=='ok').length,rawIoUmean:mean(list.map(x=>x.rawIoU)),iouMean:mean(list.map(x=>x.iou)),iouMedian:quantile(list.map(x=>x.iou),0.5),iouMin:Math.min(...list.map(x=>x.iou)),rawFmean:mean(list.map(x=>x.rawF)),finalFmean:mean(list.map(x=>x.finalF)),finalFmedian:quantile(list.map(x=>x.finalF),0.5),alphaMae:mean(list.map(x=>x.alphaMae))})
const report={threshold:manifest.acceptThreshold,overall:summarize(rows),byShape:Object.fromEntries(Object.entries(byShape).map(([k,v])=>[k,summarize(v)])),accepted:summarize(rows.filter(x=>x.status==='accepted')),review:summarize(rows.filter(x=>x.status==='review')),rows}
await writeFile(path.join(evalDir,'runtime_report.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify({threshold:report.threshold,overall:report.overall,byShape:report.byShape,accepted:report.accepted},null,2))
