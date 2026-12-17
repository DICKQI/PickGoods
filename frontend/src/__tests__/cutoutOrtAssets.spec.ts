import { describe, expect, it } from 'vitest'
import { getOrtWasmAssetPaths } from '@/views/goods-form/cutout/ortAssets'

describe('versioned ORT wasm asset URLs', () => {
  it('busts both cached runtime URLs from the deployed root', () => {
    expect(getOrtWasmAssetPaths({ wasmPath: 'cutout-ort/', version: 'badge-cutout-v3' }, 'http://192.168.3.150/')).toEqual({
      mjs: 'http://192.168.3.150/cutout-ort/ort-wasm-simd-threaded.mjs?v=badge-cutout-v3',
      wasm: 'http://192.168.3.150/cutout-ort/ort-wasm-simd-threaded.wasm?v=badge-cutout-v3',
    })
  })

  it('respects a sub-path base and encodes the version query', () => {
    expect(getOrtWasmAssetPaths({ wasmPath: '/static/cutout-ort/', version: 'v3 test' }, 'https://example.test/app/')).toEqual({
      mjs: 'https://example.test/app/static/cutout-ort/ort-wasm-simd-threaded.mjs?v=v3%20test',
      wasm: 'https://example.test/app/static/cutout-ort/ort-wasm-simd-threaded.wasm?v=v3%20test',
    })
  })
})
