import type { BrowserAnnotationViewportBridgeOptions } from '@/shared/browser-annotation-viewport-bridge-contract'

/** Runs Orca's annotation viewport bridge in this document (see viewport-bridge-core.js). */
export function runAnnotationViewportBridge(
  options: BrowserAnnotationViewportBridgeOptions,
  emit: (message: string) => void
): unknown
