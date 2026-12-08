// Conta: dados da assinatura, preferências e sair.
import { h, icon, clear, formatDate, toast, confirmDialog, isTV, isPhone } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';

export function accountView(nav) {
  const el = h('div', { class: 'page account' });
  let version = '';

  function field(label, value, cls = '') {
    return h('div', { class: 'field' }, h('div', { class: 'field-label' }, label), h('div', { class: 'field-value ' + cls }, value));
  }

  function statusText(a) {
    const s = (a.status || '').toLowerCase();
    if (s === 'active') return a.isTrial ? 'Ativa (teste)' : 'Ativa';
    if (s === 'expired') return 'Vencida';
    return a.status;
  }

  function render() {
    const a = api.getAccount();
    const c = api.getCreds() || {};
    const fmt = store.liveFormat();
    const fmtBtn = (value, label, desc) => h('button', {
      class: `option${fmt === value ? ' active' : ''}`,
      onclick: () => { store.setLiveFormat(value); toast(`Formato dos canais: ${label}`); render(); },
    }, h('span', { class: 'radio' }), h('span', null, h('strong', null, label), h('span', { class: 'dim small block' }, desc)));

    clear(el).append(
      h('h1', { class: 'page-title' }, 'Conta'),
      h('div', { class: 'cards' },
        h('section', { class: 'card' },
          h('h2', null, 'Assinatura'),
          a
            ? h('div', { class: 'fields' },
              field('Usuário', a.username || c.username),
              field('Situação', statusText(a), (a.status || '').toLowerCase() === 'active' ? 'ok' : 'warn'),
              field('Vencimento', a.expiresAt ? formatDate(a.expiresAt) : 'Sem vencimento'),
              field('Conexões', `${a.activeConnections} em uso de ${a.maxConnections}`),
              field('Servidor', c.server || ''))
            : h('div', { class: 'fields' }, field('Usuário', c.username || ''), field('Servidor', c.server || ''),
              h('div', { class: 'dim' }, 'Não foi possível consultar a assinatura agora.'))),
        h('section', { class: 'card' },
          h('h2', null, 'Formato dos canais ao vivo'),
          h('p', { class: 'dim' }, 'Se algum canal não abrir ou travar muito, experimente o outro formato.'),
          h('div', { class: 'options' },
            fmtBtn('ts', 'MPEG-TS (.ts)', 'Padrão. Troca de canal mais rápida.'),
            fmtBtn('m3u8', 'HLS (.m3u8)', 'Mais estável em conexões instáveis.'))),
        isPhone() ? null : h('section', { class: 'card' },
          h('h2', null, isTV() ? 'Botões do controle' : 'Atalhos do teclado'),
          h('div', { class: 'shortcuts' },
            ...(isTV() ? [
              ['OK', 'Abrir / pausar / continuar'],
              ['◀ ▶', 'Voltar / avançar 10 s (filmes)'],
              ['▲ ▼', 'Trocar de canal (ao vivo)'],
              ['CH + −', 'Trocar de canal'],
              ['0–9', 'Digitar o número do canal'],
              ['▼', 'Áudio, legendas e formato (filmes)'],
              ['◀', 'Áudio, legendas e formato (ao vivo)'],
              ['▶', 'Lista de canais (ao vivo)'],
              ['Voltar', 'Voltar / fechar'],
            ] : [
              ['Espaço', 'Pausar / continuar'],
              ['← →', 'Voltar / avançar 10 s (filmes)'],
              ['↑ ↓', 'Trocar de canal (ao vivo) ou volume'],
              ['0–9', 'Digitar o número do canal'],
              ['F', 'Tela cheia'],
              ['M', 'Sem som'],
              ['O', 'Áudio, legendas e formato da tela'],
              ['L', 'Lista de canais'],
              ['Esc', 'Voltar'],
              [document.body.classList.contains('platform-darwin') ? '⌘F' : 'Ctrl+F', 'Buscar'],
            ]).map(([k, d]) => h('div', { class: 'shortcut' }, h('kbd', null, k), h('span', null, d))))),
        h('section', { class: 'card' },
          h('h2', null, 'Aplicativo'),
          h('div', { class: 'fields' }, field('Versão', version || '...')),
          h('div', { class: 'row gap wrap' },
            h('button', { class: 'btn ghost', onclick: () => { api.clearCache(); toast('Listas atualizadas'); nav.go('home'); } }, icon('refresh', 20), 'Atualizar listas'),
            window.native.log ? h('button', { class: 'btn ghost', onclick: async () => {
              const text = await window.native.log();
              try { await navigator.clipboard.writeText(`Click TV ${version} — diagnóstico\n${text}`); toast('Diagnóstico copiado. Cole na conversa com o suporte.'); } catch (e) { toast('Não foi possível copiar.'); }
            } }, icon('info', 20), 'Copiar diagnóstico') : null,
            h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog(isTV() ? 'Sair da sua conta nesta TV?' : isPhone() ? 'Sair da sua conta neste celular?' : 'Sair da sua conta neste computador?', { ok: 'Sair', danger: true })) nav.logout(); } }, icon('logout', 20), 'Sair da conta')),
          h('p', { class: 'disclaimer' }, 'O Click TV é apenas um reprodutor. Não vendemos nem fornecemos canais, filmes ou listas.'))));
  }

  window.native.info().then((i) => { version = i.version; render(); });
  render();
  api.refreshAccount().then(render).catch(() => {});
  return { el };
}
