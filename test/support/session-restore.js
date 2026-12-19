import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
export async function checkSessionRestore({ browser, origin, workspace, other, post }) {
  async function publish(workspaceId, title) {
    return (
      await post('/api/content', {
        workspaceId,
        title,
        kind: 'markdown',
        entry: 'page.md',
        files: [
          { path: 'page.md', data: '# ' + title + '\n\n' + 'A long document.\n\n'.repeat(120) },
        ],
      })
    ).json()
  }
  const first = await publish(workspace, 'First')
  const second = await publish(other, 'Second')
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } })
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  async function launch(path = '/') {
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    await page.goto(new URL(path, origin).href)
    return page
  }
  let page = await launch()
  await prepareSplit(page, first, origin)
  page = await restoreSplit(context, origin)
  await checkSettings(page, launch)
  page = await launch()
  await checkLinks(page, second, origin)
  page = await launch()
  await checkMissingPage(page, launch)
}
function pane(page, i) {
  return page.getByRole('region', { name: '窗格 ' + i })
}
async function prepareSplit(page, first, origin) {
  await page.locator('.home-content').waitFor()
  await page.goto(new URL(first.link, origin).href)
  await page.getByRole('button', { name: '工作台菜单' }).click()
  await page.getByRole('menuitem', { name: '上下双窗格' }).click()

  await pane(page, 2).getByRole('heading', { name: 'First' }).waitFor()
  await pane(page, 2).getByRole('button', { name: '打开内容到窗格 2' }).click()
  await page.getByRole('button', { name: '所有工作空间', exact: true }).click()
  await page.getByRole('button', { name: 'Separate workspace', exact: true }).click()
  await page.locator('aside.library').getByRole('button', { name: 'Second', exact: true }).click()
  await pane(page, 2).getByRole('heading', { name: 'Second' }).waitFor()
  await page.getByRole('separator').press('ArrowDown')
  await page
    .locator('.pane-body')
    .evaluateAll((nodes) => nodes.forEach((node, i) => (node.scrollTop = (i + 1) * 350)))
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem('workpane.session.v1')).bench.offsets.join() === '350,700',
  )
  await page.close()
}
async function restoreSplit(context, origin) {
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  // Gate the document fetch before it reaches WebKit's HTTP cache.
  await page.addInitScript(() => {
    const request = window.fetch.bind(window)
    const gate = new Promise((resolve) => {
      window.releaseDocuments = resolve
    })
    window.fetch = async (...args) => {
      if (String(args[0]).startsWith('/api/content/')) {
        await gate
      }
      return request(...args)
    }
  })
  await page.goto(origin)
  await page.locator('.pane-body .loading-placeholder[data-visible]').first().waitFor()
  assert.equal(await page.locator('.home-content').count(), 0)
  await page.evaluate(() => window.releaseDocuments())
  await pane(page, 1).getByRole('heading', { name: 'First' }).waitFor()
  await pane(page, 2).getByRole('heading', { name: 'Second' }).waitFor()
  assert.equal(await page.getByRole('separator').getAttribute('aria-valuenow'), '58')
  assert.deepEqual(
    await page.locator('.pane-body').evaluateAll((nodes) => nodes.map((node) => node.scrollTop)),
    [350, 700],
  )
  return page
}
async function checkSettings(page, launch) {
  await pane(page, 2).getByRole('button', { name: '最大化窗格' }).click()
  await page.getByRole('link', { name: '设置' }).click()
  await page.locator('.settings-page').waitFor()
  await page.close()
  page = await launch()
  await page.locator('.settings-page').waitFor()
  await page.getByRole('group', { name: '启动时打开' }).getByText('首页').click()
  await page.getByRole('link', { name: '工作空间' }).click()
  await pane(page, 2).getByRole('button', { name: '恢复布局' }).waitFor()
  await page.reload()
  await page.evaluate(() => window.releaseDocuments?.())
  await pane(page, 2).getByRole('heading', { name: 'Second' }).waitFor()
  await pane(page, 2).getByRole('button', { name: '恢复布局' }).click()
  await pane(page, 2).getByRole('button', { name: '窗格 2 返回' }).click()
  await pane(page, 2).getByRole('heading', { name: 'First' }).waitFor()
  await page.close()
}
async function checkLinks(page, second, origin) {
  await page.locator('.home-content').waitFor()
  await page.getByRole('link', { name: '设置' }).click()
  await page.getByText('恢复上次会话').click()
  await page.goto(new URL(second.link, origin).href)
  await pane(page, 1).getByRole('heading', { name: 'Second' }).waitFor()
  await page.getByRole('link', { name: '首页' }).click()
  await page.locator('.home-content').waitFor()
  await page.close()
}
async function checkMissingPage(page, launch) {
  await page.locator('.home-content').waitFor()
  await page.getByRole('link', { name: '工作空间' }).click()
  await pane(page, 1).getByRole('heading', { name: 'Second' }).waitFor()
  // Use a real missing content ID so a cached successful response cannot mask the failure.
  await page.evaluate((missing) => {
    const snapshot = JSON.parse(localStorage.getItem('workpane.session.v1'))
    snapshot.bench.layout.split = true
    snapshot.bench.layout.panes[1] = snapshot.bench.layout.panes[0]
    snapshot.bench.layout.panes[0] = { id: missing, follow: true }
    localStorage.setItem('workpane.session.v1', JSON.stringify(snapshot))
  }, randomUUID())
  await page.close()
  page = await launch()
  await pane(page, 1).getByRole('button', { name: '选择其他内容' }).waitFor()
  await pane(page, 2).getByRole('heading', { name: 'Second' }).waitFor()
}
