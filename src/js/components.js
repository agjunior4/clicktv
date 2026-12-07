// Componentes visuais reaproveitados pelas telas.
import { h, icon, art, toast } from './util.js';
import * as store from './store.js';

/** Cartaz vertical (filmes e séries). */
export function posterCard({ title, image, rating, badge, onClick, progress }) {
  const card = h('button', { class: 'poster-card', title, onclick: onClick },
    h('div', { class: 'poster-frame' },
      art(image, title, 'poster-art'),
      badge ? h('span', { class: 'badge new' }, badge) : null,
      rating ? h('span', { class: 'badge rating' }, icon('star', 14), Number(rating).toFixed(1)) : null,
      progress ? h('div', { class: 'progress card-progress' }, h('div', { style: { width: `${progress * 100}%` } })) : null),
    h('div', { class: 'poster-title' }, title));
  return card;
}

/** Cartão horizontal (continuar assistindo / episódios). */
export function wideCard({ title, subtitle, image, progress, onClick, onRemove }) {
  return h('div', { class: 'wide-card-wrap' },
    h('button', { class: 'wide-card', title, onclick: onClick },
      h('div', { class: 'wide-frame' },
        art(image, title, 'wide-art'),
        h('div', { class: 'wide-play' }, icon('play', 34)),
        progress != null ? h('div', { class: 'progress card-progress' }, h('div', { style: { width: `${progress * 100}%` } })) : null),
      h('div', { class: 'wide-title' }, title),
      subtitle ? h('div', { class: 'wide-sub' }, subtitle) : null),
    onRemove ? h('button', { class: 'wide-remove', title: 'Remover de Continuar assistindo', onclick: (e) => { e.stopPropagation(); onRemove(); } }, icon('close', 16)) : null);
}

/** Bloco de canal (logo + nome). */
export function channelTile({ name, logo, num, onClick }) {
  return h('button', { class: 'channel-tile', title: name, onclick: onClick },
    h('div', { class: 'channel-tile-art' }, art(logo, name, 'logo-art')),
    h('div', { class: 'channel-tile-name' }, num ? h('span', { class: 'dim' }, `${num}  `) : null, name));
}

/** Fileira horizontal com setas, estilo "streaming". */
export function row(title, children, { cls = '', action } = {}) {
  const track = h('div', { class: 'row-track' }, children);
  const left = h('button', { class: 'row-arrow left', 'aria-label': 'Anterior', onclick: () => track.scrollBy({ left: -track.clientWidth * 0.85, behavior: 'smooth' }) }, icon('left', 34));
  const right = h('button', { class: 'row-arrow right', 'aria-label': 'Próximo', onclick: () => track.scrollBy({ left: track.clientWidth * 0.85, behavior: 'smooth' }) }, icon('right', 34));
  const update = () => {
    left.classList.toggle('hidden', track.scrollLeft < 8);
    right.classList.toggle('hidden', track.scrollLeft + track.clientWidth >= track.scrollWidth - 8);
  };
  track.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(track);
  return h('section', { class: 'shelf ' + cls },
    h('div', { class: 'row-head' }, h('h2', null, title), action || null),
    h('div', { class: 'row-body' }, left, track, right));
}

/** Botão "Minha Lista" que alterna o favorito. */
export function favButton(item, { compact = false } = {}) {
  const btn = h('button', { class: compact ? 'icon-btn fav' : 'btn ghost' });
  const draw = () => {
    const on = store.isFavorite(item.kind, item.id);
    btn.replaceChildren(icon(on ? 'check' : 'add', compact ? 22 : 22), compact ? '' : 'Minha Lista');
    btn.classList.toggle('on', on);
    btn.title = on ? 'Remover da Minha Lista' : 'Adicionar à Minha Lista';
  };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const added = store.toggleFavorite(item);
    toast(added ? 'Adicionado à Minha Lista' : 'Removido da Minha Lista');
    draw();
  });
  draw();
  return btn;
}

/** Estrela de favorito para canais. */
export function starButton(channel) {
  const item = { kind: 'LIVE', id: String(channel.id), title: channel.name, image: channel.logo };
  const btn = h('button', { class: 'star-btn' });
  const draw = () => {
    const on = store.isFavorite('LIVE', item.id);
    btn.replaceChildren(icon(on ? 'heart' : 'heartOutline', 20));
    btn.classList.toggle('on', on);
    btn.title = on ? 'Remover dos favoritos' : 'Adicionar aos favoritos';
  };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const added = store.toggleFavorite(item);
    toast(added ? `${channel.name} adicionado aos favoritos` : `${channel.name} removido dos favoritos`);
    draw();
  });
  btn.addEventListener('dblclick', (e) => e.stopPropagation());
  draw();
  return btn;
}

/** Lista lateral de categorias. */
export function categoryList(items, selectedId, onSelect) {
  const list = h('div', { class: 'cat-list', role: 'listbox' });
  for (const c of items) {
    list.appendChild(h('button', {
      class: `cat-item${c.id === selectedId ? ' active' : ''}`,
      role: 'option',
      dataset: { id: c.id },
      onclick: () => {
        list.querySelectorAll('.cat-item.active').forEach((x) => x.classList.remove('active'));
        list.querySelector(`[data-id="${CSS.escape(c.id)}"]`).classList.add('active');
        onSelect(c.id);
      },
    }, h('span', { class: 'cat-name' }, c.name), c.count != null ? h('span', { class: 'cat-count' }, c.count) : null));
  }
  return list;
}
