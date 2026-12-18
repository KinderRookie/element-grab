// MAIN-world half of the React metadata bridge (see grab/react-bridge.ts). Injected alongside
// the content script with chrome.scripting.executeScript({ world: 'MAIN' }).
import { installReactProbe } from '@/grab/react-probe-core'
import {
  REACT_PROBE_REQUEST_EVENT,
  REACT_PROBE_RESULT_ATTRIBUTE,
  REACT_PROBE_TARGET_ATTRIBUTE
} from '@/grab/react-bridge'

// Verbatim from Orca's grab-guest-foundation-script.ts (7922f6f), which the probe's fiber walk relies on.
const BUDGET = { sourceFileMaxLength: 500, reactComponentsMaxLength: 500 }
const SECRET_PATTERNS = [
  'access_token', 'auth_token', 'api_key', 'apikey', 'client_secret',
  'oauth_state', 'x-amz-', 'session_id', 'sessionid', 'csrf',
  'secret', 'password', 'passwd'
]

// Mirrors sliceCodeUnits: a cut never splits a surrogate pair.
function sliceCodeUnits(s: string, limit: number): string {
  if (limit <= 0) return ''
  if (s.length <= limit) return s
  const code = s.charCodeAt(limit - 1)
  const end = code >= 0xd800 && code <= 0xdbff ? limit - 1 : limit
  return s.slice(0, end)
}

function clampStr(s: string, max: number): string {
  if (!s || typeof s !== 'string') return ''
  if (s.length <= max) return s
  return sliceCodeUnits(s, max) + ' (truncated)'
}

const TARGET_SELECTOR = `[${REACT_PROBE_TARGET_ATTRIBUTE}]`
const isElement = (node: unknown): node is Element =>
  !!node && typeof node === 'object' && (node as Node).nodeType === Node.ELEMENT_NODE

/**
 * The marked element. The request starts at it (open shadow roots included) or, for an element
 * inside a same-origin frame, at that frame's element: then its documents are searched, through
 * open shadow roots and nested frames.
 */
function findTarget(origin: EventTarget | undefined): Element | null {
  if (isElement(origin) && origin.hasAttribute(REACT_PROBE_TARGET_ATTRIBUTE)) {
    return origin
  }
  const roots: ParentNode[] = [document]
  if (isElement(origin)) {
    try {
      const child = (origin as HTMLIFrameElement).contentDocument
      if (child) roots.unshift(child)
    } catch {
      // Cross-origin frame: nothing to find in it.
    }
  }
  for (let i = 0; i < roots.length && i < 256; i++) {
    const root = roots[i]!
    const found = root.querySelector(TARGET_SELECTOR)
    if (found) return found
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.shadowRoot) roots.push(el.shadowRoot)
      if (el.localName === 'iframe' || el.localName === 'frame') {
        try {
          const child = (el as HTMLIFrameElement).contentDocument
          if (child) roots.push(child)
        } catch {
          // Cross-origin frame.
        }
      }
    }
  }
  return null
}

function containsSecret(value: string): boolean {
  if (!value) return false
  const lower = value.toLowerCase()
  for (let i = 0; i < SECRET_PATTERNS.length; i++) {
    if (lower.indexOf(SECRET_PATTERNS[i]!) !== -1) return true
  }
  return false
}

declare global {
  interface Window {
    __elementGrabReactProbe?: boolean
  }
}

export default defineUnlistedScript(() => {
  if (window.__elementGrabReactProbe) {
    return
  }
  window.__elementGrabReactProbe = true
  const getReactMetadata = installReactProbe(containsSecret, clampStr, BUDGET)
  document.addEventListener(REACT_PROBE_REQUEST_EVENT, (event) => {
    const el = findTarget(event.composedPath()[0])
    if (!el) {
      return
    }
    try {
      el.setAttribute(REACT_PROBE_RESULT_ATTRIBUTE, JSON.stringify(getReactMetadata(el)))
    } catch {
      // A missing answer reads as "no React metadata", matching Orca's catch path.
    }
  })
})
