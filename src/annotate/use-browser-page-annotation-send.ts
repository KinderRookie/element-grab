// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/delivery/use-browser-page-annotation-send.ts.
// The agent hand-off is dropped: the extension has no agent to deliver to, so the page's notes
// leave by Copy, and the Send menu becomes a Copy menu (Include page details, Copy, Clear).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAppStoreEntry } from '@/store/index'
import { translate } from '@/i18n/i18n'
import type {
  BrowserAnnotationIntent,
  BrowserPageAnnotation
} from '@/shared/browser-grab-types'
import { formatBrowserAnnotationsAsMarkdown } from '@/format/browser-annotation-output'
import { EMPTY_BROWSER_ANNOTATIONS } from './browser-annotation-geometry'
import { appStoreActions } from '@/store/index'
import { copyBrowserAnnotationsPrompt } from './copy-browser-annotations'

export type BrowserAnnotationsClearRequest = {
  description: string
  clear: () => Promise<boolean>
}

export function useBrowserPageAnnotationSend({
  browserTabId
}: {
  browserTabId: string
  worktreeId?: string
}): {
  browserAnnotations: BrowserPageAnnotation[]
  browserAnnotationsPrompt: string
  includePageDetails: boolean
  handleIncludePageDetailsChange: (include: boolean) => void
  browserAnnotationsCopied: boolean
  /** The palette's and the tray's Copy menus (Orca's Send menus without agents). */
  annotationBannerSendOpen: boolean
  handleAnnotationBannerSendOpenChange: (open: boolean) => void
  annotationTraySendOpen: boolean
  handleAnnotationTraySendOpenChange: (open: boolean) => void
  handleCopyBrowserAnnotations: () => void
  handleClearBrowserAnnotations: () => void
  /** Clear for the annotations on the page right now; ones added before the confirm stay. */
  createBrowserAnnotationsClearRequest: () => BrowserAnnotationsClearRequest
  sendableAnnotationCount: number
  handleDeleteBrowserAnnotation: (annotationId: string) => void
  handleUpdateBrowserAnnotation: (
    annotationId: string,
    comment: string,
    intent: BrowserAnnotationIntent,
    imagePaths: string[]
  ) => void
} {
  const browserAnnotations =
    useAppStoreEntry('browserAnnotationsByPageId', browserTabId) ?? EMPTY_BROWSER_ANNOTATIONS
  const browserAnnotationsRef = useRef(browserAnnotations)
  const [browserAnnotationsCopied, setBrowserAnnotationsCopied] = useState(false)
  const annotationCopyTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [includePageDetails, setIncludePageDetails] = useState(false)
  const browserAnnotationsPrompt = useMemo(
    () =>
      formatBrowserAnnotationsAsMarkdown(browserAnnotations, {
        includeDiagnostics: includePageDetails
      }),
    [browserAnnotations, includePageDetails]
  )
  const copyPrompt = browserAnnotationsPrompt
  const [annotationBannerSendOpen, handleAnnotationBannerSendOpenChange] = useState(false)
  const [annotationTraySendOpen, handleAnnotationTraySendOpenChange] = useState(false)
  const { deleteBrowserPageAnnotation, updateBrowserPageAnnotation } = appStoreActions
  const clearBrowserPageAnnotations = appStoreActions.clearBrowserPageAnnotations
  const removeDeliveredBrowserPageAnnotations =
    appStoreActions.removeDeliveredBrowserPageAnnotations
  const recordFeatureInteraction = appStoreActions.recordFeatureInteraction

  useLayoutEffect(() => {
    browserAnnotationsRef.current = browserAnnotations
  }, [browserAnnotations])

  useEffect(() => {
    return () => {
      clearTimeout(annotationCopyTimerRef.current)
    }
  }, [])

  const handleCopyBrowserAnnotations = useCallback((): void => {
    if (!copyPrompt) {
      return
    }
    void copyBrowserAnnotationsPrompt(copyPrompt, () => {
      recordFeatureInteraction('browser-annotations')
      clearTimeout(annotationCopyTimerRef.current)
      setBrowserAnnotationsCopied(true)
      annotationCopyTimerRef.current = setTimeout(() => setBrowserAnnotationsCopied(false), 1400)
    })
  }, [copyPrompt, recordFeatureInteraction])

  const handleClearBrowserAnnotations = useCallback((): void => {
    if (browserAnnotationsRef.current.length === 0) {
      return
    }
    clearTimeout(annotationCopyTimerRef.current)
    setBrowserAnnotationsCopied(false)
    recordFeatureInteraction('browser-annotations')
    clearBrowserPageAnnotations(browserTabId)
  }, [browserTabId, clearBrowserPageAnnotations, recordFeatureInteraction])

  const createBrowserAnnotationsClearRequest = useCallback((): BrowserAnnotationsClearRequest => {
    const ids = new Set(browserAnnotationsRef.current.map((annotation) => annotation.id))
    return {
      description: translate(
        'components.notes.sendButton.clearPageNotes',
        'Clear {{count}} notes from this page?',
        { count: ids.size, defaultValue_one: 'Clear {{count}} note from this page?' }
      ),
      clear: async () => {
        // Match by id on the current list, so an annotation edited since is still cleared.
        removeDeliveredBrowserPageAnnotations(
          browserTabId,
          browserAnnotationsRef.current.filter((annotation) => ids.has(annotation.id))
        )
        recordFeatureInteraction('browser-annotations')
        return true
      }
    }
  }, [browserTabId, recordFeatureInteraction, removeDeliveredBrowserPageAnnotations])

  const handleIncludePageDetailsChange = useCallback((include: boolean): void => {
    setIncludePageDetails(include)
  }, [])

  const handleDeleteBrowserAnnotation = useCallback(
    (annotationId: string): void => {
      if (browserAnnotationsRef.current.length === 1) {
        clearTimeout(annotationCopyTimerRef.current)
        setBrowserAnnotationsCopied(false)
      }
      deleteBrowserPageAnnotation(browserTabId, annotationId)
      recordFeatureInteraction('browser-annotations')
    },
    [browserTabId, deleteBrowserPageAnnotation, recordFeatureInteraction]
  )

  const handleUpdateBrowserAnnotation = useCallback(
    (
      annotationId: string,
      comment: string,
      intent: BrowserAnnotationIntent,
      imagePaths: string[]
    ): void => {
      updateBrowserPageAnnotation(browserTabId, annotationId, { comment, intent, imagePaths })
      recordFeatureInteraction('browser-annotations')
    },
    [browserTabId, recordFeatureInteraction, updateBrowserPageAnnotation]
  )

  return {
    browserAnnotations,
    browserAnnotationsPrompt,
    includePageDetails,
    handleIncludePageDetailsChange,
    browserAnnotationsCopied,
    annotationBannerSendOpen,
    handleAnnotationBannerSendOpenChange,
    annotationTraySendOpen,
    handleAnnotationTraySendOpenChange,
    handleCopyBrowserAnnotations,
    handleClearBrowserAnnotations,
    createBrowserAnnotationsClearRequest,
    sendableAnnotationCount: browserAnnotations.length,
    handleDeleteBrowserAnnotation,
    handleUpdateBrowserAnnotation,
  }
}
