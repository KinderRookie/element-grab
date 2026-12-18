// Stands in for Orca's browser-annotation-image-strip: comments take no pasted images here.
import type { BrowserAnnotationImage } from './use-browser-annotation-images'

export function BrowserAnnotationImageStrip(_props: {
  images: BrowserAnnotationImage[]
  onRemove: (id: string) => void
}): null {
  return null
}
