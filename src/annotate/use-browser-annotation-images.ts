// Stands in for Orca's use-browser-annotation-images. Orca saves an image pasted into a comment
// as a temp file an agent can open; a page has no such place, so comments take text only and
// existing notes keep the (empty) image list they were made with.
import { useCallback, useState } from 'react'

export type BrowserAnnotationImage = { id: string; path: string; previewUrl?: string; pending?: boolean }

export function useBrowserAnnotationImages(_worktreeId?: string): {
  images: BrowserAnnotationImage[]
  imagePaths: string[]
  saving: boolean
  handlePaste: (event: React.ClipboardEvent) => void
  removeImage: (id: string) => void
  resetImages: (paths?: readonly string[]) => void
} {
  const [imagePaths, setImagePaths] = useState<string[]>([])
  const resetImages = useCallback((paths: readonly string[] = []): void => {
    setImagePaths([...paths])
  }, [])
  const ignore = useCallback((): void => {}, [])
  return { images: [], imagePaths, saving: false, handlePaste: ignore, removeImage: ignore, resetImages }
}
