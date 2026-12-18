// The extension's UI lives in a shadow root, so a key typed there reaches window listeners
// retargeted to the shadow host. Orca's key code reads event.target; for a key event that is the
// focused element, which the open shadow roots still name. Resolve through them before asking
// where the key came from (an editable field, a menu, the palette).
export function resolveKeyTarget<T extends EventTarget | null>(target: T): T | Element {
  let current: EventTarget | null = target
  while (current instanceof Element && current.shadowRoot?.activeElement) {
    current = current.shadowRoot.activeElement
  }
  return current as T | Element
}
