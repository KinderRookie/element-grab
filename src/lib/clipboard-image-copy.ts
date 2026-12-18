// From Orca (MIT, (c) 2026 Lovecast Inc.): lib/clipboard/images/clipboard-image-copy.ts (message only).
import { translate } from '@/i18n/i18n'

export function imageCopyFailedMessage(): string {
  return translate(
    'auto.components.editor.PanZoomImageDialog.copyPngFailed',
    'Could not copy image'
  )
}
