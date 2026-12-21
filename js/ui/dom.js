// Kleine DOM-Hilfen ohne Framework.

/**
 * h('div.klasse#id', {attrs, onclick, style:{...}, dataset:{...}}, ...kinder)
 * Kinder: Strings, Nodes, Arrays, null/false werden ignoriert.
 */
export function h(sel, attrs, ...children) {
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][^.#]+)*)$/i);
  const el = document.createElement((m && m[1]) || 'div');
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][^.#]+/g) || []) {
      if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
    }
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'class' || k === 'className') el.className += (el.className ? ' ' : '') + v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Zahl deutsch formatieren (0,5 statt 0.5) */
export function num(n, digits = 1) {
  if (n === null || n === undefined || n === '') return '–';
  const v = Number(n);
  if (!isFinite(v)) return '–';
  return v.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function signed(n) { const v = Number(n) || 0; return (v > 0 ? '+' : '') + num(v, 2); }

// ---------- Toasts ----------
let toastHost;
export function toast(msg, { type = 'info', action = null, timeout = 3500 } = {}) {
  if (!toastHost) { toastHost = h('div.toast-host', { role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastHost); }
  const t = h('div.toast.toast-' + type, h('span', msg),
    action && h('button.btn.btn-small.btn-ghost', { onclick: () => { action.run(); t.remove(); } }, action.label),
    h('button.toast-close', { 'aria-label': 'Schließen', onclick: () => t.remove() }, '×'));
  toastHost.appendChild(t);
  setTimeout(() => t.classList.add('toast-out'), timeout);
  setTimeout(() => t.remove(), timeout + 400);
  return t;
}

// ---------- Modale Dialoge ----------
/**
 * modal({title, body: Node|fn(close), actions:[{label, kind:'primary'|'danger'|'ghost', onClick(close) -> false um offen zu bleiben}], wide})
 * Rückgabe: Promise, das beim Schließen mit dem Wert aus close(v) auflöst.
 */
export function modal({ title, body, actions = [], wide = false, onClose } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    let closed = false;
    const close = (v) => {
      if (closed) return; closed = true;
      backdrop.classList.add('closing');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => backdrop.remove(), 150);
      onClose?.(v);
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(undefined); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { const p = dlg.querySelector('.modal-actions .btn-primary'); p?.click(); }
    };
    const content = typeof body === 'function' ? body(close) : body;
    const dlg = h('div.modal' + (wide ? '.modal-wide' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header.modal-head', h('h2', title), h('button.icon-btn', { 'aria-label': 'Schließen', onclick: () => close(undefined) }, '✕')),
      h('div.modal-body', content),
      actions.length ? h('footer.modal-actions', actions.map((a) => h('button.btn' + (a.kind ? '.btn-' + a.kind : ''), {
        type: 'button',
        onclick: async () => { const r = await a.onClick?.(close); if (r !== false && !a.keepOpen) close(r === undefined ? a.value : r); },
      }, a.label))) : null);
    const backdrop = h('div.modal-backdrop', { onmousedown: (e) => { if (e.target === backdrop) close(undefined); } }, dlg);
    document.body.appendChild(backdrop);
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => (dlg.querySelector('[autofocus], input, select, textarea, .modal-actions .btn-primary') || dlg).focus(), 30);
  });
}

export function confirmDialog(message, { title = 'Bitte bestätigen', ok = 'OK', danger = false } = {}) {
  return modal({
    title,
    body: h('p', message),
    actions: [
      { label: 'Abbrechen', kind: 'ghost', value: false },
      { label: ok, kind: danger ? 'danger' : 'primary', value: true },
    ],
  }).then((v) => v === true);
}

// ---------- Formular-Bausteine ----------
export function field(label, input, hint) {
  return h('label.field', h('span.field-label', label), input, hint ? h('small.field-hint', hint) : null);
}

export function input(attrs = {}) { return h('input.input', { type: 'text', ...attrs }); }

export function select(options, value, attrs = {}) {
  const s = h('select.input', attrs);
  for (const o of options) {
    const opt = typeof o === 'object' ? o : { value: o, label: o };
    s.appendChild(h('option', { value: opt.value, selected: String(opt.value) === String(value) }, opt.label));
  }
  return s;
}

export function checkbox(label, checked, attrs = {}) {
  const cb = h('input', { type: 'checkbox', checked: !!checked, ...attrs });
  return { el: h('label.check', cb, h('span', label)), input: cb };
}

/** Liest Werte aus allen [name]-Feldern eines Containers */
export function formValues(root) {
  const out = {};
  for (const el of root.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value;
  }
  return out;
}

// ---------- Popover-Menü ----------
// Jedes Popover bekommt oben rechts ein kleines „✕“ (Schließen). Esc und Klick daneben schließen weiterhin.
// onClose() wird beim Schließen (egal wie) einmal aufgerufen – z. B. um offene Eingaben zu speichern.
let openPop = null;
export function popover(anchor, content, { align = 'start', close = true, onClose = null } = {}) {
  closePopover();
  const pop = h('div.popover' + (close ? '.has-close' : ''), { role: 'menu' },
    close ? h('button.pop-close', { type: 'button', 'aria-label': 'Schließen', title: 'Schließen (Esc)', onclick: () => closePopover() }, '✕') : null,
    content);
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = align === 'end' ? r.right - pw : r.left;
  let top = r.bottom + 6;
  if (left + pw > innerWidth - 8) left = innerWidth - pw - 8;
  if (left < 8) left = 8;
  if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
  const off = (e) => { if (!pop.contains(e.target) && e.target !== anchor) closePopover(); };
  const key = (e) => { if (e.key === 'Escape') closePopover(); };
  setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', key); }, 0);
  openPop = { pop, off, key, onClose };
  return pop;
}
/** Nachträglich einen Schließen-Rückruf für das offene Popover setzen */
export function onPopoverClose(pop, fn) { if (openPop?.pop === pop) openPop.onClose = fn; }
export function closePopover() {
  if (!openPop) return;
  const p = openPop;
  openPop = null;
  document.removeEventListener('pointerdown', p.off, true);
  document.removeEventListener('keydown', p.key);
  try { p.onClose?.(); } finally { p.pop.remove(); }
}

/** Datei herunterladen */
export function download(filename, text, type = 'application/json') {
  const blob = text instanceof Blob ? text : new Blob([text], { type });
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/** Datei auswählen und als Text/ArrayBuffer lesen */
export function pickFile(accept = '.json', as = 'text') {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept, style: { display: 'none' } });
    i.onchange = async () => {
      const f = i.files[0];
      i.remove();
      if (!f) return resolve(null);
      resolve({ file: f, data: as === 'buffer' ? await f.arrayBuffer() : await f.text() });
    };
    document.body.appendChild(i); i.click();
  });
}
