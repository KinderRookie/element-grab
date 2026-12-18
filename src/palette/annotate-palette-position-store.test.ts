// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANNOTATE_PALETTE_POSITION_STORAGE_KEY as KEY,
  getAnnotatePalettePosition,
  parseAnnotatePalettePosition,
  reloadAnnotatePalettePosition,
  setAnnotatePalettePosition,
  subscribeAnnotatePalettePosition
} from './annotate-palette-position-store'

type ChangeListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void

function stubChrome(stored: unknown) {
  let resolveGet: (items: Record<string, unknown>) => void = () => {}
  const get = vi.fn(
    () => new Promise<Record<string, unknown>>((resolve) => (resolveGet = resolve))
  )
  const set = vi.fn(() => Promise.resolve())
  const listeners: ChangeListener[] = []
  vi.stubGlobal('chrome', {
    storage: {
      local: { get, set },
      onChanged: { addListener: (l: ChangeListener) => listeners.push(l) }
    }
  })
  return {
    get,
    set,
    finishGet: () => resolveGet(stored === undefined ? {} : { [KEY]: stored }),
    emit: (changes: Record<string, { newValue?: unknown }>, area = 'local') =>
      listeners.forEach((l) => l(changes, area))
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  vi.stubGlobal('chrome', undefined)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.stubGlobal('chrome', undefined)
  setAnnotatePalettePosition({ x: 0.5, y: 1 })
  await reloadAnnotatePalettePosition()
  vi.unstubAllGlobals()
})

describe('annotate palette position parsing', () => {
  it('reads back both axes from an object or its JSON string', () => {
    expect(parseAnnotatePalettePosition({ x: 0.2, y: 0.9 })).toEqual({ x: 0.2, y: 0.9 })
    expect(parseAnnotatePalettePosition(JSON.stringify({ x: 0.2, y: 0.9 }))).toEqual({
      x: 0.2,
      y: 0.9
    })
  })

  it('fills a missing axis and clamps', () => {
    expect(parseAnnotatePalettePosition({ x: 0.25 })).toEqual({ x: 0.25, y: 1 })
    expect(parseAnnotatePalettePosition({ x: -3, y: 7 })).toEqual({ x: 0, y: 1 })
  })

  it('falls back to bottom centre for missing or damaged values', () => {
    for (const junk of [null, undefined, '{not json', { x: 'left' }, [], 'x']) {
      expect(parseAnnotatePalettePosition(junk)).toEqual({ x: 0.5, y: 1 })
    }
  })
})

describe('annotate palette position store', () => {
  it('returns the default before hydration, then the stored (clamped) object, and notifies', async () => {
    const c = stubChrome({ x: 0.2, y: 9 })
    const p = reloadAnnotatePalettePosition()
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.5, y: 1 })
    const listener = vi.fn()
    // useSyncExternalStore subscribers are notified; subscribe via the hook's store through a render-free path
    const unsubscribe = subscribeAnnotatePalettePosition(listener)
    c.finishGet()
    await p
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.2, y: 1 })
    expect(listener).toHaveBeenCalled()
    unsubscribe()
  })

  it('lets a write before hydration finishes win over the stored value', async () => {
    const c = stubChrome({ x: 0.1, y: 0.1 })
    const p = reloadAnnotatePalettePosition()
    setAnnotatePalettePosition({ x: 0.7, y: 0.3 })
    c.finishGet()
    await p
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.7, y: 0.3 })
  })

  it('writes an object to chrome.storage.local', () => {
    const c = stubChrome(undefined)
    setAnnotatePalettePosition({ x: 0.3, y: 2 })
    expect(c.set).toHaveBeenCalledWith({ [KEY]: { x: 0.3, y: 1 } })
  })

  it('ignores a rejected write', async () => {
    const c = stubChrome(undefined)
    c.set.mockReturnValueOnce(Promise.reject(new Error('quota')))
    expect(() => setAnnotatePalettePosition({ x: 0.4, y: 0.4 })).not.toThrow()
    await flush()
  })

  it('applies an onChanged event for this key and ignores others', async () => {
    const c = stubChrome(undefined)
    getAnnotatePalettePosition() // starts hydration and attaches the listener
    const listener = vi.fn()
    subscribeAnnotatePalettePosition(listener)
    c.emit({ [KEY]: { newValue: { x: 0.9, y: 0.2 } } })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.9, y: 0.2 })
    c.emit({ [KEY]: { newValue: { x: 0.1, y: 0.1 } } }, 'sync')
    c.emit({ other: { newValue: { x: 0.1, y: 0.1 } } })
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.9, y: 0.2 })
  })

  it('does not throw without a chrome global', async () => {
    expect(() => setAnnotatePalettePosition({ x: 0.6, y: 0.6 })).not.toThrow()
    expect(getAnnotatePalettePosition()).toEqual({ x: 0.6, y: 0.6 })
    await expect(reloadAnnotatePalettePosition()).resolves.toEqual({ x: 0.6, y: 0.6 })
  })
})

describe('annotate palette position store (fresh module)', () => {
  async function fresh() {
    vi.resetModules()
    return import('./annotate-palette-position-store')
  }

  it('starts hydration on first read and notifies when the stored value arrives', async () => {
    const c = stubChrome({ x: 0.3, y: 0.4 })
    const store = await fresh()
    const listener = vi.fn()
    store.subscribeAnnotatePalettePosition(listener)
    expect(store.getAnnotatePalettePosition()).toEqual({ x: 0.5, y: 1 })
    expect(c.get).toHaveBeenCalledTimes(1)
    c.finishGet()
    await flush()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getAnnotatePalettePosition()).toEqual({ x: 0.3, y: 0.4 })
    store.getAnnotatePalettePosition()
    expect(c.get).toHaveBeenCalledTimes(1)
  })

  it('keeps an onChanged value that arrives before the initial get resolves', async () => {
    const c = stubChrome({ x: 0.1, y: 0.1 })
    const store = await fresh()
    store.getAnnotatePalettePosition()
    c.emit({ [KEY]: { newValue: { x: 0.8, y: 0.8 } } })
    c.finishGet()
    await flush()
    expect(store.getAnnotatePalettePosition()).toEqual({ x: 0.8, y: 0.8 })
  })

  it('ignores the late echo of an earlier write but applies a remote change', async () => {
    const c = stubChrome(undefined)
    const store = await fresh()
    store.setAnnotatePalettePosition({ x: 0.1, y: 0.1 })
    store.setAnnotatePalettePosition({ x: 0.2, y: 0.2 })
    store.setAnnotatePalettePosition({ x: 0.3, y: 0.3 })
    c.emit({ [KEY]: { newValue: { x: 0.1, y: 0.1 } } })
    expect(store.getAnnotatePalettePosition()).toEqual({ x: 0.3, y: 0.3 })
    c.emit({ [KEY]: { newValue: { x: 0.2, y: 0.2 } } })
    c.emit({ [KEY]: { newValue: { x: 0.3, y: 0.3 } } })
    c.emit({ [KEY]: { newValue: { x: 0.9, y: 0.9 } } })
    expect(store.getAnnotatePalettePosition()).toEqual({ x: 0.9, y: 0.9 })
  })

  it('skips the storage write when the position did not change', async () => {
    const c = stubChrome(undefined)
    const store = await fresh()
    store.setAnnotatePalettePosition({ x: 0.4, y: 0.4 })
    store.setAnnotatePalettePosition({ x: 0.4, y: 0.4 })
    expect(c.set).toHaveBeenCalledTimes(1)
  })
})
