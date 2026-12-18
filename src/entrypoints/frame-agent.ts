// Injected into subframes (chrome.scripting, allFrames) when the picker first meets an iframe.
// It draws nothing: the top frame keeps the only overlay, and this agent answers its parent's
// hit-tests and extractions for its own document. See grab/frame-delegation.ts.
import { installPicker, type PickerApi } from '@/grab/picker-core'
import { getReactMetadataViaMainWorld } from '@/grab/react-bridge'
import { FrameDelegator, isFrameElement, type FrameHoverResult } from '@/grab/frame-delegation'
import {
  FRAME_TOKEN_KEY,
  sendToBackground,
  type ContentMessage,
  type FrameCall,
  type FrameCallValue,
  type FrameHit
} from '@/lib/messages'

type FrameAgent = { alive: () => boolean; dispose: () => void }

declare global {
  interface Window {
    __elementGrabFrameAgent?: FrameAgent
  }
}

function runtimeAlive(): boolean {
  try {
    return !!chrome.runtime?.id
  } catch {
    return false
  }
}

export default defineUnlistedScript(() => {
  if (window === window.top) {
    return
  }
  // An agent left by a previous extension instance has a dead runtime; replace it.
  const existing = window.__elementGrabFrameAgent
  if (existing?.alive()) {
    return
  }
  existing?.dispose()

  // Only for extractPayload and describeElement: its host stays hidden and never takes input.
  let picker: PickerApi | null = null
  const getPicker = (): PickerApi => {
    if (!picker) {
      picker = installPicker({
        getReactMetadata: getReactMetadataViaMainWorld,
        isOwnElement: (el) => el === picker?.host
      })
      picker.host.style.display = 'none'
    }
    return picker
  }

  let current: Element | null = null
  const child = new FrameDelegator()
  let stopTracking: (() => void) | null = null

  const describe = (el: Element): FrameHit => getPicker().describeElement(el)

  async function hover(x: number, y: number): Promise<FrameHit | null> {
    const el = document.elementFromPoint(x, y)
    if (!el || el === document.documentElement || el === document.body || el === picker?.host) {
      child.leave()
      current = null
      return null
    }
    if (isFrameElement(el)) {
      const result: FrameHoverResult = await child.hover(el, x, y)
      if (result.kind === 'hit') {
        current = null
        return result.hit
      }
      if (result.kind !== 'unreachable') {
        current = null
        return null
      }
    } else {
      child.leave()
    }
    current = el
    return describe(el)
  }

  function track(on: boolean): void {
    stopTracking?.()
    stopTracking = null
    if (!on || !current) {
      return
    }
    let frame = 0
    const notify = (): void => {
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          void sendToBackground({ type: 'element-grab:frame-moved' }).catch(() => {})
        })
      }
    }
    // Capture scrolls so nested scroll containers inside the frame count too.
    window.addEventListener('scroll', notify, true)
    window.addEventListener('resize', notify)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(notify) : null
    observer?.observe(current)
    stopTracking = () => {
      window.removeEventListener('scroll', notify, true)
      window.removeEventListener('resize', notify)
      observer?.disconnect()
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }

  function reset(): void {
    child.reset()
    track(false)
    current = null
    picker?.cleanup()
    picker = null
  }

  async function handle(call: FrameCall): Promise<FrameCallValue> {
    switch (call.op) {
      case 'hover':
        return hover(call.x, call.y)
      case 'rect':
        if (child.active) {
          return child.rect()
        }
        return current?.isConnected ? describe(current) : null
      case 'extract':
        if (child.active) {
          return child.extract()
        }
        return current ? getPicker().extractPayload(current) : null
      case 'track':
        if (child.active) {
          await child.track(call.on)
        } else {
          track(call.on)
        }
        return true
      case 'reset':
        reset()
        return true
    }
  }

  const onMessage = (
    message: ContentMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void
  ): boolean | undefined => {
    if (message?.type !== 'element-grab:frame-call') {
      return undefined
    }
    handle(message.call).then(sendResponse, () => sendResponse(null))
    return true
  }
  chrome.runtime.onMessage.addListener(onMessage)

  // Only the parent window learns which frameId this document has (see resolveFrameId).
  const onWindowMessage = (event: MessageEvent): void => {
    if (event.source !== window.parent) {
      return
    }
    const token = (event.data as Record<string, unknown> | null)?.[FRAME_TOKEN_KEY]
    if (typeof token === 'string') {
      void sendToBackground({ type: 'element-grab:frame-register', token }).catch(() => {})
    }
  }
  window.addEventListener('message', onWindowMessage)

  window.__elementGrabFrameAgent = {
    alive: runtimeAlive,
    dispose: () => {
      window.removeEventListener('message', onWindowMessage)
      try {
        chrome.runtime.onMessage.removeListener(onMessage)
      } catch {
        // The runtime of an orphaned agent may already be gone.
      }
      reset()
      delete window.__elementGrabFrameAgent
    }
  }
})
