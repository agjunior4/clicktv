// Abertura animada da marca Click TV (≈5 s). Pula com clique, toque ou qualquer tecla.
// Feita com animações CSS (funciona também nas TVs LG mais antigas) e um pouco de JavaScript
// para "desenhar" as letras pelo contorno.
import { LOGO_SVG } from './util.js';

const DURATION = 5000;

export function playIntro() {
  return new Promise((resolve) => {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const root = document.createElement('div');
    root.className = `intro${reduced ? ' intro-reduced' : ''}`;
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="intro-glow"></div>
      <div class="intro-rings"><i></i><i></i><i></i></div>
      <div class="intro-stage">
        <div class="intro-logo">${LOGO_SVG}<div class="intro-shine"></div></div>
        <div class="intro-word"><span>C</span><span>L</span><span>I</span><span>C</span><span>K</span><b></b><span class="tv">T</span><span class="tv">V</span></div>
        <div class="intro-tag">Seu reprodutor de IPTV</div>
      </div>`;

    // Partes do logo: quadro, letras (5 caminhos) e selo TV.
    const svg = root.querySelector('svg');
    const [frame, letters, badge] = svg.children;
    frame.classList.add('ilogo-frame');
    // O selo já tem transform próprio: anima um <g> por fora para não perder a posição.
    const wrap = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.insertBefore(wrap, badge);
    wrap.appendChild(badge);
    wrap.classList.add('ilogo-badge');
    wrap.style.transformOrigin = '185px 275px';
    badge.lastElementChild.classList.add('ilogo-play');
    Array.prototype.forEach.call(letters.children, (p, i) => {
      p.classList.add('ilogo-letter');
      let len = 600;
      try { len = Math.ceil(p.getTotalLength()) || len; } catch (e) { /* sem medida: usa padrão */ }
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.style.animationDelay = `${0.45 + i * 0.2}s, ${0.95 + i * 0.2}s`;
      if (i === 3) { p.classList.add('ilogo-dot'); p.style.animationDelay += ', 1.95s'; }
    });

    document.body.appendChild(root);

    // Locução + trilha (5 s, sincronizada com a animação). Se o aparelho bloquear o som, segue sem.
    let audio = null;
    if (!reduced) {
      try {
        audio = new Audio('audio/intro.m4a');
        audio.volume = 1;
        const p = audio.play();
        if (p && p.catch) p.catch(() => {});
      } catch (e) { audio = null; }
    }
    const fadeAudio = () => {
      if (!audio) return;
      const a = audio; audio = null;
      const iv = setInterval(() => {
        a.volume = Math.max(0, a.volume - 0.1);
        if (a.volume <= 0.01) { clearInterval(iv); a.pause(); a.src = ''; }
      }, 40);
    };

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
      root.classList.add('intro-out');
      fadeAudio();
      setTimeout(() => { root.remove(); resolve(); }, 450);
    };
    const onKey = (e) => { e.preventDefault(); e.stopPropagation(); finish(); };
    const timer = setTimeout(finish, reduced ? 1200 : DURATION - 300);
    window.addEventListener('keydown', onKey, true);
    root.addEventListener('click', finish);
    root.addEventListener('touchstart', finish, { passive: true });
  });
}
