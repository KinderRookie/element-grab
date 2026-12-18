// Ported from Orca (MIT, (c) 2026 Lovecast Inc.); the Electron webview source becomes the
// visible Chrome tab, captured through the service worker with our overlays hidden.
import { captureVisibleViewport } from '@/grab/screenshot'
import { withTimeoutResult } from '@/shared/promise-timeout-fallback'

// Capture in the renderer from the visible tab or a supplied image so every source shares markup delivery.

// Reuse the frozen image as both overlay backdrop and compositor base.
export type MarkupBaseImage = {
  dataUrl: string
  width: number
  height: number
}

export type MarkupCaptureSource =
  | { kind: 'tab' }
  | { kind: 'image'; element: HTMLImageElement }

export async function captureMarkupBaseImage(
  source: MarkupCaptureSource
): Promise<MarkupBaseImage> {
  if (source.kind === 'tab') {
    return captureFromTab()
  }
  return captureFromImage(source.element)
}

export const WEBVIEW_CAPTURE_DEADLINE_MS = 10_000

// The tab's readback until it settles, even after the Draw that started it gave up on it. One tab per
// content script, so one lane stands in for Orca's per-webview map.
let pendingTabCapture: Promise<MarkupBaseImage> | null = null

/**
 * A Draw that finds an earlier readback still running (one a timed-out Draw abandoned) waits for it
 * and then captures afresh, so a stall fails only the Draws that outlast it and never overlaps two
 * native readbacks. The deadline covers that wait and this readback.
 */
async function captureFromTab(): Promise<MarkupBaseImage> {
  let abandoned = false
  const noop = (): void => {}
  // Checking for a readback and submitting one happen in one synchronous step, so two Draws woken
  // together cannot both submit; the one that finds the next readback running waits again.
  const submitWhenFree = (): Promise<MarkupBaseImage> => {
    if (abandoned) {
      return Promise.reject(new Error('markup: capture stalled'))
    }
    const running = pendingTabCapture
    if (running) {
      return running.then(noop, noop).then(submitWhenFree)
    }
    const pending = captureTabImage()
    pendingTabCapture = pending
    const release = (): void => {
      if (pendingTabCapture === pending) {
        pendingTabCapture = null
      }
    }
    void pending.then(release, release)
    return pending
  }
  const result = await withTimeoutResult(submitWhenFree(), WEBVIEW_CAPTURE_DEADLINE_MS)
  if (!result.ok) {
    // A Draw still waiting for the lane must not submit after its caller saw it fail.
    abandoned = true
    throw new Error('markup: capture failed or stalled')
  }
  return result.value
}

async function captureTabImage(): Promise<MarkupBaseImage> {
  const dataUrl = await captureVisibleViewport()
  if (!dataUrl) {
    throw new Error('markup: captureVisibleTab returned no image')
  }
  // Flatten transparent regions onto browser-white so the live page cannot show through the frozen backdrop.
  const image = await loadImage(dataUrl)
  const size = { width: image.naturalWidth, height: image.naturalHeight }
  return { dataUrl: flattenToOpaquePng(image, size.width, size.height), ...size }
}

/** A page image captured right after removing the picker, flattened like a tab capture. */
export async function flattenCapturedPage(capture: {
  dataUrl: string
  width: number
  height: number
}): Promise<MarkupBaseImage> {
  const image = await loadImage(capture.dataUrl)
  return {
    dataUrl: flattenToOpaquePng(image, capture.width, capture.height),
    width: capture.width,
    height: capture.height
  }
}

async function captureFromImage(element: HTMLImageElement): Promise<MarkupBaseImage> {
  // A frame committed just now is still loading, and a newer one replacing it rejects the decode.
  for (let attempt = 0; attempt < 2 && !element.complete; attempt += 1) {
    await element.decode?.().catch(() => {})
  }
  const width = element.naturalWidth || element.width
  const height = element.naturalHeight || element.height
  // Reject undecoded/detached frames; drawImage would silently produce a blank PNG.
  if (!element.complete || !element.isConnected || width <= 0 || height <= 0) {
    throw new Error('markup: remote frame image is not ready')
  }
  // Copy the live frame onto an opaque canvas so later frames and transparent regions cannot alter the base.
  return { dataUrl: flattenToOpaquePng(element, width, height), width, height }
}

function flattenToOpaquePng(image: CanvasImageSource, width: number, height: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('markup: 2d context unavailable for base image')
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0, width, height)
    return canvas.toDataURL('image/png')
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('markup: failed to decode captured screenshot'))
    image.src = src
  })
}
