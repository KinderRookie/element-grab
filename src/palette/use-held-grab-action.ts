// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/palette/use-held-grab-action.ts.
import {
  ipcBrowserGuestToolsTransport,
  type BrowserGuestToolsTransport
} from '@/annotate/browser-guest-tools-transport'
import { useLayoutEffect, useRef } from 'react'
import { toast } from '@/lib/toast'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserGrabPayload } from '@/shared/browser-grab-types'

/** Revalidate the original pick before acting, including the gap before a route-removal report arrives. */
export function useHeldGrabAction(
  payload: BrowserGrabPayload | null,
  pageId: string,
  onAbsent: (payload: BrowserGrabPayload) => void,
  transport: Pick<
    BrowserGuestToolsTransport,
    'grabPickedElementPresent'
  > = ipcBrowserGuestToolsTransport
): (action: () => void) => void {
  const t = useTranslate()
  const livePayloadRef = useRef(payload)
  useLayoutEffect(() => {
    livePayloadRef.current = payload
  }, [payload])
  return (action) => {
    if (!payload) {
      return
    }
    void transport
      .grabPickedElementPresent({
        browserPageId: pageId,
        selectionId: payload.page.selectionId ?? payload.page.capturedAt,
        interactive: true
      })
      .then(
        (present) => {
          if (livePayloadRef.current !== payload) {
            return
          }
          if (present !== true) {
            if (present === false) {
              onAbsent(payload)
            }
            if (present === null) {
              toast.error(t('components.ui.dialog.tryAgain', 'Try again'))
            }
            return
          }
          action()
        },
        () => {
          if (livePayloadRef.current === payload) {
            toast.error(t('components.ui.dialog.tryAgain', 'Try again'))
          }
        }
      )
  }
}
