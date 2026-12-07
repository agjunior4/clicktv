// Tela de login: servidor, usuário e senha (padrão Xtream Codes).
import { h, icon, logo, isTV } from '../util.js';
import * as api from '../api.js';
import * as store from '../store.js';

export function loginView(onLoggedIn) {
  const last = store.getLastLogin() || {};
  const server = h('input', { class: 'input', id: 'server', placeholder: 'http://servidor.com:8080 ou link M3U', autocomplete: 'off', spellcheck: 'false', value: last.server || '' });
  const user = h('input', { class: 'input', id: 'username', placeholder: 'Usuário', autocomplete: 'off', spellcheck: 'false', value: last.username || '' });
  const pass = h('input', { class: 'input', id: 'password', placeholder: 'Senha', type: 'password', autocomplete: 'off' });
  const eye = h('button', { class: 'input-eye', type: 'button', title: 'Mostrar senha', onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    eye.replaceChildren(icon(pass.type === 'password' ? 'eye' : 'eyeOff', 22));
  } }, icon('eye', 22));
  const error = h('div', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn primary big', type: 'submit' }, 'Entrar');

  // TV: o "OK/Concluído" do teclado da TV passa para o próximo campo em vez de enviar.
  if (isTV()) {
    [[server, user], [user, pass]].forEach(([from, to]) => from.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); from.dispatchEvent(new Event('change')); to.focus(); }
    }));
    pass.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit.focus(); }
    });
  }

  // Colar um link M3U no campo servidor preenche usuário e senha.
  server.addEventListener('change', () => {
    const p = api.parseServer(server.value);
    if (p && p.username && p.password) {
      server.value = p.server;
      user.value = p.username;
      pass.value = p.password;
    }
  });

  const form = h('form', { class: 'login-form', onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = '';
    const parsed = api.parseServer(server.value);
    if (!parsed) { error.textContent = 'Informe o endereço do servidor.'; server.focus(); return; }
    const username = (user.value || parsed.username || '').trim();
    const password = pass.value || parsed.password || '';
    if (!username) { error.textContent = 'Informe o usuário.'; user.focus(); return; }
    if (!password) { error.textContent = 'Informe a senha.'; pass.focus(); return; }
    submit.disabled = true;
    submit.replaceChildren(h('span', { class: 'spinner small dark' }), 'Entrando...');
    try {
      await api.login({ server: parsed.server, username, password });
      onLoggedIn();
    } catch (err) {
      error.textContent = err.message || 'Não foi possível entrar.';
      submit.disabled = false;
      submit.replaceChildren('Entrar');
    }
  } },
  h('h1', null, 'Entrar'),
  h('p', { class: 'dim' }, 'Use os dados de acesso enviados pelo seu provedor.'),
  h('label', { for: 'server' }, 'Servidor'), server,
  h('label', { for: 'username' }, 'Usuário'), user,
  h('label', { for: 'password' }, 'Senha'), h('div', { class: 'input-wrap' }, pass, eye),
  error, submit,
  h('p', { class: 'disclaimer' }, 'O Click TV é apenas um reprodutor. Não vendemos nem fornecemos canais, filmes ou listas: use o acesso do seu provedor.'));

  const el = h('div', { class: 'login' },
    h('div', { class: 'login-drag' }),
    h('div', { class: 'login-brand' },
      logo(132),
      h('div', { class: 'login-tagline' }, 'Seu reprodutor de IPTV,', h('br'), h('span', { class: 'accent' }, isTV() ? 'agora na sua TV LG.' : document.body.classList.contains('phone') ? 'agora no seu iPhone.' : 'agora no computador.')),
      h('ul', { class: 'login-features' },
        h('li', null, icon('live', 22), 'TV ao vivo com guia de programação'),
        h('li', null, icon('movie', 22), 'Filmes e séries com continuar assistindo'),
        h('li', null, icon('settings', 22), 'Áudio, legendas e formato da tela'))),
    h('div', { class: 'login-panel' }, form));

  return {
    el,
    onShow: () => (last.server ? (last.username ? pass : user) : server).focus(),
  };
}
