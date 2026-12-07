// Recursos de JavaScript que TVs LG mais antigas (Chromium 68/79) ainda não têm.
/* eslint-disable no-extend-native */
if (!Element.prototype.replaceChildren) {
  const replaceChildren = function (...nodes) {
    while (this.lastChild) this.removeChild(this.lastChild);
    if (nodes.length) this.append(...nodes);
  };
  Element.prototype.replaceChildren = replaceChildren;
  DocumentFragment.prototype.replaceChildren = replaceChildren;
}
if (!Array.prototype.flat) {
  Object.defineProperty(Array.prototype, 'flat', {
    configurable: true,
    writable: true,
    value: function flat(depth = 1) {
      return depth > 0
        ? this.reduce((acc, v) => acc.concat(Array.isArray(v) ? v.flat(depth - 1) : v), [])
        : this.slice();
    },
  });
}
if (!Array.prototype.flatMap) {
  Object.defineProperty(Array.prototype, 'flatMap', {
    configurable: true,
    writable: true,
    value: function flatMap(fn, thisArg) { return this.map(fn, thisArg).flat(1); },
  });
}
if (!Promise.allSettled) {
  Promise.allSettled = (list) => Promise.all(Array.from(list, (p) => Promise.resolve(p).then(
    (value) => ({ status: 'fulfilled', value }),
    (reason) => ({ status: 'rejected', reason }),
  )));
}
if (!Object.fromEntries) {
  Object.fromEntries = (entries) => {
    const o = {};
    for (const [k, v] of entries) o[k] = v;
    return o;
  };
}
if (!String.prototype.replaceAll) {
  String.prototype.replaceAll = function (a, b) {
    return typeof a === 'string' ? this.split(a).join(b) : this.replace(a, b);
  };
}
if (!window.ResizeObserver) {
  // Versão simples: avisa quando a janela muda de tamanho (na TV quase nunca muda).
  window.ResizeObserver = class {
    constructor(cb) { this.cb = cb; this.els = new Set(); this.on = () => this.cb([...this.els].map((target) => ({ target })), this); }
    observe(el) { this.els.add(el); if (this.els.size === 1) window.addEventListener('resize', this.on); setTimeout(this.on, 0); }
    unobserve(el) { this.els.delete(el); }
    disconnect() { this.els.clear(); window.removeEventListener('resize', this.on); }
  };
}

// "gap" em flexbox só existe a partir do Chromium 84: sem ele, o CSS usa margens.
(function detectFlexGap() {
  const run = () => {
    const d = document.createElement('div');
    d.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    d.appendChild(document.createElement('div'));
    d.appendChild(document.createElement('div'));
    document.body.appendChild(d);
    const ok = d.scrollHeight === 1;
    d.remove();
    if (!ok) document.body.classList.add('no-flex-gap');
  };
  if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
}());
