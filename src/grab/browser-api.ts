// The extension's BrowserGuestToolsTransport: Orca's grab IPC surface served in-process.
// In Orca each call crosses renderer → main → the guest's private preload, which drives the
// picker's control (MIT, (c) 2026 Lovecast Inc.): src/main/browser/element-grab/
// {browser-grab-session-controller,browser-grab-screenshot,grab-clean-page-capture,
// grab-picked-element}.ts, src/main/browser/guest-lifecycle/manager/grab/browser-manager-grab.ts and
// src/preload/browser/element-grab/browser-guest-execution.ts. Here the picker lives in this
// content script, so its control is called directly while keeping Orca's result shapes and rules:
// one await at a time, additive picks keep the picker live, only the live picker's picks can be
// measured or captured, and a re-arm makes the new picker live before retiring the old one.
// Extension addition: elements inside iframes the picker cannot see into are picked through the
// frame agents (frame-delegation.ts); the transport answers those clicks and keys itself.
import type {
  BrowserAwaitGrabSelectionArgs,
  BrowserCancelGrabArgs,
  BrowserCaptureSelectionScreenshotArgs,
  BrowserCaptureSelectionScreenshotResult,
  BrowserExtractHoverResult,
  BrowserGrabActionShortcutArgs,
  BrowserGrabLabelAvoidArea,
  BrowserGrabPayload,
  BrowserGrabPickedElementPresentArgs,
  BrowserGrabRect,
  BrowserGrabResult,
  BrowserNavigateGrabArgs,
  BrowserNavigateGrabResult,
  BrowserSetGrabLabelAvoidAreaArgs,
  BrowserSetGrabModeArgs,
  BrowserSetGrabModeResult,
  GrabIntent
} from '@/shared/browser-grab-types'
import { GRAB_BUDGET, parseGrabLabelAvoidArea } from '@/shared/browser-grab-types'
import {
  isValidBrowserAnnotationViewportBridgeMarkers,
  isValidBrowserAnnotationViewportBridgeToken,
  type BrowserSetAnnotationViewportBridgeArgs
} from '@/shared/browser-annotation-viewport-bridge-contract'
import { createNonSecureContextUuid } from '@/shared/non-secure-context-uuid'
import { runAnnotationViewportBridge } from '@/annotate/viewport-bridge-core'
import {
  sendToBackground,
  type CaptureVisibleTabResponse,
  type ContentMessage,
  type FrameHit
} from '@/lib/messages'
import { clampGrabPayload } from './browser-grab-payload'
import {
  FrameDelegator,
  isFrameElement,
  isKnownUnreachable,
  resetFrameIds
} from './frame-delegation'
import {
  installPicker,
  type PickControl,
  type Picker,
  type PickedSnapshot,
  type PickerCancelled,
  type PickResponse
} from './picker-core'
import { getReactMetadataViaMainWorld } from './react-bridge'
import { getOwnOverlayNodes, getUiHost, hideOwnHosts, isOwnElement, registerOwnHost } from './own-ui'
import { loadImage } from './screenshot'

/** Orca's GRAB_OP_TIMEOUT_MS: an await nobody answers ends as a timeout. */
const GRAB_OP_TIMEOUT_MS = 120_000
/** Orca's waitForGuestPaint deadline for the two frames before a capture. */
const PAINT_DEADLINE_MS = 1_200
const MAX_REMEMBERED_PICKS = 64

type LivePicker = {
  id: number
  requestId: string | undefined
  picker: Picker
  unregisterHost: () => void
  /** Removes the listener that takes clicks aimed into a frame. */
  stopFramePicks: () => void
}

type ActiveAwait = {
  opId: string
  picker: LivePicker
  settle: (result: BrowserGrabResult) => void
}

type StoredPick = { pick: PickControl; pickerId: number }

let pickerSeq = 0
let live: LivePicker | null = null
let activeAwait: ActiveAwait | null = null
let capturing = false
let labelAvoidArea: BrowserGrabLabelAvoidArea | null = null
/** Picks by selectionId, newest last: held, additive and hover reads alike. */
const picks = new Map<string, StoredPick>()
/** Picker hosts this transport installed and has not yet seen leave the document. */
const installedHosts = new Set<HTMLElement>()

function rememberPick(selectionId: string, pick: PickControl, pickerId: number): void {
  picks.delete(selectionId)
  picks.set(selectionId, { pick, pickerId })
  while (picks.size > MAX_REMEMBERED_PICKS) {
    picks.delete(picks.keys().next().value!)
  }
}

function retire(target: LivePicker): void {
  try {
    target.picker.control('teardown')
  } catch {
    // A picker whose document went away has nothing left to remove.
  }
  if (!target.picker.host.isConnected) {
    installedHosts.delete(target.picker.host)
  }
  target.unregisterHost()
  target.stopFramePicks()
  if (live === target) {
    live = null
    resetFrames()
  }
}

function settleActiveAwait(result: (opId: string) => BrowserGrabResult): void {
  const pending = activeAwait
  activeAwait = null
  pending?.settle(result(pending.opId))
}

function isCancelled(value: unknown): value is PickerCancelled {
  return Boolean(value && typeof value === 'object' && '__orcaCancelled' in value)
}

/** Reads a pick once, names it, and clamps it like Orca's capturePick. */
function readPick(
  pick: PickControl,
  owner: LivePicker
): { payload: BrowserGrabPayload; contextMenu: boolean; additive: boolean } | null {
  const response = pick('payload')
  if (!response) {
    return null
  }
  const selectionId = `${owner.id}-${createNonSecureContextUuid()}`
  const payload = clampGrabPayload({
    ...response.payload,
    page: { ...response.payload.page, selectionId }
  })
  if (!payload) {
    return null
  }
  rememberPick(selectionId, pick, owner.id)
  return { payload, contextMenu: response.contextMenu, additive: response.additive }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/** Two frames, so a display change reaches the compositor; false when the page stops painting. */
async function waitForPaint(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), PAINT_DEADLINE_MS)
  })
  try {
    return await Promise.race([nextFrame().then(nextFrame).then(() => true as const), deadline])
  } finally {
    clearTimeout(timer)
  }
}

function sameSnapshot(a: PickedSnapshot, b: PickedSnapshot): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.viewportWidth === b.viewportWidth
  )
}

function readSnapshot(value: unknown): PickedSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const { x, y, width, height, viewportWidth } = value as Partial<PickedSnapshot>
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
  return finite(x) &&
    finite(y) &&
    finite(width) &&
    finite(height) &&
    finite(viewportWidth) &&
    width > 0 &&
    height > 0 &&
    viewportWidth > 0
    ? { x, y, width, height, viewportWidth }
    : null
}

/** Orca's selectionCropRect: the box in bitmap pixels, cut to the bitmap on each side. */
export function selectionCropRect(
  rect: { x: number; y: number; width: number; height: number },
  scale: number,
  bitmap: { width: number; height: number }
): { x: number; y: number; width: number; height: number } | null {
  const x = Math.max(0, Math.round(rect.x * scale))
  const y = Math.max(0, Math.round(rect.y * scale))
  const width = Math.min(bitmap.width, Math.round((rect.x + rect.width) * scale)) - x
  const height = Math.min(bitmap.height, Math.round((rect.y + rect.height) * scale)) - y
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null
  }
  return { x, y, width, height }
}

async function cropCapture(
  dataUrl: string,
  rect: PickedSnapshot
): Promise<BrowserCaptureSelectionScreenshotResult> {
  const image = await loadImage(dataUrl)
  const bitmap = { width: image.naturalWidth, height: image.naturalHeight }
  const scale = bitmap.width / rect.viewportWidth
  if (!Number.isFinite(scale) || scale <= 0) {
    return { ok: false, reason: 'capture-failed' }
  }
  const crop = selectionCropRect(rect, scale, bitmap)
  if (!crop) {
    return { ok: false, reason: 'capture-failed' }
  }
  const canvas = document.createElement('canvas')
  canvas.width = crop.width
  canvas.height = crop.height
  const context = canvas.getContext('2d')
  if (!context) {
    return { ok: false, reason: 'capture-failed' }
  }
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
  const png = canvas.toDataURL('image/png')
  // Release the backing store now rather than at the next GC.
  canvas.width = 0
  canvas.height = 0
  const bytes = Math.floor(((png.length - 'data:image/png;base64,'.length) * 3) / 4)
  if (bytes > GRAB_BUDGET.screenshotMaxBytes) {
    return { ok: false, reason: 'too-large' }
  }
  return {
    ok: true,
    screenshot: {
      mimeType: 'image/png',
      dataUrl: png,
      width: Math.round(crop.width / scale),
      height: Math.round(crop.height / scale)
    }
  }
}

// ---------------------------------------------------------------------------
// Picks inside iframes (see frame-delegation.ts)
// ---------------------------------------------------------------------------

const frames = new FrameDelegator()
/** What the picker last hit in this document; an iframe while a frame answers for the pointer. */
let lastHit: Element | null = null
/** The latest box and label a frame reported for the pointer. */
let lastFrameHit: FrameHit | null = null
/** At most one hover in flight to a frame; the latest pointer position waits behind it. */
let frameHover: Promise<void> | null = null
let queuedFrameHover: { frame: Element; x: number; y: number } | null = null
/** The selection's live box while it is frozen inside a frame. */
let delegatedSelectionRect: BrowserGrabRect | null = null
let stopDelegatedTracking: (() => void) | null = null
/** Markers (capturedAt) of picks that live inside a frame: no element in this document carries them. */
const delegatedSelectionIds = new Set<string>()

function delegateHit(el: Element, x: number, y: number): boolean {
  lastHit = el
  if (!isFrameElement(el) || isKnownUnreachable(el)) {
    frames.leave()
    lastFrameHit = null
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
      const picker = live?.picker
      // The pointer moved on to another element (or the picker went away) meanwhile.
      if (!picker || lastHit !== frame || result.kind === 'stale') {
        continue
      }
      if (result.kind === 'hit') {
        lastFrameHit = result.hit
        picker.showDelegatedHighlight(result.hit.rect, result.hit.label)
      } else if (result.kind === 'empty') {
        lastFrameHit = null
        picker.showDelegatedHighlight(null, '')
      } else {
        // Nobody answers in that frame: the frame itself is the element, as before delegation.
        lastFrameHit = null
        picker.highlightElement(frame)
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

/** True while the pointer is over a frame whose agent answers for it. */
function pointerIsInFrame(): boolean {
  return isFrameElement(lastHit) && !isKnownUnreachable(lastHit) && frames.active
}

async function refreshDelegatedSelection(): Promise<void> {
  const hit = await frames.rect()
  delegatedSelectionRect = hit?.rect ?? null
  live?.picker.showDelegatedHighlight(hit?.rect ?? null, hit?.label ?? '')
  emitDelegatedViewportReport()
}

/** Keeps a selection frozen inside a frame outlined while either document scrolls. */
function trackDelegatedSelection(): void {
  stopDelegatedTracking?.()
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
  delegatedSelectionIds.clear()
  queuedFrameHover = null
  lastHit = null
  lastFrameHit = null
  frames.reset()
}

/** Keys go to the focused document: pull focus out of an iframe so C, S and Esc reach us. */
function takeFocusFromFrame(): void {
  const active = document.activeElement
  if (isFrameElement(active)) {
    active.blur()
  }
}

/**
 * A pick control for an element inside a frame, with the picker's contract: the payload once,
 * presence, the live box, and hide/restore around a capture. `box` reads the element's box in
 * this viewport (null once it is gone); `redraw` puts its outline back.
 */
function framePickControl(
  response: PickResponse,
  box: () => BrowserGrabRect | null,
  redraw: () => void
): PickControl {
  let pending: PickResponse | null = response
  let hidden: { captureId: string; restore: () => void } | null = null
  const snapshot = (): PickedSnapshot | false => {
    const rect = box()
    return rect && rect.width > 0 && rect.height > 0
      ? { ...rect, viewportWidth: window.innerWidth }
      : false
  }
  const control = (action: string, captureId?: string): unknown => {
    switch (action) {
      case 'payload': {
        const value = pending
        pending = null
        return value
      }
      case 'present':
        return frames.active && box() !== null
      case 'snapshot':
        return snapshot()
      case 'hide': {
        const rect = snapshot()
        if (!rect || hidden || !captureId) {
          return false
        }
        live?.picker.showDelegatedHighlight(null, '')
        hidden = { captureId, restore: hideOwnHosts() }
        return rect
      }
      case 'restore': {
        if (!hidden || hidden.captureId !== captureId) {
          return false
        }
        hidden.restore()
        hidden = null
        redraw()
        return true
      }
      default:
        return null
    }
  }
  return control as PickControl
}

/** Reads the element the pointer is over inside a frame, as a pick (or hover read) of it. */
async function extractFromFrame(
  contextMenu: boolean
): Promise<{ response: PickResponse; frozen: boolean } | null> {
  const raw = await frames.extract()
  return raw ? { response: { payload: raw, contextMenu, additive: false }, frozen: false } : null
}

/**
 * Clicks aimed into a frame: the picker sees only the <iframe>, so the transport answers them
 * from the frame's agent. Registered before the picker's own listeners, which never see them.
 * Shift/Cmd/Ctrl-clicks into a frame pick one element, like a plain click.
 */
function listenForFramePicks(owner: () => LivePicker | null): () => void {
  const onPress = (e: MouseEvent): void => {
    // Only while this picker is live and awaiting a pick: once a frame pick froze it (or it was
    // replaced), hover stops updating lastHit, and every page click would otherwise be swallowed.
    const current = owner()
    if (!current || live !== current || activeAwait?.picker !== current) {
      return
    }
    if (!e.isTrusted || (e.type === 'click' && e.detail === 0) || !isFrameElement(lastHit)) {
      return
    }
    if (isKnownUnreachable(lastHit) || (e.target instanceof Element && isOwnElement(e.target) && e.target !== current.picker.host)) {
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    void pickInFrame(current, e.type === 'contextmenu')
  }
  window.addEventListener('click', onPress, true)
  window.addEventListener('contextmenu', onPress, true)
  return () => {
    window.removeEventListener('click', onPress, true)
    window.removeEventListener('contextmenu', onPress, true)
  }
}

async function pickInFrame(owner: LivePicker | null, contextMenu: boolean): Promise<void> {
  const pending = activeAwait
  if (!owner || !pending || pending.picker !== owner) {
    return
  }
  await settleFrameHover()
  if (activeAwait !== pending || live !== owner) {
    return
  }
  let read: { response: PickResponse; frozen: boolean } | null
  try {
    read = frames.active ? await extractFromFrame(contextMenu) : null
  } catch {
    read = null
  }
  if (activeAwait !== pending || live !== owner) {
    return
  }
  activeAwait = null
  if (!read) {
    // Nothing there: an empty pick ends the mode, as the picker's own does.
    pending.settle({ opId: pending.opId, kind: 'cancelled', reason: 'user' })
    retire(owner)
    return
  }
  const selectionId = `${owner.id}-${createNonSecureContextUuid()}`
  const payload = clampGrabPayload({
    ...read.response.payload,
    page: { ...read.response.payload.page, selectionId }
  })
  if (!payload) {
    pending.settle({ opId: pending.opId, kind: 'error', reason: 'Guest returned invalid payload structure' })
    return
  }
  // The picker's own await ends without removing the overlay; the outline stays on the frame's element.
  owner.picker.control('cancelAwait', false)
  // The bridge (and the picker's frozen marker) name a selection by its capture time.
  owner.picker.freezeHighlight(payload.page.capturedAt)
  delegatedSelectionIds.add(payload.page.capturedAt)
  delegatedSelectionRect = payload.target.rectViewport
  trackDelegatedSelection()
  rememberPick(
    selectionId,
    framePickControl(
      read.response,
      () => delegatedSelectionRect,
      () => void refreshDelegatedSelection()
    ),
    owner.id
  )
  pending.settle(
    contextMenu
      ? { opId: pending.opId, kind: 'context-selected', payload }
      : { opId: pending.opId, kind: 'selected', payload }
  )
}

/** A hover read (C, S) of the element under the pointer inside a frame. */
async function readHoverInFrame(owner: LivePicker): Promise<BrowserGrabPayload | null> {
  const read = await extractFromFrame(false)
  if (!read || live !== owner) {
    return null
  }
  const selectionId = `${owner.id}-${createNonSecureContextUuid()}`
  const payload = clampGrabPayload({
    ...read.response.payload,
    page: { ...read.response.payload.page, selectionId }
  })
  if (!payload) {
    return null
  }
  const hit = lastFrameHit
  rememberPick(
    selectionId,
    framePickControl(
      read.response,
      () => (lastFrameHit === hit ? (hit?.rect ?? null) : null),
      () => {
        if (hit && lastFrameHit === hit) {
          live?.picker.showDelegatedHighlight(hit.rect, hit.label)
        }
      }
    ),
    owner.id
  )
  return payload
}

// ---------------------------------------------------------------------------
// Viewport bridge
// ---------------------------------------------------------------------------

const viewportListeners = new Set<(message: string) => void>()
/** The bridge's prefix for a viewport report (viewport-bridge-core.js). */
const VIEWPORT_REPORT_PREFIX = '__orca_annotation_viewport__:'
/** The selection the bridge reports on (its marker), while a comment card follows one. */
let bridgeSelection: { token: string; selectionId: string } | null = null

/**
 * A selection inside a frame has no marker the bridge can find, so its reports carry no target;
 * the frame's own measurement fills it in, and the card keeps following it.
 */
function emitViewportMessage(message: string): void {
  let out = message
  const selection = bridgeSelection
  if (selection && delegatedSelectionIds.has(selection.selectionId)) {
    const head = `${VIEWPORT_REPORT_PREFIX}${selection.token}:`
    if (message.startsWith(head)) {
      try {
        const report = JSON.parse(message.slice(head.length)) as Record<string, unknown>
        if (!report.target && delegatedSelectionRect) {
          report.target = delegatedSelectionRect
          out = head + JSON.stringify(report)
        }
      } catch {
        // Not a report: pass it on unchanged.
      }
    }
  }
  viewportListeners.forEach((listener) => listener(out))
}

/** The frame's selection moved: report it as the bridge would for a marked element. */
function emitDelegatedViewportReport(): void {
  const selection = bridgeSelection
  if (!selection || !delegatedSelectionIds.has(selection.selectionId) || !delegatedSelectionRect) {
    return
  }
  emitViewportMessage(
    `${VIEWPORT_REPORT_PREFIX}${selection.token}:` +
      JSON.stringify({
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        viewportWidth: window.innerWidth,
        target: delegatedSelectionRect
      })
  )
}
const noop = (): void => {}

export const browserApi = {
  async setGrabMode({ enabled, requestId }: BrowserSetGrabModeArgs): Promise<BrowserSetGrabModeResult> {
    if (!enabled) {
      settleActiveAwait((opId) => ({ opId, kind: 'cancelled', reason: 'user' }))
      if (live) {
        retire(live)
      }
      return { ok: true }
    }
    // The new picker goes live first; the previous one (and its frozen outline) retires after.
    resetFrameIds()
    takeFocusFromFrame()
    let next: LivePicker | null = null
    // Before the picker's own listeners, so a click into a frame never reaches them.
    const stopFramePicks = listenForFramePicks(() => next)
    try {
      const picker = installPicker({
        getReactMetadata: getReactMetadataViaMainWorld,
        isOwnElement,
        overlayNodes: getOwnOverlayNodes,
        delegateHit
      })
      installedHosts.add(picker.host)
      next = {
        id: ++pickerSeq,
        requestId,
        picker,
        unregisterHost: registerOwnHost(picker.host),
        stopFramePicks
      }
    } catch {
      stopFramePicks()
      return { ok: false, reason: 'injection-failed' }
    }
    // Both hosts sit at the maximum z-index, so tree order breaks ties: after <body> the picker
    // beats page widgets that also max out z-index, and before the UI host it leaves the
    // palette clickable while armed.
    const uiHost = getUiHost()
    if (uiHost && uiHost.parentNode === next.picker.host.parentNode) {
      uiHost.before(next.picker.host)
    }
    const previous = live
    if (previous) {
      if (activeAwait?.picker === previous) {
        settleActiveAwait((opId) => ({ opId, kind: 'cancelled', reason: 'user' }))
      }
      // Its frame hover and any selection frozen inside a frame go with it.
      retire(previous)
    }
    live = next
    if (labelAvoidArea) {
      next.picker.control('setLabelAvoidArea', labelAvoidArea)
    }
    return { ok: true }
  },

  awaitGrabSelection({ opId, requestId }: BrowserAwaitGrabSelectionArgs): Promise<BrowserGrabResult> {
    const owner = live
    if (!owner || (requestId !== undefined && owner.requestId !== requestId)) {
      return Promise.resolve({ opId, kind: 'error', reason: 'Grab not armed' })
    }
    // One await at a time: the superseded one ends without tearing the overlay down.
    if (activeAwait) {
      settleActiveAwait((pendingOpId) => ({ opId: pendingOpId, kind: 'cancelled', reason: 'user' }))
      owner.picker.control('cancelAwait', false)
    }
    return new Promise<BrowserGrabResult>((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const settle = (result: BrowserGrabResult): void => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        if (activeAwait?.opId === opId) {
          activeAwait = null
        }
        resolve(result)
      }
      activeAwait = { opId, picker: owner, settle }
      timer = setTimeout(() => {
        settle({ opId, kind: 'cancelled', reason: 'timeout' })
        if (live === owner) {
          retire(owner)
        }
      }, GRAB_OP_TIMEOUT_MS)

      owner.picker
        .control('awaitClick')
        .then((outcome) => {
          if (settled) {
            return
          }
          if (isCancelled(outcome)) {
            // An empty pick already removed the overlay (retire also drops its frame listener and
            // state); a superseded await keeps it.
            if (!outcome.__orcaPreserveOverlay && live === owner) {
              retire(owner)
            }
            settle({ opId, kind: 'cancelled', reason: 'user' })
            return
          }
          const read = readPick(outcome, owner)
          if (!read) {
            settle({ opId, kind: 'error', reason: 'Guest returned invalid payload structure' })
            return
          }
          if (!outcome('present')) {
            settle({ opId, kind: 'cancelled', reason: 'user' })
            return
          }
          if (read.contextMenu) {
            settle({ opId, kind: 'context-selected', payload: read.payload })
          } else if (read.additive) {
            settle({ opId, kind: 'selected', payload: read.payload, additive: true })
          } else {
            settle({ opId, kind: 'selected', payload: read.payload })
          }
        })
        .catch((error: unknown) => {
          // Extraction threw: the picker tore itself down; retire releases what the transport holds.
          if (live === owner) {
            retire(owner)
          }
          settle({
            opId,
            kind: 'error',
            reason: error instanceof Error ? error.message : 'Failed to extract element context'
          })
        })
    })
  },

  async cancelGrab({ requestId }: Partial<BrowserCancelGrabArgs> = {}): Promise<boolean> {
    const target = live
    // A cancel names its own picker; one for a picker already replaced leaves the new one alone.
    if (!target || (requestId !== undefined && target.requestId !== requestId)) {
      return false
    }
    if (activeAwait?.picker === target) {
      settleActiveAwait((opId) => ({ opId, kind: 'cancelled', reason: 'user' }))
    }
    retire(target)
    return true
  },

  async setGrabLabelAvoidArea({ area }: BrowserSetGrabLabelAvoidAreaArgs): Promise<boolean> {
    const parsed = parseGrabLabelAvoidArea(area)
    if (parsed === undefined) {
      return false
    }
    labelAvoidArea = parsed
    live?.picker.control('setLabelAvoidArea', parsed)
    return true
  },

  async grabPickedElementPresent({
    selectionId
  }: BrowserGrabPickedElementPresentArgs): Promise<boolean | null> {
    const stored = picks.get(selectionId)
    if (!stored) {
      return null
    }
    try {
      return stored.pick('present')
    } catch {
      return null
    }
  },

  async captureSelectionScreenshot({
    selectionId
  }: BrowserCaptureSelectionScreenshotArgs): Promise<BrowserCaptureSelectionScreenshotResult> {
    const stored = picks.get(selectionId)
    // Only the live picker's picks may be measured or captured.
    if (!stored || !live || stored.pickerId !== live.id || capturing) {
      return { ok: false, reason: 'capture-failed' }
    }
    const pickerAtStart = live
    const captureId = createNonSecureContextUuid()
    capturing = true
    try {
      const rect = readSnapshot(stored.pick('hide', captureId))
      if (!rect || !(await waitForPaint())) {
        return { ok: false, reason: 'capture-failed' }
      }
      const response = await sendToBackground<CaptureVisibleTabResponse>({
        type: 'element-grab:capture-visible-tab'
      }).catch(() => null)
      const pickUnchanged = (): boolean => {
        const current = readSnapshot(stored.pick('snapshot'))
        return current !== null && live === pickerAtStart && sameSnapshot(current, rect)
      }
      if (!response?.ok || !pickUnchanged()) {
        return { ok: false, reason: 'capture-failed' }
      }
      return await cropCapture(response.dataUrl, rect)
    } catch {
      return { ok: false, reason: 'capture-failed' }
    } finally {
      try {
        stored.pick('restore', captureId)
      } catch {
        // Nothing hidden is left to restore.
      }
      capturing = false
    }
  },

  /** Extract without ending grab mode, so shortcut copy can keep selecting. */
  async extractHoverPayload(_args?: unknown): Promise<BrowserExtractHoverResult> {
    const owner = live
    if (!owner) {
      return { ok: false, reason: 'no-element' }
    }
    try {
      await settleFrameHover()
      if (pointerIsInFrame()) {
        const payload = await readHoverInFrame(owner)
        return payload ? { ok: true, payload } : { ok: false, reason: 'no-element' }
      }
      const pick = owner.picker.control('extractHover')
      const read = pick ? readPick(pick, owner) : null
      return read ? { ok: true, payload: read.payload } : { ok: false, reason: 'no-element' }
    } catch {
      return { ok: false, reason: 'extract-failed' }
    }
  },

  async navigateGrabSelection({ direction }: BrowserNavigateGrabArgs): Promise<BrowserNavigateGrabResult> {
    const owner = live
    if (!owner) {
      return { ok: false, reason: 'Grab not armed' }
    }
    try {
      const pick = owner.picker.control('navigateDom', direction)
      const read = pick ? readPick(pick, owner) : null
      return read ? { ok: true, payload: read.payload } : { ok: false, reason: 'No element there' }
    } catch {
      return { ok: false, reason: 'Navigation failed' }
    }
  },

  async setAnnotationViewportBridge(args: BrowserSetAnnotationViewportBridgeArgs): Promise<boolean> {
    if (
      !isValidBrowserAnnotationViewportBridgeToken(args.token) ||
      !isValidBrowserAnnotationViewportBridgeMarkers(args.markers)
    ) {
      return false
    }
    bridgeSelection =
      args.enabled && args.emitViewport && args.selectionId
        ? { token: args.token, selectionId: args.selectionId }
        : null
    try {
      runAnnotationViewportBridge(
        {
          enabled: args.enabled,
          emitViewport: args.emitViewport,
          markers: args.markers,
          selectionId: args.selectionId,
          token: args.token
        },
        emitViewportMessage
      )
      return true
    } catch {
      return false
    }
  },

  /** Extension addition: the bridge's viewport reports (Orca reads them off the guest console). */
  onAnnotationViewportMessage(listener: (message: string) => void): () => void {
    viewportListeners.add(listener)
    return () => viewportListeners.delete(listener)
  },

  /**
   * Draw's clean page (Orca's grab-clean-page-capture): the picker is torn down and confirmed
   * gone, two frames painted, before the caller captures. False when it could not be removed.
   */
  async prepareCleanPage(): Promise<boolean> {
    settleActiveAwait((opId) => ({ opId, kind: 'cancelled', reason: 'user' }))
    if (live) {
      retire(live)
    }
    if (!(await waitForPaint())) {
      return false
    }
    // Clean by our own state, not a document id query a page element could match.
    for (const host of installedHosts) {
      if (!host.isConnected) {
        installedHosts.delete(host)
      }
    }
    return live === null && installedHosts.size === 0
  },

  // Orca's main forwards these from a focused guest; here the page's keys reach the window first,
  // and the extension's chords (chrome.commands) go straight to the tool switch (see App).
  onGrabModeToggle: (_callback: (browserPageId: string, intent: GrabIntent) => void): (() => void) =>
    noop,
  onGrabActionShortcut: (_callback: (args: BrowserGrabActionShortcutArgs) => void): (() => void) =>
    noop,
  onGrabPolicyRetired: (
    _callback: (args: { browserPageId: string; requestId?: string }) => void
  ): (() => void) => noop
}

