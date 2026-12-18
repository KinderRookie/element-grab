// Generated from Orca (MIT, (c) 2026 Lovecast Inc.) at 7922f6f:
// buildBrowserAnnotationViewportBridgeScript in src/shared/browser-annotation-viewport-bridge.ts
// (ported from src/shared/browser/annotations/browser-annotation-viewport-bridge.ts).
// Orca evaluates that script string in an isolated world of the guest; an MV3 content script
// cannot eval, so the same script is generated here as a function. Changes from upstream:
//  - the JSON-inlined options are read from `options` instead
//  - the viewport report goes to `emit(message)` instead of console.debug (which Orca's main
//    process reads off the guest's console)
// Regenerate after changing the TS builder: build it with sentinel values and substitute them
// (see the parity-update plan). Do not edit by hand.
/* eslint-disable */
// @ts-nocheck

export function runAnnotationViewportBridge(options, emit) {
  return (() => {
  'use strict';

  const enabled = options.enabled;
  const emitViewportMessages = options.emitViewport;
  const markers = options.markers;
  const selectionId = (options.selectionId ?? null);
  const token = options.token;
  const prefix = "__orca_annotation_viewport__:";
  const stateKey = '__orcaBrowserAnnotationViewportBridge';
  const hostAttribute = 'data-orca-browser-annotation-overlay';
  const selectedAttribute = "data-element-grab-selected";
  const markerSize = 24;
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


  const removeOverlay = (state) => {
    if (state && state.host && state.host.parentNode) {
      state.host.parentNode.removeChild(state.host);
    }
  };

  const cleanup = (state) => {
    if (!state) return;
    if (state.raf) {
      cancelAnimationFrame(state.raf);
    }
    if (state.requestUpdate) {
      window.removeEventListener('scroll', state.requestUpdate, true);
      document.removeEventListener('scroll', state.requestUpdate, true);
      window.removeEventListener('resize', state.requestUpdate, true);
    }
    if (state.onBeforeUnload) {
      window.removeEventListener('beforeunload', state.onBeforeUnload);
    }
    state.stopWatchingTarget?.();
    state.targetWatch?.stop();
    removeOverlay(state);
  };

  const findMarked = (root, id) =>
    Array.from(root.querySelectorAll('[' + selectedAttribute + ']')).filter(
      (candidate) => candidate.getAttribute(selectedAttribute) === id
    );

  const findMarkedInDescendants = (root, id, framesOnly) => {
    const found = [];
    // Fast path: inspect reachable light-DOM iframes without scanning all DOM nodes.
    const frameDocs = [root];
    const seenDocs = new Set([root]);
    while (frameDocs.length > 0 && found.length < 2) {
      const doc = frameDocs.pop();
      if (doc !== root) {
        found.push(...findMarked(doc, id).slice(0, 2 - found.length));
        if (found.length >= 2) return found;
      }
      for (const frame of doc.querySelectorAll('iframe, frame')) {
        const child = pickerFrameDom.childDocument(frame);
        if (child && !seenDocs.has(child)) {
          seenDocs.add(child);
          frameDocs.push(child);
        }
      }
    }
    if (found.length > 0 || framesOnly) return found;
    // Fallback for targets inside open shadow roots (or iframes nested inside shadow roots).
    const pending = Array.from(seenDocs);
    const seenScopes = new Set(pending);
    while (pending.length > 0 && found.length < 2) {
      const scope = pending.pop();
      const ownerDoc = scope.nodeType === 9 ? scope : pickerFrameDom.ownerDocument(scope) || document;
      const walker = ownerDoc.createTreeWalker(scope, 1);
      for (let el = walker.nextNode(); el && found.length < 2; el = walker.nextNode()) {
        const shadow = pickerFrameDom.shadowRoot(el);
        if (shadow && !seenScopes.has(shadow)) {
          seenScopes.add(shadow);
          found.push(...findMarked(shadow, id).slice(0, 2 - found.length));
          if (found.length >= 2) break;
          pending.push(shadow);
        }
        const child = pickerFrameDom.childDocument(el);
        if (child && !seenScopes.has(child)) {
          seenScopes.add(child);
          found.push(...findMarked(child, id).slice(0, 2 - found.length));
          if (found.length >= 2) break;
          pending.push(child);
        }
      }
    }
    return found;
  };


  const markerTargets =
    globalThis.__orcaBrowserAnnotationTargets ||
    (globalThis.__orcaBrowserAnnotationTargets = new Map());
  const liveTargetIds = new Set(markers.map((marker) => marker.targetId));
  if (selectionId) liveTargetIds.add(selectionId);
  markerTargets.forEach((_, id) => {
    if (!liveTargetIds.has(id)) markerTargets.delete(id);
  });

  const establishesContainingBlock = (style) =>
    [style.transform, style.perspective, style.filter].some((value) => value && value !== 'none') ||
    /paint|layout|strict|content/.test(style.contain || '');

  // Styles are cached for one sync so elements sharing ancestors read each ancestor once.
  const readClipStyle = (styles, view, node) => {
    let style = styles.get(node);
    if (!style) {
      const computed = view.getComputedStyle(node);
      style = {
        position: computed.position,
        boxless: computed.display === 'contents',
        // The top layer paints above every ancestor, so no ancestor overflow clips it.
        topLayer: Element.prototype.matches.call(node, ':modal, :popover-open, :fullscreen'),
        containsFixed: establishesContainingBlock(computed),
        x: Boolean(computed.overflowX) && computed.overflowX !== 'visible',
        y: Boolean(computed.overflowY) && computed.overflowY !== 'visible'
      };
      styles.set(node, style);
    }
    return style;
  };

  // Overflow ancestors on the containing-block chain of the element and of each frame holding it;
  // the root and body clip through the viewport, which positionMarkers already checks.
  const clipAncestors = (element, frames, styles) => {
    const clips = [];
    pickerFrameDom.eachSafe([element, ...frames], (start) => {
      const doc = pickerFrameDom.ownerDocument(start);
      const view = doc && doc.defaultView;
      if (!view) return;
      const startStyle = readClipStyle(styles, view, start);
      if (startStyle.topLayer) return;
      let position = startStyle.position;
      for (let node = pickerFrameDom.parent(start); node; node = pickerFrameDom.parent(node)) {
        if (node === doc.body || node === doc.documentElement) return;
        const style = readClipStyle(styles, view, node);
        // display: contents has no box, so it neither clips nor contains.
        const skipped =
          style.boxless ||
          (position === 'fixed' && !style.containsFixed) ||
          (position === 'absolute' && !style.containsFixed && style.position === 'static');
        if (!skipped) {
          if (style.x || style.y) clips.push({ element: node, x: style.x, y: style.y });
          position = style.position;
        }
        if (style.topLayer) return;
      }
    });
    return clips;
  };

  // One listener per window, frame and shadow root and one ResizeObserver for every badge,
  // counted so a target is released when its last element stops being watched.
  const createTargetWatch = (refresh) => {
    const boxObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(refresh) : null;
    const boxCounts = new Map();
    const listenerCounts = new Map();
    const countsFor = (type, capture) => {
      const key = type + (capture ? ':capture' : '');
      if (!listenerCounts.has(key)) listenerCounts.set(key, new Map());
      return listenerCounts.get(key);
    };
    const retain = (counts, target, delta, attach, detach) => {
      const count = (counts.get(target) || 0) + delta;
      if (count > 0) counts.set(target, count);
      else counts.delete(target);
      if (delta > 0 && count === 1) attach();
      if (count === 0) detach();
    };
    const entries = new Map();
    const apply = (entry, delta) => {
      pickerFrameDom.eachSafe(entry.boxes, (box) =>
        retain(
          boxCounts,
          box,
          delta,
          () => boxObserver?.observe(box, { box: 'border-box' }),
          () => boxObserver?.unobserve(box)
        )
      );
      pickerFrameDom.eachSafe(entry.listeners, ([target, type, capture]) =>
        retain(
          countsFor(type, capture),
          target,
          delta,
          () => target.addEventListener(type, refresh, capture),
          () => target.removeEventListener(type, refresh, capture)
        )
      );
    };
    return {
      entries,
      sync: (elements) => {
        entries.forEach((entry, element) => {
          if (elements.has(element)) return;
          apply(entry, -1);
          entries.delete(element);
        });
        const styles = new Map();
        elements.forEach((element) => {
          if (entries.has(element)) return;
          const { frames, boxes, listeners } = pickerFrameDom.watchTargets(element, document);
          const entry = { boxes, listeners, clips: clipAncestors(element, frames, styles) };
          entries.set(element, entry);
          apply(entry, 1);
        });
      },
      stop: () => {
        entries.forEach((entry) => apply(entry, -1));
        entries.clear();
        boxObserver?.disconnect();
      }
    };
  };

  // Each new multi-select pick is searched once; shadow roots are skipped so a pick never walks the DOM.
  const watchMarkerTargets = (state) => {
    const watched = new Set();
    state.markers.forEach((marker) => {
      const id = marker.targetId;
      if (!id) return;
      if (marker.kind === 'selection' && !markerTargets.has(id)) {
        let found = findMarked(document, id);
        if (found.length === 0) found = findMarkedInDescendants(document, id, true);
        markerTargets.set(id, found.length === 1 ? found[0] : null);
      }
      const element = markerTargets.get(id);
      if (element) watched.add(element);
    });
    state.targetWatch.sync(watched);
  };

  const clipRect = (rect, clips, pass) => {
    let { left, top, right, bottom } = rect;
    clips.forEach((clip) => {
      if (!pass.clipBoxes.has(clip.element)) {
        pass.clipBoxes.set(
          clip.element,
          pickerFrameDom.rect(clip.element, document, 'edge', pass.boundsCache)
        );
      }
      const box = pass.clipBoxes.get(clip.element);
      if (!box) return;
      if (clip.x) {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (clip.y) {
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    });
    return right < left || bottom < top ? null : new DOMRect(left, top, right - left, bottom - top);
  };

  // Null hides the badge (scrolled out of its frame or container, or no box); undefined means the
  // element is gone, so the badge falls back to its captured position.
  const readMarkerTarget = (state, marker, pass) => {
    const target = marker.targetId ? markerTargets.get(marker.targetId) : null;
    if (!target) return undefined;
    const rect = pickerFrameDom.rect(target, document, 'visible', pass.boundsCache);
    const entry = state.targetWatch.entries.get(target);
    const clipped = rect && entry ? clipRect(rect, entry.clips, pass) : rect;
    if (clipped) return clipped.width > 0 || clipped.height > 0 ? clipped : null;
    if (
      rect ||
      (pickerFrameDom.isConnected(target) &&
        pickerFrameDom.framesTo(pickerFrameDom.ownerDocument(target), document))
    ) {
      return null;
    }
    // Release a removed element (or a navigated frame's document) instead of pinning it.
    markerTargets.set(marker.targetId, null);
    pass.released = true;
    return undefined;
  };

  // Measure every live target before writing styles so a pass forces at most one layout.
  const readMarkerTargets = (state) => {
    const pass = { boundsCache: new Map(), clipBoxes: new Map(), released: false };
    const rects = state.markers.map((marker) => readMarkerTarget(state, marker, pass));
    if (pass.released) watchMarkerTargets(state);
    return rects;
  };


  const existing = globalThis[stateKey];
  if (!enabled) {
    cleanup(existing);
    delete globalThis[stateKey];
    return true;
  }

  const toNumber = (value, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

  const readViewport = () => ({
    scrollX: toNumber(window.scrollX, toNumber(window.pageXOffset, 0)),
    scrollY: toNumber(window.scrollY, toNumber(window.pageYOffset, 0))
  });

  // Why: the card must follow the element itself, not a click-time copy; the grab overlay
  // marks it in the shared DOM because this world cannot see the page's objects.
  const trackTarget = (state) => {
    const current = state.target;
    let next = null;
    if (emitViewportMessages && selectionId) {
      let found = findMarked(document, selectionId);
      if (found.length === 0) {
        // The marker is set before the selection reaches this bridge, so one shadow walk per selection suffices.
        const keep =
          current &&
          pickerFrameDom.isConnected(current) &&
          current.getAttribute(selectedAttribute) === selectionId &&
          pickerFrameDom.framesTo(pickerFrameDom.ownerDocument(current), document);
        if (keep) found = [current];
        else if (state.searchedSelectionId !== selectionId) {
          state.searchedSelectionId = selectionId;
          found = findMarkedInDescendants(document, selectionId);
        }
      }
      next = found.length === 1 ? found[0] : null;
      // The tag leaves with the pick, so the saved badge keeps the element from here.
      if (next) markerTargets.set(selectionId, next);
    }
    if (next !== current) {
      state.target = next;
      state.stopWatchingTarget?.();
      state.stopWatchingTarget = next ? pickerFrameDom.observe(next, document, () => state.requestUpdate()) : null;
    }
    return next;
  };

  const readTarget = (target) => {
    const rect = target && pickerFrameDom.rect(target, document, 'edge');
    return rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  };

  const emitViewport = (state) => {
    const target = trackTarget(state);
    if (!emitViewportMessages) return;
    try {
      const report = readViewport();
      report.viewportWidth = toNumber(window.innerWidth, 0);
      report.target = readTarget(target);
      emit(prefix + token + ':' + JSON.stringify(report));
    } catch (e) {}
  };

  const getRoot = () => document.body || document.documentElement;

  const ensureOverlay = (state) => {
    if (state.host && state.shadowRoot) {
      return state.shadowRoot;
    }
    const root = getRoot();
    if (!root) return null;
    const host = document.createElement('div');
    host.setAttribute(hostAttribute, '');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;contain:layout style paint;overflow:hidden;';
    const shadowRoot = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = '.marker{box-sizing:border-box;position:absolute;left:0;top:0;min-width:24px;height:24px;padding:0 5px;display:flex;align-items:center;justify-content:center;border-radius:9999px;border:1px solid rgba(255,255,255,0.95);background:#2563eb;color:#fff;font:600 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 10px 24px rgba(0,0,0,.18);will-change:transform;pointer-events:none;user-select:none;}.selection-box{box-sizing:border-box;position:absolute;left:0;top:0;border:2px solid #2563eb;border-radius:4px;background:rgba(37,99,235,0.12);box-shadow:0 0 0 1px rgba(255,255,255,0.8);will-change:transform;pointer-events:none;}.selection-badge{box-sizing:border-box;position:absolute;left:-2px;top:-20px;min-width:18px;height:18px;padding:0 5px;display:flex;align-items:center;justify-content:center;border-radius:9999px;background:#2563eb;color:#fff;font:600 10px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.22);user-select:none;}';
    shadowRoot.appendChild(style);
    root.appendChild(host);
    state.host = host;
    state.shadowRoot = shadowRoot;
    return shadowRoot;
  };

  const updateMarkers = (state, nextMarkers) => {
    state.markers = Array.isArray(nextMarkers) ? nextMarkers : [];
    watchMarkerTargets(state);
    if (state.markers.length === 0) {
      removeOverlay(state);
      state.host = null;
      state.shadowRoot = null;
      state.markerElements = new Map();
      return;
    }
    const shadowRoot = ensureOverlay(state);
    if (!shadowRoot) return;
    const liveIds = new Set();
    state.markers.forEach((marker) => {
      liveIds.add(marker.id);
      const isSelection = marker.kind === 'selection';
      let element = state.markerElements.get(marker.id);
      if (element && element.dataset.kind !== (isSelection ? 'selection' : 'annotation')) {
        element.remove();
        element = null;
      }
      if (!element) {
        element = document.createElement(isSelection ? 'div' : 'span');
        element.dataset.kind = isSelection ? 'selection' : 'annotation';
        element.className = isSelection ? 'selection-box' : 'marker';
        if (isSelection) {
          const badge = document.createElement('span');
          badge.className = 'selection-badge';
          element.appendChild(badge);
        }
        shadowRoot.appendChild(element);
        state.markerElements.set(marker.id, element);
      }
      const labelText = marker.label || String(marker.index + 1);
      if (isSelection) {
        const badge = element.firstChild;
        if (badge) badge.textContent = labelText;
      } else {
        element.textContent = labelText;
      }
    });
    state.markerElements.forEach((element, id) => {
      if (!liveIds.has(id)) {
        element.remove();
        state.markerElements.delete(id);
      }
    });
  };

  const positionMarkers = (state) => {
    if (!state.markers || state.markers.length === 0) return;
    const viewport = readViewport();
    const viewportWidth = toNumber(window.innerWidth, 0);
    const viewportHeight = toNumber(window.innerHeight, 0);
    const liveRects = readMarkerTargets(state);
    state.markers.forEach((marker, markerIndex) => {
      const element = state.markerElements.get(marker.id);
      if (!element) return;
      const liveRect = liveRects[markerIndex];
      const sourceRect = liveRect || (marker.isFixed ? marker.rectViewport : marker.rectPage);
      const scrolls = !liveRect && !marker.isFixed;
      const x = scrolls ? sourceRect.x - viewport.scrollX : sourceRect.x;
      const y = scrolls ? sourceRect.y - viewport.scrollY : sourceRect.y;
      const width = toNumber(sourceRect.width, 0);
      const height = toNumber(sourceRect.height, 0);
      const visible =
        liveRect !== null &&
        x + width >= 0 &&
        y + height >= 0 &&
        x <= viewportWidth &&
        y <= viewportHeight;
      if (!visible) {
        element.style.display = 'none';
        return;
      }
      if (marker.kind === 'selection') {
        element.style.display = 'block';
        element.style.width = Math.max(0, width) + 'px';
        element.style.height = Math.max(0, height) + 'px';
        element.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        const badge = element.firstChild;
        if (badge && badge.style) {
          badge.style.top = y < 22 ? '2px' : '-20px';
          badge.style.left = y < 22 ? '2px' : '-2px';
        }
        return;
      }
      element.style.display = 'flex';
      element.style.transform =
        'translate3d(' +
        (x + width / 2 - markerSize / 2) +
        'px,' +
        (y + height - markerSize / 2) +
        'px,0)';
    });
  };

  if (existing && existing.requestUpdate) {
    existing.emitViewport = emitViewport;
    updateMarkers(existing, markers);
    existing.requestUpdate();
    return true;
  }

  const state = {
    raf: 0,
    emitViewport,
    host: null,
    markerElements: new Map(),
    markers: [],
    targetWatch: createTargetWatch(() => state.requestUpdate()),
    shadowRoot: null,
    requestUpdate: null,
    onBeforeUnload: null,
    target: null,
    stopWatchingTarget: null,
    searchedSelectionId: null
  };

  state.requestUpdate = () => {
    if (state.raf) return;
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      positionMarkers(state);
      state.emitViewport(state);
    });
  };

  // Navigation can hold IPC cleanup until the next document finishes loading.
  state.onBeforeUnload = () => {
    cleanup(state);
    delete globalThis[stateKey];
  };

  updateMarkers(state, markers);
  window.addEventListener('scroll', state.requestUpdate, true);
  document.addEventListener('scroll', state.requestUpdate, true);
  window.addEventListener('resize', state.requestUpdate, true);
  window.addEventListener('beforeunload', state.onBeforeUnload);
  globalThis[stateKey] = state;
  state.requestUpdate();
  return true;
})();
}
