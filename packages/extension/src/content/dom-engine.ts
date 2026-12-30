import type {
  DomOp,
  DomOpResult,
  DomRectSummary,
  DomSnapshotNode,
  IndexedElement,
} from "@galatea/protocol";

export interface RollbackRecord {
  id: string;
  undo: () => void;
}

const INTERACTIVE_SELECTOR =
  "a[href], button, input, textarea, select, [role='button'], [role='link'], [role='textbox'], [contenteditable='true'], [contenteditable=''], [tabindex]:not([tabindex='-1'])";

const HINT_CONTAINER_ID = "__galatea_hint_overlay__";

function summarizeRect(el: Element): DomRectSummary {
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

function isInteractive(el: Element): boolean {
  try {
    return el.matches(INTERACTIVE_SELECTOR);
  } catch {
    return false;
  }
}

function buildSelector(el: Element): string {
  const gid = el.getAttribute("data-galatea-id");
  if (gid) return `[data-galatea-id="${gid}"]`;
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const name = el.getAttribute("name");
  if (name) return `${tag}[name="${name}"]`;
  return tag;
}

function findTarget(doc: Document, galateaId?: string, selector?: string): Element | null {
  if (galateaId) {
    const byId = doc.querySelector(`[data-galatea-id="${galateaId}"]`);
    if (byId) return byId;
  }
  if (selector) {
    return doc.querySelector(selector);
  }
  return null;
}

function serializeNode(
  el: Element,
  depth: number,
  maxDepth: number,
  includeShadowDom: boolean,
  includeRects: boolean,
  interactiveOnly: boolean,
): DomSnapshotNode | null {
  if (el.id === HINT_CONTAINER_ID) return null;
  const interactive = isInteractive(el);

  const children: DomSnapshotNode[] = [];
  if (depth < maxDepth) {
    for (const child of Array.from(el.children)) {
      const snap = serializeNode(child, depth + 1, maxDepth, includeShadowDom, includeRects, interactiveOnly);
      if (snap) children.push(snap);
    }
  }

  const shadowChildren: DomSnapshotNode[] = [];
  if (includeShadowDom && el.shadowRoot && depth < maxDepth) {
    for (const child of Array.from(el.shadowRoot.children)) {
      const snap = serializeNode(child, depth + 1, maxDepth, includeShadowDom, includeRects, interactiveOnly);
      if (snap) shadowChildren.push(snap);
    }
  }

  if (interactiveOnly && !interactive && children.length === 0 && shadowChildren.length === 0) {
    return null;
  }

  const attributes: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name === "class" || attr.name === "id" || attr.name === "data-galatea-id") continue;
    attributes[attr.name] = attr.value;
  }

  const directText = Array.from(el.childNodes)
    .filter((n) => n.nodeType === 3)
    .map((n) => (n.textContent || "").trim())
    .filter(Boolean)
    .join(" ");

  const node: DomSnapshotNode = {
    tag: el.tagName.toLowerCase(),
  };
  const gid = el.getAttribute("data-galatea-id");
  if (gid) node.galateaId = gid;
  if (el.id) node.id = el.id;
  if (el.classList.length > 0) node.classes = Array.from(el.classList);
  if (Object.keys(attributes).length > 0) node.attributes = attributes;
  if (directText) node.text = directText.slice(0, 500);
  if (interactive) node.interactive = true;
  if (includeRects) node.rect = summarizeRect(el);

  const win = el.ownerDocument.defaultView;
  if (win && el instanceof win.HTMLInputElement) {
    node.value = el.value;
    if (el.type === "checkbox" || el.type === "radio") node.checked = el.checked;
  } else if (win && el instanceof win.HTMLTextAreaElement) {
    node.value = el.value;
  } else if (win && el instanceof win.HTMLSelectElement) {
    node.value = el.value;
  }

  if (shadowChildren.length > 0) node.shadowChildren = shadowChildren;
  if (children.length > 0) node.children = children;
  return node;
}

function pushRollback(stack: RollbackRecord[], undo: () => void): string {
  const id = `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  stack.push({ id, undo });
  if (stack.length > 100) stack.shift();
  return id;
}

function setFrameworkSafeValue(el: Element, value: string): () => void {
  const win = el.ownerDocument.defaultView;
  if (win && el instanceof win.HTMLInputElement) {
    const prev = el.value;
    const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(el, value); else el.value = value;
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
    return () => setFrameworkSafeValue(el, prev);
  }
  if (win && el instanceof win.HTMLTextAreaElement) {
    const prev = el.value;
    const setter = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, "value")?.set;
    if (setter) setter.call(el, value); else el.value = value;
    el.dispatchEvent(new win.Event("input", { bubbles: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true }));
    return () => setFrameworkSafeValue(el, prev);
  }
  if (el.getAttribute("contenteditable") === "true" || el.getAttribute("contenteditable") === "") {
    const prev = el.textContent ?? "";
    el.textContent = value;
    if (win) el.dispatchEvent(new win.Event("input", { bubbles: true }));
    return () => {
      el.textContent = prev;
    };
  }
  const prev = el.textContent ?? "";
  el.textContent = value;
  return () => {
    el.textContent = prev;
  };
}

export function clearHints(doc: Document): void {
  doc.getElementById(HINT_CONTAINER_ID)?.remove();
}

export function executeDomOp(
  doc: Document,
  op: DomOp,
  rollbackStack: RollbackRecord[],
): DomOpResult {
  try {
    switch (op.type) {
      case "read_tree": {
        const root = op.rootSelector ? doc.querySelector(op.rootSelector) : doc.body || doc.documentElement;
        if (!root) return { ok: false, error: `Root not found: ${op.rootSelector}` };
        const tree = serializeNode(
          root,
          0,
          op.maxDepth ?? 8,
          op.includeShadowDom ?? true,
          op.includeRects ?? false,
          op.interactiveOnly ?? false,
        );
        return { ok: true, data: { title: doc.title, url: doc.location?.href ?? "", tree } };
      }

      case "index_elements": {
        const root = op.rootSelector ? doc.querySelector(op.rootSelector) : doc.body || doc.documentElement;
        if (!root) return { ok: false, error: "Root element not found" };
        clearHints(doc);
        const els = Array.from(root.querySelectorAll(INTERACTIVE_SELECTOR));
        const indexed: IndexedElement[] = [];
        let overlay: HTMLDivElement | null = null;
        if (op.showHints) {
          overlay = doc.createElement("div");
          overlay.id = HINT_CONTAINER_ID;
          overlay.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
          doc.documentElement.appendChild(overlay);
        }
        els.forEach((el, idx) => {
          const gid = `g${idx + 1}`;
          el.setAttribute("data-galatea-id", gid);
          const rect = summarizeRect(el);
          const item: IndexedElement = {
            galateaId: gid,
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute("role") || undefined,
            type: el.getAttribute("type") || undefined,
            name: el.getAttribute("name") || undefined,
            text: (el.textContent || "").trim().slice(0, 120) || undefined,
            placeholder: el.getAttribute("placeholder") || undefined,
            href: el.getAttribute("href") || undefined,
            value: "value" in el ? String((el as HTMLInputElement).value) : undefined,
            selector: `[data-galatea-id="${gid}"]`,
            rect,
          };
          indexed.push(item);
          if (overlay && rect.width > 0 && rect.height > 0) {
            const badge = doc.createElement("span");
            badge.textContent = gid;
            badge.style.cssText =
              `position:fixed;left:${Math.max(0, rect.x)}px;top:${Math.max(0, rect.y)}px;` +
              "background:#7c3aed;color:#fff;font:bold 11px/1 monospace;padding:2px 4px;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.4);";
            overlay.appendChild(badge);
          }
        });
        return { ok: true, data: { count: indexed.length, elements: indexed } };
      }

      case "clear_hints": {
        clearHints(doc);
        return { ok: true, data: { cleared: true } };
      }

      case "query_selector": {
        const matches = Array.from(doc.querySelectorAll(op.selector)).slice(0, op.limit ?? 50);
        const nodes = matches.map((el) => serializeNode(el, 0, 2, true, false, false));
        return { ok: true, data: { count: matches.length, nodes } };
      }

      case "extract_tables": {
        const root = op.rootSelector ? doc.querySelector(op.rootSelector) : doc;
        if (!root) return { ok: false, error: "Root not found" };
        const tables = Array.from(root.querySelectorAll("table")).map((table) => {
          const headers = Array.from(table.querySelectorAll("thead th, tr:first-child th")).map((th) =>
            (th.textContent || "").trim(),
          );
          const rows = Array.from(table.querySelectorAll("tbody tr, tr")).map((tr) =>
            Array.from(tr.querySelectorAll("td, th")).map((cell) => (cell.textContent || "").trim()),
          );
          return { headers, rows };
        });
        return { ok: true, data: { count: tables.length, tables } };
      }

      case "click": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        (el as HTMLElement).click();
        return { ok: true, data: { clicked: buildSelector(el) } };
      }

      case "focus": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        (el as HTMLElement).focus();
        return { ok: true, data: { focused: buildSelector(el) } };
      }

      case "scroll_into_view": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        el.scrollIntoView?.({ behavior: "smooth", block: "center" });
        return { ok: true, data: { scrolled: buildSelector(el) } };
      }

      case "set_value": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const undo = setFrameworkSafeValue(el, op.value);
        const rollbackId = pushRollback(rollbackStack, undo);
        return { ok: true, rollbackId, data: { selector: buildSelector(el), value: op.value } };
      }

      case "select_option": {
        const el = findTarget(doc, op.galateaId, op.selector) as HTMLSelectElement | null;
        if (!el || el.tagName.toLowerCase() !== "select") {
          return { ok: false, error: "Select element not found" };
        }
        const prev = el.value;
        el.value = op.value;
        const win = el.ownerDocument.defaultView;
        if (win) el.dispatchEvent(new win.Event("change", { bubbles: true }));
        const rollbackId = pushRollback(rollbackStack, () => {
          el.value = prev;
          if (win) el.dispatchEvent(new win.Event("change", { bubbles: true }));
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el), value: el.value } };
      }

      case "submit_form": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Form/element not found" };
        const form = el.tagName.toLowerCase() === "form" ? (el as HTMLFormElement) : el.closest("form");
        if (!form) return { ok: false, error: "No enclosing form found" };
        if (typeof form.requestSubmit === "function") form.requestSubmit(); else form.submit();
        return { ok: true, data: { submitted: buildSelector(form) } };
      }

      case "set_attribute": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const had = el.hasAttribute(op.name);
        const prev = el.getAttribute(op.name);
        el.setAttribute(op.name, op.value);
        const rollbackId = pushRollback(rollbackStack, () => {
          if (had && prev !== null) el.setAttribute(op.name, prev);
          else el.removeAttribute(op.name);
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el), name: op.name, value: op.value } };
      }

      case "remove_attribute": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const had = el.hasAttribute(op.name);
        const prev = el.getAttribute(op.name);
        el.removeAttribute(op.name);
        const rollbackId = pushRollback(rollbackStack, () => {
          if (had && prev !== null) el.setAttribute(op.name, prev);
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el), removed: op.name } };
      }

      case "set_text": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const prev = el.textContent ?? "";
        el.textContent = op.text;
        const rollbackId = pushRollback(rollbackStack, () => {
          el.textContent = prev;
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el) } };
      }

      case "set_html": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const prev = el.innerHTML;
        el.innerHTML = op.html;
        const rollbackId = pushRollback(rollbackStack, () => {
          el.innerHTML = prev;
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el) } };
      }

      case "insert_node": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el) return { ok: false, error: "Target element not found" };
        const parent = op.position === "beforebegin" || op.position === "afterend" ? el.parentElement : el;
        if (!parent) return { ok: false, error: "Parent element not found" };
        const prevHtml = parent.innerHTML;
        el.insertAdjacentHTML(op.position, op.html);
        const rollbackId = pushRollback(rollbackStack, () => {
          parent.innerHTML = prevHtml;
        });
        return { ok: true, rollbackId, data: { selector: buildSelector(el), position: op.position } };
      }

      case "remove_node": {
        const el = findTarget(doc, op.galateaId, op.selector);
        if (!el || !el.parentNode) return { ok: false, error: "Target element not found" };
        const parent = el.parentNode;
        const nextSibling = el.nextSibling;
        parent.removeChild(el);
        const rollbackId = pushRollback(rollbackStack, () => {
          parent.insertBefore(el, nextSibling);
        });
        return { ok: true, rollbackId, data: { removed: buildSelector(el) } };
      }

      case "inject_css": {
        const styleId = `__galatea_css_${op.id}__`;
        let style = doc.getElementById(styleId) as HTMLStyleElement | null;
        const existed = Boolean(style);
        const prevCss = style?.textContent ?? "";
        if (!style) {
          style = doc.createElement("style");
          style.id = styleId;
          (doc.head || doc.documentElement).appendChild(style);
        }
        style.textContent = op.css;
        const rollbackId = pushRollback(rollbackStack, () => {
          if (existed && style) style.textContent = prevCss;
          else style?.remove();
        });
        return { ok: true, rollbackId, data: { id: op.id } };
      }

      case "remove_css": {
        const styleId = `__galatea_css_${op.id}__`;
        const style = doc.getElementById(styleId);
        style?.remove();
        return { ok: true, data: { removed: op.id } };
      }

      case "rollback": {
        if (rollbackStack.length === 0) return { ok: false, error: "Rollback stack is empty" };
        const idx = op.rollbackId
          ? rollbackStack.findIndex((r) => r.id === op.rollbackId)
          : rollbackStack.length - 1;
        if (idx === -1) return { ok: false, error: `Rollback ID not found: ${op.rollbackId}` };
        const [rec] = rollbackStack.splice(idx, 1);
        rec.undo();
        return { ok: true, data: { rolledBack: rec.id } };
      }

      case "cdp_command":
        return { ok: false, error: "cdp_command must be executed by the background service worker" };
    }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}
