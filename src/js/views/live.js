// Ao vivo: categorias, lista de canais e prévia com a programação.
import { h, icon, clear, spinner, errorBox, emptyBox, art, hhmm, normalize, renderChunked, debounce, isTV, isPhone } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';
import { categoryList, starButton } from '../components.js';
import { Engine } from '../engine.js';
import { playChannels, applyFormat } from '../player.js';

export const CAT_ALL = '__all';
export const CAT_FAV = '__fav';
export const CAT_RECENT = '__recent';

/** Canais de uma categoria (inclui as especiais: todos, favoritos, recentes). */
export function channelsFor(all, catId) {
  if (catId === CAT_ALL) return all;
  if (catId === CAT_FAV) {
    const byId = new Map(all.map((c) => [String(c.id), c]));
    return store.favorites().filter((f) => f.kind === 'LIVE').map((f) => byId.get(f.id)).filter(Boolean);
  }
  if (catId === CAT_RECENT) {
    const byId = new Map(all.map((c) => [String(c.id), c]));
    return store.recentChannels().map((id) => byId.get(id)).filter(Boolean);
  }
  return all.filter((c) => c.categoryId === catId);
}

export function specialCategories(cats) {
  return [
    { id: CAT_ALL, name: 'Todos os canais' },
    { id: CAT_FAV, name: '♥ Favoritos' },
    { id: CAT_RECENT, name: 'Vistos recentemente' },
    ...cats,
  ];
}

export function liveView(nav) {
  const el = h('div', { class: 'page live' });
  let all = [];
  let list = [];
  let selected = null;
  let playingId = null;
  let chunk = null;
  let destroyed = false;
  let catId = store.playerPrefs().lastLiveCategory || CAT_ALL;

  const catCol = h('div', { class: 'live-cats' });
  const filter = h('input', { class: 'input small', type: 'search', placeholder: 'Filtrar canais...' });
  const countEl = h('div', { class: 'col-title' });
  const tv = isTV();
  const listEl = h('div', tv ? { class: 'channel-list' } : { class: 'channel-list', tabindex: '0' });
  let previewTimer = null;
  const listCol = h('div', { class: 'live-channels' }, h('div', { class: 'col-head' }, countEl, filter), listEl);

  // Prévia
  const video = h('video', { class: 'preview-video', playsinline: true });
  const stage = h('div', { class: 'preview-stage' }, video);
  const previewMsg = h('div', { class: 'preview-msg' }, icon('play', 54), h('div', null, 'Escolha um canal para assistir'));
  const previewSpinner = h('div', { class: 'preview-spinner hidden' }, h('div', { class: 'spinner' }));
  const fsBtn = h('button', { class: 'preview-fs hidden', title: 'Tela cheia', onclick: () => openFullscreen() }, icon('fullscreen', 26));
  const preview = h('div', { class: 'preview' }, stage, previewMsg, previewSpinner, fsBtn);
  const info = h('div', { class: 'preview-info' });
  const prevCol = h('div', { class: 'live-preview' }, preview, info,
    h('div', { class: 'hint' }, tv || isPhone()
      ? 'Parar em um canal mostra a prévia · OK: tela cheia'
      : 'Clique para assistir aqui · Clique duplo ou Enter: tela cheia · ↑↓ trocam de canal'));
  const body = h('div', { class: 'live-body' }, catCol, listCol, prevCol);

  const prefs = store.playerPrefs();
  video.volume = prefs.volume;
  video.muted = prefs.muted;
  const engine = new Engine(video, {
    onError: (msg) => {
      previewSpinner.classList.add('hidden');
      previewMsg.replaceChildren(icon('error', 44), h('div', null, msg));
      previewMsg.classList.remove('hidden');
    },
  });
  video.addEventListener('playing', () => { previewSpinner.classList.add('hidden'); previewMsg.classList.add('hidden'); });
  video.addEventListener('waiting', () => previewSpinner.classList.remove('hidden'));
  video.addEventListener('dblclick', () => openFullscreen());
  stage.addEventListener('dblclick', () => openFullscreen());
  const ro = new ResizeObserver(() => applyFormat(stage, video, 0));
  ro.observe(stage);

  async function load() {
    clear(el).appendChild(spinner('Carregando canais...'));
    try {
      const [cats, chans] = await Promise.all([api.liveCategories(), api.channels()]);
      if (destroyed) return;
      all = chans;
      const items = specialCategories(cats);
      if (!items.some((c) => c.id === catId)) catId = CAT_ALL;
      clear(catCol).append(h('div', { class: 'col-title' }, 'Categorias'), categoryList(items, catId, selectCategory));
      clear(el).append(body);
      selectCategory(catId);
      catCol.querySelector('.cat-item.active')?.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      clear(el).appendChild(errorBox(e.message, load));
    }
  }

  function selectCategory(id) {
    catId = id;
    store.updatePlayerPrefs({ lastLiveCategory: id });
    filter.value = '';
    drawList();
  }

  function drawList() {
    if (chunk) chunk.disconnect();
    clear(listEl);
    const q = normalize(filter.value.trim());
    list = channelsFor(all, catId);
    if (q) list = list.filter((c) => normalize(c.name).includes(q) || String(c.num) === q);
    countEl.textContent = `${list.length} ${list.length === 1 ? 'canal' : 'canais'}`;
    if (!list.length) {
      listEl.appendChild(emptyBox(catId === CAT_FAV ? 'Nenhum canal favorito ainda. Clique no ♥ ao lado de um canal.' : 'Nenhum canal aqui.'));
      return;
    }
    chunk = renderChunked(listEl, list, (c) => {
      const rowEl = h('div', {
        class: `channel-row${playingId === c.id ? ' playing' : ''}${selected && selected.id === c.id ? ' selected' : ''}`,
        dataset: { id: c.id },
        title: c.name,
        tabindex: tv ? '0' : null,
        // TV: OK no canal que já está tocando abre em tela cheia (no computador é o clique duplo).
        onclick: () => { if ((tv || isPhone()) && playingId === c.id) openFullscreen(); else select(c, true); },
        ondblclick: () => { select(c, false); openFullscreen(); },
        onfocus: tv ? () => {
          if (selected && selected.id === c.id) return;
          select(c, false);
          clearTimeout(previewTimer);
          previewTimer = setTimeout(() => { if (selected === c && playingId !== c.id && !destroyed) select(c, true); }, 600);
        } : null,
      },
      h('span', { class: 'ch-num' }, c.num || ''),
      art(c.logo, c.name, 'ch-logo'),
      h('span', { class: 'ch-name' }, c.name),
      playingId === c.id ? h('span', { class: 'eq' }, h('i'), h('i'), h('i')) : null,
      starButton(c));
      return rowEl;
    }, 150, listEl);
  }

  function markRows() {
    listEl.querySelectorAll('.channel-row').forEach((r) => {
      const id = Number(r.dataset.id);
      r.classList.toggle('selected', !!selected && selected.id === id);
      r.classList.toggle('playing', playingId === id);
      const eq = r.querySelector('.eq');
      if (playingId === id && !eq) r.insertBefore(h('span', { class: 'eq' }, h('i'), h('i'), h('i')), r.querySelector('.star-btn'));
      if (playingId !== id && eq) eq.remove();
    });
  }

  function select(c, play) {
    selected = c;
    if (play) {
      playingId = c.id;
      previewMsg.classList.add('hidden');
      previewSpinner.classList.remove('hidden');
      fsBtn.classList.remove('hidden');
      engine.load(api.liveUrl(c.id), { live: true });
      store.pushRecentChannel(c.id);
    }
    markRows();
    showInfo(c);
  }

  async function showInfo(c) {
    clear(info).append(
      h('div', { class: 'preview-title' }, h('h2', null, c.name), starButton(c)),
      h('div', { class: 'preview-actions' },
        h('button', { class: 'btn primary', onclick: () => openFullscreen() }, icon('fullscreen', 22), 'Assistir em tela cheia')),
      h('div', { class: 'epg-list' }, h('div', { class: 'dim' }, 'Carregando programação...')));
    let epg = [];
    try { epg = await api.shortEpg(c.id, 6); } catch {}
    if (destroyed || selected !== c) return;
    const box = info.querySelector('.epg-list');
    clear(box);
    if (!epg.length) { box.appendChild(h('div', { class: 'dim' }, 'Programação indisponível para este canal.')); return; }
    const now = Date.now() / 1000;
    epg.forEach((p, i) => {
      const airing = p.start <= now && p.end > now;
      box.appendChild(h('div', { class: `epg-item${airing ? ' now' : ''}` },
        h('div', { class: 'epg-time' }, airing ? 'AGORA' : hhmm(p.start)),
        h('div', { class: 'epg-main' },
          h('div', { class: 'epg-title' }, p.title, h('span', { class: 'dim' }, `  ${hhmm(p.start)} – ${hhmm(p.end)}`)),
          airing ? h('div', { class: 'progress thin' }, h('div', { style: { width: `${((now - p.start) / (p.end - p.start)) * 100}%` } })) : null,
          p.description && (airing || i < 2) ? h('div', { class: 'epg-desc' }, p.description) : null)));
    });
  }

  function openFullscreen() {
    if (document.body.classList.contains('playing')) return; // já está em tela cheia (clique duplo)
    const c = selected || list[0];
    if (!c) return;
    const idx = list.findIndex((x) => x.id === c.id);
    engine.stop();
    playingId = null;
    markRows();
    playChannels(list, Math.max(0, idx), {
      onClose: () => {
        if (destroyed) return;
        // Volta para a prévia no último canal assistido na tela cheia.
        const lastId = Number(store.recentChannels()[0]);
        const last = list.find((x) => x.id === lastId) || c;
        select(last, true);
        listEl.querySelector(`[data-id="${last.id}"]`)?.scrollIntoView({ block: 'nearest' });
      },
    });
  }

  filter.addEventListener('input', debounce(drawList, 150));

  function onKey(e) {
    if (tv) return; // na TV a navegação é feita pelo foco (tv-nav)
    if (document.body.classList.contains('playing') || el.classList.contains('covered')) return;
    if (e.target && e.target.tagName === 'INPUT') {
      if (e.key === 'ArrowDown' && e.target === filter) { e.preventDefault(); listEl.focus(); }
      return;
    }
    if (!list.length) return;
    const idx = selected ? list.findIndex((c) => c.id === selected.id) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = Math.max(0, Math.min(list.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
      chunk && chunk.renderUpTo(n);
      select(list[n], false);
      clearTimeout(onKey.t);
      onKey.t = setTimeout(() => { if (selected === list[n]) select(list[n], true); }, 450);
      listEl.querySelector(`[data-id="${list[n].id}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openFullscreen();
    }
  }
  window.addEventListener('keydown', onKey);

  load();
  return {
    el,
    onHide: () => { engine.stop(); playingId = null; },
    destroy: () => {
      destroyed = true;
      clearTimeout(previewTimer);
      window.removeEventListener('keydown', onKey);
      ro.disconnect();
      engine.destroy();
      if (chunk) chunk.disconnect();
    },
  };
}
