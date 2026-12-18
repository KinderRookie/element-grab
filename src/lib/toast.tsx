import { useSyncExternalStore } from 'react'
import { CircleCheck, Info, OctagonX } from 'lucide-react'

// Stand-in for the subset of `sonner` Orca's annotate code calls. The package itself injects its CSS
// into document.head, which never reaches the extension's shadow root, so the toasts render here.
export type ToastId = string | number
export type ToastType = 'default' | 'success' | 'error' | 'info'

export type ToastOptions = {
  id?: ToastId
  duration?: number
  description?: string
  action?: { label: string; onClick: () => void }
  onAutoClose?: () => void
  onDismiss?: () => void
  /** Accepted for sonner compatibility; the stand-in has one look. */
  classNames?: Record<string, string>
}

type ToastEntry = {
  id: ToastId
  type: ToastType
  message: string
  description?: string
  action?: ToastOptions['action']
  onAutoClose?: () => void
  onDismiss?: () => void
}

export const TOAST_DEFAULT_DURATION_MS = 4000

/** sonner's inline-action class set; the stand-in ignores classNames, so this is empty. */
export const INLINE_ACTION_CLASS_NAMES: Record<string, string> = {}

let entries: ToastEntry[] = []
let nextId = 1
const timers = new Map<ToastId, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function clearTimer(id: ToastId): void {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
}

function remove(id: ToastId): ToastEntry | undefined {
  const entry = entries.find((candidate) => candidate.id === id)
  if (!entry) {
    return undefined
  }
  clearTimer(id)
  entries = entries.filter((candidate) => candidate !== entry)
  emit()
  return entry
}

function push(type: ToastType, message: string, options: ToastOptions = {}): ToastId {
  const id = options.id ?? nextId++
  const entry: ToastEntry = {
    id,
    type,
    message,
    description: options.description,
    action: options.action,
    onAutoClose: options.onAutoClose,
    onDismiss: options.onDismiss
  }
  // An existing id is updated in place (same slot), and its timer starts over.
  clearTimer(id)
  const index = entries.findIndex((candidate) => candidate.id === id)
  entries =
    index === -1
      ? [...entries, entry]
      : entries.map((candidate, i) => (i === index ? entry : candidate))
  emit()
  const duration = options.duration ?? TOAST_DEFAULT_DURATION_MS
  if (Number.isFinite(duration)) {
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id)
        if (entries.includes(entry)) {
          remove(id)
          entry.onAutoClose?.()
        }
      }, duration)
    )
  }
  return id
}

function dismiss(id?: ToastId): void {
  const targets = id === undefined ? entries.map((entry) => entry.id) : [id]
  for (const target of targets) {
    remove(target)?.onDismiss?.()
  }
}

function runAction(entry: ToastEntry): void {
  if (!entries.includes(entry)) {
    return
  }
  entry.action?.onClick()
  // Like sonner: an action closes its toast without counting as a dismissal.
  remove(entry.id)
}

export const toast = Object.assign(
  (message: string, options?: ToastOptions): ToastId => push('default', message, options),
  {
    message: (message: string, options?: ToastOptions): ToastId =>
      push('default', message, options),
    success: (message: string, options?: ToastOptions): ToastId =>
      push('success', message, options),
    error: (message: string, options?: ToastOptions): ToastId => push('error', message, options),
    info: (message: string, options?: ToastOptions): ToastId => push('info', message, options),
    dismiss
  }
)

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function ToastIcon({ type }: { type: ToastType }): React.JSX.Element | null {
  if (type === 'success') {
    return <CircleCheck className="size-4 shrink-0 fill-blue-600 text-white" />
  }
  if (type === 'error') {
    return <OctagonX className="size-4 shrink-0 text-red-500" />
  }
  if (type === 'info') {
    return <Info className="size-4 shrink-0 text-muted-foreground" />
  }
  return null
}

export function Toaster(): React.JSX.Element {
  const current = useSyncExternalStore(subscribe, () => entries)
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[80] flex -translate-x-1/2 flex-col items-center gap-2">
      {current.map((entry) => (
        <div
          key={entry.id}
          role="status"
          className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-floating animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <ToastIcon type={entry.type} />
          <div className="flex min-w-0 flex-col">
            <span>{entry.message}</span>
            {entry.description ? (
              <span className="text-xs text-muted-foreground">{entry.description}</span>
            ) : null}
          </div>
          {entry.action ? (
            <button
              type="button"
              onClick={() => runAction(entry)}
              className="ml-1 shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {entry.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  )
}
