import { checkSessionRestore } from './support/session-restore.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, webkit } from '@playwright/test'
import { openStore } from '../src/store.js'
import { checkAnnotationPicking, checkRepeatImageAnchors } from './support/annotation-picking.js'

async function lab(t) {
  const dir = await mkdtemp(join(tmpdir(), 'workpane-interaction-'))
  const store = openStore(dir)
  const workspace = store.createWorkspace({ title: 'Interaction fixture' }).id
  const other = store.createWorkspace({ title: 'Separate workspace' }).id
  store.close()
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const origin = 'http://127.0.0.1:' + probe.address().port
  probe.close()
  await once(probe, 'close')
  const token = randomUUID()
  let child
  const env = {
    PATH: process.env.PATH,
    WORKPANE_LOCAL_ORIGIN: origin,
    WORKPANE_TOKEN: token,
    WORKPANE_DATA_DIR: dir,
    WORKPANE_TASKS_DISABLED: 'true',
    WORKPANE_REVIEW_AGENT_WORKSPACES: workspace,
  }
  async function start() {
    child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    await Promise.race([
      new Promise((resolve) =>
        child.stdout.on('data', (v) => {
          if (v.toString().includes('Workpane ready')) {
            resolve()
          }
        }),
      ),
      once(child, 'exit').then(() => {
        throw new Error('Service did not start.')
      }),
    ])
  }
  async function stop() {
    if (!child || child.exitCode !== null) {
      return
    }
    const exit = once(child, 'exit')
    child.kill()
    const kill = setTimeout(() => child.kill('SIGKILL'), 1500)
    try {
      await exit
    } finally {
      clearTimeout(kill)
    }
  }
  await start()
  t.after(async () => {
    await stop()
    await rm(dir, { force: true, recursive: true })
  })
  const post = (path, body) =>
    fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const engine = process.env.WORKPANE_INTERACTION_BROWSER === 'webkit' ? webkit : chromium
  const browser = await engine.launch()
  t.after(() => browser.close())
  return {
    workspace,
    other,
    origin,
    browser,
    post,
    env,
    dir,
    async restart() {
      await stop()
      await start()
    },
  }
}

test(
  'Stage 1.5: each split pane keeps its workspace, revision, history and sidebar focus through reload',
  { timeout: 35000 },
  async (t) => {
    const fixture = await lab(t)
    async function document(scope, title) {
      return (
        await fixture.post('/api/content', {
          workspaceId: scope,
          title,
          kind: 'markdown',
          entry: 'doc.md',
          files: [{ path: 'doc.md', data: '# ' + title }],
        })
      ).json()
    }
    const original = await document(fixture.workspace, 'Original pane document')
    await document(fixture.other, 'Independent pane document')
    const page = await fixture.browser.newPage({ viewport: { width: 1024, height: 780 } })
    page.setDefaultTimeout(6500)
    const pane1 = page.getByRole('region', { name: '窗格 1' })
    const pane2 = page.getByRole('region', { name: '窗格 2' })
    await page.goto(new URL(original.link, fixture.origin).href)
    await page.getByRole('button', { name: '工作台菜单' }).click()
    await page.getByRole('menuitem', { name: '左右双窗格' }).click()
    await pane1.getByRole('heading', { name: 'Original pane document' }).waitFor()
    await pane2.getByRole('heading', { name: 'Original pane document' }).waitFor()
    await pane2.getByRole('button', { name: '打开内容到窗格 2' }).click()
    await page.getByRole('button', { name: '所有工作空间', exact: true }).click()
    await page.getByRole('button', { name: 'Separate workspace', exact: true }).click()
    const otherDocument = page
      .locator('aside.library')
      .getByRole('button', { name: 'Independent pane document', exact: true })
    await otherDocument.waitFor()
    assert.equal(
      await pane2.getByRole('heading', { name: 'Original pane document' }).isVisible(),
      true,
    )
    await otherDocument.click()
    await pane2.getByRole('heading', { name: 'Independent pane document' }).waitFor()
    assert.equal(
      await pane1.getByRole('heading', { name: 'Original pane document' }).isVisible(),
      true,
    )
    assert.equal(
      await page.getByRole('separator', { name: '调整窗格比例' }).getAttribute('aria-orientation'),
      'vertical',
    )
    await page.reload()
    await pane2.getByRole('heading', { name: 'Independent pane document' }).waitFor()
    await pane1.getByRole('heading', { name: 'Original pane document' }).waitFor()
    await pane2.getByRole('button', { name: '窗格 2 返回' }).click()
    await pane2.getByRole('heading', { name: 'Original pane document' }).waitFor()
    await page.setViewportSize({ width: 480, height: 560 })
    await page.waitForFunction(() =>
      document.querySelector('[role=separator][aria-orientation=horizontal]'),
    )
  },
)

test(
  'Stage 1.6: workspace recovers from a transient metadata error without content revision changes',
  { timeout: 20000 },
  async (t) => {
    const fixture = await lab(t)
    const doc = await (
      await fixture.post('/api/content', {
        workspaceId: fixture.workspace,
        title: 'Connection fixture',
        kind: 'markdown',
        entry: 'doc.md',
        files: [{ path: 'doc.md', data: '# Stable content after reconnect' }],
      })
    ).json()
    const page = await fixture.browser.newPage({ viewport: { width: 360, height: 740 } })
    await page.goto(new URL(doc.link, fixture.origin).href)
    await page.getByRole('heading', { name: 'Stable content after reconnect' }).waitFor()
    await page.waitForFunction(() =>
      document.querySelector('.library-footer')?.textContent.includes('已连接'),
    )
    await page.route('**/api/workspaces/*?metadata=true', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic metadata failure' }),
      }),
    )
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page.getByRole('alert').filter({ hasText: 'Synthetic metadata failure' }).waitFor()
    await page.unroute('**/api/workspaces/*?metadata=true')
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page
      .getByRole('alert')
      .filter({ hasText: 'Synthetic metadata failure' })
      .waitFor({ state: 'hidden' })
    await page.waitForFunction(() =>
      document.querySelector('.library-footer')?.textContent.includes('已连接'),
    )
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      window.dispatchEvent(new Event('offline'))
    })
    await page.waitForFunction(() =>
      document.querySelector('.library-footer')?.textContent.includes('离线 · 已载入内容仍可查看'),
    )
  },
)

test('Annotation picking preserves Markdown images and names nested Experience images', async (t) => {
  await checkAnnotationPicking(await lab(t))
})

test('Annotation picking locates the selected occurrence of a repeated Markdown image', async (t) => {
  await checkRepeatImageAnchors(await lab(t))
})

test(
  'Installed cold start preserves independent panes and respects explicit links and startup settings',
  { timeout: 45000 },
  async (t) => {
    await checkSessionRestore(await lab(t))
  },
)
