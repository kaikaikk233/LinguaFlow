import { expect, test, type Page } from '@playwright/test'

async function selectText(page: Page, paragraph: number, phrase: string) {
  const block = page.locator('[data-paragraph="' + paragraph + '"]')
  await block.scrollIntoViewIfNeeded()
  await block.evaluate((element, term) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent?.indexOf(term) ?? -1
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + term.length)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
    throw new Error('Missing selection: ' + term)
  }, phrase)
  await expect(page.getByLabel('划词工具')).toBeVisible()
}

async function dragWord(page: Page, paragraph: number, word: string) {
  const block = page.locator('[data-paragraph="' + paragraph + '"]')
  await block.scrollIntoViewIfNeeded()
  const rect = await block.evaluate(async (element, value) => {
    await document.fonts.ready
    const node = element.querySelector('span')!.firstChild!
    const start = node.textContent!.indexOf(value)
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, start + value.length)
    return range.getBoundingClientRect().toJSON()
  }, word)
  await page.mouse.move(rect.left + 0.5, rect.top + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.right - 0.5, rect.top + rect.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(page.getByLabel('划词工具')).toBeVisible()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(word)
}

test('桌面阅读、离线查词、高亮、复习和打卡持久化', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/dictionary/**', (route) => route.fulfill({
    status: 502, json: { error: '在线词典暂时无法访问，请重试。' },
  }))
  await page.addInitScript(() => {
    const calls: string[] = []
    Object.assign(window, { testSpeechCalls: calls })
    class TestSpeech extends EventTarget {
      getVoices() { return [] }
      speak(line: SpeechSynthesisUtterance) { calls.push('speak:' + line.rate.toFixed(2)) }
      pause() { calls.push('pause') }
      resume() { calls.push('resume') }
      cancel() { calls.push('cancel') }
    }
    Object.defineProperty(window, 'speechSynthesis', { value: new TestSpeech(), configurable: true })
  })
  await page.goto('/')
  await expect(page.locator('.article-card')).toHaveCount(5)
  await page.getByRole('link', { name: '开始阅读' }).click()
  await expect(page.getByRole('heading', { name: 'The Quiet Architecture of Cities', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '阅读排版' }).click()
  await page.getByRole('slider', { name: /字号/ }).press('ArrowRight')
  await page.getByRole('slider', { name: /行距/ }).press('ArrowRight')
  await expect(page.locator('.article-body')).toHaveCSS('font-size', '22px')
  await page.reload()
  await expect(page.locator('.article-body')).toHaveCSS('font-size', '22px')
  await expect(page.locator('.article-body')).toHaveCSS('line-height', '41.8px')
  await dragWord(page, 0, 'staircase')
  await expect(page.getByRole('button', { name: '语境' })).toBeDisabled()
  await page.getByRole('button', { name: '词典' }).click()
  await expect(page.getByRole('dialog').getByText('楼梯')).toBeVisible()
  await expect(page.getByRole('dialog').getByText(/原创离线演示词条/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await selectText(page, 0, 'staircase')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(page.getByRole('button', { name: '已收藏' })).toBeVisible()
  await selectText(page, 1, 'The garden was not designed as a destination.')
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.getByLabel('备注').fill('场所与设计')
  await page.getByRole('button', { name: '保存高亮与笔记' }).click()
  await expect(page.locator('mark')).toContainText('The garden was not designed as a destination.')
  await page.waitForTimeout(350)
  await expect.poll(() => page.locator('.reader-progress progress').getAttribute('value')).not.toBe('0')
  await page.reload()
  await expect(page.locator('mark')).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await page.getByRole('button', { name: '标记为已完成' }).click()
  await expect(page.getByRole('dialog')).toContainText('场所与设计')
  await page.getByRole('link', { name: '开始复习' }).click()
  await page.getByRole('button', { name: '显示原句与释义' }).click()
  await expect(page.getByRole('main').getByText(/On a narrow street/)).toBeVisible()
  await page.getByRole('button', { name: '很简单' }).click()
  await expect(page.getByText('本轮复习已完成')).toBeVisible()
  await page.getByRole('button', { name: '返回生词本' }).click()
  await page.getByRole('button', { name: '编辑' }).click()
  await page.getByLabel('掌握度', { exact: true }).selectOption('已掌握')
  await page.getByRole('button', { name: '保存修改' }).click()
  await page.reload()
  await expect(page.locator('.word-card')).toContainText('已掌握')
  await expect(page.locator('.word-card')).toContainText('最近：很简单')
  await expect(page.locator('.word-card')).toContainText('下次')
  await page.getByRole('link', { name: '学习统计' }).click()
  await expect(page.getByRole('button', { name: /已打卡 2 次/ })).toBeVisible()
  await expect(page.getByText('完成复习 · 很简单')).toBeVisible()

  const modes: string[] = []
  await page.route('**/api/ai', async (route) => {
    const { mode, config, selection } = route.request().postDataJSON()
    expect(config.apiKey).toBe('fixture-only-key')
    modes.push(mode)
    if (mode === 'test') return route.fulfill({ json: { connected: true } })
    if (mode === 'context') {
      expect(selection).toBe('staircase')
      return route.fulfill({ json: { meaning: '楼梯', usage: '名词', difference: '连接楼层', example: 'Take the staircase.' } })
    }
    if (modes.filter((item) => item === 'sentence').length === 1) {
      return route.fulfill({ status: 422, json: { error: '模型未按要求返回结构化结果，请重新生成。' } })
    }
    return route.fulfill({ json: { translation: '花园原本并非为了吸引访客而设计。', structure: 'The garden was designed',
      clauses: ['被动句'], phrases: ['as a destination'] } })
  })
  await page.getByRole('link', { name: '设置' }).click()
  await page.getByLabel('API Base URL').fill('https://example.com/v1')
  await page.getByLabel('模型名称').fill('fixture-model')
  await page.getByLabel('API Key').fill('fixture-only-key')
  expect(modes).toHaveLength(0)
  await page.getByRole('button', { name: '测试连通性' }).click()
  await expect(page.getByText('模型服务已成功返回响应。')).toBeVisible()
  await page.getByRole('button', { name: '启用会话配置' }).click()
  await page.getByRole('navigation').getByRole('link', { name: '文章库' }).click()
  await page.getByRole('link', { name: '开始阅读' }).click()
  await selectText(page, 0, 'staircase')
  await page.getByRole('button', { name: '语境', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('中文语境义')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await selectText(page, 1, 'The garden was not designed as a destination.')
  await page.getByRole('button', { name: '析句', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('结构化')
  await page.getByRole('dialog').getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('dialog')).toContainText('花园原本并非为了吸引访客而设计。')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  expect(modes).toEqual(['test', 'context', 'sentence', 'sentence'])

  await page.getByRole('button', { name: '朗读设置' }).click()
  await page.getByRole('button', { name: '朗读全文' }).click()
  await page.getByRole('button', { name: '暂停' }).click()
  await page.getByRole('slider', { name: '语速' }).press('ArrowRight')
  await page.getByRole('button', { name: '继续' }).click()
  const speechCalls = () => page.evaluate(() => (window as unknown as { testSpeechCalls: string[] }).testSpeechCalls)
  expect(await speechCalls()).toEqual(expect.arrayContaining(['speak:1.00', 'pause', 'speak:1.05']))
  await page.getByRole('button', { name: '停止' }).click()
  await expect(page.getByRole('button', { name: '停止' })).toBeDisabled()
  await page.getByRole('button', { name: '朗读全文' }).click()
  await page.getByRole('navigation').getByRole('link', { name: '生词本' }).click()
  await expect.poll(async () => (await speechCalls()).at(-1)).toBe('cancel')
  await page.reload()
  await page.getByRole('link', { name: '设置' }).click()
  await expect(page.getByLabel('API Key')).toHaveValue('')
  expect(errors).toEqual([])
})

test('移动端文件与粘贴导入、网址失败和跨空库恢复备份', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 375, height: 812 }, acceptDownloads: true })
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: '导入文章' }).click()
  await page.getByRole('button', { name: '公开网址' }).click()
  await page.getByLabel('文章网址').fill('http://127.0.0.1/unsafe')
  await page.getByRole('button', { name: '提取正文' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('粘贴导入')
  await page.getByRole('button', { name: '上传文件' }).click()
  await page.getByLabel(/选择 UTF-8/).setInputFiles({ name: 'paper.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# Paper Boats\n\nA girl folds a paper boat.\n\nShe lets it float in a shallow stream.') })
  await expect(page.getByLabel('文章标题')).toHaveValue('Paper Boats')
  await page.getByRole('button', { name: '导入并阅读' }).click()
  await expect(page.getByRole('heading', { name: 'Paper Boats' })).toBeVisible()
  await selectText(page, 0, 'folds')
  await page.getByRole('button', { name: '收藏', exact: true }).tap()
  await expect(page.getByRole('button', { name: '已收藏' })).toBeVisible()
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await page.getByRole('button', { name: '学习侧栏', exact: true }).click()
  await expect(page.getByRole('complementary', { name: '本篇学习记录' })).toBeVisible()
  await page.getByRole('complementary').getByRole('button', { name: '关闭学习侧栏' }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: '标记为已完成' }).click()
  await page.getByRole('button', { name: '返回阅读' }).click()
  await page.getByRole('navigation').getByRole('link', { name: '文章库' }).click()
  await page.getByRole('button', { name: '导入文章' }).click()
  await page.getByLabel('文章标题').fill('A Tower of Books')
  await page.getByLabel('英文正文').fill('The tower was low. Books covered the floor.\n\nWe moved one book into the light.')
  await expect(page.getByText(/自动估计 初级/)).toBeVisible()
  await page.getByRole('button', { name: '导入并阅读' }).click()
  await expect(page.getByRole('heading', { name: 'A Tower of Books' })).toBeVisible()
  await page.getByRole('link', { name: '设置' }).click()
  const downloadPending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const exported = await downloadPending
  const backupPath = testInfo.outputPath('backup.json')
  await exported.saveAs(backupPath)
  await context.close()

  const empty = await browser.newContext()
  const restored = await empty.newPage()
  await restored.goto('/settings')
  await restored.getByRole('button', { name: '导入 JSON' }).click()
  await restored.getByLabel('选择备份文件').setInputFiles(backupPath)
  await expect(restored.getByRole('dialog')).toContainText('文章记录')
  await restored.getByRole('button', { name: '确认替换并恢复' }).click()
  await expect(restored.getByText('学习备份已恢复', { exact: true })).toBeVisible()
  await restored.getByRole('navigation').getByRole('link', { name: '文章库' }).click()
  await expect(restored.getByRole('heading', { name: 'Paper Boats' })).toBeVisible()
  await expect(restored.getByRole('heading', { name: 'A Tower of Books' })).toBeVisible()
  await restored.getByRole('link', { name: '生词本' }).click()
  await expect(restored.locator('.word-card')).toContainText('folds')
  await restored.getByRole('link', { name: '学习统计' }).click()
  await expect(restored.getByText('Paper Boats')).toBeVisible()
  await empty.close()
})
