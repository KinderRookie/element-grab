// From Orca (MIT, (c) 2026 Lovecast Inc.): lib/clipboard/copy-clipboard-text.ts.
import { toast } from '@/lib/toast'
import { writeClipboardTextOrThrow } from '@/lib/clipboard'

/** Write text to the clipboard; success feedback runs only after the write resolves, failures get an error toast. */
export async function copyClipboardText(args: {
  text: string
  failureMessage: string
  successMessage?: string
}): Promise<boolean> {
  try {
    await writeClipboardTextOrThrow(args.text)
  } catch (error) {
    toast.error(args.failureMessage, {
      description: error instanceof Error ? error.message : undefined
    })
    return false
  }
  if (args.successMessage) {
    toast.success(args.successMessage)
  }
  return true
}
