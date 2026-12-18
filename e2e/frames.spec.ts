import { expect, test, type Locator, type Page } from '@playwright/test'
import { invoke, readClipboardImageSize, readClipboardText, startHarness, type Harness } from './harness'

// Pages like kdoc render their content in a sandboxed iframe (opaque origin), which the
// top-frame picker cannot see into: it can only ever hit the <iframe> element itself.

let harness: Harness
let page: Page

test.beforeAll(async () => {
  harness = await startHarness()
})

test.afterAll(async () => {
  await harness.close()
})

test.beforeEach(async () => {
  page = await harness.context.newPage()
  await page.goto(`${harness.baseUrl}sandboxed.html`)
  await frame().locator('#inner-para').waitFor()
})

test.afterEach(async () => {
  await page.close()
})

const frame = (): ReturnType<Page['frameLocator']> => page.frameLocator('#doc-frame')

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function hoverIn(locator: Locator): Promise<void> {
  const { x, y } = await center(locator)
  await page.mouse.move(x, y, { steps: 4 })
  // The frame answers over extension messaging, then the highlight lands on the next frame.
  await page.waitForTimeout(300)
}

test('grab: click selects an element inside a sandboxed iframe', async () => {
  await invoke(harness, page, 'grab')
  const target = frame().locator('#inner-para')
  await hoverIn(target)
  const { x, y } = await center(target)
  await page.mouse.click(x, y)

  await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible()
  const text = await readClipboardText(page)
  // The page the user is on, not the frame's document URL.
  expect(text.split('\n')[0]).toBe(`Attached browser context from ${harness.baseUrl}sandboxed.html`)
  expect(text).toContain('Selected element:\np')
  expect(text).toContain('Selector: p#inner-para')
  expect(text).toContain('Text content:\nInside the sandboxed frame.')
})

test('grab: C copies the hovered element inside the frame', async () => {
  await invoke(harness, page, 'grab')
  await hoverIn(frame().locator('#inner-title'))
  await page.keyboard.press('c')
  await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible()
  expect(await readClipboardText(page)).toContain('Text content:\nFramed document')
})

test('grab: S crops the screenshot to the framed element', async () => {
  await invoke(harness, page, 'grab')
  const target = frame().locator('#inner-para')
  await hoverIn(target)
  await page.keyboard.press('s')
  await expect(page.getByRole('status').getByText('Screenshotted', { exact: true })).toBeVisible()
  const size = await readClipboardImageSize(page)
  const box = (await target.boundingBox())!
  expect(size).not.toBeNull()
  expect(Math.abs(size!.width - Math.round(box.width))).toBeLessThanOrEqual(2)
  expect(Math.abs(size!.height - Math.round(box.height))).toBeLessThanOrEqual(2)
})

test('grab: elements outside the frame still work after hovering into it', async () => {
  await invoke(harness, page, 'grab')
  await hoverIn(frame().locator('#inner-para'))
  const outer = page.locator('#outer-title')
  await hoverIn(outer)
  const { x, y } = await center(outer)
  await page.mouse.click(x, y)
  await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible()
  expect(await readClipboardText(page)).toContain('Selector: h1#outer-title')
})

test('grab: shortcut keys work when focus was inside the frame before arming', async () => {
  // A reader clicks into the document first; keystrokes would then go to the frame.
  const { x, y } = await center(frame().locator('#inner-title'))
  await page.mouse.click(x, y)
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('doc-frame')

  await invoke(harness, page, 'grab')
  await hoverIn(frame().locator('#inner-para'))
  await page.keyboard.press('c')
  await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible()
  expect(await readClipboardText(page)).toContain('Text content:\nInside the sandboxed frame.')
})

test('annotate: the pending card follows the element when the frame scrolls', async () => {
  await invoke(harness, page, 'annotate')
  const target = frame().locator('#inner-para')
  await hoverIn(target)
  const { x, y } = await center(target)
  await page.mouse.click(x, y)

  const comment = page.getByPlaceholder('Add a comment or question about this element...')
  await expect(comment).toBeVisible()
  const before = (await comment.boundingBox())!

  await frame().locator('body').evaluate(() => window.scrollBy(0, 60))
  await expect
    .poll(async () => before.y - (await comment.boundingBox())!.y)
    .toBeGreaterThan(50)

  await comment.fill('Tighten this card')
  await page.getByRole('button', { name: /^Add(?! another)/ }).click()
  const palette = page.locator('[data-browser-annotate-palette]')
  await expect(palette.getByRole('button', { name: '1 note' })).toBeVisible()
  await palette.getByRole('button', { name: 'Copy feedback' }).click()
  await page.getByRole('menuitem', { name: 'Copy notes' }).click()
  await expect.poll(() => readClipboardText(page)).toContain('Tighten this card')
  expect(await readClipboardText(page)).toContain('p#inner-para')
})

test('annotate: after a pick inside the frame, host-page clicks reach the page again', async () => {
  await invoke(harness, page, 'annotate')
  const target = frame().locator('#inner-para')
  await hoverIn(target)
  const { x, y } = await center(target)
  await page.mouse.click(x, y)
  await expect(page.getByPlaceholder('Add a comment or question about this element...')).toBeVisible()

  // The picker is frozen on the frame's element, so the click goes to the page, not to a new pick.
  const button = page.locator('#outer-button')
  const at = await center(button)
  await page.mouse.move(at.x, at.y, { steps: 4 })
  await page.mouse.click(at.x, at.y)
  await expect(page.locator('#outer-status')).toHaveText('clicked')
})
