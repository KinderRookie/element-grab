// Ported from Orca (MIT, (c) 2026 Lovecast Inc.) at 7922f6f: GRAB_GUEST_ARM_SCRIPT from
// src/main/browser/element-grab/grab-guest-script.ts (foundation + browser-composed-tree-script +
// browser-picker-frame-dom + content + element-context + react + overlay, with the overlay's
// dom-nav, label-placement, selection-tracking and pick-control sub-scripts).
// Generated from that script and kept textually comparable with upstream so the extraction
// logic, budgets and regexes stay byte-for-byte reviewable. Changes from upstream:
//  - wrapped in installPicker(bridge, options); returns { host, control, ... } instead of being
//    evaluated for its completion value. `control` is upstream's private control function,
//    unchanged. installPicker(bridge, { input: false }) skips every install-time side effect (host
//    attach, top-layer overlay, window listeners) and returns only { extractPayload,
//    describeElement }, for a helper that must never take the frame's input
//  - React fiber reads go through bridge.getReactMetadata (they need the page's MAIN world), so
//    the react script's fiber walk is left out here (see react-probe-core.js)
//  - the extension's own UI (bridge.isOwnElement) is never hit-tested (also inside
//    pickerFrameDom.hit), never a DOM-nav stop, and its pointer, press and key events are left
//    alone: in Orca the palette lives outside the guest page, here it shares the document
//  - the 'hide' pick action hides bridge.overlayNodes() (the extension's own hosts) instead of
//    Orca's [data-orca-browser-annotation-overlay] nodes
//  - host id and data-* attributes renamed (__element-grab-host, data-element-grab-*)
//  - the caller re-slots the host before the extension UI host (see browser-api.ts)
//  - extension additions, outside upstream's control (see the end of the file): extractPayload
//    for the Orca parity test, and for frame delegation (frames the picker cannot see into, i.e.
//    opaque origins, are resolved by the caller, see frame-delegation.ts) bridge.delegateHit,
//    checked by highlightHit wherever upstream outlines the pointer's hit, plus describeElement,
//    showDelegatedHighlight, highlightElement and freezeHighlight
/* eslint-disable */
// @ts-nocheck

export function installPicker(bridge, options) {
  'use strict';
  // Extension addition: { input: false } only builds the extractor and describer (a subframe
  // helper): no host attached, no top-layer overlay, no window listeners.
  var withInput = !options || options.input !== false;

  // Picker state lives only in this closure; the private preload holds the returned control.
  var BUDGET = {
    textSnippetMaxLength: 200,
    nearbyTextEntryMaxLength: 200,
    nearbyTextMaxEntries: 10,
    htmlSnippetMaxLength: 4096,
    ancestorPathMaxEntries: 10,
    nearbyElementsMaxEntries: 6,
    nearbyElementMaxLength: 160,
    selectorMaxLength: 700,
    pathMaxLength: 900,
    cssClassesMaxLength: 500,
    selectedTextMaxLength: 500,
    sourceFileMaxLength: 500,
    reactComponentsMaxLength: 500
  };
  var TEXT_NODE_SCAN_LIMIT = 80;
  var NEARBY_ELEMENT_SCAN_LIMIT = 80;

  var SAFE_ATTRS = new Set([
    'id', 'class', 'name', 'type', 'role', 'href', 'src', 'alt',
    'title', 'placeholder', 'for', 'action', 'method'
  ]);

  var SECRET_PATTERNS = [
    'access_token', 'auth_token', 'api_key', 'apikey', 'client_secret',
    'oauth_state', 'x-amz-', 'session_id', 'sessionid', 'csrf',
    'secret', 'password', 'passwd'
  ];

  var SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'file:']);

  var STYLE_PROPS = [
    'display', 'position', 'width', 'height', 'margin', 'padding',
    'color', 'backgroundColor', 'border', 'borderRadius', 'fontFamily',
    'fontSize', 'fontWeight', 'lineHeight', 'textAlign', 'zIndex'
  ];

  // Mirrors sliceAtCodeUnitLimit: guest scripts cannot import shared code.
  function sliceCodeUnits(s, limit) {
    if (limit <= 0) return '';
    if (s.length <= limit) return s;
    var code = s.charCodeAt(limit - 1);
    var end = code >= 0xd800 && code <= 0xdbff ? limit - 1 : limit;
    return s.slice(0, end);
  }

  function clampStr(s, max) {
    if (!s || typeof s !== 'string') return '';
    if (s.length <= max) return s;
    return sliceCodeUnits(s, max) + ' (truncated)';
  }

  function containsSecret(value) {
    if (!value) return false;
    var lower = value.toLowerCase();
    for (var i = 0; i < SECRET_PATTERNS.length; i++) {
      if (lower.indexOf(SECRET_PATTERNS[i]) !== -1) return true;
    }
    return false;
  }

  function sanitizeUrl(url) {
    try {
      var u = new URL(url);
      if (u.protocol === 'about:') {
        return u.toString() === 'about:blank' ? 'about:blank' : '';
      }
      if (!SAFE_URL_PROTOCOLS.has(u.protocol)) {
        return '';
      }
      u.search = '';
      u.hash = '';
      return u.toString();
    } catch (e) {
      // Never return unvalidated raw URLs on parse failure.
      return '';
    }
  }

  function createTextAccumulator() {
    return { text: '', pendingSpace: false };
  }

  function isWhitespaceCode(code) {
    return code === 32 || (code >= 9 && code <= 13) || code === 160 ||
      code === 5760 || (code >= 8192 && code <= 8202) || code === 8232 ||
      code === 8233 || code === 8239 || code === 8287 || code === 12288 ||
      code === 65279;
  }

  function appendTextSeparator(acc) {
    if (acc.text.length > 0) acc.pendingSpace = true;
  }

  function appendNormalizedText(acc, text, max) {
    var limit = max + 20;
    var value = String(text || '');
    for (var i = 0; i < value.length && acc.text.length < limit; i++) {
      var code = value.charCodeAt(i);
      if (isWhitespaceCode(code)) {
        if (acc.text.length > 0) acc.pendingSpace = true;
        continue;
      }
      if (acc.pendingSpace) {
        acc.text += ' ';
        acc.pendingSpace = false;
        if (acc.text.length >= limit) break;
      }
      acc.text += value.charAt(i);
    }
  }

  function finishAccumulatedText(acc, max) {
    return clampStr(acc.text, max);
  }

  function getBoundedText(el, max) {
    try {
      var doc = pickerFrameDom.ownerDocument(el) || document;
      var walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      var acc = createTextAccumulator();
      var inspected = 0;
      var node = walker.nextNode();
      while (node && acc.text.length < max + 20 && inspected < TEXT_NODE_SCAN_LIMIT) {
        inspected++;
        appendTextSeparator(acc);
        var remaining = max + 20 - acc.text.length - (acc.pendingSpace ? 1 : 0);
        if (remaining <= 0) break;
        appendNormalizedText(acc, sliceCodeUnits(node.nodeValue || '', remaining), max);
        node = walker.nextNode();
      }
      return finishAccumulatedText(acc, max);
    } catch (e) {
      return '';
    }
  }

  function getTextSnippet(el) {
    return getBoundedText(el, BUDGET.textSnippetMaxLength);
  }

  var composedSlotGetter = typeof Element === 'function' && Object.getOwnPropertyDescriptor(Element.prototype, 'assignedSlot');
  var composedParentGetter = typeof Node === 'function' && Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode');
  function composedParent(element) {
    var slot = composedSlotGetter && composedSlotGetter.get ? composedSlotGetter.get.call(element) : element.assignedSlot;
    if (slot && slot.nodeType === 1 && slot.localName === 'slot') return slot;
    var parent = composedParentGetter && composedParentGetter.get ? composedParentGetter.get.call(element) : element.parentNode;
    if (parent && parent.nodeType === 11) return parent.host || null;
    return parent && parent.nodeType === 1 ? parent : null;
  }
const pickerFrameDom = (function createBrowserPickerFrameDom() {
  return {
    isNode(value) {
      return typeof value === "object" && value !== null && "nodeType" in value;
    },
    isElement(value) {
      return this.isNode(value) && value.nodeType === 1;
    },
    isDocument(value) {
      return this.isNode(value) && value.nodeType === 9;
    },
    isShadowRoot(value) {
      return this.isNode(value) && value.nodeType === 11 && "host" in value;
    },
    nativeProp(key, target) {
      try {
        if (!target) {
          return void 0;
        }
        const proto = (key === "assignedSlot" ? globalThis.Element : globalThis.Node)?.prototype;
        const getter = proto ? Object.getOwnPropertyDescriptor(proto, key)?.get : void 0;
        const value = getter ? getter.call(target) : void 0;
        return value !== void 0 ? value : key === "assignedSlot" ? this.isElement(target) ? target.assignedSlot : void 0 : target[key];
      } catch {
        return void 0;
      }
    },
    eachSafe(items, fn) {
      for (const item of items) {
        try {
          fn(item);
        } catch {
        }
      }
    },
    px(a, b) {
      return Number.parseFloat(a) + (b ? Number.parseFloat(b) : 0);
    },
    ownerDocument(node) {
      const doc = this.nativeProp("ownerDocument", node);
      return this.isDocument(doc) ? doc : null;
    },
    isConnected(node) {
      return Boolean(this.nativeProp("isConnected", node));
    },
    parentNode(node) {
      const p = this.nativeProp("parentNode", node);
      return this.isNode(p) && typeof p.nodeType === "number" ? p : null;
    },
    parentElement(node) {
      const p = this.parentNode(node);
      return this.isElement(p) ? p : null;
    },
    shadowRoot(el) {
      try {
        return this.isShadowRoot(el.shadowRoot) ? el.shadowRoot : null;
      } catch {
        return null;
      }
    },
    parent(el) {
      const slot = this.nativeProp("assignedSlot", el);
      const parent = this.isElement(slot) && slot.localName === "slot" ? slot : this.parentNode(el);
      const resolved = this.isShadowRoot(parent) ? parent.host : parent;
      return this.isElement(resolved) ? resolved : null;
    },
    childDocument(element) {
      try {
        const isFrame = element.namespaceURI === "http://www.w3.org/1999/xhtml" && (element.localName === "iframe" || element.localName === "frame");
        const doc = isFrame && "contentDocument" in element ? element.contentDocument : null;
        return this.isDocument(doc) ? doc : null;
      } catch {
        return null;
      }
    },
    framesTo(owner, root) {
      if (!this.isDocument(owner)) {
        return null;
      }
      const frames = [];
      const seen = /* @__PURE__ */ new Set();
      try {
        for (let current = owner; current !== root; ) {
          if (!current || seen.has(current)) {
            return null;
          }
          seen.add(current);
          const frame = current.defaultView?.frameElement ?? null;
          if (!frame || !this.isConnected(frame) || this.childDocument(frame) !== current) {
            return null;
          }
          frames.push(frame);
          current = this.ownerDocument(frame);
        }
        return frames;
      } catch {
        return null;
      }
    },
    frameBounds(frame, child, cache) {
      if (cache?.has(frame)) {
        return cache.get(frame) ?? null;
      }
      const bounds = this.measureFrame(frame, child);
      cache?.set(frame, bounds);
      return bounds;
    },
    measureFrame(frame, child) {
      const view = child.defaultView;
      const outer = this.ownerDocument(frame)?.defaultView;
      if (!view?.innerWidth || !view.innerHeight || !outer) {
        return null;
      }
      try {
        const box = frame.getBoundingClientRect();
        const style = outer.getComputedStyle(frame);
        const seen = /* @__PURE__ */ new Set();
        for (let node = frame; node && !seen.has(node); node = this.parent(node)) {
          seen.add(node);
          const computed = node === frame ? style : outer.getComputedStyle(node);
          const transform = computed.transform;
          if (transform && transform !== "none") {
            const m = typeof DOMMatrixReadOnly === "function" ? new DOMMatrixReadOnly(transform) : null;
            if (!m?.is2D || m.b || m.c || m.a <= 0 || m.d <= 0) {
              return null;
            }
          }
          if (computed.rotate && computed.rotate !== "none" && computed.rotate !== "0deg" || computed.scale?.split(/\s+/).some((v) => Number.parseFloat(v) <= 0) || computed.perspective && computed.perspective !== "none" || computed.offsetPath && computed.offsetPath !== "none") {
            return null;
          }
        }
        const left = this.px(style.borderLeftWidth, style.paddingLeft);
        const right = this.px(style.borderRightWidth, style.paddingRight);
        const top = this.px(style.borderTopWidth, style.paddingTop);
        const bottom = this.px(style.borderBottomWidth, style.paddingBottom);
        const width = this.px(style.width) + (style.boxSizing === "border-box" ? 0 : left + right);
        const height = this.px(style.height) + (style.boxSizing === "border-box" ? 0 : top + bottom);
        if (!(width > left + right && height > top + bottom && box.width > 0 && box.height > 0)) {
          return null;
        }
        const sx = box.width / width;
        const sy = box.height / height;
        const vw = (width - left - right) * sx;
        const vh = (height - top - bottom) * sy;
        return {
          x: box.x + left * sx,
          y: box.y + top * sy,
          width: vw,
          height: vh,
          scaleX: vw / view.innerWidth,
          scaleY: vh / view.innerHeight
        };
      } catch {
        return null;
      }
    },
    hit(root, x, y, boundsCache) {
      let scope = root;
      let last = null;
      let backgroundHost = null;
      try {
        for (let depth = 0; depth < 64; depth += 1) {
          if (typeof scope.elementFromPoint !== "function") {
            return last;
          }
          const element = scope.elementFromPoint(x, y);
          if (element && bridge.isOwnElement(element)) {
            return last;
          }
          if (!element || element === last || element === backgroundHost) {
            return last;
          }
          backgroundHost = null;
          const doc = this.ownerDocument(element);
          const shadow = this.shadowRoot(element);
          if (scope !== root && doc && (element === doc.body || element === doc.documentElement)) {
            if (!shadow) {
              return last;
            }
            backgroundHost = element;
            scope = shadow;
            continue;
          }
          last = element;
          if (shadow) {
            scope = shadow;
            continue;
          }
          const child = this.childDocument(element);
          const bounds = child && this.frameBounds(element, child, boundsCache);
          if (!child || !bounds) {
            return last;
          }
          x = (x - bounds.x) / bounds.scaleX;
          y = (y - bounds.y) / bounds.scaleY;
          scope = child;
        }
      } catch {
      }
      return last;
    },
    rect(element, root, clip = "visible", boundsCache) {
      const owner = this.isConnected(element) ? this.ownerDocument(element) : null;
      const frames = this.framesTo(owner, root);
      if (!frames || !owner) {
        return null;
      }
      try {
        let rect = element.getBoundingClientRect();
        let child = owner;
        for (const frame of frames) {
          const bounds = this.frameBounds(frame, child, boundsCache);
          const frameOwner = bounds ? this.ownerDocument(frame) : null;
          if (!bounds || !frameOwner) {
            return null;
          }
          const left = Math.min(bounds.width, Math.max(0, rect.left * bounds.scaleX));
          const top = Math.min(bounds.height, Math.max(0, rect.top * bounds.scaleY));
          const right = Math.max(0, Math.min(bounds.width, rect.right * bounds.scaleX));
          const bottom = Math.max(0, Math.min(bounds.height, rect.bottom * bounds.scaleY));
          if (clip === "visible" && (right <= left || bottom <= top)) {
            return null;
          }
          rect = new DOMRect(
            bounds.x + left,
            bounds.y + top,
            Math.max(0, right - left),
            Math.max(0, bottom - top)
          );
          child = frameOwner;
        }
        return rect;
      } catch {
        return null;
      }
    },
    // Every box and event (type, capture) that can move the element.
    watchTargets(element, root) {
      const frames = this.framesTo(this.ownerDocument(element), root) ?? [];
      const boxes = /* @__PURE__ */ new Set([element, ...frames]);
      const listeners = frames.map((frame) => [frame, "load", false]);
      for (const node of [element, ...frames]) {
        const doc = this.ownerDocument(node);
        if (doc?.defaultView) {
          listeners.push([doc.defaultView, "scroll", true], [doc.defaultView, "resize", false]);
          this.eachSafe(doc.documentElement ? [doc.documentElement] : [], (el) => boxes.add(el));
        }
        const seen = /* @__PURE__ */ new Set();
        for (let anc = node; anc && !seen.has(anc); anc = this.parent(anc)) {
          seen.add(anc);
          const parent = this.parentNode(anc);
          if (this.isShadowRoot(parent)) {
            listeners.push([parent, "scroll", true]);
          }
        }
      }
      return { frames, boxes, listeners };
    },
    observe(element, root, refresh) {
      const { boxes, listeners } = this.watchTargets(element, root);
      const resize = typeof ResizeObserver === "function" ? new ResizeObserver(refresh) : null;
      this.eachSafe(boxes, (n) => resize?.observe(n, { box: "border-box" }));
      this.eachSafe(listeners, ([t, type, capture]) => t.addEventListener(type, refresh, capture));
      return () => {
        this.eachSafe(resize ? [resize] : [], (r) => r.disconnect());
        this.eachSafe(
          listeners,
          ([t, type, capture]) => t.removeEventListener(type, refresh, capture)
        );
      };
    }
  };
})();
  function getSelectedText(doc) {
    try {
      var selection = doc.getSelection();
      if (!selection || selection.rangeCount === 0) return '';
      var acc = createTextAccumulator();
      var inspected = 0;
      for (
        var i = 0;
        i < selection.rangeCount && acc.text.length < BUDGET.selectedTextMaxLength + 20;
        i++
      ) {
        var range = selection.getRangeAt(i);
        var walkerRoot = range.commonAncestorContainer;
        var walker = doc.createTreeWalker(
          walkerRoot,
          NodeFilter.SHOW_TEXT,
          {
            acceptNode: function(node) {
              if (range.intersectsNode && !range.intersectsNode(node)) {
                return NodeFilter.FILTER_REJECT;
              }
              return NodeFilter.FILTER_ACCEPT;
            }
          }
        );
        var node = walkerRoot.nodeType === Node.TEXT_NODE ? walkerRoot : walker.nextNode();
        while (
          node &&
          acc.text.length < BUDGET.selectedTextMaxLength + 20 &&
          inspected < TEXT_NODE_SCAN_LIMIT
        ) {
          inspected++;
          var textNode = node;
          var value = textNode.nodeValue || '';
          appendTextSeparator(acc);
          var remaining =
            BUDGET.selectedTextMaxLength + 20 - acc.text.length - (acc.pendingSpace ? 1 : 0);
          if (remaining <= 0) break;
          if (value) {
            var start = textNode === range.startContainer ? range.startOffset : 0;
            var end = textNode === range.endContainer ? range.endOffset : value.length;
            if (textNode === range.startContainer) {
              start = Math.min(start, value.length);
            }
            value = sliceCodeUnits(value.slice(start, end), remaining);
            appendNormalizedText(acc, value, BUDGET.selectedTextMaxLength);
          }
          node = walker.nextNode();
        }
      }
      return finishAccumulatedText(acc, BUDGET.selectedTextMaxLength);
    } catch (e) {
      return '';
    }
  }

  function getHtmlSnippet(el) {
    var clone = el.cloneNode(true);
    var scripts = clone.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) {
      scripts[i].remove();
    }
    var html = clone.outerHTML || '';
    return clampStr(html, BUDGET.htmlSnippetMaxLength);
  }

  function getSafeAttributes(el) {
    var attrs = {};
    for (var i = 0; i < el.attributes.length; i++) {
      var attr = el.attributes[i];
      var name = attr.name.toLowerCase();
      var isAria = name.indexOf('aria-') === 0;
      if (!SAFE_ATTRS.has(name) && !isAria) continue;
      var value = attr.value;
      if (containsSecret(value)) {
        attrs[name] = '[redacted]';
      } else if ((name === 'href' || name === 'src' || name === 'action') && value) {
        attrs[name] = sanitizeUrl(value);
      } else if (name === 'class') {
        attrs[name] = clampStr(value, 200);
      } else {
        attrs[name] = value;
      }
    }
    return attrs;
  }

  // Avoid splitting huge page-controlled aria-labelledby values into an unbounded array.
  function getAriaLabelledByIds(value) {
    var ids = [];
    var tokenStart = -1;
    for (var index = 0; index <= value.length; index++) {
      var isEnd = index === value.length;
      if (!isEnd && !isAriaLabelledBySeparator(value.charCodeAt(index))) {
        if (tokenStart === -1) tokenStart = index;
        continue;
      }
      if (tokenStart !== -1) {
        ids.push(value.slice(tokenStart, index));
        tokenStart = -1;
        if (ids.length >= 32) break;
      }
    }
    return ids;
  }

  function isAriaLabelledBySeparator(code) {
    return code === 32 ||
      (code >= 9 && code <= 13) ||
      code === 160 ||
      code === 5760 ||
      (code >= 8192 && code <= 8202) ||
      code === 8232 ||
      code === 8233 ||
      code === 8239 ||
      code === 8287 ||
      code === 12288 ||
      code === 65279;
  }

  function getAccessibility(el) {
    var role = el.getAttribute('role') || el.tagName.toLowerCase();
    var ariaLabel = el.getAttribute('aria-label') || null;
    var ariaLabelledBy = el.getAttribute('aria-labelledby') || null;
    var accessibleName = null;
    if (ariaLabel) {
      accessibleName = ariaLabel;
    } else if (ariaLabelledBy) {
      var parts = getAriaLabelledByIds(ariaLabelledBy);
      var names = [];
      var doc = pickerFrameDom.ownerDocument(el) || document;
      for (var i = 0; i < parts.length; i++) {
        var ref = doc.getElementById(parts[i]);
        if (ref) names.push(getBoundedText(ref, 100));
      }
      if (names.length) accessibleName = names.join(' ');
    } else {
      var tag = el.tagName.toLowerCase();
      if (tag === 'button' || tag === 'a' || tag === 'label') {
        accessibleName = getBoundedText(el, 100);
      } else if (el.getAttribute('title')) {
        accessibleName = el.getAttribute('title');
      } else if (el.getAttribute('alt')) {
        accessibleName = el.getAttribute('alt');
      }
    }
    return {
      role: role,
      accessibleName: accessibleName,
      ariaLabel: ariaLabel,
      ariaLabelledBy: ariaLabelledBy
    };
  }

  function getComputedStyleSubset(el) {
    var doc = pickerFrameDom.ownerDocument(el) || document;
    var cs = (doc.defaultView || window).getComputedStyle(el);
    var result = {};
    for (var i = 0; i < STYLE_PROPS.length; i++) {
      result[STYLE_PROPS[i]] = cs.getPropertyValue(
        STYLE_PROPS[i].replace(/[A-Z]/g, function(m) { return '-' + m.toLowerCase(); })
      ) || '';
    }
    return result;
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(value);
    }
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function(ch) {
      return '\\' + ch;
    });
  }

  function looksHashy(value) {
    return /^[A-Za-z0-9_-]{12,}$/.test(value) && /\d/.test(value) && /[A-Z]/.test(value);
  }

  function getStableClasses(el, maxCount) {
    if (!el.classList) return [];
    var result = [];
    for (var i = 0; i < el.classList.length && result.length < maxCount; i++) {
      var cls = el.classList[i];
      if (!cls || cls.length > 60 || containsSecret(cls)) continue;
      if (/^css-[a-z0-9]+$/i.test(cls) || looksHashy(cls)) continue;
      result.push(cls);
    }
    return result;
  }

  function buildSelectorPart(el) {
    var tag = el.tagName.toLowerCase();
    var id = el.id;
    if (id && !containsSecret(id)) {
      return tag + '#' + cssEscape(id);
    }
    var classes = getStableClasses(el, 2);
    if (classes.length > 0) {
      return tag + classes.map(function(cls) { return '.' + cssEscape(cls); }).join('');
    }
    return tag;
  }

  function isUniqueSelector(doc, selector) {
    try {
      return doc.querySelectorAll(selector).length === 1;
    } catch(e) {
      return false;
    }
  }

  function getNthOfTypeSuffix(current) {
    var tag = current.tagName;
    var index = 1;
    var sibling = current.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === tag) index++;
      sibling = sibling.previousElementSibling;
    }
    if (index > 1) return ':nth-of-type(' + index + ')';

    sibling = current.nextElementSibling;
    while (sibling) {
      if (sibling.tagName === tag) return ':nth-of-type(1)';
      sibling = sibling.nextElementSibling;
    }
    return '';
  }

  function buildSelector(el) {
    var parts = [];
    var current = el;
    var doc = pickerFrameDom.ownerDocument(el) || document;
    while (current && current.nodeType === Node.ELEMENT_NODE && current !== doc.body && parts.length < 10) {
      var part = buildSelectorPart(current);
      var parent = pickerFrameDom.parentElement(current);
      if (parent && !isUniqueSelector(doc, parts.concat([part]).reverse().join(' > '))) {
        part += getNthOfTypeSuffix(current);
      }
      parts.unshift(part);
      var selector = parts.join(' > ');
      if (isUniqueSelector(doc, selector)) {
        return clampStr(selector, BUDGET.selectorMaxLength);
      }
      current = parent;
    }
    return clampStr(parts.join(' > ') || el.tagName.toLowerCase(), BUDGET.selectorMaxLength);
  }

  function buildReadablePath(el) {
    var parts = [];
    var current = el;
    var root = (pickerFrameDom.ownerDocument(el) || document).documentElement;
    while (current && current !== root && parts.length < 6) {
      var tag = current.tagName.toLowerCase();
      if (tag === 'html' || tag === 'body') break;
      var label = tag;
      var aria = current.getAttribute('aria-label');
      var role = current.getAttribute('role');
      var stableClasses = getStableClasses(current, 1);
      if (current.id && !containsSecret(current.id)) {
        label = '#' + cssEscape(current.id);
      } else if (aria && !containsSecret(aria)) {
        label = tag + '[aria-label="' + clampStr(aria, 40).replace(/"/g, '\\"') + '"]';
      } else if (role && !containsSecret(role)) {
        label = tag + '[role="' + clampStr(role, 30).replace(/"/g, '\\"') + '"]';
      } else if (stableClasses.length > 0) {
        label = '.' + cssEscape(stableClasses[0]);
      }
      parts.unshift(label);
      current = pickerFrameDom.parentElement(current);
    }
    return clampStr(parts.join(' > '), BUDGET.pathMaxLength);
  }

  function buildFullPath(el) {
    var parts = [];
    var current = el;
    var root = (pickerFrameDom.ownerDocument(el) || document).documentElement;
    while (current && current.nodeType === Node.ELEMENT_NODE && current !== root && parts.length < 20) {
      parts.unshift(buildSelectorPart(current));
      current = pickerFrameDom.parentElement(current);
    }
    return clampStr(parts.join(' > '), BUDGET.pathMaxLength);
  }

  function getNearbyText(el) {
    var results = [];
    var parent = pickerFrameDom.parentElement(el);
    if (!parent) return results;

    function addSiblingText(sibling) {
      if (!sibling) return;
      var text = getBoundedText(sibling, BUDGET.nearbyTextEntryMaxLength);
      if (text) {
        results.push(clampStr(text, BUDGET.nearbyTextEntryMaxLength));
      }
    }

    var inspected = 0;
    var previous = el.previousElementSibling;
    var next = el.nextElementSibling;
    while (
      results.length < BUDGET.nearbyTextMaxEntries &&
      inspected < NEARBY_ELEMENT_SCAN_LIMIT &&
      (previous || next)
    ) {
      if (previous) {
        var previousSibling = previous;
        previous = previous.previousElementSibling;
        inspected++;
        addSiblingText(previousSibling);
      }
      if (
        next &&
        results.length < BUDGET.nearbyTextMaxEntries &&
        inspected < NEARBY_ELEMENT_SCAN_LIMIT
      ) {
        var nextSibling = next;
        next = next.nextElementSibling;
        inspected++;
        addSiblingText(nextSibling);
      }
    }
    return results;
  }

  function getAncestorPath(el) {
    var path = [];
    var current = pickerFrameDom.parentElement(el);
    var root = (pickerFrameDom.ownerDocument(el) || document).documentElement;
    while (current && current !== root && path.length < BUDGET.ancestorPathMaxEntries) {
      var tag = current.tagName.toLowerCase();
      var role = current.getAttribute('role');
      path.push(role ? tag + '[role=' + role + ']' : tag);
      current = pickerFrameDom.parentElement(current);
    }
    return path;
  }

  function getNearbyElements(el) {
    var parent = pickerFrameDom.parentElement(el);
    if (!parent) return [];
    var result = [];

    function addSibling(sibling) {
      if (!sibling) return;
      if (sibling === el) return;
      var rect = sibling.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      var label = sibling.tagName.toLowerCase();
      var stableClasses = getStableClasses(sibling, 1);
      if (stableClasses.length > 0) label += '.' + stableClasses[0];
      var text = getBoundedText(sibling, 50);
      if (text) label += ' "' + clampStr(text, 50) + '"';
      result.push(clampStr(label, BUDGET.nearbyElementMaxLength));
    }
    var inspected = 0;
    var previous = el.previousElementSibling;
    var next = el.nextElementSibling;
    while (
      result.length < BUDGET.nearbyElementsMaxEntries &&
      inspected < NEARBY_ELEMENT_SCAN_LIMIT &&
      (previous || next)
    ) {
      if (previous) {
        var previousSibling = previous;
        previous = previous.previousElementSibling;
        inspected++;
        addSibling(previousSibling);
      }
      if (
        next &&
        result.length < BUDGET.nearbyElementsMaxEntries &&
        inspected < NEARBY_ELEMENT_SCAN_LIMIT
      ) {
        var nextSibling = next;
        next = next.nextElementSibling;
        inspected++;
        addSibling(nextSibling);
      }
    }
    return result;
  }

  function isElementFixed(el) {
    var current = el;
    while (current && current !== document.body) {
      var position = window.getComputedStyle(current).position;
      if (position === 'fixed' || position === 'sticky') return true;
      // Cross into the host so a fixed web component still counts for elements inside it.
      current = composedParent(current);
    }
    return false;
  }

  function buildScopedFrameSelector(frame) {
    var parts = [];
    for (var current = frame; current; ) {
      parts.unshift(buildSelector(current));
      var root = current.getRootNode ? current.getRootNode() : null;
      current = root && root.nodeType === 11 && root.host ? root.host : null;
    }
    return parts.join(' \u2192 ');
  }

  function extractPayload(el) {
    var rect = pickerFrameDom.rect(el, document);
    if (!rect) throw new Error('Element is outside the picker viewport');
    var doc = pickerFrameDom.ownerDocument(el) || document;
    var frames = pickerFrameDom.framesTo(doc, document) || [];
    var outerFrame = frames[frames.length - 1];
    var framePath = frames.slice().reverse().map(buildScopedFrameSelector);
    var readablePath = buildReadablePath(el);
    var rawFullPath = buildFullPath(el);
    var elementPath = (readablePath ? framePath.concat(readablePath) : framePath).join(' \u2192 ');
    var fullPath = (rawFullPath ? framePath.concat(rawFullPath) : framePath).join(' \u2192 ');
    var react = bridge.getReactMetadata(el);
    return {
      page: {
        sanitizedUrl: sanitizeUrl(window.location.href),
        title: document.title || '',
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        devicePixelRatio: window.devicePixelRatio || 1,
        capturedAt: new Date().toISOString()
      },
      target: {
        tagName: el.tagName.toLowerCase(),
        selector: buildSelector(el),
        elementPath: clampStr(elementPath, BUDGET.pathMaxLength),
        fullPath: clampStr(fullPath, BUDGET.pathMaxLength),
        cssClasses: containsSecret(el.getAttribute('class') || '')
          ? '[redacted]'
          : clampStr(el.getAttribute('class') || '', BUDGET.cssClassesMaxLength),
        nearbyElements: getNearbyElements(el),
        selectedText: getSelectedText(doc) || null,
        isFixed: isElementFixed(outerFrame || el),
        reactComponents: react.reactComponents,
        sourceFile: react.sourceFile,
        textSnippet: getTextSnippet(el),
        htmlSnippet: getHtmlSnippet(el),
        attributes: getSafeAttributes(el),
        accessibility: getAccessibility(el),
        rectViewport: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height
        },
        rectPage: {
          x: rect.x + window.scrollX,
          y: rect.y + window.scrollY,
          width: rect.width,
          height: rect.height
        },
        computedStyles: getComputedStyleSubset(el)
      },
      nearbyText: getNearbyText(el),
      ancestorPath: getAncestorPath(el),
      screenshot: null
    };
  }

  // Catch selection clicks in the overlay so the page does not receive them.
  var host = document.createElement('div');
  host.id = '__element-grab-host';
  host.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:all;cursor:crosshair;';
  if (withInput) document.documentElement.appendChild(host);


  var shadow = host.attachShadow({ mode: 'closed' });

  // The top layer paints the outline above modal dialogs, popovers and fullscreen elements.
  var overlay = document.createElement('div');
  overlay.popover = 'manual';
  overlay.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;';
  shadow.appendChild(overlay);

  // A light border and dark shadow keep the outline legible on arbitrary page backgrounds.
  var highlightBox = document.createElement('div');
  highlightBox.style.cssText = 'position:fixed;border:2px solid rgba(255,255,255,0.9);border-radius:3px;pointer-events:none;transition:all 0.05s ease-out;display:none;background:rgba(255,255,255,0.08);box-shadow:0 0 0 1px rgba(0,0,0,0.3),0 2px 8px rgba(0,0,0,0.15);';
  overlay.appendChild(highlightBox);

  var hoverLabel = document.createElement('div');
  hoverLabel.style.cssText = 'position:fixed;padding:3px 8px;background:rgba(30,30,30,0.92);color:#e5e5e5;font:11px/1.4 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;border-radius:4px;pointer-events:none;white-space:nowrap;display:none;max-width:300px;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 8px rgba(0,0,0,0.3);';
  overlay.appendChild(hoverLabel);

  var currentEl = null;
  // Where Orca's annotate palette covers the page, in the page frame's pixels (see setLabelAvoidArea).
  var labelAvoidArea = null;
  var LABEL_SPACE = 28;

  function labelAvoidRect() {
    var area = labelAvoidArea;
    if (!area) return null;
    // Orca measures in its own pixels; the page's differ by its zoom (and any device emulation scale).
    var sx = window.innerWidth / area.frameWidth;
    var sy = window.innerHeight / area.frameHeight;
    return {
      left: area.x * sx - 4,
      top: area.y * sy - 4,
      right: (area.x + area.width) * sx + 4,
      bottom: (area.y + area.height) * sy + 4
    };
  }

  function labelFits(left, top, width, avoid) {
    if (top < 0 || top + LABEL_SPACE > window.innerHeight) return false;
    return !avoid || left >= avoid.right || left + width <= avoid.left || top >= avoid.bottom || top + LABEL_SPACE <= avoid.top;
  }

  // Below the element, else above it, else beside the palette, else just under it: never under the palette.
  function placeLabel(rect) {
    hoverLabel.style.maxWidth = Math.max(0, window.innerWidth - 8) + 'px';
    hoverLabel.style.boxSizing = 'border-box';
    var width = Math.min(hoverLabel.offsetWidth || 160, Math.max(0, window.innerWidth - 8));
    // Starts at the element, but never runs past the viewport's right edge.
    var left = Math.max(4, Math.min(rect.x, window.innerWidth - width - 4));
    var below = rect.bottom + 6;
    var above = rect.top - LABEL_SPACE;
    var avoid = labelAvoidRect();
    var tops = [below, above];
    for (var i = 0; i < tops.length; i++) {
      if (labelFits(left, tops[i], width, avoid)) return { left: left, top: tops[i] };
    }
    var fallbackTop = below + LABEL_SPACE > window.innerHeight ? above : below;
    fallbackTop = Math.min(Math.max(0, fallbackTop), window.innerHeight - LABEL_SPACE);
    if (avoid) {
      var besideLefts = [avoid.right, avoid.left - width];
      for (var j = 0; j < besideLefts.length; j++) {
        var besideLeft = besideLefts[j];
        if (besideLeft >= 4 && besideLeft + width <= window.innerWidth - 4 && labelFits(besideLeft, fallbackTop, width, avoid)) {
          return { left: besideLeft, top: fallbackTop };
        }
      }
      var under = Math.min(avoid.bottom, window.innerHeight - LABEL_SPACE);
      if (labelFits(left, under, width, avoid)) return { left: left, top: under };
    }
    return { left: left, top: fallbackTop };
  }

  var NAV_SKIP_TAGS = { HTML: 1, BODY: 1, HEAD: 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, META: 1 };
  var NAV_POINTER_THRESHOLD_SQ = 36;
  var navActive = false;
  var navPointerAnchor = null;
  var navDescentHistory = [];

  function isSelectableNavEl(el) {
    if (!el || !pickerFrameDom.isConnected(el) || el.nodeType !== 1) return false;
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (NAV_SKIP_TAGS[tag]) return false;
    if (el.id === '__element-grab-host' || bridge.isOwnElement(el)) return false;
    return true;
  }

  function hasVisibleNavBox(el) {
    try {
      var r = el.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    } catch (e) {
      return false;
    }
  }

  function findFirstSelectableChild(el) {
    var lists = [];
    try {
      var shadow = pickerFrameDom.shadowRoot(el);
      if (shadow && shadow.children && shadow.children.length > 0) {
        lists.push(shadow.children);
      }
    } catch (e) {}
    if (el.children) lists.push(el.children);
    var fallback = null;
    for (var l = 0; l < lists.length; l++) {
      var list = lists[l];
      for (var i = 0; i < list.length; i++) {
        var child = list[i];
        if (!isSelectableNavEl(child)) continue;
        if (!fallback) fallback = child;
        if (hasVisibleNavBox(child)) return child;
      }
    }
    return fallback;
  }

  function findSelectableSibling(el, dir) {
    var cursor = dir === 'left' ? el.previousElementSibling : el.nextElementSibling;
    var fallback = null;
    while (cursor) {
      if (isSelectableNavEl(cursor)) {
        if (!fallback) fallback = cursor;
        if (hasVisibleNavBox(cursor)) return cursor;
      }
      cursor = dir === 'left' ? cursor.previousElementSibling : cursor.nextElementSibling;
    }
    return fallback;
  }

  function resetDomNav() {
    navActive = false;
    navPointerAnchor = null;
    navDescentHistory = [];
  }

  function stepDomNav(direction, seedEl) {
    var base = (currentEl && isSelectableNavEl(currentEl)) ? currentEl : (isSelectableNavEl(seedEl) ? seedEl : null);
    if (!base) return null;
    var next = null;
    if (direction === 'up') {
      var parent = composedParent(base);
      while (parent && !isSelectableNavEl(parent)) {
        var parentDoc = pickerFrameDom.ownerDocument(parent);
        if (parentDoc && (parent === parentDoc.body || parent === parentDoc.documentElement)) {
          parent = null;
          break;
        }
        parent = composedParent(parent);
      }
      if (parent) {
        if (navDescentHistory.length >= 64) navDescentHistory.shift();
        navDescentHistory.push(base);
        next = parent;
      }
    } else if (direction === 'down') {
      while (navDescentHistory.length > 0) {
        var remembered = navDescentHistory.pop();
        if (isSelectableNavEl(remembered) && composedParent(remembered) === base) {
          next = remembered;
          break;
        }
      }
      if (!next) next = findFirstSelectableChild(base);
    } else if (direction === 'left' || direction === 'right') {
      next = findSelectableSibling(base, direction);
      if (next) navDescentHistory = [];
    }
    if (!navActive && lastPointer) {
      navPointerAnchor = { x: lastPointer.x, y: lastPointer.y };
    }
    navActive = true;
    return next || base;
  }

  function isGuestTypingFocus() {
    var active = document.activeElement;
    try {
      while (active && active.shadowRoot && active.shadowRoot.activeElement) {
        active = active.shadowRoot.activeElement;
      }
    } catch (e) {}
    if (!active) return false;
    if (active.isContentEditable) return true;
    var tag = active.tagName || '';
    if (/^(TEXTAREA|SELECT|IFRAME|FRAME|OBJECT|EMBED)$/.test(tag)) return true;
    if (tag === 'INPUT') {
      var type = (active.type || '').toLowerCase();
      return ['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'file', 'color', 'range', 'hidden'].indexOf(type) === -1;
    }
    return false;
  }

  function onOverlayKeyDown(e) {
    if (!e.isTrusted || e.isComposing || e.keyCode === 229 || isGuestTypingFocus()) return;
    // Keys typed into the extension's own UI belong to it (Orca's palette is outside the page).
    if (isOwnEventTarget(e)) return;
    var key = e.key;
    if ((key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var dir = key === 'ArrowUp' ? 'up' : key === 'ArrowDown' ? 'down' : key === 'ArrowLeft' ? 'left' : 'right';
      var seed = currentEl || (lastPointer ? hitAt(lastPointer.x, lastPointer.y) : null);
      var target = stepDomNav(dir, seed);
      if (target) {
        e.preventDefault();
        e.stopImmediatePropagation();
        updateHighlight(target);
      }
      return;
    }
    if (key === 'Enter' && !e.altKey && currentEl && isSelectableNavEl(currentEl)) {
      var keyboardPick = { type: 'click', clientX: lastPointer ? lastPointer.x : 0, clientY: lastPointer ? lastPointer.y : 0, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, __orcaKeyboardPick: true };
      if (grab.handlePickEvent(keyboardPick)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
  }

  function updateHighlight(el, boundsCache) {
    var doc = el ? pickerFrameDom.ownerDocument(el) : null;
    var rect = el && doc && el !== doc.documentElement && el !== doc.body
      ? pickerFrameDom.rect(el, document, 'visible', boundsCache)
      : null;
    if (!rect) {
      highlightBox.style.display = 'none';
      hoverLabel.style.display = 'none';
      currentEl = null;
      return;
    }
    currentEl = el;
    highlightBox.style.left = rect.x + 'px';
    highlightBox.style.top = rect.y + 'px';
    highlightBox.style.width = rect.width + 'px';
    highlightBox.style.height = rect.height + 'px';
    highlightBox.style.display = 'block';

    var tag = el.tagName.toLowerCase();
    var role = el.getAttribute('role');
    var text = getBoundedText(el, 40);
    if (text.length > 40) text = sliceCodeUnits(text, 37) + '...';
    var w = Math.round(rect.width);
    var h = Math.round(rect.height);
    var parts = [tag];
    if (role) parts.push('role=' + role);
    if (text) parts.push('"' + text + '"');
    parts.push(w + 'x' + h);
    hoverLabel.textContent = parts.join('  ');
    // Shown before placing, so its width is measurable.
    hoverLabel.style.display = 'block';
    var place = placeLabel(rect);
    hoverLabel.style.left = place.left + 'px';
    hoverLabel.style.top = place.top + 'px';
  }

  var lastPointer = null;
  var hoverMarked = null;
  var hoverFrame = 0;
  function hitAt(x, y, boundsCache) {
    // Exclude the overlay from hit testing to find the page element underneath.
    var previous = host.style.pointerEvents;
    host.style.pointerEvents = 'none';
    try {
      return pickerFrameDom.hit(document, x, y, boundsCache);
    } finally {
      host.style.pointerEvents = previous;
    }
  }
  // Extension addition: a frame the picker cannot see into (an opaque origin) is resolved by the
  // caller, which outlines the element inside it with showDelegatedHighlight. Not a pick target.
  function highlightHit(x, y, boundsCache) {
    var el = hitAt(x, y, boundsCache);
    if (el && bridge.delegateHit && bridge.delegateHit(el, x, y)) {
      currentEl = null;
      return;
    }
    updateHighlight(el, boundsCache);
  }
  // The outline follows a frame later; a pick or hover read hit-tests now, like the preload's trusted pointer.
  function settleHover() {
    if (navActive && currentEl && isSelectableNavEl(currentEl)) {
      updateHighlight(currentEl);
      return;
    }
    if (!lastPointer) return;
    var boundsCache = new Map();
    highlightHit(lastPointer.x, lastPointer.y, boundsCache);
  }

  // The extension's UI shares this document: input aimed at it is not a pick or a hover.
  // The picker's own host takes every page press and move, so it is never "own UI" here.
  function isOwnEventTarget(e) {
    var target = e.target;
    return Boolean(target && target !== host && target.nodeType === 1 && bridge.isOwnElement(target));
  }

  function onPointerMove(e) {
    // Over the extension's UI the pointer has left the page, as it leaves Orca's guest.
    if (isOwnEventTarget(e)) return;
    lastPointer = { x: e.clientX, y: e.clientY };
    if (navActive) {
      if (navPointerAnchor) {
        var dx = e.clientX - navPointerAnchor.x;
        var dy = e.clientY - navPointerAnchor.y;
        if (dx * dx + dy * dy < NAV_POINTER_THRESHOLD_SQ) return;
      }
      resetDomNav();
    }
    if (!hoverFrame) {
      hoverFrame = requestAnimationFrame(function() {
        hoverFrame = 0;
        if (navActive || !lastPointer) return;
        var boundsCache = new Map();
        highlightHit(lastPointer.x, lastPointer.y, boundsCache);
      });
    }
  }

  // Later top-layer content stacks above the outline until it is shown again.
  function raiseOverlay(e) {
    if (e.type === 'toggle' && e.newState !== 'open') return;
    overlay.hidePopover();
    overlay.showPopover();
  }

  // Top-layer content covers the host and a modal dialog makes it inert, so the page gets that input directly.
  var PRESS_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'auxclick', 'click', 'contextmenu'];
  function onPress(e) {
    // Page-scripted clicks and keyboard activation (click detail 0, contextmenu button -1) keep their default.
    if (!e.isTrusted || (e.type === 'click' && e.detail === 0) || (e.type === 'contextmenu' && e.button === -1)) return;
    if (isOwnEventTarget(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click' || e.type === 'contextmenu') grab.handlePickEvent(e);
  }

  function stopPointerInput() {
    if (hoverFrame) {
      cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
    }
    window.removeEventListener('mousemove', onPointerMove, true);
    window.removeEventListener('keydown', onOverlayKeyDown, true);
    PRESS_EVENTS.forEach(function(type) { window.removeEventListener(type, onPress, true); });
  }

  if (withInput) {
  overlay.showPopover();
  window.addEventListener('toggle', raiseOverlay, true);
  window.addEventListener('fullscreenchange', raiseOverlay, true);
  window.addEventListener('mousemove', onPointerMove, true);
  window.addEventListener('keydown', onOverlayKeyDown, true);
  PRESS_EVENTS.forEach(function(type) { window.addEventListener(type, onPress, true); });
  }

  var selectedAttribute = "data-element-grab-selected";
  var selectedEl = null;
  var selectedValue = null;
  var previousSelectedValue = null;
  var frozenFrame = 0;
  var stopWatchingSelection = null;

  function refreshFrozenHighlight() {
    frozenFrame = 0;
    if (selectedEl && pickerFrameDom.isConnected(selectedEl)) {
      updateHighlight(selectedEl);
    } else {
      highlightBox.style.display = 'none';
      hoverLabel.style.display = 'none';
    }
  }

  function scheduleFrozenHighlight() {
    if (!frozenFrame) frozenFrame = requestAnimationFrame(refreshFrozenHighlight);
  }

  function stopTrackingSelection() {
    if (stopWatchingSelection) stopWatchingSelection();
    stopWatchingSelection = null;
    if (frozenFrame) cancelAnimationFrame(frozenFrame);
    frozenFrame = 0;
    if (selectedEl) {
      try {
        if (selectedEl.getAttribute(selectedAttribute) === selectedValue) {
          if (previousSelectedValue === null) selectedEl.removeAttribute(selectedAttribute);
          else selectedEl.setAttribute(selectedAttribute, previousSelectedValue);
        }
      } catch(e) {}
    }
    selectedEl = null;
    selectedValue = null;
    previousSelectedValue = null;
  }

  var tempAdditiveMark = null;
  function clearTempAdditiveMark() {
    if (!tempAdditiveMark) return;
    try {
      if (tempAdditiveMark.el.getAttribute(selectedAttribute) === tempAdditiveMark.value) {
        if (tempAdditiveMark.prev === null) tempAdditiveMark.el.removeAttribute(selectedAttribute);
        else tempAdditiveMark.el.setAttribute(selectedAttribute, tempAdditiveMark.prev);
      }
    } catch (e) {}
    tempAdditiveMark = null;
  }

  function applyFrozenSelection(el, selectionId) {
    stopTrackingSelection();
    selectedEl = el;
    if (!selectedEl) return;
    previousSelectedValue = selectedEl.getAttribute(selectedAttribute);
    selectedValue = selectionId;
    selectedEl.setAttribute(selectedAttribute, selectionId);
    highlightBox.style.transition = 'none';
    stopWatchingSelection = pickerFrameDom.observe(selectedEl, document, scheduleFrozenHighlight);
  }

    function pickControl(element, payload, contextMenu, additive) {
    var original = new WeakRef(element);
    var initialDoc = pickerFrameDom.ownerDocument(element);
    var originalDocument = initialDoc ? new WeakRef(initialDoc) : null;
    var response = { payload: payload, contextMenu: contextMenu, additive: Boolean(additive) };
    var hidden = null;
    function isOriginalPresent(target) {
      var owner = originalDocument ? originalDocument.deref() : null;
      return Boolean(
        target &&
        owner &&
        pickerFrameDom.isConnected(target) &&
        pickerFrameDom.ownerDocument(target) === owner &&
        pickerFrameDom.framesTo(owner, document)
      );
    }
    function snapshot() {
      var target = original.deref();
      if (!isOriginalPresent(target)) return false;
      var rect = pickerFrameDom.rect(target, document);
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height, viewportWidth: window.innerWidth } : false;
    }
    return function(action, id) {
      if (action === 'payload') { var result = response; response = null; return result; }
      if (action === 'present') {
        return isOriginalPresent(original.deref());
      }
      if (action === 'snapshot') return snapshot();
      if (action === 'hide') {
        var rect = snapshot();
        if (!rect || hidden) return false;
        var nodes = [host].concat(Array.from(bridge.overlayNodes()).filter(function(node) { return node !== host; }));
        hidden = { id: id, nodes: nodes.map(function(node) { return { node: node, display: node.style.display }; }) };
        hidden.nodes.forEach(function(item) { item.node.style.display = 'none'; });
        return rect;
      }
      if (action === 'restore' && hidden && hidden.id === id) {
        hidden.nodes.forEach(function(item) { item.node.style.display = item.display; });
        hidden = null;
        return true;
      }
      return false;
    };
  }

  var MAX_QUEUED_ADDITIVE_PICKS = 16;
  var pendingAdditivePicks = [];
  var hasAdditivePick = false;

  // Never published on window: page code cannot swap the picker, its pick or its cleanup.
  var grab = {
    // Orca's palette moved, resized or closed: re-place the label for the hovered element.
    setLabelAvoidArea: function(area) {
      labelAvoidArea = area;
      if (currentEl && selectedEl === null) updateHighlight(currentEl);
    },
    // Release pointer events while preserving the selection outline for the copy menu.
    freezeHighlight: function(selectionId) {
      pendingAdditivePicks = [];
      hasAdditivePick = false;
      stopPointerInput();
      host.style.pointerEvents = 'none';
      host.style.cursor = 'default';
      applyFrozenSelection(currentEl, selectionId);
    },
    // Routes live clicks and queues rapid additive clicks arriving between awaitClick round-trips.
    handlePickEvent: function(e) {
      if (grab.onPick) {
        grab.onPick(e);
        return true;
      }
      if (selectedEl !== null || !hasAdditivePick || e.type !== 'click' || !(e.shiftKey || e.metaKey || e.ctrlKey)) {
        return false;
      }
      if (!e.__orcaKeyboardPick) lastPointer = { x: e.clientX, y: e.clientY };
      settleHover();
      if (currentEl && isSelectableNavEl(currentEl) && pendingAdditivePicks.length < MAX_QUEUED_ADDITIVE_PICKS) {
        pendingAdditivePicks.push(currentEl);
      }
      return true;
    },
    // Set by awaitClick to receive the next pick.
    onPick: null,
    cancelAwait: null,
    cleanup: function() {
      pendingAdditivePicks = [];
      hasAdditivePick = false;
      stopPointerInput();
      window.removeEventListener('toggle', raiseOverlay, true);
      window.removeEventListener('fullscreenchange', raiseOverlay, true);
      clearTempAdditiveMark();
      stopTrackingSelection();
      resetDomNav();
      currentEl = null;
      if (hoverMarked) {
        try { hoverMarked.removeAttribute("data-element-grab-hover"); } catch(e) {}
      }
      hoverMarked = null;
      try { host.remove(); } catch(e) {}
    }
  };

  function resolveElementPick(el, isContext, isAdditive, resolve, reject) {
    var payload;
    try {
      payload = extractPayload(el);
    } catch (error) {
      grab.cleanup();
      reject(error instanceof Error ? error : new Error('Failed to extract element context'));
      return;
    }
    var control = pickControl(el, payload, isContext, isAdditive);
    if (isAdditive) {
      hasAdditivePick = true;
      clearTempAdditiveMark();
      tempAdditiveMark = { el: el, value: payload.page.capturedAt, prev: el.getAttribute(selectedAttribute) };
      el.setAttribute(selectedAttribute, payload.page.capturedAt);
    } else {
      grab.freezeHighlight(payload.page.capturedAt);
    }
    resolve(control);
  }

  var awaitCount = 0;
  // Resolves with the pick's private control, or a cancellation marker.
  function awaitClick() {
    if (grab.cancelAwait) grab.cancelAwait(false);
    return new Promise(function(resolve, reject) {
      while (pendingAdditivePicks.length > 0) {
        var queuedEl = pendingAdditivePicks.shift();
        if (queuedEl && isSelectableNavEl(queuedEl)) {
          currentEl = queuedEl;
          updateHighlight(queuedEl);
          resolveElementPick(queuedEl, false, true, resolve, reject);
          return;
        }
      }
      grab.onPick = function(e) {
        grab.onPick = null;
        grab.cancelAwait = null;
        host.removeAttribute('data-element-grab-awaiting');
        if (!e.__orcaKeyboardPick) lastPointer = { x: e.clientX, y: e.clientY };
        settleHover();
        var el = currentEl;
        if (!el) {
          grab.cleanup();
          resolve({ __orcaCancelled: true });
          return;
        }
        var isContext = e.type === 'contextmenu';
        var isAdditive = !isContext && Boolean(e.shiftKey || e.metaKey || e.ctrlKey);
        resolveElementPick(el, isContext, isAdditive, resolve, reject);
      };
      grab.cancelAwait = function(removeOverlay) {
        grab.onPick = null;
        grab.cancelAwait = null;
        host.removeAttribute('data-element-grab-awaiting');
        if (removeOverlay !== false) grab.cleanup();
        resolve({ __orcaCancelled: true, __orcaPreserveOverlay: removeOverlay === false });
      };
      // Observable readiness for automation; not an authority for anything.
      host.setAttribute('data-element-grab-awaiting', String(++awaitCount));
    });
  }

  function control(action, argument) {
    if (action === 'teardown') {
      if (grab.cancelAwait) grab.cancelAwait();
      else grab.cleanup();
      return !host.isConnected;
    }
    // An async function returns an intrinsic Promise even when the page replaces global Promise.
    if (action === 'awaitClick') return (async function() { return await awaitClick(); })();
    if (action === 'cancelAwait') {
      if (grab.cancelAwait) grab.cancelAwait(argument);
      return true;
    }
    if (action === 'extractHover') {
      settleHover();
      if (!currentEl) return null;
      try {
        var hoverPayload = extractPayload(currentEl);
        // Names the described element, so the preload pairs this payload only with the node it hit itself.
        if (hoverMarked && hoverMarked !== currentEl) hoverMarked.removeAttribute("data-element-grab-hover");
        currentEl.setAttribute("data-element-grab-hover", hoverPayload.page.capturedAt);
        hoverMarked = currentEl;
        return pickControl(currentEl, hoverPayload, false);
      } catch (e) {
        return null;
      }
    }
    if (action === 'navigateDom') {
      var seedEl = selectedEl || currentEl || (lastPointer ? hitAt(lastPointer.x, lastPointer.y) : null) || (tempAdditiveMark ? tempAdditiveMark.el : null);
      var stepped = stepDomNav(argument, seedEl);
      if (!stepped) return null;
      updateHighlight(stepped);
      try {
        var navPayload = extractPayload(stepped);
        if (hoverMarked && hoverMarked !== stepped) hoverMarked.removeAttribute("data-element-grab-hover");
        stepped.setAttribute("data-element-grab-hover", navPayload.page.capturedAt);
        hoverMarked = stepped;
        if (selectedEl !== null) applyFrozenSelection(stepped, navPayload.page.capturedAt);
        return pickControl(stepped, navPayload, false, false);
      } catch (e) {
        return null;
      }
    }
    if (action === 'setLabelAvoidArea') {
      grab.setLabelAvoidArea(argument);
      return true;
    }
    return false;
  }

  // Extension addition for frame delegation: the hover label upstream's updateHighlight shows.
  function describeElement(el) {
    var rect = pickerFrameDom.rect(el, document, 'visible');
    if (!rect) return null;
    var tag = el.tagName.toLowerCase();
    var role = el.getAttribute('role');
    var text = getBoundedText(el, 40);
    if (text.length > 40) text = sliceCodeUnits(text, 37) + '...';
    var parts = [tag];
    if (role) parts.push('role=' + role);
    if (text) parts.push('"' + text + '"');
    parts.push(Math.round(rect.width) + 'x' + Math.round(rect.height));
    return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, label: parts.join('  ') };
  }

  // Extension addition for frame delegation: outline a box the caller measured inside a frame
  // (null hides it). Clears the hovered element, so the caller owns the target meanwhile.
  function showDelegatedHighlight(rect, label) {
    currentEl = null;
    if (!rect) {
      highlightBox.style.display = 'none';
      hoverLabel.style.display = 'none';
      return;
    }
    highlightBox.style.left = rect.x + 'px';
    highlightBox.style.top = rect.y + 'px';
    highlightBox.style.width = rect.width + 'px';
    highlightBox.style.height = rect.height + 'px';
    highlightBox.style.display = 'block';
    hoverLabel.textContent = label;
    hoverLabel.style.display = 'block';
    var place = placeLabel({ x: rect.x, top: rect.y, bottom: rect.y + rect.height });
    hoverLabel.style.left = place.left + 'px';
    hoverLabel.style.top = place.top + 'px';
  }

  if (!withInput) return { extractPayload: extractPayload, describeElement: describeElement };

  // Upstream evaluates to `control`; the extension also needs the element its overlay sits in, the
  // raw extractor (the same one every pick and hover read uses) and the frame-delegation hooks.
  return {
    host: host,
    control: control,
    extractPayload: extractPayload,
    describeElement: describeElement,
    showDelegatedHighlight: showDelegatedHighlight,
    // Outline `el` as a hover would (a frame nobody answered for).
    highlightElement: function(el) { updateHighlight(el); },
    // Freeze as a pick does, keeping a delegated outline: pointer input stops until teardown.
    freezeHighlight: function(selectionId) { grab.freezeHighlight(selectionId); }
  };
}
