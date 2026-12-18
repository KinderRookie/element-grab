import { useSyncExternalStore } from 'react'

// Ported from Orca, which keeps this in window.localStorage. In a content script that would write into the visited
// site's own storage (per-origin, readable and clearable by the page), so here it lives in chrome.storage.local.
// One extension-wide position: people slide the palette off their own site's header, which sits in the same place on every page.
export const ANNOTATE_PALETTE_POSITION_STORAGE_KEY = 'orca.browser.annotate-palette-position-v2'

/** Each axis is a 0–1 fraction of the palette's free travel in the page area. */
export type AnnotatePalettePosition = { x: number; y: number }

/** Bottom centre: where the palette first appears. */
export const DEFAULT_ANNOTATE_PALETTE_POSITION: AnnotatePalettePosition = { x: 0.5, y: 1 }

// Reads are synchronous from this cache; it is hydrated once, asynchronously, from chrome.storage.local.
let cachedPosition: AnnotatePalettePosition = DEFAULT_ANNOTATE_PALETTE_POSITION
let hydrationStarted = false
// A position set before hydration finishes wins over the stored one.
let writtenLocally = false
let changeListenerHost: unknown = null
// chrome.storage.onChanged also fires in the writing context. Values this context wrote whose echo has not arrived yet
// are remembered so a late echo of an older drag step cannot move the cache backwards.
const pendingEchoes: string[] = []
const MAX_PENDING_ECHOES = 32

function positionKey(position: AnnotatePalettePosition): string {
  return `${position.x},${position.y}`
}

function forgetEcho(key: string): boolean {
  const index = pendingEchoes.indexOf(key)
  if (index === -1) {
    return false
  }
  pendingEchoes.splice(index, 1)
  return true
}
const listeners = new Set<() => void>()

function localArea(): chrome.storage.LocalStorageArea | null {
  try {
    return globalThis.chrome?.storage?.local ?? null
  } catch {
    return null
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

function tryParseCoordinate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : null
}

function clampUnit(value: unknown, fallback: number): number {
  return tryParseCoordinate(value) ?? fallback
}

function tryParseStoredPosition(stored: unknown): AnnotatePalettePosition | null {
  let parsed = stored
  if (typeof stored === 'string') {
    try {
      parsed = JSON.parse(stored)
    } catch {
      return null
    }
  }
  if (typeof parsed === 'number') {
    const x = tryParseCoordinate(parsed)
    return x === null ? null : { x, y: DEFAULT_ANNOTATE_PALETTE_POSITION.y }
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null
  }
  const x = 'x' in parsed ? tryParseCoordinate(parsed.x) : null
  const y = 'y' in parsed ? tryParseCoordinate(parsed.y) : null
  if (x === null && y === null) {
    return null
  }
  return {
    x: x ?? DEFAULT_ANNOTATE_PALETTE_POSITION.x,
    y: y ?? DEFAULT_ANNOTATE_PALETTE_POSITION.y
  }
}

/** Parses a stored value (an `{x, y}` object, or its JSON string); junk falls back to the default. */
export function parseAnnotatePalettePosition(stored: unknown): AnnotatePalettePosition {
  return tryParseStoredPosition(stored) ?? DEFAULT_ANNOTATE_PALETTE_POSITION
}

function applyStored(stored: unknown): void {
  const next = parseAnnotatePalettePosition(stored)
  if (next.x !== cachedPosition.x || next.y !== cachedPosition.y) {
    cachedPosition = next
    notify()
  }
}

function attachChangeListener(): void {
  const host = chrome.storage.onChanged
  if (!host || host === changeListenerHost) {
    return
  }
  changeListenerHost = host
  host.addListener((changes, areaName) => {
    const change = changes[ANNOTATE_PALETTE_POSITION_STORAGE_KEY]
    if (areaName === 'local' && change) {
      const echoed = tryParseStoredPosition(change.newValue)
      if (echoed && forgetEcho(positionKey(echoed))) {
        return
      }
      writtenLocally = true
      applyStored(change.newValue)
    }
  })
}

function startHydration(): void {
  const area = localArea()
  if (!area) {
    return
  }
  try {
    attachChangeListener()
  } catch {
    // Orphaned content script or restricted environment: keep the in-memory position.
    return
  }
  if (hydrationStarted) {
    return
  }
  hydrationStarted = true
  try {
    void Promise.resolve(area.get(ANNOTATE_PALETTE_POSITION_STORAGE_KEY))
      .then((items) => {
        if (!writtenLocally) {
          applyStored(items?.[ANNOTATE_PALETTE_POSITION_STORAGE_KEY])
        }
      })
      .catch(() => {})
  } catch {
    // Orphaned content script or restricted environment: keep the in-memory position.
  }
}

export function getAnnotatePalettePosition(): AnnotatePalettePosition {
  startHydration()
  return cachedPosition
}

/** Re-reads the stored position into the in-memory cache (a write made while the read is pending still wins); resolves once applied. */
export async function reloadAnnotatePalettePosition(): Promise<AnnotatePalettePosition> {
  writtenLocally = false
  hydrationStarted = true
  pendingEchoes.length = 0
  const area = localArea()
  if (area) {
    try {
      attachChangeListener()
      const items = await area.get(ANNOTATE_PALETTE_POSITION_STORAGE_KEY)
      if (!writtenLocally) {
        applyStored(items?.[ANNOTATE_PALETTE_POSITION_STORAGE_KEY])
      }
    } catch {
      // keep the in-memory position
    }
  }
  return cachedPosition
}

export function setAnnotatePalettePosition(position: AnnotatePalettePosition): void {
  startHydration()
  const next = {
    x: clampUnit(position.x, DEFAULT_ANNOTATE_PALETTE_POSITION.x),
    y: clampUnit(position.y, DEFAULT_ANNOTATE_PALETTE_POSITION.y)
  }
  const changed = next.x !== cachedPosition.x || next.y !== cachedPosition.y
  if (!changed && writtenLocally) {
    return
  }
  writtenLocally = true
  cachedPosition = next
  const area = localArea()
  if (area) {
    const key = positionKey(next)
    pendingEchoes.push(key)
    if (pendingEchoes.length > MAX_PENDING_ECHOES) {
      pendingEchoes.shift()
    }
    try {
      void Promise.resolve(area.set({ [ANNOTATE_PALETTE_POSITION_STORAGE_KEY]: next })).catch(() =>
        forgetEcho(key)
      )
    } catch {
      // Storage write can fail (orphaned runtime); the position stays in memory.
      forgetEcho(key)
    }
  }
  if (changed) {
    notify()
  }
}

export function subscribeAnnotatePalettePosition(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The saved palette position (x 0.5 = centred, y 0 = top, y 1 = bottom). */
export function useAnnotatePalettePosition(): AnnotatePalettePosition {
  return useSyncExternalStore(subscribeAnnotatePalettePosition, getAnnotatePalettePosition, getAnnotatePalettePosition)
}
