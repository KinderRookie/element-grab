// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/palette/use-pending-draw-escape.ts.
import { useCallback, useEffect } from 'react'
import { useGuestEscape } from '@/lib/use-guest-escape'
import { interceptAnnotateEscape } from '@/annotate/annotate-escape-interceptor'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/app-keyboard-router'
import { isEditableKeyboardTarget } from '@/lib/browser-keyboard'
import { annotateEscOwner, eventTargetInAnnotateEscapeOverlay } from '@/annotate/annotate-esc-ownership'
import type { MarkupModeController } from '@/markup/useMarkupMode'

/**
 * While Draw waits (for the picker's teardown, the page's load or its capture) neither the picker nor the drawing owns
 * Esc; this does. The drawing mounts only once the captured image arrives.
 */
export function usePendingDrawEscape({
  waiting: startWaiting,
  markup,
  pageId,
  exit
}: {
  waiting: boolean
  markup: Pick<MarkupModeController, 'state'>
  pageId: string
  exit: () => void
}): void {
  const waiting = startWaiting || markup.state === 'capturing'
  const exitUnlessIntercepted = useCallback(() => {
    if (!interceptAnnotateEscape(pageId)) {
      exit()
    }
  }, [exit, pageId])
  useGuestEscape(pageId, waiting, exitUnlessIntercepted)
  useEffect(() => {
    if (!waiting) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      // Same owner rule as the picker's and Draw's Esc: this page's surfaces, or no element when it was used last.
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !isEditableKeyboardTarget(event.target) &&
        !eventTargetInAnnotateEscapeOverlay(event.target) &&
        annotateEscOwner(event.target) === pageId
      ) {
        event.preventDefault()
        event.stopPropagation()
        exitUnlessIntercepted()
      }
    }
    // Focus sits on the palette's Draw button meanwhile (it takes focus on tool change), so the app router sees Esc.
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [exitUnlessIntercepted, pageId, waiting])
}
