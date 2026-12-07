// Minha Lista: canais, filmes e séries favoritos.
import { h, icon, clear } from '../util.js';
import * as store from '../store.js';
import { posterCard, channelTile } from '../components.js';
import { playChannelById } from '../actions.js';

export function favoritesView(nav) {
  const el = h('div', { class: 'page favorites' });

  function render() {
    const favs = store.favorites();
    const ch = favs.filter((f) => f.kind === 'LIVE');
    const mv = favs.filter((f) => f.kind === 'MOVIE');
    const sr = favs.filter((f) => f.kind === 'SERIES');
    clear(el).appendChild(h('h1', { class: 'page-title' }, 'Minha Lista'));
    if (!favs.length) {
      el.appendChild(h('div', { class: 'empty-box' }, icon('heart', 44),
        h('div', null, 'Sua lista está vazia.'),
        h('div', { class: 'dim' }, 'Use "Minha Lista" nos filmes e séries, ou o ♥ ao lado dos canais.')));
      return;
    }
    if (ch.length) {
      el.appendChild(h('section', { class: 'search-section' }, h('h2', null, 'Canais'),
        h('div', { class: 'channel-grid' }, ch.map((f) => channelTile({ name: f.title, logo: f.image, onClick: () => playChannelById(f.id) })))));
    }
    if (mv.length) {
      el.appendChild(h('section', { class: 'search-section' }, h('h2', null, 'Filmes'),
        h('div', { class: 'poster-grid' }, mv.map((f) => posterCard({ title: f.title, image: f.image, onClick: () => nav.openMovie(f.id) })))));
    }
    if (sr.length) {
      el.appendChild(h('section', { class: 'search-section' }, h('h2', null, 'Séries'),
        h('div', { class: 'poster-grid' }, sr.map((f) => posterCard({ title: f.title, image: f.image, onClick: () => nav.openSeries(f.id) })))));
    }
  }

  render();
  return { el, onShow: render };
}
