// Guia de TV em grade: próximas 6 horas, por categoria.
import { h, icon, clear, spinner, errorBox, emptyBox, art, hhmm, limiter, isTV, isPhone } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';
import { playChannels } from '../player.js';
import { channelsFor, specialCategories, CAT_ALL } from './live.js';

const HOURS = 6;
const PX_PER_MIN = 6;
const ROW_CHUNK = 40;

export function guideView() {
  const el = h('div', { class: 'page guide' });
  let all = [];
  let list = [];
  let destroyed = false;
  let observer = null;
  let nowTimer = null;
  let catId = store.playerPrefs().lastGuideCategory || CAT_ALL;
  const limit = limiter(4);

  const now = new Date();
  const start = new Date(now);
  start.setMinutes(now.getMinutes() < 30 ? 0 : 30, 0, 0);
  const startSec = Math.floor(start.getTime() / 1000);
  const endSec = startSec + HOURS * 3600;
  const width = HOURS * 60 * PX_PER_MIN;

  const select = h('select', { class: 'select', 'aria-label': 'Categoria' });
  const detail = h('div', { class: 'guide-detail' }, h('div', { class: 'dim' }, isTV()
    ? 'Ande pelos programas com as setas para ver os detalhes. Aperte OK no que está passando agora para assistir.'
    : isPhone()
      ? 'Toque no que está passando agora para assistir. Arraste para o lado para ver mais horários.'
      : 'Passe o mouse sobre um programa para ver os detalhes. Clique no que está passando agora para assistir.'));
  const grid = h('div', { class: 'guide-grid' });
  const scroller = h('div', { class: 'guide-scroll' }, grid);

  async function load() {
    clear(el).appendChild(spinner('Carregando guia...'));
    try {
      const [cats, chans] = await Promise.all([api.liveCategories(), api.channels()]);
      if (destroyed) return;
      all = chans;
      const items = specialCategories(cats);
      if (!items.some((c) => c.id === catId)) catId = CAT_ALL;
      clear(select).append(...items.map((c) => h('option', { value: c.id }, c.name)));
      select.value = catId;
      clear(el).append(
        h('div', { class: 'guide-head' },
          h('div', null, h('h1', null, 'Guia de TV'), h('div', { class: 'dim' }, `Hoje, ${start.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}`)),
          h('label', { class: 'select-wrap' }, h('span', { class: 'dim' }, 'Categoria'), select)),
        detail, scroller);
      draw();
    } catch (e) {
      clear(el).appendChild(errorBox(e.message, load));
    }
  }

  select.addEventListener('change', () => {
    catId = select.value;
    store.updatePlayerPrefs({ lastGuideCategory: catId });
    draw();
  });

  function timeHeader() {
    const head = h('div', { class: 'g-timeline', style: { width: `${width}px` } });
    for (let t = startSec; t < endSec; t += 1800) {
      head.appendChild(h('div', { class: 'g-slot', style: { left: `${((t - startSec) / 60) * PX_PER_MIN}px` } }, hhmm(t)));
    }
    return h('div', { class: 'g-row g-header' }, h('div', { class: 'g-channel g-corner' }, 'Canais'), head);
  }

  function nowLine() {
    const line = h('div', { class: 'g-now' });
    const place = () => {
      const x = ((Date.now() / 1000 - startSec) / 60) * PX_PER_MIN;
      line.style.left = `calc(var(--guide-ch) + ${x}px)`;
      line.classList.toggle('hidden', x < 0 || x > width);
    };
    place();
    clearInterval(nowTimer);
    nowTimer = setInterval(place, 30000);
    return line;
  }

  function draw() {
    if (observer) observer.disconnect();
    clear(grid);
    list = channelsFor(all, catId);
    if (!list.length) { grid.appendChild(emptyBox('Nenhum canal nesta categoria.')); return; }
    grid.append(timeHeader(), nowLine());
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        observer.unobserve(e.target);
        if (e.target.classList.contains('sentinel')) { e.target.remove(); addRows(); } else fillRow(e.target);
      }
    }, { root: scroller, rootMargin: '400px 0px' });
    let index = 0;
    function addRows() {
      const end = Math.min(list.length, index + ROW_CHUNK);
      for (; index < end; index++) {
        const c = list[index];
        const i = index;
        const r = h('div', { class: 'g-row', dataset: { idx: i } },
          h('button', { class: 'g-channel', title: c.name, onclick: () => playChannels(list, i) },
            h('span', { class: 'ch-num' }, c.num || ''), art(c.logo, c.name, 'ch-logo'), h('span', { class: 'ch-name' }, c.name)),
          h('div', { class: 'g-programs', style: { width: `${width}px` } }, h('div', { class: 'g-loading' })));
        grid.appendChild(r);
        observer.observe(r);
      }
      if (index < list.length) {
        const s = h('div', { class: 'sentinel' });
        grid.appendChild(s);
        observer.observe(s);
      }
    }
    addRows();
    // Começa mostrando "agora" um pouco à esquerda
    scroller.scrollLeft = 0;
  }

  async function fillRow(r) {
    const i = Number(r.dataset.idx);
    const c = list[i];
    const box = r.querySelector('.g-programs');
    let epg = [];
    try { epg = await limit(() => api.guideEpg(c.id)); } catch {}
    if (destroyed || !box.isConnected) return;
    clear(box);
    const shown = epg.filter((p) => p.end > startSec && p.start < endSec);
    if (!shown.length) {
      box.appendChild(h('div', { class: 'g-prog empty', style: { left: '0px', width: `${width}px` } }, h('span', null, 'Programação indisponível')));
      return;
    }
    for (const p of shown) {
      const s = Math.max(p.start, startSec);
      const e = Math.min(p.end, endSec);
      const left = ((s - startSec) / 60) * PX_PER_MIN;
      const w = Math.max(4, ((e - s) / 60) * PX_PER_MIN - 4);
      const nowSec = Date.now() / 1000;
      const airing = p.start <= nowSec && p.end > nowSec;
      const block = h('button', {
        class: `g-prog${airing ? ' now' : ''}${p.end <= nowSec ? ' past' : ''}`,
        style: { left: `${left}px`, width: `${w}px` },
        title: `${p.title} · ${hhmm(p.start)} – ${hhmm(p.end)}`,
        onmouseenter: () => showDetail(c, p),
        onfocus: () => showDetail(c, p),
        onclick: () => {
          showDetail(c, p);
          if (p.start <= Date.now() / 1000 && p.end > Date.now() / 1000) playChannels(list, i);
        },
      }, h('span', { class: 'g-prog-title' }, p.title), w > 90 ? h('span', { class: 'g-prog-time' }, `${hhmm(p.start)} – ${hhmm(p.end)}`) : null);
      box.appendChild(block);
    }
  }

  function showDetail(c, p) {
    const nowSec = Date.now() / 1000;
    const airing = p.start <= nowSec && p.end > nowSec;
    clear(detail).append(
      art(c.logo, c.name, 'guide-detail-logo'),
      h('div', { class: 'guide-detail-text' },
        h('div', { class: 'guide-detail-ch dim' }, c.num ? `${c.num} · ${c.name}` : c.name),
        h('div', { class: 'guide-detail-title' }, p.title,
          airing ? h('span', { class: 'live-badge' }, 'AGORA') : null),
        h('div', { class: 'dim' }, `${hhmm(p.start)} – ${hhmm(p.end)}`),
        p.description ? h('div', { class: 'guide-detail-desc' }, p.description) : null),
      airing ? h('button', { class: 'btn primary', onclick: () => playChannels(list, list.indexOf(c)) }, icon('play', 22), 'Assistir') : null);
  }

  load();
  return {
    el,
    destroy: () => { destroyed = true; if (observer) observer.disconnect(); clearInterval(nowTimer); },
  };
}
