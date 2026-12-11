/* =========================================================
   Awake — não deixa a tela do celular apagar.

   1) Screen Wake Lock (Chrome/Android, Safari iOS 16.4+).
   2) Plano B: vídeo preto e silencioso tocando, para navegadores que
      não têm o recurso ou recusam o pedido. Só entra se o 1 falhar,
      porque no iPhone ele pode pausar a música de outro app.

   O pedido pode ser recusado se o navegador ainda não reconheceu o toque,
   então tentamos de novo a cada toque/tecla e a cada poucos segundos
   enquanto a tela precisar ficar ligada.

   Awake.hold()         segura a tela até segunda ordem
   Awake.holdFor(ms)    segura só por mais um tempo
   Awake.onchange = fn  recebe 'off' | 'on' | 'video' | 'blocked'
   ========================================================= */
(function (global) {
  'use strict';
  const RETRY_MS = 5000;
  let wanted = false;
  let sentinel = null;   // trava nativa ativa
  let pending = false;   // pedido nativo em andamento
  let video = null;
  let offTimer = 0, retryTimer = 0;
  let state = 'off';

  const api = { onchange: null, hold, holdFor, get state() { return state; } };

  function setState(next) {
    if (next === state) return;
    state = next;
    if (api.onchange) api.onchange(next);
  }
  const videoOn = () => !!video && !video.paused && !video.ended;

  async function tryNative() {
    if (sentinel) return true;
    if (!navigator.wakeLock) return false;
    const lock = await navigator.wakeLock.request('screen');
    if (!wanted) { lock.release().catch(() => {}); return true; }
    sentinel = lock;
    lock.addEventListener('release', () => {
      if (sentinel === lock) sentinel = null;
      if (wanted) acquire(); // o sistema soltou sozinho: pega de novo
    });
    return true;
  }

  function makeVideo() {
    const v = document.createElement('video');
    v.src = 'assets/awake/silent.mp4';
    v.preload = 'auto';
    v.setAttribute('playsinline', '');
    v.setAttribute('aria-hidden', 'true');
    v.tabIndex = -1;
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none';
    // sem o atributo "loop": com ele o iOS não segura a tela
    v.addEventListener('timeupdate', () => { if (v.currentTime > 280) v.currentTime = 1; });
    document.body.appendChild(v);
    return v;
  }
  async function tryVideo() {
    if (videoOn()) return true;
    video = video || makeVideo();
    // não fica preso se o vídeo demorar a carregar
    await Promise.race([video.play(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]);
    if (!wanted) video.pause();
    return true;
  }

  async function acquire() {
    if (!wanted || pending || document.visibilityState !== 'visible') return;
    if (sentinel) { setState('on'); return; }
    pending = true;
    let ok = null;
    try { if (await tryNative()) ok = 'on'; } catch (e) { /* recusado: tenta o vídeo */ }
    if (!ok) { try { if (await tryVideo()) ok = 'video'; } catch (e) { /* precisa de um toque */ } }
    pending = false;
    if (!wanted) { drop(); return; }
    if (ok === 'on' && videoOn()) video.pause(); // a trava nativa basta
    setState(ok || 'blocked');
  }

  function drop() {
    const lock = sentinel;
    sentinel = null;
    if (lock) lock.release().catch(() => {});
    if (video) video.pause();
    setState('off');
  }

  function hold() {
    wanted = true;
    clearTimeout(offTimer);
    if (!retryTimer) retryTimer = setInterval(acquire, RETRY_MS);
    acquire();
  }
  function holdFor(ms) {
    if (!wanted) return;
    clearTimeout(offTimer);
    offTimer = setTimeout(() => {
      wanted = false;
      clearInterval(retryTimer); retryTimer = 0;
      drop();
    }, ms);
  }

  // o navegador só libera estes recursos depois de um toque/tecla reconhecido
  ['pointerup', 'touchend', 'click', 'keydown'].forEach((type) => {
    document.addEventListener(type, () => { if (wanted && !sentinel) acquire(); }, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', acquire);

  global.Awake = api;
})(window);
