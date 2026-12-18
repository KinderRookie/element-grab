// Seeing into iframes. The content script only lives in the frame it was injected into, so a
// hit on an <iframe> is handed to an agent injected into that frame (entrypoints/frame-agent.ts),
// which hit-tests and extracts in its own document. Pages like kdoc render documents in a
// sandboxed iframe with an opaque origin: the parent's DOM APIs cannot reach in, but the
// extension can inject there and talk to it through the service worker by frameId.
//
// The same delegator runs in the top frame and in every agent, so nested frames chain: each
// level converts coordinates into its child's viewport on the way in and back on the way out.
import type { BrowserGrabPageContext, BrowserGrabPayload, BrowserGrabRect } from '@/shared/browser-grab-types'
import { createBrowserUuid } from '@/lib/browser-uuid'
import {
  FRAME_TOKEN_KEY,
  sendToBackground,
  type FrameCall,
  type FrameCallResponse,
  type FrameCallValue,
  type FrameHit
} from '@/lib/messages'

type FrameElement = HTMLIFrameElement | HTMLFrameElement

export function isFrameElement(el: Element | null): el is FrameElement {
  return !!el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')
}

type Point = { x: number; y: number }

/** Where the frame's viewport starts, in this document's viewport: inside border and padding. */
export function frameContentOrigin(frame: FrameElement): Point {
  const rect = frame.getBoundingClientRect()
  const style = getComputedStyle(frame)
  return {
    x: rect.left + frame.clientLeft + (parseFloat(style.paddingLeft) || 0),
    y: rect.top + frame.clientTop + (parseFloat(style.paddingTop) || 0)
  }
}

function shiftRect(rect: BrowserGrabRect, by: Point): BrowserGrabRect {
  return { x: rect.x + by.x, y: rect.y + by.y, width: rect.width, height: rect.height }
}

/** Mirrors the picker's sanitizeUrl: http(s)/file only, without query or fragment. */
function sanitizePageUrl(href: string): string {
  try {
    const url = new URL(href)
    if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'file:') {
      return ''
    }
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return ''
  }
}

/** This document's page context, as the picker's extractPayload would report it. */
export function currentPageContext(capturedAt: string): BrowserGrabPageContext {
  return {
    sanitizedUrl: sanitizePageUrl(window.location.href),
    title: document.title || '',
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    devicePixelRatio: window.devicePixelRatio || 1,
    capturedAt
  }
}

/**
 * Re-anchors a payload extracted in a child frame to this document: its rects move by the
 * frame's content origin and the page context becomes this one, so the outermost caller ends up
 * with the page the user is looking at and rects that line up with a capture of the tab.
 */
export function adoptFramePayload(payload: BrowserGrabPayload, origin: Point): BrowserGrabPayload {
  const rectViewport = shiftRect(payload.target.rectViewport, origin)
  return {
    ...payload,
    page: currentPageContext(payload.page.capturedAt),
    target: {
      ...payload.target,
      rectViewport,
      rectPage: shiftRect(rectViewport, { x: window.scrollX, y: window.scrollY })
    }
  }
}

// No agent answers within this long: the frame is out of reach (another site without host
// permission, a protected page) and the iframe is picked as a whole, as before.
const RESOLVE_FAILED = null

/** frameId per iframe; null when no agent answered there. Cleared per arm, see resetFrameIds. */
let frameIds = new WeakMap<FrameElement, Promise<number | null>>()
const settledFrameIds = new WeakMap<FrameElement, number | null>()

export function resetFrameIds(): void {
  frameIds = new WeakMap()
}

function resolveFrameId(frame: FrameElement): Promise<number | null> {
  let pending = frameIds.get(frame)
  if (!pending) {
    pending = (async () => {
      const target = frame.contentWindow
      if (!target) {
        return RESOLVE_FAILED
      }
      try {
        await sendToBackground({ type: 'element-grab:frames-prepare' })
        // The agent answers a token posted by its parent window, which ties this element to the
        // frameId the service worker sees on the agent's message.
        const token = createBrowserUuid()
        target.postMessage({ [FRAME_TOKEN_KEY]: token }, '*')
        const frameId = await sendToBackground<number | null>({
          type: 'element-grab:frame-resolve',
          token
        })
        return typeof frameId === 'number' ? frameId : RESOLVE_FAILED
      } catch {
        return RESOLVE_FAILED
      }
    })()
    frameIds.set(frame, pending)
    void pending.then((frameId) => settledFrameIds.set(frame, frameId))
  }
  return pending
}

/** True when an earlier attempt found no agent in this frame (no need to wait on it again). */
export function isKnownUnreachable(frame: FrameElement): boolean {
  return frameIds.has(frame) && settledFrameIds.get(frame) === RESOLVE_FAILED
}

async function callFrame(frameId: number, call: FrameCall): Promise<FrameCallResponse> {
  try {
    const response = await sendToBackground<FrameCallResponse | undefined>({
      type: 'element-grab:frame-call',
      frameId,
      call
    })
    return response ?? { ok: false }
  } catch {
    return { ok: false }
  }
}

export type FrameHoverResult =
  | { kind: 'hit'; hit: FrameHit }
  /** The frame answered but nothing selectable is under the point (its html/body). */
  | { kind: 'empty' }
  /** No agent answers in the frame: pick the iframe element itself. */
  | { kind: 'unreachable' }
  /** A later hover started before this one finished. */
  | { kind: 'stale' }

function isFrameHit(value: FrameCallValue): value is FrameHit {
  return !!value && typeof value === 'object' && 'label' in value && 'rect' in value
}

function isPayload(value: FrameCallValue): value is BrowserGrabPayload {
  return !!value && typeof value === 'object' && 'target' in value && 'page' in value
}

/** One document's view of the child frame currently under the pointer. */
export class FrameDelegator {
  private child: { frame: FrameElement; frameId: number } | null = null
  private generation = 0

  get active(): boolean {
    return this.child !== null
  }

  /** Hit-tests inside `frame` at a point in this document's viewport. */
  async hover(frame: FrameElement, x: number, y: number): Promise<FrameHoverResult> {
    const generation = ++this.generation
    let frameId = await resolveFrameId(frame)
    if (generation !== this.generation) {
      return { kind: 'stale' }
    }
    if (frameId === null) {
      this.leave()
      return { kind: 'unreachable' }
    }
    let origin = frameContentOrigin(frame)
    const call: FrameCall = { op: 'hover', x: x - origin.x, y: y - origin.y }
    let response = await callFrame(frameId, call)
    if (!response.ok) {
      // The frame navigated since we met its agent: inject again and retry once.
      frameIds.delete(frame)
      frameId = await resolveFrameId(frame)
      response = frameId === null ? { ok: false } : await callFrame(frameId, call)
    }
    if (generation !== this.generation) {
      return { kind: 'stale' }
    }
    if (!response.ok || frameId === null) {
      this.leave()
      return { kind: 'unreachable' }
    }
    if (this.child && this.child.frameId !== frameId) {
      void callFrame(this.child.frameId, { op: 'reset' })
    }
    this.child = { frame, frameId }
    if (!isFrameHit(response.value)) {
      return { kind: 'empty' }
    }
    origin = frameContentOrigin(frame)
    return {
      kind: 'hit',
      hit: { rect: shiftRect(response.value.rect, origin), label: response.value.label }
    }
  }

  /** The pointer left the child frame: drop its hover state. */
  leave(): void {
    this.generation++
    const child = this.child
    this.child = null
    if (child) {
      void callFrame(child.frameId, { op: 'reset' })
    }
  }

  /** The hovered element's payload, re-anchored to this document. */
  async extract(): Promise<BrowserGrabPayload | null> {
    const child = this.child
    if (!child) {
      return null
    }
    const response = await callFrame(child.frameId, { op: 'extract' })
    if (!response.ok || !isPayload(response.value)) {
      return null
    }
    return adoptFramePayload(response.value, frameContentOrigin(child.frame))
  }

  /** The hovered (or frozen) element's current box in this document's viewport. */
  async rect(): Promise<FrameHit | null> {
    const child = this.child
    if (!child) {
      return null
    }
    const response = await callFrame(child.frameId, { op: 'rect' })
    if (!response.ok || !isFrameHit(response.value)) {
      return null
    }
    return {
      rect: shiftRect(response.value.rect, frameContentOrigin(child.frame)),
      label: response.value.label
    }
  }

  /** Ask the frame holding the selection to report scrolls and resizes to the top frame. */
  async track(on: boolean): Promise<void> {
    const child = this.child
    if (child) {
      await callFrame(child.frameId, { op: 'track', on })
    }
  }

  reset(): void {
    this.leave()
  }
}
