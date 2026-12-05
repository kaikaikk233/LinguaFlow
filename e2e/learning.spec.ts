import { expect, test, type Locator, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

async function selectText(page: Page, paragraph: number, phrase: string) {
  const block = page.locator('[data-paragraph="' + paragraph + '"]')
  await block.evaluate(async (element, term) => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    element.scrollIntoView({ block: 'center' })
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

async function expectSelectionPlacement(page: Page, fraction: number, side: 'above' | 'below') {
  await page.evaluate((target) => {
    const range = window.getSelection()!.getRangeAt(0)
    window.scrollBy(0, range.getBoundingClientRect().top - innerHeight * target)
  }, fraction)
  const menu = page.getByRole('group', { name: '划词工具' })
  await expect.poll(() => menu.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const selection = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
    const toolbar = document.querySelector('.reader-toolbar')!.getBoundingClientRect()
    return {
      fits: box.left >= 0 && box.right <= innerWidth && box.top >= toolbar.bottom && box.bottom <= innerHeight,
      side: box.bottom <= selection.top ? 'above' : box.top >= selection.bottom ? 'below' : 'overlap',
    }
  })).toEqual({ fits: true, side })
}

async function expectCompactSheet(sheet: Locator) {
  await expect.poll(() => sheet.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return { atBottom: Math.abs(bounds.bottom - innerHeight) < 2, fitsContent: bounds.height < innerHeight * 0.6 }
  })).toEqual({ atBottom: true, fitsContent: true })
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
  await page.goto('/library')
  const collection = page.getByRole('region', { name: '我的文库' })
  await expect(collection.locator('.article-card')).toHaveCount(5)
  const search = page.getByRole('searchbox', { name: '搜索文章' })
  await search.fill('Morning')
  await expect(collection.locator('.article-card')).toHaveCount(1)
  await expect(collection.locator('.article-card')).toContainText('A Morning Without a Clock')
  await search.clear()
  await collection.getByRole('link', { name: 'The Quiet Architecture of Cities', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'The Quiet Architecture of Cities', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '阅读排版' }).click()
  await page.getByRole('slider', { name: /字号/ }).press('ArrowRight')
  await page.getByRole('slider', { name: /行距/ }).press('ArrowRight')
  await page.getByRole('button', { name: '护眼', exact: true }).click()
  await expect(page.locator('.article-body')).toHaveCSS('font-size', '22px')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '阅读排版' })).toBeFocused()
  await page.reload()
  await expect(page.locator('.article-body')).toHaveCSS('font-size', '22px')
  await expect(page.locator('.article-body')).toHaveCSS('line-height', '41.8px')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'sepia')
  await dragWord(page, 0, 'staircase')
  await expect(page.getByRole('button', { name: '语境' })).toBeDisabled()
  await page.getByRole('button', { name: '词典' }).click()
  const dictionary = page.getByRole('dialog', { name: '词典释义' })
  await expect(dictionary.getByText('楼梯')).toBeVisible()
  await expect(dictionary.getByText(/原创离线演示词条/)).toBeVisible()
  await dictionary.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(dictionary.getByRole('button', { name: '已收藏', exact: true })).toBeVisible()
  await dictionary.getByRole('button', { name: '关闭' }).click()
  await selectText(page, 0, 'staircase')
  await expect(page.getByRole('button', { name: '已收藏' })).toBeVisible()
  await selectText(page, 1, 'The garden was not designed as a destination.')
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.getByLabel('备注').fill('场所与设计')
  await page.getByRole('button', { name: '保存高亮与笔记' }).click()
  await expect(page.locator('mark')).toContainText('The garden was not designed as a destination.')
  const learning = page.getByRole('button', { name: '学习侧栏', exact: true })
  await learning.click()
  const sidebar = page.getByRole('complementary', { name: '本篇学习记录' })
  await expect(sidebar.getByText('staircase', { exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: /笔记 1/ }).click()
  await expect(sidebar.getByText('场所与设计')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sidebar).toHaveCount(0)
  await expect(learning).toBeFocused()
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
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的文库' }).click()
  await collection.getByRole('link', { name: 'The Quiet Architecture of Cities', exact: true }).click()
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
  await page.route('**/api/dictionary/**', (route) => route.fulfill({ status: 502, json: { error: '在线词典暂时无法访问。' } }))
  await page.goto('/library')
  await page.getByRole('region', { name: '我的文库' }).getByRole('link', { name: 'The Quiet Architecture of Cities', exact: true }).tap()
  await selectText(page, 2, 'refuge')
  await expectSelectionPlacement(page, 0.26, 'below')
  await expectSelectionPlacement(page, 0.88, 'above')
  await page.getByRole('button', { name: '词典', exact: true }).tap()
  const dictionary = page.getByRole('dialog', { name: '词典释义' })
  await expect(dictionary.getByText('庇护处')).toBeVisible()
  await expectCompactSheet(dictionary)
  await dictionary.getByRole('button', { name: '关闭', exact: true }).tap()
  await page.getByRole('link', { name: '首页', exact: true }).tap()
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
  const studySheet = page.getByRole('dialog', { name: '本篇学习记录' })
  await expect(studySheet.getByText('folds', { exact: true })).toBeVisible()
  await expectCompactSheet(studySheet)
  await studySheet.getByRole('button', { name: '关闭学习侧栏' }).click()
  await expect(page.getByRole('button', { name: '学习侧栏', exact: true })).toBeFocused()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: '标记为已完成' }).click()
  await page.getByRole('button', { name: '返回阅读' }).click()
  await page.getByRole('link', { name: '首页', exact: true }).click()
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
  await restored.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的文库' }).click()
  const collection = restored.getByRole('region', { name: '我的文库' })
  await expect(collection.getByRole('heading', { name: 'Paper Boats' })).toBeVisible()
  await expect(collection.getByRole('heading', { name: 'A Tower of Books' })).toBeVisible()
  await restored.getByRole('link', { name: '生词本' }).click()
  await expect(restored.locator('.word-card')).toContainText('folds')
  await restored.getByRole('link', { name: '学习统计' }).click()
  await expect(restored.getByText('Paper Boats')).toBeVisible()
  await empty.close()
})

test('每日外刊推荐与浏览器本地学习闭环', async ({ page }) => {
  const ids = ['voa-sky', 'nasa-moon', 'nasa-tides', 'gv-park', ...Array.from({ length: 14 }, (_, index) => 'shelf-' + index)]
  const story = 'This refuge offers shade to readers who stop here before walking home.'
  const paragraphs = [story, ...Array(9).fill('The village grew around the water. The people planted trees and made a place to sit.')]
  const entries = ids.map((key, index) => {
    const publisher = index === 0 ? 'voa' : index === 3 || index > 3 ? 'global-voices' : 'nasa'
    const source = index === 0 ? 'https://learningenglish.voanews.com/a/example/12345.html'
      : publisher === 'global-voices' ? 'https://globalvoices.org/2026/12/04/' + key + '/' : 'https://www.nasa.gov/news-release/' + key + '/'
    return { id: 'external-' + key, title: ['Learning Under the Stars', 'The Moon at Noon', 'Where the Tides Go', 'A Park for Everyone'][index] ?? 'Reading Shelf ' + index,
      category: index < 2 ? '科学' : '社会', published: '2026-12-04', author: 'Pat Lee', summary: story,
      paragraphs: index === 17 ? [...paragraphs, 'Juniper trees mark the path.'] : paragraphs, publisher, source }
  })
  let unavailable = false
  let refreshes = 0
  const catalog = () => ({ sources: (['nasa', 'voa', 'global-voices', 'gutenberg'] as const).map((publisher) => ({
    publisher, articles: unavailable ? [] : entries.filter((article) => article.publisher === publisher),
    synced: unavailable ? 0 : 1_800_000_000_000, status: unavailable ? 'unavailable' : 'ready',
  })) })
  await page.route('**/api/discover', (route) => route.fulfill({ json: catalog() }))
  await page.route('**/api/discover/refresh', (route) => { refreshes++; return route.fulfill({ json: catalog() }) })
  await page.route('**/api/dictionary/**', (route) => route.fulfill({ status: 502, json: { error: '在线词典暂时无法访问。' } }))
  await page.goto('/')
  const feature = page.getByRole('region', { name: '今日精选' })
  const discovery = page.getByRole('region', { name: '全部外刊' })
  const collection = page.getByRole('region', { name: '我的文库' })
  await expect(feature.getByRole('link', { name: '开始阅读' })).toHaveAttribute('href', /\/read\/external-/)
  const title = await feature.getByRole('heading').innerText()
  await page.reload()
  await expect(feature.getByRole('heading')).toHaveText(title)
  const primary = page.getByRole('navigation', { name: '主要导航' })
  const recommendations = page.getByRole('region', { name: '为你推荐' })
  await expect(recommendations.locator('.article-card')).toHaveCount(3)
  const firstRecommendation = await recommendations.locator('h3').first().innerText()
  await recommendations.getByRole('button', { name: '换一批' }).click()
  await expect(recommendations.locator('h3').first()).not.toHaveText(firstRecommendation)
  await primary.getByRole('link', { name: '我的文库' }).click()
  await expect(collection.locator('.article-card')).toHaveCount(5)
  await primary.getByRole('link', { name: '文章广场' }).click()
  await expect(discovery.locator('.article-card')).toHaveCount(12)
  const pagination = discovery.getByRole('navigation', { name: '外刊分页' })
  const pageNumber = pagination.getByRole('spinbutton', { name: '页码' })
  const jump = pagination.getByRole('button', { name: '跳转' })
  await pageNumber.fill('3')
  await jump.click()
  expect(await pageNumber.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true)
  await expect(pagination).toContainText('第 1 / 2 页')
  await pageNumber.fill('2')
  await pageNumber.press('Enter')
  await expect(pagination).toContainText('第 2 / 2 页')
  await expect(discovery.locator('.article-card')).toHaveCount(6)
  await pageNumber.fill('1')
  await jump.click()
  await expect(discovery.locator('.article-card')).toHaveCount(12)
  await discovery.getByRole('button', { name: '下一页' }).click()
  await expect(discovery.locator('.article-card')).toHaveCount(6)
  const search = discovery.getByRole('searchbox', { name: '搜索外刊' })
  await search.fill('Juniper')
  await expect(discovery.locator('.article-card')).toHaveCount(1)
  await expect(pagination).toBeHidden()
  await expect(discovery.getByRole('heading', { name: 'Reading Shelf 17' })).toBeVisible()
  await search.clear()
  await discovery.getByRole('combobox', { name: '外刊来源' }).selectOption('nasa')
  await expect(discovery.locator('.article-card')).toHaveCount(2)
  await page.getByRole('button', { name: '刷新外刊' }).click()
  await expect.poll(() => refreshes).toBe(1)
  await expect(discovery.locator('.article-card')).toHaveCount(2)

  await primary.getByRole('link', { name: '首页', exact: true }).click()
  await feature.getByRole('link', { name: '开始阅读' }).click()
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
  await expect(page.getByText('Pat Lee', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: '收藏到我的文库' }).click()
  await selectText(page, 0, 'refuge')
  await page.getByRole('button', { name: '词典', exact: true }).click()
  const dictionary = page.getByRole('dialog', { name: '词典释义' })
  await expect(dictionary.getByText('庇护处')).toBeVisible()
  await dictionary.getByRole('button', { name: '收藏', exact: true }).click()
  await dictionary.getByRole('button', { name: '关闭' }).click()
  await selectText(page, 0, story)
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await page.getByLabel('备注').fill('同步后仍应保留这段原文')
  await page.getByRole('button', { name: '保存高亮与笔记' }).click()
  await expect(page.locator('mark')).toContainText(story)
  await page.locator('[data-paragraph="6"]').evaluate((paragraph) => paragraph.scrollIntoView({ block: 'start' }))
  await expect.poll(() => page.locator('.reader-progress progress').getAttribute('value')).not.toBe('0')
  await page.getByRole('link', { name: '首页', exact: true }).click()
  await expect(page.locator('.recent')).toContainText(title)
  await primary.getByRole('link', { name: '我的文库' }).click()
  await expect(collection.getByRole('heading', { name: title, exact: true })).toBeVisible()

  unavailable = true
  await primary.getByRole('link', { name: '文章广场' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '刷新外刊' })).toBeEnabled()
  await expect(discovery.locator('.article-card')).toHaveCount(12)
  await page.getByRole('button', { name: '刷新外刊' }).click()
  await expect(discovery.getByText('暂时无法刷新，请稍后再试。')).toBeVisible()
  await primary.getByRole('link', { name: '首页', exact: true }).click()
  await page.locator('.recent').click()
  await expect(page.locator('mark')).toContainText(story)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '已收藏到文库' }).click()
  await page.getByRole('button', { name: '标记为已完成' }).click()
  await expect(page.getByRole('dialog')).toContainText('同步后仍应保留这段原文')
  await page.getByRole('button', { name: '返回阅读' }).click()
  await page.getByRole('link', { name: '首页', exact: true }).click()
  await primary.getByRole('link', { name: '我的文库' }).click()
  await collection.getByRole('button', { name: '已读', exact: true }).click()
  await expect(collection.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await primary.getByRole('link', { name: '首页', exact: true }).click()
  await feature.getByRole('button', { name: '换一篇' }).click()
  await expect(feature.getByRole('heading')).not.toHaveText(title)
})

test('冷启动断网仍可读本地文章，首次发现不展示预置外刊', async ({ page }) => {
  await page.route('**/api/discover', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('region', { name: '今日精选' }).getByRole('link', { name: '开始阅读' })).toBeVisible()
  const main = page.getByRole('navigation', { name: '主要导航' })
  await main.getByRole('link', { name: '文章广场' }).click()
  const discover = page.getByRole('region', { name: '全部外刊' })
  await expect(discover.getByText('暂时无法加载外刊')).toBeVisible()
  await expect(discover.locator('.article-card')).toHaveCount(0)
  await main.getByRole('link', { name: '我的文库' }).click()
  await expect(page.getByRole('region', { name: '我的文库' }).locator('.article-card')).toHaveCount(5)

  const icon = page.locator('link[rel="icon"]')
  await expect(icon).toHaveAttribute('href', '/linguaflow-book.svg')
  const response = await page.request.get('/linguaflow-book.svg')
  expect(response.ok()).toBe(true)
  expect(response.headers()['content-type']).toContain('image/svg+xml')
  expect(await response.text()).toContain('#893e2c')
})

function textPdf(text: string) {
  const content = 'BT /F1 15 Tf 45 750 Td (' + text + ') Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ]
  let output = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f \n']
  objects.forEach((item, index) => {
    offsets.push(String(output.length).padStart(10, '0') + ' 00000 n \n')
    output += (index + 1) + ' 0 obj\n' + item + '\nendobj\n'
  })
  return Buffer.from(output + 'xref\n0 6\n' + offsets.join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + output.length + '\n%%EOF\n')
}

test('批量导入 PDF、DOCX、公开网址和自定义订阅，保留预览与去重', async ({ page }) => {
  const pdf = { name: 'Reading from a PDF.pdf', mimeType: 'application/pdf', buffer: textPdf('An early train carried letters across the valley.') }
  const word = { name: 'A Word document.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(zipSync({ 'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>The lighthouse stood on the far side of the harbour.</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>People watched its light from across the bay.</w:t></w:r></w:p></w:body></w:document>',
    ) })) }
  await page.route('**/api/import/feed', (route) => route.fulfill({ json: {
    title: 'Local journal', url: 'https://example.org/feed.xml',
    articles: [{ title: 'From a subscription', url: 'https://example.org/feed-article' }],
  } }))
  await page.route('**/api/import', (route) => {
    const { url } = route.request().postDataJSON()
    const slug = new URL(url).pathname.slice(1)
    return route.fulfill({ json: { title: 'Imported ' + slug, source: url, paragraphs: ['The writer follows a trail by a quiet inlet in ' + slug + '.'] } })
  })
  await page.goto('/library')
  const navigateHome = () => page.goto('/library')
  const open = () => page.getByRole('button', { name: '导入文章' }).click()
  await open()
  await page.getByRole('button', { name: '上传文件' }).click()
  await page.getByLabel(/选择 UTF-8/).setInputFiles([pdf, word])
  const modal = page.getByRole('dialog', { name: '导入文章' })
  await expect(modal.getByText(/An early train carried letters/)).toBeVisible()
  await expect(modal.getByText(/lighthouse stood/)).toBeVisible()
  await modal.getByLabel('文章标题').first().fill('Letters by train')
  await modal.getByRole('button', { name: '导入所选文章' }).click()
  await expect(page.getByRole('heading', { name: 'Letters by train' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A Word document' })).toBeVisible()

  await open()
  await page.getByRole('button', { name: '上传文件' }).click()
  await page.getByLabel(/选择 UTF-8/).setInputFiles(pdf)
  await expect(modal.getByText('文库已有相同的文章记录。')).toBeVisible()
  await modal.getByRole('button', { name: '导入并阅读' }).click()
  await expect(modal.getByRole('alert')).toContainText('未重复导入')
  await modal.getByRole('button', { name: '公开网址' }).click()
  await modal.getByLabel('文章网址').fill('https://example.org/one\nhttps://example.org/two')
  await modal.getByRole('button', { name: '提取正文' }).click()
  await expect(modal.getByLabel('文章标题')).toHaveCount(2)
  await modal.getByRole('button', { name: '导入所选文章' }).click()
  await expect(page.getByRole('heading', { name: 'Imported two' })).toBeVisible()

  await open()
  await modal.getByRole('button', { name: 'RSS 订阅' }).click()
  await modal.getByLabel('订阅地址').fill('https://example.org/feed.xml')
  await modal.getByRole('button', { name: '读取订阅' }).click()
  await modal.getByRole('button', { name: '保存订阅', exact: true }).click()
  await modal.getByLabel('From a subscription').check()
  await modal.getByRole('button', { name: '预览所选文章' }).click()
  await expect(modal.getByLabel('文章标题')).toHaveValue('Imported feed-article')
  await modal.getByRole('button', { name: '导入并阅读' }).click()
  await expect(page.getByRole('heading', { name: 'Imported feed-article', level: 1 })).toBeVisible()
  await navigateHome()
  await open()
  await modal.getByRole('button', { name: 'RSS 订阅' }).click()
  await expect(modal.getByRole('button', { name: 'Local journal', exact: true })).toBeVisible()
})
