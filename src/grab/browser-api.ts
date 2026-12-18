// The extension's stand-in for Orca's window.api.browser grab IPC surface. In Orca each call
// crosses renderer → main → guest (executeJavaScript); here the picker lives in this same
// content script, so the calls run in-process while keeping Orca's result shapes, which lets
// useGrabMode port unchanged. Ported behavior: src/main/browser/browser-manager-grab.ts,
// browser-grab-session-controller.ts and grab-guest-selection-scripts.ts (MIT, (c) 2026 Lovecast Inc.).
import type {
  BrowserCaptureSelectionScreenshotResult,
  BrowserExtractHoverResult,
  BrowserGrabPayload,
  BrowserGrabRect,
  BrowserGrabResult,
  BrowserSetGrabModeResult
} from '@/shared/browser-grab-types'
import type { ContentMessage } from '@/lib/messages'
import { clampGrabPayload } from './browser-grab-payload'
import { FrameDelegator, isFrameElement, isKnownUnreachable, resetFrameIds } from './frame-delegation'
import { installPicker, type PickerApi } from './picker-core'
import { getReactMetadataViaMainWorld } from './react-bridge'
import { getUiHost, isOwnElement, registerOwnHost } from './own-ui'
import { captureSelectionScreenshot } from './screenshot'

let picker: PickerApi | null = null
let unregisterPickerHost: (() => void) | null = null
let activeOp: { opId: string; settle: (result: BrowserGrabResult) => void } | null = null

// ---------------------------------------------------------------------------
// Hits inside iframes (see frame-delegation.ts)
// ---------------------------------------------------------------------------

const frames = new FrameDelegator()
/** The element the picker last hit in this document; an iframe while delegating. */
let lastHit: Element | null = null
/** At most one hover in flight to a frame; the latest pointer position waits behind it. */
let frameHover: Promise<void> | null = null
let queuedFrameHover: { frame: Element; x: number; y: number } | null = null
/** The selection's live box while it is frozen inside a frame. */
let delegatedSelectionRect: BrowserGrabRect | null = null
let stopDelegatedTracking: (() => void) | null = null
const delegatedSelectionListeners = new Set<() => void>()

function delegateHit(el: Element, x: number, y: number): boolean {
  lastHit = el
  if (!isFrameElement(el) || isKnownUnreachable(el)) {
    frames.leave()
    return false
  }
  queuedFrameHover = { frame: el, x, y }
  frameHover ??= drainFrameHovers()
  return true
}

async function drainFrameHovers(): Promise<void> {
  try {
    while (queuedFrameHover) {
      const { frame, x, y } = queuedFrameHover
      queuedFrameHover = null
      if (!isFrameElement(frame)) {
        continue
      }
      const result = await frames.hover(frame, x, y)
      const grab = picker
      // The pointer moved on to another element (or the picker went away) meanwhile.
      if (!grab || lastHit !== frame || result.kind === 'stale') {
        continue
      }
      if (result.kind === 'hit') {
        grab.showDelegatedHighlight(result.hit.rect, result.hit.label)
      } else if (result.kind === 'empty') {
        grab.showDelegatedHighlight(null, '')
      } else {
        grab.highlightElement(frame)
      }
    }
  } finally {
    frameHover = null
  }
}

/** Waits for the pointer's latest frame hover, so a fast click picks what it is over. */
async function settleFrameHover(): Promise<void> {
  while (frameHover) {
    await frameHover
  }
}

/** The hovered element's payload, whether it lives in this document or in a frame. */
async function extractCurrent(grab: PickerApi): Promise<BrowserGrabPayload | null> {
  await settleFrameHover()
  const el = grab.getCurrentElement()
  if (el) {
    return grab.extractPayload(el)
  }
  return frames.active ? frames.extract() : null
}

async function refreshDelegatedSelection(): Promise<void> {
  const hit = await frames.rect()
  delegatedSelectionRect = hit?.rect ?? null
  picker?.showDelegatedHighlight(hit?.rect ?? null, hit?.label ?? '')
  for (const listener of delegatedSelectionListeners) {
    listener()
  }
}

/** Keeps a selection frozen inside a frame outlined while either document scrolls. */
function trackDelegatedSelection(): void {
  let frame = 0
  const schedule = (): void => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0
        void refreshDelegatedSelection()
      })
    }
  }
  const onMessage = (message: ContentMessage): void => {
    if (message?.type === 'element-grab:frame-moved') {
      schedule()
    }
  }
  chrome.runtime.onMessage.addListener(onMessage)
  window.addEventListener('scroll', schedule, true)
  window.addEventListener('resize', schedule)
  void frames.track(true)
  void refreshDelegatedSelection()
  stopDelegatedTracking = () => {
    chrome.runtime.onMessage.removeListener(onMessage)
    window.removeEventListener('scroll', schedule, true)
    window.removeEventListener('resize', schedule)
    if (frame) {
      cancelAnimationFrame(frame)
    }
  }
}

function resetFrames(): void {
  stopDelegatedTracking?.()
  stopDelegatedTracking = null
  delegatedSelectionRect = null
  queuedFrameHover = null
  lastHit = null
  frames.reset()
}

/** Live box of a selection frozen inside an iframe, which the DOM marker cannot find. */
export function getDelegatedSelectionRect(): BrowserGrabRect | null {
  return delegatedSelectionRect
}

export function onDelegatedSelectionMoved(listener: () => void): () => void {
  delegatedSelectionListeners.add(listener)
  return () => delegatedSelectionListeners.delete(listener)
}

/** Keys go to the focused document: pull focus out of an iframe so C, S and Esc reach us. */
function takeFocusFromFrame(): void {
  const active = document.activeElement
  if (isFrameElement(active)) {
    active.blur()
  }
}

function teardown(): void {
  // Settle the outstanding await before removing grab state.
  if (picker?.cancelAwait) {
    picker.cancelAwait()
  } else {
    picker?.cleanup()
  }
  picker = null
  unregisterPickerHost?.()
  unregisterPickerHost = null
  resetFrames()
}

/** The picker's host element while armed, for callers that need to keep it out of captures. */
export function getPickerHost(): HTMLElement | null {
  return picker?.host ?? null
}

export const browserApi = {
  async setGrabMode({
    enabled
  }: {
    browserPageId?: string
    enabled: boolean
  }): Promise<BrowserSetGrabModeResult> {
    if (!enabled) {
      cancelActiveOp()
      teardown()
      return { ok: true }
    }
    // Arm eagerly so hover feedback appears before selection starts. Re-arming replaces the
    // previous overlay, including a frozen selection outline, as Orca's ARM script does.
    cancelActiveOp()
    teardown()
    try {
      resetFrameIds()
      takeFocusFromFrame()
      picker = installPicker({
        getReactMetadata: getReactMetadataViaMainWorld,
        isOwnElement,
        delegateHit
      })
      unregisterPickerHost = registerOwnHost(picker.host)
      // Both hosts sit at the maximum z-index, like Orca's picker, so tree order breaks ties:
      // after <body> the picker beats page widgets that also max out z-index, and before the
      // UI host it leaves the toolbar clickable while armed.
      const uiHost = getUiHost()
      if (uiHost?.parentNode === picker.host.parentNode) {
        uiHost.before(picker.host)
      }
      return { ok: true }
    } catch {
      picker = null
      return { ok: false, reason: 'injection-failed' }
    }
  },

  awaitGrabSelection({ opId }: { browserPageId?: string; opId: string }): Promise<BrowserGrabResult> {
    cancelActiveOp()
    return new Promise<BrowserGrabResult>((resolve) => {
      let settled = false
      const settle = (result: BrowserGrabResult): void => {
        if (settled) {
          return
        }
        settled = true
        if (activeOp?.opId === opId) {
          activeOp = null
        }
        resolve(result)
      }
      activeOp = { opId, settle }

      const grab = picker
      if (!grab) {
        settle({ opId, kind: 'error', reason: 'Grab not armed' })
        return
      }

      const finish = async (isContextMenu: boolean): Promise<void> => {
        grab.host.removeEventListener('click', onClick, true)
        grab.host.removeEventListener('contextmenu', onContext, true)
        let rawPayload: BrowserGrabPayload | null
        try {
          rawPayload = await extractCurrent(grab)
        } catch (error) {
          grab.cleanup()
          settle({
            opId,
            kind: 'error',
            reason: error instanceof Error ? error.message : 'Failed to extract element context'
          })
          return
        }
        if (picker !== grab) {
          // Grab was cancelled or re-armed while a frame was answering.
          return
        }
        if (!rawPayload) {
          grab.cleanup()
          settle({ opId, kind: 'cancelled', reason: 'user' })
          return
        }
        // Keep the selected element outlined while the UI shows its copy menu.
        grab.freezeHighlight(rawPayload.page.capturedAt)
        if (!grab.getCurrentElement() && frames.active) {
          trackDelegatedSelection()
        }
        const payload = clampGrabPayload(rawPayload)
        if (!payload) {
          settle({ opId, kind: 'error', reason: 'Guest returned invalid payload structure' })
          return
        }
        settle({ opId, kind: isContextMenu ? 'context-selected' : 'selected', payload })
      }

      function onClick(e: MouseEvent): void {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        void finish(false)
      }

      function onContext(e: MouseEvent): void {
        // The marker opens the action menu instead of auto-copying.
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        void finish(true)
      }

      grab.host.addEventListener('click', onClick, true)
      grab.host.addEventListener('contextmenu', onContext, true)

      grab.cancelAwait = () => {
        grab.host.removeEventListener('click', onClick, true)
        grab.host.removeEventListener('contextmenu', onContext, true)
        grab.cleanup()
        settle({ opId, kind: 'cancelled', reason: 'user' })
      }
    })
  },

  async cancelGrab(_args?: { browserPageId?: string }): Promise<void> {
    cancelActiveOp()
    teardown()
  },

  async captureSelectionScreenshot({
    rect
  }: {
    browserPageId?: string
    rect: BrowserGrabRect
  }): Promise<BrowserCaptureSelectionScreenshotResult> {
    const screenshot = await captureSelectionScreenshot(rect)
    return screenshot ? { ok: true, screenshot } : { ok: false, reason: 'capture-failed' }
  },

  /** Extract without ending grab mode, so shortcut copy can keep selecting. */
  async extractHoverPayload(_args?: { browserPageId?: string }): Promise<BrowserExtractHoverResult> {
    if (!picker) {
      return { ok: false, reason: 'no-element' }
    }
    try {
      const raw = await extractCurrent(picker)
      if (!raw) {
        return { ok: false, reason: 'no-element' }
      }
      const payload = clampGrabPayload(raw)
      return payload ? { ok: true, payload } : { ok: false, reason: 'invalid-payload' }
    } catch {
      return { ok: false, reason: 'extract-failed' }
    }
  }
}

function cancelActiveOp(): void {
  const op = activeOp
  if (!op) {
    return
  }
  activeOp = null
  op.settle({ opId: op.opId, kind: 'cancelled', reason: 'user' })
}
