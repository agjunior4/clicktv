// Busca em canais, filmes e séries ao mesmo tempo (sem se preocupar com acentos).
import { h, icon, clear, spinner, debounce } from '../util.js';
import * as api from '../api.js';
import { posterCard, channelTile } from '../components.js';
import { playChannels } from '../player.js';

export function searchView(nav) {
  const input = h('input', { class: 'input search-input', type: 'search', placeholder: 'Buscar canais, filmes e séries', autocomplete: 'off', spellcheck: 'false' });
  const results = h('div', { class: 'search-results' });
  const el = h('div', { class: 'page search' },
    h('div', { class: 'search-bar' }, icon('search', 28), input),
    results);
  let destroyed = false;
  let lastQuery = '';

  async function run() {
    const q = input.value.trim();
    lastQuery = q;
    if (q.length < 2) {
      clear(results).appendChild(h('div', { class: 'empty-box' }, icon('search', 40), h('div', null, 'Digite pelo menos 2 letras.')));
      return;
    }
    clear(results).appendChild(spinner('Buscando...'));
    let index;
    try { index = await api.searchIndex(); } catch (e) {
      clear(results).appendChild(h('div', { class: 'empty-box' }, e.message));
      return;
    }
    if (destroyed || q !== lastQuery) return;
    const channels = api.findIn(index.channels, q, 30);
    const movies = api.findIn(index.movies, q, 60);
    const series = api.findIn(index.series, q, 60);
    clear(results);
    if (!channels.length && !movies.length && !series.length) {
      results.appendChild(h('div', { class: 'empty-box' }, icon('search', 40), h('div', null, `Nada encontrado para "${q}".`)));
      return;
    }
    if (channels.length) {
      results.appendChild(h('section', { class: 'search-section' }, h('h2', null, `Canais (${channels.length})`),
        h('div', { class: 'channel-grid' }, channels.map((c, i) => channelTile({ name: c.name, logo: c.logo, num: c.num, onClick: () => playChannels(channels, i) })))));
    }
    if (movies.length) {
      results.appendChild(h('section', { class: 'search-section' }, h('h2', null, `Filmes (${movies.length})`),
        h('div', { class: 'poster-grid' }, movies.map((m) => posterCard({ title: m.name, image: m.poster, rating: m.rating, onClick: () => nav.openMovie(m.id) })))));
    }
    if (series.length) {
      results.appendChild(h('section', { class: 'search-section' }, h('h2', null, `Séries (${series.length})`),
        h('div', { class: 'poster-grid' }, series.map((s) => posterCard({ title: s.name, image: s.cover, rating: s.rating, onClick: () => nav.openSeries(s.id) })))));
    }
  }

  input.addEventListener('input', debounce(run, 220));
  // Já prepara o índice enquanto o usuário digita.
  api.searchIndex().catch(() => {});
  run();

  return {
    el,
    onShow: () => setTimeout(() => input.focus(), 30),
    onReselect: () => input.focus(),
    destroy: () => { destroyed = true; },
  };
}
