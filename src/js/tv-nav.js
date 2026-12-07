// Navegação por controle remoto (TV): as setas movem o foco para o item mais próximo naquela direção,
// OK/Enter ativa. Só fica ligada quando o corpo da página tem a classe "tv".

const FOCUSABLE = 'button:not([disabled]), input:not([type="hidden"]):not([disabled]), select, [tabindex]:not([tabindex="-1"])';
// Grupos que lembram o último item focado (voltar ao menu lateral cai no item certo, etc.).
const GROUPS = '.sidebar, .cat-list, .channel-list, .season-tabs, .episodes, .p-menu, .p-list, .hero-actions, .details-actions, .options';
const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const memory = new WeakMap();
let enabled = false;

export function enableTvNav() {
  if (enabled) return;
  enabled = true;
  window.addEventListener('keydown', onKey);
  document.addEventListener('focusin', (e) => {
    const g = e.target.closest && e.target.closest(GROUPS);
    if (g) memory.set(g, e.target);
  });
}

/** Área onde o foco pode andar agora: diálogo aberto > player (menu/lista/erro) > tela. */
function scope() {
  const dialog = document.querySelector('.dialog-backdrop');
  if (dialog) return dialog;
  const player = document.querySelector('.player');
  if (player) {
    for (const sel of ['.p-menu:not(.hidden)', '.p-list:not(.hidden)', '.player-error:not(.hidden)', '.p-next:not(.hidden)']) {
      const el = player.querySelector(sel);
      if (el) return el;
    }
    return player;
  }
  return document.getElementById('app') || document.body;
}

function visible(el) {
  if (el.closest('.covered, .hidden')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > innerHeight * 3 || r.left > innerWidth * 6) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none';
}

function candidates(root) {
  return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), (el) => !el.matches('.dot, .row-arrow') && visible(el));
}

/** Itens dentro de uma fileira que rola na horizontal contam pela posição "real" (mesmo fora da tela). */
function rectOf(el) {
  return el.getBoundingClientRect();
}

function best(from, list, dir) {
  const a = rectOf(from);
  const ac = { x: (a.left + a.right) / 2, y: (a.top + a.bottom) / 2 };
  let winner = null;
  let winnerScore = Infinity;
  for (const el of list) {
    if (el === from || el.contains(from) || from.contains(el)) continue;
    const b = rectOf(el);
    const bc = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
    let primary;
    let ortho;
    let overlap;
    if (dir === 'left' || dir === 'right') {
      primary = dir === 'right' ? b.left - a.right : a.left - b.right;
      if (primary < -a.width / 2) { // tolera um pouco de sobreposição
        const centerGap = dir === 'right' ? bc.x - ac.x : ac.x - bc.x;
        if (centerGap <= 1) continue;
        primary = 0;
      }
      overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      ortho = overlap > 0 ? 0 : Math.abs(bc.y - ac.y);
    } else {
      primary = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
      if (primary < -a.height / 2) {
        const centerGap = dir === 'down' ? bc.y - ac.y : ac.y - bc.y;
        if (centerGap <= 1) continue;
        primary = 0;
      }
      overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      ortho = overlap > 0 ? Math.abs(bc.x - ac.x) * 0.15 : Math.abs(bc.x - ac.x);
    }
    const score = Math.max(0, primary) + ortho * 2.5;
    if (score < winnerScore) { winnerScore = score; winner = el; }
  }
  return winner;
}

export function focusEl(el, dir) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  const inMain = el.closest('.page-root');
  const vertical = dir === 'up' || dir === 'down';
  el.scrollIntoView({ block: inMain && vertical && !el.closest('.channel-list, .cat-list, .p-menu, .p-list, .episodes') ? 'center' : 'nearest', inline: 'nearest' });
}

/** Primeiro item sensato da tela (conteúdo, não o menu lateral). */
export function focusFirst(root = scope()) {
  const list = candidates(root).filter((el) => !el.closest('.sidebar'));
  const main = list.find((el) => el.matches('.btn.primary')) || list.find((el) => !el.matches('input')) || list[0];
  focusEl(main || candidates(root)[0]);
}

function onKey(e) {
  if (e.defaultPrevented || !document.body.classList.contains('tv')) return;
  const dir = DIRS[e.key];
  const t = document.activeElement;
  const root = scope();
  const inside = t && t !== document.body && root.contains(t);

  if (e.key === 'Enter') {
    // Itens que não são botões (linhas com tabindex) também respondem ao OK.
    // (e também botões, quando a tecla veio "traduzida" do controle e o navegador não clica sozinho).
    if (inside && ((t.tagName !== 'BUTTON' && t.tagName !== 'INPUT' && t.tagName !== 'SELECT') || (!e.isTrusted && t.tagName === 'BUTTON'))) {
      e.preventDefault();
      t.click();
    }
    return;
  }
  if (!dir) return;

  if (!inside) {
    e.preventDefault();
    focusFirst(root);
    return;
  }
  // Nos campos de texto, ← → andam pelo texto até chegar na ponta.
  if (t.tagName === 'INPUT' && (dir === 'left' || dir === 'right') && /^(text|search|password|url)$/.test(t.type || 'text')) {
    try {
      const atStart = t.selectionStart === 0 && t.selectionEnd === 0;
      const atEnd = t.selectionStart === t.value.length;
      if ((dir === 'left' && !atStart) || (dir === 'right' && !atEnd)) return;
    } catch (err) { /* tipos sem seleção */ }
  }

  let list = candidates(root);
  // ▲▼ não pulam entre o menu lateral e o conteúdo (para isso é ◀▶).
  if (dir === 'up' || dir === 'down') {
    const inSide = !!t.closest('.sidebar');
    list = list.filter((el) => !!el.closest('.sidebar') === inSide);
  }
  let next = best(t, list, dir);
  if (next) {
    // Entrando em outro grupo: volta ao item que estava focado lá.
    const fromGroup = t.closest(GROUPS);
    const toGroup = next.closest(GROUPS);
    if (toGroup && toGroup !== fromGroup) {
      const remembered = memory.get(toGroup);
      if (remembered && remembered.isConnected && toGroup.contains(remembered) && visible(remembered)) next = remembered;
      else if (toGroup.matches('.cat-list, .season-tabs, .p-menu, .p-list')) {
        const active = toGroup.querySelector('.active');
        if (active && visible(active)) next = active;
      }
    }
    e.preventDefault();
    focusEl(next, dir);
  } else {
    e.preventDefault(); // não deixa a página rolar sozinha
  }
}
