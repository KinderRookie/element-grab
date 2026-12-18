// Ported from Orca (MIT, (c) 2026 Lovecast Inc.): browser-pane/annotate/delivery/copy-browser-annotations.ts.
import { copyClipboardText } from '@/lib/copy-clipboard-text'
import { copyFailedGrabToastMessage } from '@/grab/grab-toast-messages'

export function copyBrowserAnnotationsPrompt(prompt: string, onCopied: () => void): Promise<void> {
  return copyClipboardText({ text: prompt, failureMessage: copyFailedGrabToastMessage() }).then(
    (copied) => {
      if (copied) {
        onCopied()
      }
    }
  )
}
