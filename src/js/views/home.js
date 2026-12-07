// Início: destaque rotativo e fileiras (continuar assistindo, lançamentos, séries, canais).
import { h, icon, clear, spinner, errorBox, art } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';
import { posterCard, wideCard, channelTile, row, favButton } from '../components.js';
import { resume, playChannelById } from '../actions.js';
import { playMovie } from '../player.js';

export function homeView(nav) {
  const el = h('div', { class: 'page home' });
  let heroTimer = null;
  let destroyed = false;

  async function load() {
    clear(el).appendChild(spinner('Carregando seu conteúdo...'));
    const [mv, sr, ch] = await Promise.allSettled([api.movies(), api.series(), api.channels()]);
    if (destroyed) return;
    if (mv.status === 'rejected' && sr.status === 'rejected' && ch.status === 'rejected') {
      clear(el).appendChild(errorBox(mv.reason.message || 'Não foi possível carregar.', load));
      return;
    }
    const movies = mv.status === 'fulfilled' ? mv.value : [];
    const series = sr.status === 'fulfilled' ? sr.value : [];
    const channels = ch.status === 'fulfilled' ? ch.value : [];
    render(movies, series, channels);
  }

  function render(movies, series, channels) {
    clear(el);
    const latest = movies.filter((m) => m.poster).sort((a, b) => b.added - a.added).slice(0, 24);
    const newIds = new Set(latest.slice(0, 10).map((m) => m.id));
    const featured = latest.slice(0, 6);
    if (featured.length) el.appendChild(hero(featured));
    else el.appendChild(h('div', { class: 'hero-spacer' }));

    const rows = h('div', { class: 'rows' });
    el.appendChild(rows);

    const progress = store.progressList();
    if (progress.length) {
      rows.appendChild(row('Continuar assistindo', progress.map((p) => wideCard({
        title: p.title,
        subtitle: p.subtitle,
        image: p.image,
        progress: p.durationMs ? p.positionMs / p.durationMs : 0,
        onClick: () => resume(p, { onClose: () => nav.reload() }),
        onRemove: () => { store.removeProgress(p.kind, p.id); nav.reload(); },
      }))));
    }

    const recentIds = store.recentChannels();
    if (recentIds.length && channels.length) {
      const byId = new Map(channels.map((c) => [String(c.id), c]));
      const recent = recentIds.map((id) => byId.get(id)).filter(Boolean);
      if (recent.length) {
        rows.appendChild(row('Canais assistidos recentemente', recent.map((c) => channelTile({
          name: c.name, logo: c.logo, num: c.num, onClick: () => playChannelById(c.id, recent),
        })), { cls: 'channels' }));
      }
    }

    if (latest.length) {
      rows.appendChild(row('Lançamentos em filmes', latest.map((m) => posterCard({
        title: m.name, image: m.poster, rating: m.rating, badge: newIds.has(m.id) ? 'NOVO' : null, onClick: () => nav.openMovie(m.id),
      })), { action: h('button', { class: 'link', onclick: () => nav.go('movies') }, 'Ver todos') }));
    }

    const topSeries = series.filter((s) => s.cover).sort((a, b) => b.lastModified - a.lastModified).slice(0, 24);
    if (topSeries.length) {
      rows.appendChild(row('Séries atualizadas', topSeries.map((s) => posterCard({
        title: s.name, image: s.cover, rating: s.rating, onClick: () => nav.openSeries(s.id),
      })), { action: h('button', { class: 'link', onclick: () => nav.go('series') }, 'Ver todas') }));
    }

    const favs = store.favorites().filter((f) => f.kind !== 'LIVE');
    if (favs.length) {
      rows.appendChild(row('Minha Lista', favs.map((f) => posterCard({
        title: f.title, image: f.image, onClick: () => (f.kind === 'MOVIE' ? nav.openMovie(f.id) : nav.openSeries(f.id)),
      }))));
    }

    const best = movies.filter((m) => m.poster && m.rating).sort((a, b) => b.rating - a.rating).slice(0, 24);
    if (best.length >= 6) {
      rows.appendChild(row('Mais bem avaliados', best.map((m) => posterCard({
        title: m.name, image: m.poster, rating: m.rating, onClick: () => nav.openMovie(m.id),
      }))));
    }

    if (!rows.children.length && !featured.length) {
      rows.appendChild(h('div', { class: 'empty-box' }, 'Seu provedor ainda não tem filmes ou séries. Veja os canais em "Ao vivo".'));
    }
  }

  function hero(featured) {
    let index = 0;
    const bg = h('div', { class: 'hero-bg' });
    const content = h('div', { class: 'hero-content' });
    const dots = h('div', { class: 'hero-dots' }, featured.map((_, i) => h('button', { class: 'dot', 'aria-label': `Destaque ${i + 1}`, onclick: () => show(i, true) })));
    const box = h('section', { class: 'hero' }, bg, h('div', { class: 'hero-shade' }), content);
    content.appendChild(dots);

    async function show(i, manual = false) {
      index = i;
      [...dots.children].forEach((d, j) => d.classList.toggle('active', j === i));
      const m = featured[i];
      let info = null;
      try { info = await api.movieInfo(m.id); } catch {}
      if (destroyed || index !== i) return;
      const img = (info && info.backdrop) || m.poster;
      const layer = art(img, '', 'hero-img');
      if (!(info && info.backdrop)) layer.classList.add('poster-blur');
      bg.appendChild(layer);
      while (bg.children.length > 2) bg.firstChild.remove();
      requestAnimationFrame(() => layer.classList.add('in'));

      const meta = [];
      if (m.rating) meta.push(h('span', { class: 'chip' }, icon('star', 16), Number(m.rating).toFixed(1)));
      const year = info && info.releaseDate ? info.releaseDate.slice(0, 4) : null;
      [year, info && info.genre, info && info.duration].filter(Boolean).forEach((t, k) => {
        if (k > 0 || meta.length) meta.push(h('span', { class: 'sep' }, '·'));
        meta.push(h('span', null, t));
      });
      const prog = store.progressFor('MOVIE', m.id);
      const text = h('div', { class: 'hero-text' },
        h('div', { class: 'eyebrow' }, 'Em destaque'),
        h('h1', { class: 'hero-title' }, m.name),
        meta.length ? h('div', { class: 'meta' }, meta) : null,
        info && info.plot ? h('p', { class: 'hero-plot' }, info.plot) : null,
        h('div', { class: 'hero-actions' },
          h('button', { class: 'btn primary big', onclick: () => playMovie(info ? info.movie : m, prog ? prog.positionMs / 1000 : 0, { onClose: () => nav.reload() }) },
            icon('play', 26), prog ? 'Continuar' : 'Assistir'),
          h('button', { class: 'btn ghost big', onclick: () => nav.openMovie(m.id) }, icon('info', 24), 'Mais informações'),
          favButton({ kind: 'MOVIE', id: String(m.id), title: m.name, image: m.poster }, { compact: true })));
      content.querySelector('.hero-text')?.remove();
      content.insertBefore(text, dots);
      if (manual) restart();
    }

    function restart() {
      clearInterval(heroTimer);
      heroTimer = setInterval(() => {
        if (document.body.classList.contains('playing') || el.classList.contains('covered') || box.contains(document.activeElement)) return;
        show((index + 1) % featured.length);
      }, 9000);
    }

    show(0);
    restart();
    return box;
  }

  load();
  return {
    el,
    destroy: () => { destroyed = true; clearInterval(heroTimer); },
  };
}
