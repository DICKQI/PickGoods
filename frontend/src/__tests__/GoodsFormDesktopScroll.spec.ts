import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function readView(relativePath: string) {
  return readFileSync(join(process.cwd(), relativePath), 'utf-8').replace(/\r\n/g, '\n')
}

const goodsForm = readView('src/views/GoodsForm.vue')
const clubEditor = readView('src/views/club/ClubGoodsEditor.vue')

describe('GoodsForm desktop workbench scrolling', () => {
  it('lays the desktop workbench out as two page-scrolled columns', () => {
    expect(goodsForm).toContain('grid-template-columns: minmax(0, 1fr) minmax(360px, 420px)')
    expect(goodsForm).toContain('align-items: start')
  })

  it('does not turn the personal side column into a pinned internal scroll pane', () => {
    // position:sticky + max-height + overflow-y:auto 会让图片卡片在侧栏上沿被硬切（“断头”）。
    // 右侧卡片必须和左侧卡片一样随整页滚动，不能再单独滚动。
    expect(goodsForm).not.toMatch(/\.goods-form--desktop-workbench\s+\.goods-form-side-column\s*\{/)
    expect(goodsForm).not.toContain('position: sticky')
    expect(goodsForm).not.toContain('calc(100vh - 108px)')
  })
})

describe('ClubGoodsEditor desktop workbench scrolling', () => {
  it('lays the desktop workbench out as two page-scrolled columns', () => {
    expect(clubEditor).toContain('grid-template-columns: minmax(0, 1fr) minmax(360px, 420px)')
    expect(clubEditor).toContain('align-items: start')
  })

  it('does not turn the club side column into a pinned internal scroll pane', () => {
    expect(clubEditor).not.toMatch(/\.editor-side-column\s*\{[^}]*position:\s*sticky/)
    expect(clubEditor).not.toContain('position: sticky')
    expect(clubEditor).not.toContain('calc(100vh - 108px)')
  })
})
