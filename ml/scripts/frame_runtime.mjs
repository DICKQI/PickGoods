import { createRequire } from 'node:module'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
if (argv.length < 2) throw new Error('usage: frame_runtime.mjs <index.json> <report.json>')
const indexPath = path.resolve(argv[0])
const reportPath = path.resolve(argv[1])
const outDir = path.dirname(indexPath)
const require = createRequire(import.meta.url)
const pnpmDir = path.resolve(here, '../../frontend/node_modules/.pnpm')
const esbuildEntry = (await readdir(pnpmDir)).find(name => name.startsWith('esbuild@'))
if (!esbuildEntry) throw new Error('esbuild package not found')
const esbuild = require(path.join(pnpmDir, esbuildEntry, 'node_modules/esbuild'))
const bundlePath = path.join(outDir, 'frameDetection.bundle.mjs')
for (const name of ['frameDetection', 'postprocess', 'frameEditorPreset']) {
  await esbuild.build({ entryPoints: [path.resolve(here, '../../frontend/src/views/goods-form/cutout/' + name + '.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: path.join(outDir, name + '.bundle.mjs'), logLevel: 'silent' })
}
const { detectBadgeFrame, detectCircleCandidates } = await import(pathToFileURL(bundlePath).href)
const { analyzeCutout } = await import(pathToFileURL(path.join(outDir, 'postprocess.bundle.mjs')).href)
const { getAutoFrameEditorPreset } = await import(pathToFileURL(path.join(outDir, 'frameEditorPreset.bundle.mjs')).href)

const index = JSON.parse(await readFile(indexPath, 'utf8'))
const rows = []
for (const item of index) {
  const rgba = new Uint8ClampedArray(await readFile(path.join(outDir, item.rgbaPath)))
  const fb = await readFile(path.join(outDir, item.probabilityPath))
  const probability = new Float32Array(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength))
  const n = item.manifest.inputSize
  const manifest = { ...item.manifest, acceptThreshold: item.manifest.acceptThreshold ?? 0.86 }
  const model = analyzeCutout(rgba, item.sourceWidth, item.sourceHeight, probability, n, manifest, 0, false)
  const circles = detectCircleCandidates(rgba, item.sourceWidth, item.sourceHeight).slice(0, 10)
  const outcome = detectBadgeFrame(rgba, item.sourceWidth, item.sourceHeight, probability, n, manifest, 0)
  const row = { ...item, model: model.kind === 'ok' ? { kind: model.kind, status: model.status, shape: model.shape, confidence: model.confidence, issues: model.issues, geometry: model.geometry, metrics: model.metrics } : model,
    circles, outcome: outcome.kind === 'frame' ? { ...outcome, preset: getAutoFrameEditorPreset(outcome) } : outcome }
  rows.push(row)
  console.log(JSON.stringify({ id: item.id, model: row.model.shape ?? row.model.kind, modelStatus: row.model.status, geometry: row.model.geometry, circles: circles.slice(0, 4), final: row.outcome }))
}
await writeFile(reportPath, JSON.stringify(rows, null, 2))
