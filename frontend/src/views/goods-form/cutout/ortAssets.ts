import type { CutoutModelManifest } from './types'

/**
 * ONNX Runtime resolves these two filenames from its own build. Keep the same
 * files on the server, but version the URLs so browsers that cached a failed
 * module response (for example, before MIME types were fixed) fetch them again.
 */
export const getOrtWasmAssetPaths = (
  manifest: Pick<CutoutModelManifest, 'wasmPath' | 'version'>,
  baseUrl: string,
): { mjs: string; wasm: string } => {
  const absolute = new URL(manifest.wasmPath.replace(/^\//, ''), baseUrl).href
  const directory = absolute.endsWith('/') ? absolute : absolute + '/'
  const query = '?v=' + encodeURIComponent(manifest.version || 'unknown')
  return {
    mjs: new URL('ort-wasm-simd-threaded.mjs', directory).href + query,
    wasm: new URL('ort-wasm-simd-threaded.wasm', directory).href + query,
  }
}
