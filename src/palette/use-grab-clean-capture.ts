// After Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/palette/use-grab-clean-capture.ts.
// Orca asks main to tear the guest's picker down (and, for local guests, to capture in the same
// step). Here the picker lives in this content script: the transport removes it and confirms the
// page is clean, then markup's default capture (which hides our own hosts) reads the tab.
import { useCallback, useRef } from 'react'
import type { MarkupBaseImage } from '@/markup/markup-base-image'
import { browserApi } from '@/grab/browser-api'

export type DrawCleanCapture = {
  waitForCleanPage: (pageId: string) => Promise<boolean>
  /** When set, replaces markup's default capture source. */
  captureCleanPage?: (pageId: string) => Promise<MarkupBaseImage>
  cancelClean: () => void
}

/** A cancel only voids the wait in flight; the picker is already gone by then. */
export function useGrabCleanCapture(): DrawCleanCapture {
  const generation = useRef(0)
  const cancelClean = useCallback(() => {
    generation.current += 1
  }, [])
  const waitForCleanPage = useCallback(async (_pageId: string): Promise<boolean> => {
    const mine = ++generation.current
    const clean = await browserApi.prepareCleanPage()
    return clean && generation.current === mine
  }, [])
  return { waitForCleanPage, cancelClean }
}
