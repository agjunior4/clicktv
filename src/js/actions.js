// Ações usadas por várias telas (retomar reprodução, abrir canal...).
import * as api from './api.js';
import * as store from './store.js';
import { playMovie, playEpisodes, playChannels } from './player.js';
import { toast } from './util.js';

/** Retoma um item de "Continuar assistindo". */
export async function resume(p, opts) {
  try {
    if (p.kind === 'MOVIE') {
      const info = await api.movieInfo(p.id);
      playMovie(info.movie, p.positionMs / 1000, opts);
    } else if (p.kind === 'EPISODE' && p.seriesId) {
      const info = await api.seriesInfo(p.seriesId);
      const all = [...info.seasons.values()].flat();
      const idx = all.findIndex((e) => String(e.id) === String(p.id));
      if (idx < 0) throw new Error('Episódio não encontrado.');
      playEpisodes(info, all, idx, p.positionMs / 1000, opts);
    }
  } catch (e) {
    toast(e.message || 'Não foi possível abrir.');
  }
}

/** Abre um canal pelo id, usando a lista indicada (ou todos os canais). */
export async function playChannelById(id, list, opts) {
  try {
    const all = list || (await api.channels());
    const idx = all.findIndex((c) => String(c.id) === String(id));
    if (idx < 0) throw new Error('Canal não encontrado.');
    playChannels(all, idx, opts);
  } catch (e) {
    toast(e.message || 'Não foi possível abrir o canal.');
  }
}

/** Fração assistida (0–1) de um filme/episódio, ou null. */
export function progressOf(kind, id) {
  const p = store.progressFor(kind, id);
  return p && p.durationMs > 0 ? Math.min(1, p.positionMs / p.durationMs) : null;
}
