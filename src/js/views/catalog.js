// Filmes e Séries: categorias, ordenação, filtro e grade de cartazes.
import { h, clear, spinner, errorBox, emptyBox, normalize, renderChunked, debounce } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';
import { posterCard, categoryList } from '../components.js';
import { progressOf } from '../actions.js';

const ALL = '__all';

export function catalogView(nav, type) {
  const isMovies = type === 'movies';
  const el = h('div', { class: `page catalog ${type}` });
  let items = [];
  let catId = ALL;
  let chunk = null;
  let destroyed = false;
  const prefKey = isMovies ? 'movieSort' : 'seriesSort';
  let sort = store.playerPrefs()[prefKey] || 'recent';

  const catCol = h('div', { class: 'catalog-cats' });
  const title = h('h1', null, isMovies ? 'Filmes' : 'Séries');
  const count = h('span', { class: 'dim count' });
  const filter = h('input', { class: 'input small', type: 'search', placeholder: isMovies ? 'Filtrar filmes...' : 'Filtrar séries...' });
  const sortSel = h('select', { class: 'select', 'aria-label': 'Ordenar' },
    h('option', { value: 'recent' }, 'Mais recentes'),
    h('option', { value: 'az' }, 'A–Z'),
    h('option', { value: 'rating' }, 'Melhor avaliados'));
  sortSel.value = sort;
  const grid = h('div', { class: 'poster-grid' });
  const gridScroll = h('div', { class: 'catalog-scroll' }, grid);
  const body = h('div', { class: 'catalog-body' }, catCol,
    h('div', { class: 'catalog-main' },
      h('div', { class: 'catalog-head' }, h('div', { class: 'catalog-title' }, title, count), h('div', { class: 'catalog-tools' }, filter, sortSel)),
      gridScroll));

  async function load() {
    clear(el).appendChild(spinner(isMovies ? 'Carregando filmes...' : 'Carregando séries...'));
    try {
      const [cats, list] = await Promise.all(isMovies
        ? [api.movieCategories(), api.movies()]
        : [api.seriesCategories(), api.series()]);
      if (destroyed) return;
      items = list;
      const counts = new Map();
      for (const it of items) counts.set(it.categoryId, (counts.get(it.categoryId) || 0) + 1);
      const catItems = [
        { id: ALL, name: isMovies ? 'Todos os filmes' : 'Todas as séries', count: items.length },
        ...cats.filter((c) => counts.get(c.id)).map((c) => ({ ...c, count: counts.get(c.id) })),
      ];
      clear(catCol).append(h('div', { class: 'col-title' }, 'Categorias'), categoryList(catItems, catId, (id) => { catId = id; filter.value = ''; draw(); }));
      clear(el).append(body);
      draw();
    } catch (e) {
      clear(el).appendChild(errorBox(e.message, load));
    }
  }

  function draw() {
    if (chunk) chunk.disconnect();
    clear(grid);
    let list = catId === ALL ? items.slice() : items.filter((it) => it.categoryId === catId);
    const q = normalize(filter.value.trim());
    if (q) {
      const terms = q.split(/\s+/);
      list = list.filter((it) => { const n = normalize(it.name); return terms.every((t) => n.includes(t)); });
    }
    if (sort === 'az') list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    else if (sort === 'rating') list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    else list.sort((a, b) => (isMovies ? b.added - a.added : b.lastModified - a.lastModified));
    count.textContent = `${list.length} ${isMovies ? (list.length === 1 ? 'filme' : 'filmes') : (list.length === 1 ? 'série' : 'séries')}`;
    gridScroll.scrollTop = 0;
    if (!list.length) { grid.appendChild(emptyBox('Nada encontrado.')); return; }
    chunk = renderChunked(grid, list, (it) => posterCard({
      title: it.name,
      image: isMovies ? it.poster : it.cover,
      rating: it.rating,
      progress: isMovies ? progressOf('MOVIE', it.id) : null,
      onClick: () => (isMovies ? nav.openMovie(it.id) : nav.openSeries(it.id)),
    }), 90, gridScroll);
  }

  filter.addEventListener('input', debounce(draw, 180));
  sortSel.addEventListener('change', () => {
    sort = sortSel.value;
    store.updatePlayerPrefs({ [prefKey]: sort });
    draw();
  });

  load();
  return {
    el,
    destroy: () => { destroyed = true; if (chunk) chunk.disconnect(); },
  };
}
