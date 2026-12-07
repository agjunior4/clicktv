// Páginas de detalhes de filme e de série.
import { h, icon, clear, spinner, errorBox, art, formatTime } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';
import { favButton } from '../components.js';
import { playMovie, playEpisodes } from '../player.js';

function backButton(nav) {
  return h('button', { class: 'back-btn', title: 'Voltar (Esc)', onclick: () => nav.back() }, icon('back', 26), 'Voltar');
}

function metaLine(parts) {
  const out = [];
  parts.filter(Boolean).forEach((p, i) => {
    if (i > 0) out.push(h('span', { class: 'sep' }, '·'));
    out.push(typeof p === 'string' ? h('span', null, p) : p);
  });
  return out.length ? h('div', { class: 'meta' }, out) : null;
}

function ratingChip(r) {
  return r ? h('span', { class: 'chip' }, icon('star', 16), Number(r).toFixed(1)) : null;
}

function credits(label, value) {
  return value ? h('div', { class: 'credit' }, h('span', { class: 'dim' }, `${label}: `), value) : null;
}

function youtube(trailer) {
  if (!trailer) return null;
  return /^https?:/i.test(trailer) ? trailer : `https://www.youtube.com/watch?v=${encodeURIComponent(trailer)}`;
}

export function movieDetailsView(nav, id) {
  const el = h('div', { class: 'page details' });
  let destroyed = false;

  async function load() {
    clear(el).append(backButton(nav), spinner());
    try {
      const info = await api.movieInfo(id);
      if (!destroyed) render(info);
    } catch (e) {
      clear(el).append(backButton(nav), errorBox(e.message, load));
    }
  }

  function render(info) {
    const m = info.movie;
    const prog = store.progressFor('MOVIE', m.id);
    const pct = prog && prog.durationMs ? prog.positionMs / prog.durationMs : null;
    const reload = () => { if (!destroyed) render(info); };
    const trailer = youtube(info.trailer);
    clear(el).append(
      h('div', { class: 'details-bg' }, art(info.backdrop || m.poster, '', info.backdrop ? 'bg-img' : 'bg-img poster-blur'), h('div', { class: 'details-shade' })),
      backButton(nav),
      h('div', { class: 'details-body' },
        h('div', { class: 'details-poster' }, art(m.poster, m.name, 'poster-art')),
        h('div', { class: 'details-info' },
          h('h1', { class: 'details-title' }, m.name),
          metaLine([ratingChip(m.rating), info.releaseDate ? info.releaseDate.slice(0, 4) : null, info.genre, info.duration]),
          info.plot ? h('p', { class: 'plot' }, info.plot) : null,
          h('div', { class: 'details-actions' },
            prog
              ? h('button', { class: 'btn primary big', onclick: () => playMovie(m, prog.positionMs / 1000, { onClose: reload }) },
                icon('play', 26), `Continuar de ${formatTime(prog.positionMs / 1000)}`)
              : h('button', { class: 'btn primary big', onclick: () => playMovie(m, 0, { onClose: reload }) }, icon('play', 26), 'Assistir'),
            prog ? h('button', { class: 'btn ghost big', onclick: () => playMovie(m, 0, { onClose: reload }) }, icon('replay', 24), 'Do início') : null,
            favButton({ kind: 'MOVIE', id: String(m.id), title: m.name, image: m.poster }),
            trailer ? h('button', { class: 'btn ghost', onclick: () => window.native.openExternal(trailer) }, icon('movie', 22), 'Trailer') : null),
          pct ? h('div', { class: 'progress details-progress' }, h('div', { style: { width: `${pct * 100}%` } })) : null,
          h('div', { class: 'credits' }, credits('Elenco', info.cast), credits('Direção', info.director)))));
  }

  load();
  return { el, destroy: () => { destroyed = true; } };
}

export function seriesDetailsView(nav, id) {
  const el = h('div', { class: 'page details' });
  let destroyed = false;
  let season = null;

  async function load() {
    clear(el).append(backButton(nav), spinner());
    try {
      const info = await api.seriesInfo(id);
      if (!destroyed) render(info);
    } catch (e) {
      clear(el).append(backButton(nav), errorBox(e.message, load));
    }
  }

  function render(info) {
    const s = info.series;
    const all = [...info.seasons.values()].flat();
    const prog = store.progressList().find((p) => p.kind === 'EPISODE' && p.seriesId === String(s.id));
    const resumeIdx = prog ? all.findIndex((e) => String(e.id) === prog.id) : -1;
    const reload = () => { if (!destroyed) render(info); };
    if (season === null || !info.seasons.has(season)) {
      season = resumeIdx >= 0 ? all[resumeIdx].season : (info.seasons.keys().next().value ?? null);
    }

    const playBtn = resumeIdx >= 0
      ? h('button', { class: 'btn primary big', onclick: () => playEpisodes(info, all, resumeIdx, prog.positionMs / 1000, { onClose: reload }) },
        icon('play', 26), `Continuar T${all[resumeIdx].season} E${all[resumeIdx].number}`)
      : all.length
        ? h('button', { class: 'btn primary big', onclick: () => playEpisodes(info, all, 0, 0, { onClose: reload }) }, icon('play', 26), 'Assistir T1 E1'.replace('T1 E1', `T${all[0].season} E${all[0].number}`))
        : null;

    const tabs = h('div', { class: 'season-tabs' });
    const episodesEl = h('div', { class: 'episodes' });
    const drawSeason = () => {
      clear(tabs);
      for (const n of info.seasons.keys()) {
        tabs.appendChild(h('button', { class: `tab${n === season ? ' active' : ''}`, onclick: () => { season = n; drawSeason(); } }, `Temporada ${n}`));
      }
      clear(episodesEl);
      const watched = store.watched();
      for (const e of info.seasons.get(season) || []) {
        const idx = all.indexOf(e);
        const ep = store.progressFor('EPISODE', e.id);
        const pct = ep && ep.durationMs ? ep.positionMs / ep.durationMs : null;
        const seen = !!watched[`EPISODE:${e.id}`];
        episodesEl.appendChild(h('button', { class: 'episode', onclick: () => playEpisodes(info, all, idx, ep ? ep.positionMs / 1000 : 0, { onClose: reload }) },
          h('div', { class: 'episode-art' }, art(e.image || s.cover, e.title, 'wide-art'), h('div', { class: 'wide-play' }, icon('play', 30)),
            pct ? h('div', { class: 'progress card-progress' }, h('div', { style: { width: `${pct * 100}%` } })) : null),
          h('div', { class: 'episode-text' },
            h('div', { class: 'episode-title' }, h('span', { class: 'accent' }, `${e.number}. `), e.title,
              seen ? h('span', { class: 'seen', title: 'Assistido' }, icon('check', 18)) : null),
            e.duration ? h('div', { class: 'dim small' }, e.duration) : null,
            e.plot ? h('div', { class: 'episode-plot' }, e.plot) : null)));
      }
    };

    clear(el).append(
      h('div', { class: 'details-bg' }, art(info.backdrop || s.cover, '', info.backdrop ? 'bg-img' : 'bg-img poster-blur'), h('div', { class: 'details-shade' })),
      backButton(nav),
      h('div', { class: 'details-body' },
        h('div', { class: 'details-poster' }, art(s.cover, s.name, 'poster-art')),
        h('div', { class: 'details-info' },
          h('h1', { class: 'details-title' }, s.name),
          metaLine([ratingChip(s.rating), s.year, s.genre, info.seasons.size ? `${info.seasons.size} ${info.seasons.size === 1 ? 'temporada' : 'temporadas'}` : null]),
          s.plot ? h('p', { class: 'plot' }, s.plot) : null,
          h('div', { class: 'details-actions' }, playBtn, favButton({ kind: 'SERIES', id: String(s.id), title: s.name, image: s.cover })),
          h('div', { class: 'credits' }, credits('Elenco', info.cast), credits('Direção', info.director)))),
      all.length
        ? h('section', { class: 'season-section' }, tabs, episodesEl)
        : h('div', { class: 'empty-box' }, 'Nenhum episódio disponível ainda.'));
    drawSeason();
  }

  load();
  return { el, destroy: () => { destroyed = true; } };
}
