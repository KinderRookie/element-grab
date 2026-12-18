import type {
  BrowserGrabPayload,
  BrowserGrabRect,
  BrowserPageAnnotation
} from '@/shared/browser-grab-types'

/** Commands the service worker forwards to the injected content script. */
export type ElementGrabCommand = 'toggle' | 'grab' | 'annotate' | 'markup'

export type ContentMessage =
  | { type: 'element-grab:command'; command: ElementGrabCommand }
  | { type: 'element-grab:ping' }
  /** To one child frame's agent (sent with a frameId). */
  | { type: 'element-grab:frame-call'; call: FrameCall }
  /** To the top frame: a tracked selection inside some frame moved or resized. */
  | { type: 'element-grab:frame-moved' }

/**
 * What a parent frame asks a child frame's agent. Coordinates and rects are always in the
 * receiving frame's own viewport; the caller converts them through the iframe's content box.
 */
export type FrameCall =
  | { op: 'hover'; x: number; y: number }
  | { op: 'rect' }
  | { op: 'extract' }
  | { op: 'track'; on: boolean }
  | { op: 'reset' }

/** An element hit inside a frame: its box and hover label. */
export type FrameHit = { rect: BrowserGrabRect; label: string }

/** Answer per FrameCall op: hover/rect → FrameHit | null, extract → payload | null, else true. */
export type FrameCallValue = FrameHit | BrowserGrabPayload | true | null

/** ok:false means no agent answered in that frame (never injected, or its document changed). */
export type FrameCallResponse = { ok: true; value: FrameCallValue } | { ok: false }

/** The key of the window message a parent posts into an iframe to learn the frame's id. */
export const FRAME_TOKEN_KEY = '__elementGrabFrameToken'

/** Dispatched on document to make an orphaned (pre-reload) content script remove itself. */
export const ELEMENT_GRAB_DISPOSE_EVENT = 'element-grab:dispose'

/** Requests the content script sends to the service worker (tab id comes from the sender). */
export type BackgroundRequest =
  | { type: 'element-grab:capture-visible-tab' }
  | { type: 'element-grab:annotations-get' }
  | { type: 'element-grab:annotations-set'; annotations: BrowserPageAnnotation[] }
  | { type: 'element-grab:get-shortcuts' }
  /** Inject the frame agent (and React probe) into every subframe the extension may access. */
  | { type: 'element-grab:frames-prepare' }
  /** From a frame agent: the token its parent posted, so the worker can pair it with frameId. */
  | { type: 'element-grab:frame-register'; token: string }
  /** From a parent: which frame registered this token? Resolves to the frameId or null. */
  | { type: 'element-grab:frame-resolve'; token: string }
  | { type: 'element-grab:frame-call'; frameId: number; call: FrameCall }
  | { type: 'element-grab:frame-moved' }

export type CaptureVisibleTabResponse = { ok: true; dataUrl: string } | { ok: false; error: string }
export type AnnotationsResponse = { tabId: number; annotations: BrowserPageAnnotation[] }
export type ShortcutsResponse = Partial<Record<'toggle' | 'grab' | 'annotate' | 'markup', string>>

export function sendToBackground<T>(message: BackgroundRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>
}
