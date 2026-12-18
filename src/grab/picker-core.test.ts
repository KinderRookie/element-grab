// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  installPicker,
  type Picker,
  type PickControl,
  type PickerBridge,
  type PickResponse
} from './picker-core'

// happy-dom has no layout: hit tests answer through a stubbed elementFromPoint, and trusted
// input is simulated by pinning isTrusted on synthetic events.

function trusted<T extends Event>(event: T): T {
  Object.defineProperty(event, 'isTrusted', { value: true })
  return event
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

let picker: Picker | null = null
let ownUi: HTMLElement
let pointedAt: Element | null = null

function arm(overrides: Partial<PickerBridge> = {}): Picker {
  picker = installPicker({
    getReactMetadata: () => ({ reactComponents: '<Card>', sourceFile: 'src/Card.tsx:3:5' }),
    isOwnElement: (el) => ownUi.contains(el),
    overlayNodes: () => [ownUi],
    ...overrides
  })
  return picker
}

function pointAt(el: Element | null, x = 10, y = 20): void {
  pointedAt = el
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }))
}

function payloadOf(pick: PickControl | null): PickResponse {
  expect(typeof pick).toBe('function')
  const response = pick!('payload')
  expect(response).not.toBeNull()
  return response!
}

beforeAll(() => {
  // Not implemented by happy-dom; the overlay only needs the calls to succeed.
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>
  proto.showPopover ??= function () {}
  proto.hidePopover ??= function () {}
})

beforeEach(() => {
  document.body.innerHTML = `
    <main id="app">
      <section class="card" role="region">
        <p id="first">First paragraph</p>
        <p id="second">Second paragraph</p>
      </section>
    </main>
    <div id="own-ui"><button id="own-button">Copy</button></div>`
  ownUi = document.getElementById('own-ui')!
  pointedAt = null
  document.elementFromPoint = vi.fn(() => pointedAt) as typeof document.elementFromPoint
})

afterEach(() => {
  picker?.control('teardown')
  picker = null
})

describe('installPicker', () => {
  it('arms an overlay host and returns its private control', () => {
    const { host, control } = arm()
    expect(host.id).toBe('__element-grab-host')
    expect(host.isConnected).toBe(true)
    expect(host.parentNode).toBe(document.documentElement)
    expect(typeof control).toBe('function')
    // Nothing is published on the page.
    expect(Object.keys(window).some((key) => key.toLowerCase().includes('grab'))).toBe(false)
  })

  it('extracts the hovered element through extractHover', async () => {
    const { control } = arm()
    const first = document.getElementById('first')!
    pointAt(first)
    await nextFrame()

    const pick = control('extractHover')
    const { payload, contextMenu, additive } = payloadOf(pick)
    expect(contextMenu).toBe(false)
    expect(additive).toBe(false)
    expect(payload.target.tagName).toBe('p')
    expect(payload.target.selector).toBe('p#first')
    expect(payload.target.textSnippet).toBe('First paragraph')
    expect(payload.target.reactComponents).toBe('<Card>')
    expect(payload.target.sourceFile).toBe('src/Card.tsx:3:5')
    expect(payload.nearbyText).toEqual(['Second paragraph'])
    expect(first.getAttribute('data-element-grab-hover')).toBe(payload.page.capturedAt)
    // The response is handed out once.
    expect(pick!('payload')).toBeNull()
    expect(pick!('present')).toBe(true)
    first.remove()
    expect(pick!('present')).toBe(false)
  })

  it('never hit-tests the extension UI', async () => {
    const { control } = arm()
    pointedAt = document.getElementById('own-button')
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 5 }))
    await nextFrame()
    expect(control('extractHover')).toBeNull()
  })

  it('moves through the DOM with navigateDom', async () => {
    const { control } = arm()
    pointAt(document.getElementById('first'))
    await nextFrame()

    expect(payloadOf(control('navigateDom', 'right')).payload.target.selector).toBe('p#second')
    expect(payloadOf(control('navigateDom', 'up')).payload.target.tagName).toBe('section')
    // Down returns to the child it came up from.
    expect(payloadOf(control('navigateDom', 'down')).payload.target.selector).toBe('p#second')
    expect(payloadOf(control('navigateDom', 'left')).payload.target.selector).toBe('p#first')
  })

  it('resolves awaitClick with the clicked element and freezes the outline', async () => {
    const { host, control } = arm()
    const second = document.getElementById('second')!
    const pending = control('awaitClick')
    await Promise.resolve()
    expect(host.hasAttribute('data-element-grab-awaiting')).toBe(true)

    pointedAt = second
    const click = trusted(new MouseEvent('click', { clientX: 30, clientY: 40, detail: 1, bubbles: true, cancelable: true }))
    host.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)

    const pick = await pending
    expect(typeof pick).toBe('function')
    const { payload } = payloadOf(pick as PickControl)
    expect(payload.target.selector).toBe('p#second')
    expect(second.getAttribute('data-element-grab-selected')).toBe(payload.page.capturedAt)
    expect(host.style.pointerEvents).toBe('none')
  })

  it('leaves presses on the extension UI alone', async () => {
    const { control } = arm()
    let settled = false
    void control('awaitClick').then(() => {
      settled = true
    })
    const button = document.getElementById('own-button')!
    const click = trusted(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }))
    button.dispatchEvent(click)
    await Promise.resolve()
    expect(click.defaultPrevented).toBe(false)
    expect(settled).toBe(false)
  })

  it('hides and restores the overlay nodes for a capture', async () => {
    const { host, control } = arm()
    pointAt(document.getElementById('first'))
    await nextFrame()
    const pick = control('extractHover')!
    expect(pick('hide', 'capture-1')).toMatchObject({ viewportWidth: window.innerWidth })
    expect(host.style.display).toBe('none')
    expect(ownUi.style.display).toBe('none')
    expect(pick('restore', 'other')).toBe(false)
    expect(pick('restore', 'capture-1')).toBe(true)
    expect(host.style.display).toBe('')
    expect(ownUi.style.display).toBe('')
  })

  it('lets the caller own hits it delegates (frames the picker cannot see into)', async () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const delegateHit = vi.fn((el: Element) => el === frame)
    const { control, showDelegatedHighlight, describeElement } = arm({ delegateHit })

    pointAt(frame, 50, 60)
    await nextFrame()
    expect(delegateHit).toHaveBeenCalledWith(frame, 50, 60)
    expect(control('extractHover')).toBeNull()
    showDelegatedHighlight({ x: 1, y: 2, width: 3, height: 4 }, 'p  "Inside"  3x4')

    pointAt(document.getElementById('first'))
    await nextFrame()
    expect(payloadOf(control('extractHover')).payload.target.selector).toBe('p#first')
    expect(describeElement(document.getElementById('first')!)?.label).toBe('p  "First paragraph"  0x0')
  })

  it('builds only the extractor with { input: false }', () => {
    const added = vi.spyOn(window, 'addEventListener')
    const extractor = installPicker(
      { getReactMetadata: () => ({ reactComponents: null, sourceFile: null }) },
      { input: false }
    )
    expect(added).not.toHaveBeenCalled()
    added.mockRestore()
    expect(document.getElementById('__element-grab-host')).toBeNull()
    expect(Object.keys(extractor).sort()).toEqual(['describeElement', 'extractPayload'])

    const second = document.getElementById('second')!
    expect(extractor.extractPayload(second).target.selector).toBe('p#second')
    expect(extractor.describeElement(second)?.label).toBe('p  "Second paragraph"  0x0')
    // The page keeps its clicks.
    const click = trusted(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }))
    second.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
  })

  it('cancels a pending await and tears down', async () => {
    const { host, control } = arm()
    const pending = control('awaitClick')
    expect(control('cancelAwait', false)).toBe(true)
    await expect(pending).resolves.toEqual({ __orcaCancelled: true, __orcaPreserveOverlay: true })
    expect(host.isConnected).toBe(true)

    const next = control('awaitClick')
    expect(control('teardown')).toBe(true)
    await expect(next).resolves.toEqual({ __orcaCancelled: true, __orcaPreserveOverlay: false })
    expect(host.isConnected).toBe(false)
    expect(document.getElementById('__element-grab-host')).toBeNull()
    picker = null
  })
})
