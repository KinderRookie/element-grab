import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { hover, invoke, readClipboardText, startHarness, type Harness } from './harness'

// Byte-for-byte comparison against Orca itself: the same element is extracted by Orca's
// original guest ARM script + clamp + formatter (bundled from the Orca checkout in global-setup)
// and by the extension, and the copied text must be identical.
const parityBundle = path.resolve(import.meta.dirname, 'fixture/dist/orca-parity.js')
const hasOrca = (() => {
  try {
    return readFileSync(parityBundle, 'utf8').length > 0
  } catch {
    return false
  }
})()

test.skip(!hasOrca, 'Orca checkout not found (set ORCA_DIR)')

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
  await page.goto(harness.baseUrl)
  await page.getByRole('button', { name: 'Save changes' }).waitFor()
  await page.addScriptTag({ path: parityBundle })
})

test.afterEach(async () => {
  await page.close()
})

async function orcaText(selector: string): Promise<string> {
  return page.evaluate((selector) => {
    const parity = (window as unknown as {
      __orcaParity: {
        armScript: string
        clampGrabPayload: (raw: unknown) => unknown
        formatGrabPayloadAsText: (payload: unknown) => string
      }
    }).__orcaParity
    // The ARM script evaluates to its private control and publishes nothing. Every pick and hover
    // read goes through its extractPayload, but those hit-test the pointer; to read one exact
    // element, the eval also hands that same closure function out (Orca's source is untouched).
    const anchor = '  return function(action, argument) {'
    if (!parity.armScript.includes(anchor)) {
      throw new Error('Orca ARM script no longer ends with its control function')
    }
    const exposed = parity.armScript.replace(
      anchor,
      `  globalThis.__orcaParityExtract = extractPayload;\n${anchor}`
    )
    // Orca runs this through webContents.executeJavaScript in the page's main world.
    // eslint-disable-next-line no-eval
    const control = (0, eval)(exposed) as (action: string, argument?: unknown) => unknown
    const scope = globalThis as unknown as { __orcaParityExtract?: (el: Element) => unknown }
    try {
      const raw = scope.__orcaParityExtract!(document.querySelector(selector)!)
      return parity.formatGrabPayloadAsText(parity.clampGrabPayload(raw))
    } finally {
      delete scope.__orcaParityExtract
      control('teardown')
    }
  }, selector)
}

async function extensionText(selector: string): Promise<string> {
  await invoke(harness, page, 'grab')
  await hover(page, selector)
  await page.keyboard.press('c')
  await expect(page.getByRole('status').getByText('Copied', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  return readClipboardText(page)
}

for (const [name, selector] of [
  ['React button', 'button.btn'],
  ['link', 'a[href^="/docs"]'],
  ['paragraph', '#para'],
  ['nth-of-type list item', 'ul.list > li:nth-child(2)'],
  ['hashy class', 'span.label'],
  ['toolbar container', 'div.toolbar']
] as const) {
  test(`copied text matches Orca: ${name}`, async () => {
    const expected = await orcaText(selector)
    expect(expected).toContain('Attached browser context from')
    const actual = await extensionText(selector)
    expect(actual).toBe(expected)
  })
}
