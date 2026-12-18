// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/grab/grab-text-copy.ts.
import { writeClipboardTextOrThrow } from '@/lib/clipboard'
import type { BrowserGrabPayload } from '@/shared/browser-grab-types'
import { formatGrabPayloadsForClipboard } from '@/shared/browser-element-clipboard'
import type { ShowGrabToast } from '@/annotate/browser-page-types'
import { formatGrabPayloadAsText } from '@/format/GrabConfirmationSheet'
import {
  copiedElementsGrabToastMessage,
  copiedGrabToastMessage,
  copyFailedGrabToastMessage
} from './grab-toast-messages'

/** Copies one or more picked elements' text; Copied shows only once the clipboard has it. */
export function copyGrabPayloadsText(
  payloads: readonly BrowserGrabPayload[],
  showGrabToast: ShowGrabToast,
  copiedMessage?: string,
  onCopied?: () => void
): void {
  if (payloads.length === 0) {
    return
  }
  const anchor = payloads.at(-1)!
  const message =
    copiedMessage ??
    (payloads.length === 1
      ? copiedGrabToastMessage()
      : copiedElementsGrabToastMessage(payloads.length))
  const text =
    payloads.length === 1
      ? formatGrabPayloadAsText(payloads[0])
      : formatGrabPayloadsForClipboard(payloads)
  void writeClipboardTextOrThrow(text).then(
    () => {
      onCopied?.()
      showGrabToast(message, 'success', anchor, true)
    },
    () => showGrabToast(copyFailedGrabToastMessage(), 'error', anchor)
  )
}

/** Copies a pick's text; Copied shows only once the clipboard has it. */
export function copyGrabPayloadText(
  payload: BrowserGrabPayload,
  showGrabToast: ShowGrabToast,
  copiedMessage: string = copiedGrabToastMessage()
): void {
  copyGrabPayloadsText([payload], showGrabToast, copiedMessage)
}
