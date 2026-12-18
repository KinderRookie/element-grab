// Stand-in for the slice of Orca's app store the annotate tools read (MIT, (c) 2026 Lovecast Inc.):
// src/renderer/src/store/slices/browser/annotations/{browser-annotation-actions,browser-page-annotation}.ts
// plus the useAppStore / useAppStoreKey / useAppStoreEntry / appStoreActions entry points.
// The extension has one page per content script, so the maps hold a single page id (the tab id).
// Notes persist through the service worker (storage.session per tab); markers, which name the
// notes whose elements exist in the current document, start empty in every new document.
import { useSyncExternalStore } from 'react'
import {
  GRAB_BUDGET,
  isBrowserAnnotationPageFull,
  type BrowserPageAnnotation
} from '@/shared/browser-grab-types'

export type AppState = {
  browserAnnotationsByPageId: Record<string, BrowserPageAnnotation[]>
  browserAnnotationMarkerIdsByPageId: Record<string, string[]>
  addBrowserPageAnnotation: (annotation: BrowserPageAnnotation) => void
  updateBrowserPageAnnotation: (
    pageId: string,
    annotationId: string,
    patch: Partial<Pick<BrowserPageAnnotation, 'comment' | 'intent' | 'imagePaths'>>
  ) => void
  deleteBrowserPageAnnotation: (pageId: string, annotationId: string) => void
  clearBrowserPageAnnotations: (pageId: string) => void
  invalidateBrowserPageAnnotationGeometry: (pageId: string) => void
  removeDeliveredBrowserPageAnnotations: (
    pageId: string,
    deliveredAnnotations: readonly BrowserPageAnnotation[]
  ) => void
  /** Orca records feature use for its tours; the extension keeps no telemetry. */
  recordFeatureInteraction: (feature: string) => void
}

type Data = Pick<AppState, 'browserAnnotationsByPageId' | 'browserAnnotationMarkerIdsByPageId'>
type Listener = () => void

const listeners = new Set<Listener>()
const persistListeners = new Set<(pageId: string, notes: BrowserPageAnnotation[]) => void>()

function sanitizeAnnotationPayload(
  payload: BrowserPageAnnotation['payload']
): BrowserPageAnnotation['payload'] {
  // Saved notes must not retain transient screenshot bytes. (Orca also redacts Kagi session
  // tokens here, for its own browser's private-session navigation; nothing in Chrome needs it.)
  return { ...payload, screenshot: null }
}

export function sanitizeBrowserPageAnnotation(
  annotation: BrowserPageAnnotation
): BrowserPageAnnotation {
  const additionalPayloads = annotation.additionalPayloads
    ?.slice(0, GRAB_BUDGET.maxSelectedElements - 1)
    .map(sanitizeAnnotationPayload)
  return {
    ...annotation,
    comment:
      annotation.comment.length > GRAB_BUDGET.annotationCommentMaxLength
        ? annotation.comment.slice(0, GRAB_BUDGET.annotationCommentMaxLength)
        : annotation.comment,
    payload: sanitizeAnnotationPayload(annotation.payload),
    ...(additionalPayloads?.length ? { additionalPayloads } : { additionalPayloads: undefined })
  }
}

export function retainBrowserAnnotationMarkerIds(
  markersByPageId: Record<string, string[]>,
  pageId: string,
  annotations: readonly BrowserPageAnnotation[],
  addedId?: string
): Record<string, string[]> {
  const existingIds = markersByPageId[pageId] ?? []
  const retainedIds = new Set(annotations.map((annotation) => annotation.id))
  const nextIds = [...new Set(addedId ? [...existingIds, addedId] : existingIds)].filter((id) =>
    retainedIds.has(id)
  )
  if (nextIds.length === existingIds.length && nextIds.every((id, i) => id === existingIds[i])) {
    return markersByPageId
  }
  const nextByPageId = { ...markersByPageId }
  if (nextIds.length > 0) {
    nextByPageId[pageId] = nextIds
  } else {
    delete nextByPageId[pageId]
  }
  return nextByPageId
}

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) {
    return record
  }
  const next = { ...record }
  delete next[key]
  return next
}

function withNotes(
  s: Data,
  pageId: string,
  next: BrowserPageAnnotation[],
  addedId?: string
): Partial<Data> {
  const byPage = { ...s.browserAnnotationsByPageId }
  if (next.length > 0) {
    byPage[pageId] = next
  } else {
    delete byPage[pageId]
  }
  return {
    browserAnnotationsByPageId: byPage,
    browserAnnotationMarkerIdsByPageId: retainBrowserAnnotationMarkerIds(
      s.browserAnnotationMarkerIdsByPageId,
      pageId,
      next,
      addedId
    )
  }
}

let state: AppState

function set(update: (s: AppState) => Partial<Data> | AppState): void {
  const patch = update(state)
  if (patch === state) {
    return
  }
  const previous = state
  state = { ...state, ...patch }
  for (const [pageId, notes] of Object.entries(state.browserAnnotationsByPageId)) {
    if (previous.browserAnnotationsByPageId[pageId] !== notes) {
      persistListeners.forEach((persist) => persist(pageId, notes))
    }
  }
  for (const pageId of Object.keys(previous.browserAnnotationsByPageId)) {
    if (!(pageId in state.browserAnnotationsByPageId)) {
      persistListeners.forEach((persist) => persist(pageId, []))
    }
  }
  listeners.forEach((listener) => listener())
}

state = {
  browserAnnotationsByPageId: {},
  browserAnnotationMarkerIdsByPageId: {},
  addBrowserPageAnnotation: (annotation) =>
    set((s) => {
      const existing = s.browserAnnotationsByPageId[annotation.browserPageId] ?? []
      // A full page refuses new notes; evicting the oldest would lose feedback unseen.
      if (isBrowserAnnotationPageFull(existing.length)) {
        return s
      }
      return withNotes(
        s,
        annotation.browserPageId,
        [...existing, sanitizeBrowserPageAnnotation(annotation)],
        annotation.id
      )
    }),
  updateBrowserPageAnnotation: (pageId, annotationId, patch) =>
    set((s) => {
      const existing = s.browserAnnotationsByPageId[pageId] ?? []
      const target = existing.find((annotation) => annotation.id === annotationId)
      if (!target) {
        return s
      }
      const updated = sanitizeBrowserPageAnnotation({ ...target, ...patch })
      return {
        browserAnnotationsByPageId: {
          ...s.browserAnnotationsByPageId,
          [pageId]: existing.map((annotation) =>
            annotation.id === annotationId ? updated : annotation
          )
        }
      }
    }),
  deleteBrowserPageAnnotation: (pageId, annotationId) =>
    set((s) => {
      const existing = s.browserAnnotationsByPageId[pageId] ?? []
      const next = existing.filter((annotation) => annotation.id !== annotationId)
      return next.length === existing.length ? s : withNotes(s, pageId, next)
    }),
  clearBrowserPageAnnotations: (pageId) =>
    set((s) => {
      const notes = omitKey(s.browserAnnotationsByPageId, pageId)
      const markers = omitKey(s.browserAnnotationMarkerIdsByPageId, pageId)
      return notes === s.browserAnnotationsByPageId &&
        markers === s.browserAnnotationMarkerIdsByPageId
        ? s
        : { browserAnnotationsByPageId: notes, browserAnnotationMarkerIdsByPageId: markers }
    }),
  invalidateBrowserPageAnnotationGeometry: (pageId) =>
    set((s) => {
      const markers = omitKey(s.browserAnnotationMarkerIdsByPageId, pageId)
      return markers === s.browserAnnotationMarkerIdsByPageId
        ? s
        : { browserAnnotationMarkerIdsByPageId: markers }
    }),
  removeDeliveredBrowserPageAnnotations: (pageId, deliveredAnnotations) =>
    set((s) => {
      const existing = s.browserAnnotationsByPageId[pageId] ?? []
      const delivered = new Set(deliveredAnnotations)
      const remaining = existing.filter((note) => !delivered.has(note))
      return remaining.length === existing.length ? s : withNotes(s, pageId, remaining)
    }),
  recordFeatureInteraction: () => {}
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAppStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state))
}
useAppStore.getState = (): AppState => state
useAppStore.subscribe = subscribe

/** Orca's keyed subscription; `select` narrows the value like its selector form. */
export function useAppStoreKey<K extends keyof AppState, T = AppState[K]>(
  key: K,
  select?: (value: AppState[K]) => T
): T {
  return useAppStore((s) => (select ? select(s[key]) : (s[key] as unknown as T)))
}

export function useAppStoreEntry<K extends 'browserAnnotationsByPageId' | 'browserAnnotationMarkerIdsByPageId'>(
  key: K,
  id: string
): AppState[K][string] | undefined {
  return useAppStore((s) => s[key][id] as AppState[K][string] | undefined)
}

/** Stable action references, like Orca's appStoreActions. */
export const appStoreActions = {
  addBrowserPageAnnotation: (a: BrowserPageAnnotation) => state.addBrowserPageAnnotation(a),
  updateBrowserPageAnnotation: (...args: Parameters<AppState['updateBrowserPageAnnotation']>) =>
    state.updateBrowserPageAnnotation(...args),
  deleteBrowserPageAnnotation: (pageId: string, id: string) =>
    state.deleteBrowserPageAnnotation(pageId, id),
  clearBrowserPageAnnotations: (pageId: string) => state.clearBrowserPageAnnotations(pageId),
  invalidateBrowserPageAnnotationGeometry: (pageId: string) =>
    state.invalidateBrowserPageAnnotationGeometry(pageId),
  removeDeliveredBrowserPageAnnotations: (
    ...args: Parameters<AppState['removeDeliveredBrowserPageAnnotations']>
  ) => state.removeDeliveredBrowserPageAnnotations(...args),
  recordFeatureInteraction: (feature: string) => state.recordFeatureInteraction(feature)
}

/**
 * Seeds a page's notes from storage without re-persisting them; notes added before storage
 * answered (a fast first pick) are kept after the stored ones.
 */
export function hydrateBrowserPageAnnotations(
  pageId: string,
  stored: BrowserPageAnnotation[]
): void {
  const local = state.browserAnnotationsByPageId[pageId] ?? []
  const merged = [...stored.filter((note) => !local.some((l) => l.id === note.id)), ...local]
  state = {
    ...state,
    browserAnnotationsByPageId: merged.length
      ? { ...state.browserAnnotationsByPageId, [pageId]: merged }
      : omitKey(state.browserAnnotationsByPageId, pageId)
  }
  if (local.length > 0) {
    persistListeners.forEach((persist) => persist(pageId, merged))
  }
  listeners.forEach((listener) => listener())
}

/** Called with a page's full note list whenever it changes. */
export function onBrowserPageAnnotationsChanged(
  persist: (pageId: string, notes: BrowserPageAnnotation[]) => void
): () => void {
  persistListeners.add(persist)
  return () => persistListeners.delete(persist)
}
