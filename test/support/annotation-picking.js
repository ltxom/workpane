import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const filename = 'Rain garden sketch.png'
const paragraphText = 'Place moisture-loving plants along the lower edge.'
const drawingName = 'Rain garden planting sketch'

async function makePicture(page) {
  // Build an original, synthetic planting sketch for the browser and evidence.
  const picture = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 300
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#e8f1e7'
      ctx.fillRect(0, 0, 480, 300)
      ctx.fillStyle = '#b6d5df'
      ctx.beginPath()
      ctx.ellipse(240, 155, 167, 87, -0.14, 0, 2 * Math.PI)
      ctx.fill()
      for (const [x, y, radius] of [
        [118, 89, 24],
        [161, 197, 32],
        [279, 119, 18],
        [360, 181, 28],
        [329, 73, 21],
      ]) {
        ctx.fillStyle = '#39775e'
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, 2 * Math.PI)
        ctx.fill()
        ctx.fillStyle = '#f7df87'
        ctx.beginPath()
        ctx.arc(x, y, radius / 3, 0, 2 * Math.PI)
        ctx.fill()
      }
      return canvas.toDataURL().split(',')[1]
    }),
    'base64',
  )
  return picture
}

async function uploadPicture(fixture, picture) {
  const metadata = {
    workspaceId: fixture.workspace,
    filename,
    requestId: randomUUID(),
    sizeBytes: picture.length,
    sha256: createHash('sha256').update(picture).digest('hex'),
  }
  const upload = await fetch(fixture.origin + '/api/assets/upload', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + fixture.env.WORKPANE_TOKEN,
      'content-type': 'application/octet-stream',
      'x-workpane-upload': Buffer.from(JSON.stringify(metadata)).toString('base64url'),
    },
    body: picture,
  })
  assert.ok(upload.ok, await upload.clone().text())
  return (await upload.json()).assetId
}

async function publish(fixture, title, markdown, previous) {
  const response = await fixture.post('/api/content', {
    workspaceId: fixture.workspace,
    title,
    kind: 'markdown',
    entry: 'index.md',
    files: [{ path: 'index.md', data: markdown }],
    ...(previous && { contentId: previous.id, expectedRevision: previous.revisionId }),
  })
  assert.ok(response.ok, await response.clone().text())
  return response.json()
}

async function preparePages(fixture, page, assetId) {
  const markdown = await publish(
    fixture,
    'Rain garden notes',
    '# Rain garden notes\n\n' +
      paragraphText +
      '\n\n![Planting sketch](workpane-asset:' +
      assetId +
      ')',
  )
  const experience = await publish(fixture, 'Rain garden plan', '# Experience fixture')
  const artifact = JSON.parse(
    await readFile('test/fixtures/annotation-image-experience.json', 'utf8'),
  )
  artifact.program = artifact.program.replace(artifact.assets[0], assetId)
  artifact.assets = [assetId]
  await page.route(
    (url) => url.pathname === '/api/content/' + experience.id,
    async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      await route.fulfill({ json: { ...body, kind: 'experience', experience: artifact } })
    },
  )

  return { markdown, experience }
}

async function captureBaseline({ page, open, screen, experience, review }) {
  await page.getByRole('button', { name: '窗格 1 操作' }).click()
  await screen('markdown-before')
  await open(experience)
  await page.getByRole('img', { name: drawingName }).waitFor()
  await page.getByRole('button', { name: '窗格 1 操作' }).click()
  await screen('experience-before')
  await page.getByRole('menuitem', { name: '选取控件批注' }).click()
  await page.getByRole('img', { name: drawingName }).click()
  await review.locator('blockquote').waitFor()
  await screen('experience-label-before')
}

async function checkToggle({ page, image, pick, screen, outline }) {
  const originalImage = await image.elementHandle()
  const sameImage = () =>
    image.evaluate((node, original) => node === original && node.complete, originalImage)
  const paragraph = page.getByText(paragraphText, { exact: true })
  const imageTarget = page.getByRole('button', { name: /批注图片/ })
  await pick.click()
  await imageTarget.waitFor()
  assert.equal(await pick.getAttribute('aria-pressed'), 'true')
  assert.equal(await sameImage(), true)
  assert.equal(await outline(imageTarget), 'dashed')
  assert.equal(await outline(paragraph), 'dashed')
  await screen('markdown-after')
  await pick.click()
  assert.equal(await pick.getAttribute('aria-pressed'), 'false')
  assert.equal(await sameImage(), true)
  assert.equal(await outline(paragraph), 'none')

  return { sameImage, paragraph, imageTarget }
}

async function checkComments({ page, pick, review, sameImage, paragraph, imageTarget }) {
  await pick.click()
  await paragraph.click()
  assert.equal(await review.locator('blockquote').textContent(), paragraphText)
  await review.getByRole('button', { name: '关闭', exact: true }).click()
  await pick.click()
  await imageTarget.press('Enter')
  assert.equal(await review.locator('blockquote').textContent(), filename)
  await review.getByLabel('批注备注').fill('Label the overflow channel.')
  await review.getByRole('button', { name: '添加批注' }).click()
  await review.getByText('Label the overflow channel.').waitFor()
  await review.getByRole('button', { name: '定位正文' }).click()
  await review.waitFor({ state: 'hidden' })
  assert.equal(await sameImage(), true)
  await page.getByRole('button', { name: /查看图片批注/ }).click()
  await review.getByText('Label the overflow channel.').waitFor()
}

async function checkExperience({ page, open, experience, pick, review, screen, outline }) {
  await open(experience)
  await pick.click()
  const drawing = page.getByRole('img', { name: drawingName })
  await drawing.waitFor()
  assert.equal(await outline(page.locator('.experience-asset')), 'dashed')
  await screen('experience-after')
  await drawing.click()
  assert.equal(await review.locator('blockquote').textContent(), drawingName)
  assert.equal(await pick.getAttribute('aria-pressed'), 'false')
  await screen('experience-label-after')
}

export async function checkAnnotationPicking(fixture) {
  const page = await fixture.browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    serviceWorkers: 'block',
  })
  const evidence = process.env.WORKPANE_REVIEW_SCREENSHOTS
  const before = process.env.WORKPANE_REVIEW_CAPTURE_BASELINE === '1'

  const assetId = await uploadPicture(fixture, await makePicture(page))
  const { markdown, experience } = await preparePages(fixture, page, assetId)
  const open = (doc) => page.goto(new URL(doc.link, fixture.origin).href)
  const screen = (name) => evidence && page.screenshot({ path: join(evidence, name + '.png') })
  const image = page.locator('article.document img')
  const pick = page.getByRole('button', { name: '选取对象批注' })
  const review = page.getByRole('dialog', { name: '正文批注' })
  const outline = (locator) => locator.evaluate((node) => getComputedStyle(node).outlineStyle)
  await open(markdown)
  await image.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    () => {
      const node = document.querySelector('article.document img')
      return node?.complete && node.naturalWidth > 0
    },
    null,
    { timeout: 6000 },
  )
  const imageURL = await image.getAttribute('src')
  await page.route('**/api/experience/context', (route) =>
    route.fulfill({
      json: { tasks: {}, resources: [{ id: assetId, url: imageURL }] },
    }),
  )

  if (before && evidence) {
    await captureBaseline({ page, open, screen, experience, review })
    return
  }
  const targets = await checkToggle({ page, image, pick, screen, outline })
  await checkComments({ page, pick, review, ...targets })
  await checkExperience({ page, open, experience, pick, review, screen, outline })
}

export async function checkRepeatImageAnchors(fixture) {
  const page = await fixture.browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const assetId = await uploadPicture(fixture, await makePicture(page))
  const embed = '![Planting sketch](workpane-asset:' + assetId + ')'
  const markup = '# Planting plan\n\n' + embed + '\n\n## Alternate view\n\n' + embed
  const doc = await publish(fixture, 'Two views of the garden', markup)
  await page.goto(new URL(doc.link, fixture.origin).href)
  await page.getByRole('button', { name: '选取对象批注' }).click()
  await page
    .getByRole('button', { name: /批注图片/ })
    .nth(1)
    .click()
  const review = page.getByRole('dialog', { name: '正文批注' })
  await review.getByLabel('批注备注').fill('Keep the second view.')
  await review.getByRole('button', { name: '添加批注' }).click()
  await review.getByText('Keep the second view.').waitFor()
  await review.getByRole('button', { name: '定位正文' }).click()
  await review.waitFor({ state: 'hidden' })
  const images = page.locator('.markdown-review-image')
  assert.equal(await images.first().getAttribute('data-has-notes'), null)
  assert.equal(await images.nth(1).getAttribute('data-has-notes'), 'true')
  const active = await images.nth(1).elementHandle()
  await page.waitForFunction((node) => document.activeElement === node, active)
  const updated = await publish(fixture, 'Two views of the garden', markup + '\n\nRevised.', doc)
  await page.goto(new URL(updated.link, fixture.origin).href)
  await page.getByRole('button', { name: '正文批注' }).click()
  await review.getByText('Keep the second view.').waitFor()
  assert.equal(await review.getByRole('button', { name: '定位正文' }).isEnabled(), false)
}
