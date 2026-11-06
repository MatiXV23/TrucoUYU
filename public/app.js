'use strict';

(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const rad = (d) => (d * Math.PI) / 180;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const SUIT_NAMES = { o: 'oro', c: 'copa', e: 'espada', b: 'basto' };
  const SEAT_COLORS = ['#4aa8ff', '#ff6b5b', '#7ed957', '#ffb84d', '#c792ff', '#ffe066'];
  const TEAM_COLORS = ['var(--teamA)', 'var(--teamB)'];
  const PIEZA_VAL = { 2: 30, 4: 29, 5: 28, 11: 27, 10: 27 };
  // Debe coincidir con las media queries de style.css donde el panel lateral pasa a ser un cajón.
  const DRAWER_MQ = '(max-width: 900px), (max-height: 520px) and (orientation: landscape)';
  const MENUS = {
    envido: [['envido', 'Envido'], ['real', 'Real envido'], ['falta', 'Falta envido']],
    flor: [['flor', 'Flor'], ['contraflor', 'Contraflor'], ['alresto', 'Contraflor al resto']],
  };
  // [gesto, descripción del gesto, qué significa]
  // Señas: [gesto, espejado (el mismo gesto para el otro lado), qué significa].
  const SENAS = {
    p2: ['🤨', false, '2 de la muestra'],
    p4: ['😙', false, '4 de la muestra'],
    p5: ['🐽', false, '5 de la muestra'],
    p11: ['😉', false, '11 de la muestra'],
    p10: ['😉', true, '10 de la muestra'],
    unos: ['😏', false, '1 de espada o de basto'],
    sietes: ['😏', true, '7 de espada o de oro'],
    tres: ['🫦', false, '3'],
    dos: ['😮', false, '2'],
    uno: ['😛', false, '1'],
    nada: ['😑', false, 'No tengo nada'],
  };
  // El truco va en orden y en cada momento hay uno solo para cantar: el botón canta ese directamente.
  const TRUCO_STEPS = [['truco', 'Truco'], ['retruco', 'Retruco'], ['vale4', 'Vale cuatro']];
  const senaFace = ([emoji, mirrored]) => `<span class="emo${mirrored ? ' mirror' : ''}">${emoji}</span>`;
  // Frases por categoría: [título, frases, solo con compañeros]. En el mano a mano no salen las de ponerse de
  // acuerdo con el compañero, solo las de chicanear.
  const FRASE_GRUPOS = [
    ['Respuestas', ['Sí', 'No', 'Voy', 'Ni loco', 'Salgo con algo', 'Tengo tantos', 'Lo complico'], false],
    ['Llamadas', ['Vení', 'Vengan', 'Vamos al pie', 'Vamos al codo', 'Hacé primera', '¿Hago primera?', 'Gritale', 'Complicalo',
      'Los tantos', '¿Tantos?', 'Te queda algo', '¿Qué hacemos?'], true],
    ['Boludeadas', ['Vamo y vamo', 'Puntos bobos', 'Regalando tantos', 'Esa nació muerta', 'Calzó justito', 'Agarrate Catalina',
      'Ta brava', 'Puro verso', 'Te la vi venir', 'Cantá si sos guapo', '¿Te achicaste?', 'Hoy no es tu día', 'Mirá lo que tengo',
      'Esa la tenía guardada', 'Seguí participando', 'Tranqui, que es larga', 'Sos mi hijo', 'Te tengo de hijo'], false],
    ['Aliento', ['¡Vamo arriba!', 'Bien jugada', 'Buena, compañero', 'La próxima es nuestra'], false],
  ];
  const FRASES = FRASE_GRUPOS.flatMap(([, list]) => list);
  const TEAM_FRASES = new Set([...FRASE_GRUPOS.filter(([, , team]) => team).flatMap(([, list]) => list), 'Voy', 'Salgo con algo',
    'Tengo tantos', 'Lo complico', 'Buena, compañero', 'La próxima es nuestra']);
  // Una frase que además canta: sale como el truco, con su texto.
  const TRUCO_BRAVO = '¡Truco hijoeunagranputa!';
  // Reacciones rápidas: [cara, texto, nombre]. Las mismas claves que EMOTES en server.js.
  const SOL = '<svg class="sol" viewBox="-50 -50 100 100" aria-hidden="true"><g fill="#f2c14e">' +
    Array.from({ length: 16 }, (_, i) => `<path transform="rotate(${i * 22.5})" d="${i % 2 ? 'M-4-27 L0-47 L4-27' : 'M-5-27 Q-9-36 0-46 Q5-36 5-27'}"/>`).join('') +
    '<circle r="26"/></g><g fill="#8a5a12"><circle cx="-9" cy="-5" r="3.2"/><circle cx="9" cy="-5" r="3.2"/></g>' +
    '<path d="M-10 9 Q0 17 10 9" fill="none" stroke="#8a5a12" stroke-width="3" stroke-linecap="round"/></svg>';
  // El ciervo es una foto recortada, sin fondo: la cabeza de un perrito que parece un cervatillo.
  const CIERVO = '<img class="ciervo" src="/emotes/ciervo.png" alt="" draggable="false">';
  // Cartel de «prohibido bebés», dibujado acá: dos bebés tachados.
  const BEBE = '<circle cy="-9" r="7.2"/><circle cx="-7.2" cy="-8.4" r="2.2"/><circle cx="7.2" cy="-8.4" r="2.2"/>' +
    '<path d="M-3-15.5 l-1-4 M0-16 v-4.5 M3-15.5 l1-4" stroke="#262626" stroke-width="1.6" stroke-linecap="round"/>' +
    '<ellipse cy="4.5" rx="6.8" ry="7.4"/>' +
    '<path d="M-4 0 L-14.5-4.5 M4 0 L14.5-4.5" stroke="#262626" stroke-width="3.8" stroke-linecap="round"/>' +
    '<path d="M-4 9.5 L-11.5 13.5 M4 9.5 L11.5 13.5" stroke="#262626" stroke-width="4.4" stroke-linecap="round"/>' +
    '<ellipse cx="-13" cy="13.2" rx="2.8" ry="3.4"/><ellipse cx="13" cy="13.2" rx="2.8" ry="3.4"/>';
  const NINO = '<svg class="nino" viewBox="-50 -50 100 100" aria-hidden="true">' +
    '<circle r="46" fill="#f3f3f3"/>' +
    `<g fill="#262626"><g transform="translate(-14 -14) scale(0.95)">${BEBE}</g><g transform="translate(14 15) scale(0.95)">${BEBE}</g></g>` +
    '<path d="M-29 21 L29-21" stroke="#c4111c" stroke-width="9"/>' +
    '<circle r="41.5" fill="none" stroke="#c4111c" stroke-width="9"/><circle r="46.5" fill="none" stroke="#9a9a9a" stroke-width="1.4"/></svg>';
  // Bambi: el cervatillo de la foto, dibujado por partes para que orejas, cabeza, ojos y lengua se muevan cada uno por su lado.
  // Cada parte animada se dibuja alrededor de su (0,0), que es el punto sobre el que gira.
  const BAMBI_OJO = (x, y, n) => `<g transform="translate(${x} ${y})"><ellipse rx="6.5" ry="6.9" fill="#d9a968"/>` +
    `<g class="bb-ojo${n}"><ellipse rx="5.6" ry="6" fill="#1c120d"/><circle cx="-1.8" cy="-2.2" r="1.9" fill="#fff"/><circle cx="1.9" cy="2.2" r="0.9" fill="#fff" opacity=".7"/></g></g>`;
  const BAMBI = '<svg class="bambi" viewBox="-50 -50 100 100" aria-hidden="true">' +
    // Cuello: termina en el borde del círculo.
    '<path d="M-22 41.5C-18 32-8 26 6 22C20 18 32 19 40 24.7A47 47 0 0 1-22 41.5Z" fill="#a9682f"/>' +
    '<g fill="#fff4dc"><ellipse cx="12" cy="31" rx="2.1" ry="1.6"/><ellipse cx="23" cy="29.5" rx="1.7" ry="1.3"/><ellipse cx="31" cy="33" rx="1.5" ry="1.2"/><ellipse cx="4" cy="39" rx="1.7" ry="1.3"/><ellipse cx="18" cy="39" rx="1.8" ry="1.4"/></g>' +
    '<g transform="translate(8 18)"><g class="bb-cabeza"><g transform="translate(-8 -18)">' +
    // Oreja de atrás, hacia la derecha.
    '<g transform="translate(12 8)"><g class="bb-oreja bb-oreja2"><path d="M0-9C8-18 22-22 32-20C30-8 20 6 3 9Q-3 0 0-9Z" fill="#a9682f"/><path d="M4-6C10-13 20-17 27-17C24-8 16 1 5 5Q1 0 4-6Z" fill="#7d5046"/></g></g>' +
    // Oreja de arriba.
    '<g transform="translate(-4 -16)"><g class="bb-oreja bb-oreja1"><path d="M-9 0C-8-14 4-28 15-31C19-20 14-6 8 3Q0 5-9 0Z" fill="#b5722f"/><path d="M-5-2C-4-13 5-23 12-26C14-17 10-7 5-1Q0 1-5-2Z" fill="#8a5a4e"/></g></g>' +
    // Cara, de la nuca al hocico.
    '<path d="M-14-17C-2-20 10-8 13 6C15 18 6 28-6 31C-16 34-28 40-36 37C-44 34-47 26-43 20C-39 13-34 4-31-6C-28-13-22-16-14-17Z" fill="#c07c37"/>' +
    '<path d="M-20-9C-23 3-29 11-33 17C-25 15-17 8-13-1Z" fill="#8f5a28" opacity=".45"/>' +
    '<path d="M-44 23C-38 29-26 33-13 30.5C-20 37-31 40-37 37C-43 35-46 29-44 23Z" fill="#f3e3c6"/>' +
    '<g fill="#fff4dc"><ellipse cx="-2" cy="-4" rx="2.8" ry="2"/><ellipse cx="8" cy="9" rx="2.1" ry="2.8"/><ellipse cx="-8" cy="-11" rx="1.8" ry="1.3"/><ellipse cx="5" cy="1" rx="1.3" ry="1.7"/></g>' +
    BAMBI_OJO(-23, -4, 1) + BAMBI_OJO(-3, 17, 2) +
    // Lengua afuera, colgando de la boca.
    '<g transform="translate(-26 33)"><g class="bb-lengua"><path d="M-4.5-1C-5.5 6-4.5 12.5 0 13.5C4.5 12.5 5.5 6 4.5-1Z" fill="#ef7f96"/><path d="M0 1V9" stroke="#c9546f" stroke-width="1" stroke-linecap="round"/></g></g>' +
    '<ellipse cx="-36" cy="23" rx="7.6" ry="6" transform="rotate(-25 -36 23)" fill="#241a16"/><ellipse cx="-38.5" cy="20.8" rx="2.2" ry="1.3" transform="rotate(-25 -38.5 20.8)" fill="#fff" opacity=".55"/>' +
    '<path d="M-33 29.5C-29 33.5-24 34-19.5 31.5" fill="none" stroke="#6b4423" stroke-width="1.3" stroke-linecap="round"/>' +
    '</g></g></g></svg>';
  // Trébol de 4 hojas: el tallo queda quieto y las hojas giran como un molinete.
  const TREBOL_HOJA = (a) => `<g transform="rotate(${a})"><g class="tb-hoja"><path d="M0 0C-4-5-17-8-17-19C-17-27-6-28 0-20C6-28 17-27 17-19C17-8 4-5 0 0Z" fill="#3fa34d" stroke="#21672f" stroke-width="1.6" stroke-linejoin="round"/>` +
    '<path d="M0-3V-18" stroke="#8fd694" stroke-width="1.8" stroke-linecap="round"/></g></g>';
  const TREBOL = '<svg class="trebol" viewBox="-50 -50 100 100" aria-hidden="true">' +
    '<path d="M0 0C2 14 8 26 16 38" fill="none" stroke="#21672f" stroke-width="5" stroke-linecap="round"/>' +
    `<g class="tb-hojas">${[45, 135, 225, 315].map(TREBOL_HOJA).join('')}<circle r="3" fill="#21672f"/></g></svg>`;
  const EMOTES = {
    risa: ['😂', '¡Ja ja!', 'Risa'],
    llanto: ['😭', '', 'Llanto'],
    bronca: ['😡', '¡Uh!', 'Bronca'],
    pienso: ['🤔', '', 'Pensando'],
    aplauso: ['👏', '', 'Aplausos'],
    mate: ['🧉', '', 'Un mate'],
    truco: ['🔥', '¡Truco!', '¡Truco!'],
    sueno: ['😴', '', 'Me duermo'],
    ojo: ['👀', '', 'Te estoy viendo'],
    canchero: ['😎', '', 'Canchero'],
    arriba: [SOL, '¡Vamo arriba!', 'Vamo arriba'],
    chau: ['👋', '¡Chau!', 'Chau'],
    ciervo: [CIERVO, '', 'Cervatillo'],
    nino: [NINO, '¡Muy niño!', 'Muy niño'],
    bambi: [BAMBI, 'Muy Bambi', 'Muy Bambi'],
    trebol: [TREBOL, 'Que OGT', 'Que OGT'],
  };
  // Las que salen solas con un canto (no están en el menú de reacciones).
  const CALL_EMOTES = { flor: ['🌺', '¡Flor!', 'Flor'] };
  const emoteOf = (k) => EMOTES[k] || CALL_EMOTES[k];
  // Adornos de algunas reacciones (lágrimas, vapor, zetas, chispas…).
  const EMOTE_FX = { flor: 4, llanto: 2, mate: 3, sueno: 3, pienso: 1, aplauso: 3, truco: 2, canchero: 1, trebol: 2 };
  const EMOTE_GAP = 1500;
  const emoteFace = (k) => (emoteOf(k)[0].startsWith('<') ? emoteOf(k)[0] : `<span class="emote-ico">${emoteOf(k)[0]}</span>`);

  // ---------- Preferencias y almacenamiento ----------

  function sget(area, k) {
    try { return window[area].getItem(k); } catch { return null; }
  }
  function sset(area, k, v) {
    try { window[area].setItem(k, v); } catch { /* sin almacenamiento: seguimos igual */ }
  }

  // La demo local (demo.html) abre varios jugadores en la misma pestaña: cada uno llega con su
  // ?jugador=<id> y ?nombre=, y el primero con ?crear=<2|4|6> para armar la sala.
  const params = new URLSearchParams(location.search);
  // Versión de este app.js (?v=…); si el servidor ya tiene otra, la página se recarga sola para no quedar vieja.
  const MY_VERSION = (document.currentScript && new URL(document.currentScript.src).searchParams.get('v')) || '';
  const demoPid = /^[a-z0-9]{8,40}$/i.test(params.get('jugador') || '') ? params.get('jugador') : null;

  // El jugador y su sala se guardan en el navegador (localStorage): si se cierra el navegador o la app y se
  // vuelve a abrir, entra con el mismo usuario a su lugar. La pestaña los recuerda primero (sessionStorage),
  // así una pestaña que ya estaba jugando no cambia de identidad. La demo usa sus ?jugador= y no guarda nada.
  const keep = (k, v) => {
    if (demoPid) return;
    sset('sessionStorage', k, v);
    sset('localStorage', k, v);
  };
  const kept = (k) => sget('sessionStorage', k) || sget('localStorage', k);
  let pid = demoPid || kept('truco.pid');
  if (!pid) pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  keep('truco.pid', pid);
  const prefs = {
    sound: demoPid ? params.get('sonido') === '1' : sget('localStorage', 'truco.sound') !== '0',
    helper: sget('localStorage', 'truco.helper') !== '0',
    tucked: sget('localStorage', 'truco.tucked') === '1',
    target: [20, 30, 40, 50, 60].includes(Number(sget('localStorage', 'truco.target'))) ? Number(sget('localStorage', 'truco.target')) : 30, // a cuántos se juega en las salas que creás
  };
  let pendingCreate = 0;

  // ---------- Estado ----------

  let ws = null;
  let S = null; // último estado recibido del servidor
  let room = null; // código de la sala en la que estamos
  let lan = [];
  let selected = null; // carta elegida de la mano
  let drag = null;
  let lastPointerType = 'mouse';
  let lastCursorSend = 0;
  const lastTap = new Map();
  const cardEls = new Map();
  const cursors = new Map();
  const bubbleTimers = new Map();
  const emoteTimers = new Map();
  const typers = new Map(); // quién está escribiendo en el chat: id → { seat, name, timer }
  let unreadChat = 0;
  let lastEmoteAt = 0;

  const tableEl = $('#table');
  const ghost = $('#ghost');

  // ---------- Conexión ----------

  function send(msg) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  let reconnectTimer = null;
  let lastMsgAt = 0;

  function connect() {
    clearTimeout(reconnectTimer);
    if (ws && ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${location.host}/ws`);
    ws = sock;
    sock.onopen = () => {
      lastMsgAt = Date.now();
      setConn(true);
      if (room) send({ t: 'join', room, name: myName(), pid });
      else if (pendingCreate) send({ t: 'join', create: true, mode: pendingCreate, target: prefs.target, name: myName(), pid });
      pendingCreate = 0;
    };
    sock.onmessage = (e) => {
      lastMsgAt = Date.now();
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      handle(m);
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      setConn(false);
      if (e.code === 4000) {
        // La misma sala se abrió en otra pestaña con nuestra identidad.
        const code = room;
        leaveLocal();
        $('#codeInput').value = code || '';
        setInvite(!!code);
        $('#lobbyStatus').textContent = 'Abriste esta sala en otra pestaña. Tocá «Entrar» para seguir jugando acá.';
      }
      reconnectTimer = setTimeout(connect, 1500);
    };
  }

  // Los celulares cortan la conexión al bloquearse y a veces queda "abierta" pero muerta:
  // mandamos un ping cada 20 s y, si no llega nada en 45 s, reconectamos.
  setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    if (Date.now() - lastMsgAt > 45000) return ws.close();
    send({ t: 'ping' });
  }, 20000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!ws || ws.readyState > 1) connect();
    else if (ws.readyState === 1) send({ t: 'ping' });
  });

  function setConn(on) {
    $('#connDot').classList.toggle('on', on);
    $('#connDot').title = on ? 'Conectado' : 'Reconectando…';
    $$('#lobby .btn').forEach((b) => (b.disabled = !on));
    $('#lobbyStatus').textContent = on ? '' : 'Conectando con el servidor…';
  }

  function handle(m) {
    switch (m.t) {
      case 'hello':
        lan = m.lan || [];
        // Después de un deploy, la página que quedó abierta (o la app instalada) se reconecta con el código viejo.
        if (m.v && MY_VERSION && m.v !== MY_VERSION && sget('sessionStorage', 'truco.reloadFor') !== m.v) {
          sset('sessionStorage', 'truco.reloadFor', m.v);
          location.reload();
        }
        break;
      case 'state': onState(m); break;
      case 'rooms': renderPublicRooms(m.rooms); break;
      case 'logs': $('#log').innerHTML = ''; m.entries.forEach(addLogEntry); break;
      case 'log':
        addLogEntry(m.entry);
        if (m.entry.kind === 'deal') sfx('deal');
        if (m.entry.kind === 'score') showScoreAlert(m.entry);
        if (m.entry.kind === 'chat') {
          showBubble(m.entry.seat, m.entry.text, 'chat');
          if (!(m.entry.seat >= 0 && S && m.entry.seat === S.you.seat)) countUnread();
        }
        break;
      case 'say':
        // La flor (y la contraflor) sale como una reacción grande, con su florcita.
        if (['flor', 'contraflor', 'alresto'].includes(m.key)) showEmote(m.seat, 'flor', esc(m.text));
        else showBubble(m.seat, m.text, 'say');
        sfx('call');
        break;
      case 'sena': onSena(m); break;
      case 'emote': showEmote(m.seat, m.k); break;
      case 'typing': onTyping(m); break;
      case 'kicked':
        leaveLocal();
        $('#lobbyStatus').textContent = 'Te sacaron de la sala.';
        break;
      case 'cur': onCursor(m); break;
      case 'sfx': sfx(m.kind); break;
      case 'error':
        toast(m.msg);
        if (m.fatal) {
          leaveLocal();
          $('#lobbyStatus').textContent = m.msg;
        }
        break;
    }
  }

  function onState(m) {
    const entering = !S || S.code !== m.code;
    S = m;
    room = m.code;
    if (entering) {
      keep('truco.room', room);
      history.replaceState(null, '', `?sala=${room}`);
      $('#lobby').hidden = true;
      $('#game').hidden = false;
      if (wantSeat && m.you.seat < 0) toast('Se llenó justo: quedaste mirando.');
      wantSeat = false;
    }
    if (selected &&!S.cards.some((c) => c.id === selected && c.zone === 'hand')) selected = null;
    render();
    if ($('#settings').open) renderSettings();
  }

  function leaveLocal() {
    S = null;
    room = null;
    selected = null;
    drag = null;
    keep('truco.room', '');
    cardEls.clear();
    cursors.clear();
    $('#cards').innerHTML = '';
    $('#cursors').innerHTML = '';
    $('#bubbles').innerHTML = '';
    for (const t of typers.values()) clearTimeout(t.timer);
    typers.clear();
    renderTyping();
    setUnread(0);
    $('#hand').innerHTML = '';
    hideTip();
    history.replaceState(null, '', location.pathname);
    $('#game').hidden = true;
    $('#lobby').hidden = false;
    setInvite(false);
    setRoomPublic(false);
    closeMenu();
  }

  // ---------- Geometría ----------

  const seatAngle = (k) => (360 * k) / S.mode;
  const myAngle = () => (S && S.you.seat >= 0 ? seatAngle(S.you.seat) : 0);
  const teamOf = (seat) => seat % 2;
  const pct = (v) => `${(50 + v * 50).toFixed(3)}%`;
  const seated = () => S && S.you.seat >= 0;
  const cardById = (id) => S && S.cards.find((c) => c.id === id);

  // La mesa se gira para que cada uno vea su lugar abajo, como sentado en una mesa de verdad.
  function toScreen(x, y) {
    const a = rad(myAngle());
    return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
  }
  function toWorld(x, y) {
    const a = rad(myAngle());
    return { x: x * Math.cos(a) + y * Math.sin(a), y: -x * Math.sin(a) + y * Math.cos(a) };
  }
  // En el celular parado el paño y las cartas se dibujan inclinados (#surface en style.css manda: acá se lee la
  // matriz que quedó). Los carteles, globos y cursores van derechos, encima: project dice en qué punto de la
  // pantalla cae un punto de la mesa, y unproject lo contrario. Sin inclinación, ambas devuelven lo mismo.
  function viewMatrix() {
    const t = getComputedStyle($('#surface')).transform;
    return t && t !== 'none' ? new DOMMatrixReadOnly(t) : null;
  }
  const tilted = () => !!viewMatrix();
  // En el celular parado, además, la mano va encima de la mesa (en la computadora, abajo de ella).
  const handOverTable = () => getComputedStyle($('#handBar')).position === 'absolute';
  function project(p) {
    const m = viewMatrix();
    if (!m) return p;
    const h = tableEl.offsetWidth / 2 || 1;
    const [x, y] = [p.x * h, p.y * h];
    const w = m.m14 * x + m.m24 * y + m.m44;
    return { x: (m.m11 * x + m.m21 * y + m.m41) / w / h, y: (m.m12 * x + m.m22 * y + m.m42) / w / h };
  }
  function unproject(p) {
    const m = viewMatrix();
    if (!m) return p;
    const h = tableEl.offsetWidth / 2 || 1;
    const [a, b, c, d, e, f, g, k, l] = [m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44];
    const [x, y] = [p.x * h, p.y * h];
    const X = (e * l - f * k) * x + (c * k - b * l) * y + b * f - c * e;
    const Y = (f * g - d * l) * x + (a * l - c * g) * y + c * d - a * f;
    const W = (d * k - e * g) * x + (b * g - a * k) * y + a * e - b * d;
    return { x: X / W / h, y: Y / W / h };
  }
  function clientToWorld(cx, cy) {
    const r = tableEl.getBoundingClientRect();
    const p = unproject({ x: ((cx - r.left) / r.width) * 2 - 1, y: ((cy - r.top) / r.height) * 2 - 1 });
    return toWorld(p.x, p.y);
  }
  function seatScreen(seat, r) {
    const rel = rad(seatAngle(seat) - myAngle());
    return { x: r * Math.sin(rel), y: r * Math.cos(rel) };
  }
  // Elige el ángulo equivalente más cercano al anterior para que las cartas no den la vuelta entera.
  function nearAngle(target, prev) {
    if (prev == null) return target;
    while (target - prev > 180) target -= 360;
    while (target - prev < -180) target += 360;
    return target;
  }
  // Rondas pico (3 contra 3): cada uno juega mano a mano contra el que tiene enfrente.
  const DUEL_COLORS = ['#f2c14e', '#7ed957', '#c792ff'];
  const isPico = () => S.round === 'pico' && S.mode === 6;
  const rivalOf = (seat) => (seat + 3) % 6;

  // En una pico es mano de su duelo el que juega primero de los dos (el más cercano a la derecha del que reparte).
  function isManoSeat(k) {
    if (!isPico()) return k === S.mano;
    if (S.mano < 0) return false;
    const order = (s) => (s - S.mano + S.mode) % S.mode;
    return order(k) < order(rivalOf(k));
  }

  // Los mano a mano de la pico van de a uno; las dos primeras parejas tiran tapado.
  function activePair() {
    return isPico() && S.duel && !S.roundOver && S.duel.active < S.duel.order.length ? S.duel.order[S.duel.active] : null;
  }
  const waitingTurn = () => seated() && activePair() !== null && S.you.seat % 3 !== activePair();
  // En los dos primeros mano a mano de la pico, las muestras se tiran tapadas.
  const myDuelIndex = () => (isPico() && S.duel && seated() ? S.duel.order.indexOf(S.you.seat % 3) : -1);
  const mustHide = (c) => myDuelIndex() >= 0 && myDuelIndex() < 2 && !!muestraCard() && TrucoRules.isPieza(c, muestraCard());
  const pairNames = (pair) => `${seatName(pair)} y ${seatName(pair + 3)}`;

  // Cantos sin responder en mi ámbito: toda la mesa en una redonda, mi duelo en una pico.
  const myScope = () => (isPico() && seated() ? String(S.you.seat % 3) : 'all');
  function myPending() {
    const pending = S.pending[myScope()] || {};
    return ['envido', 'truco'].map((cat) => pending[cat]).filter(Boolean);
  }

  // Asientos a los que les toca (uno por ámbito: en la pico solo juega una pareja a la vez). Mientras se dicen
  // los tantos, el que tiene que hablar; con un canto sin contestar, los que lo tienen que contestar; si no,
  // el que tiene que tirar.
  const turnSeats = () => Object.values(S.games || {}).flatMap((g) => (g.declare ? [g.declare.speaker] : g.answer.length ? g.answer : [g.turn])).filter((t) => t >= 0);
  const handOpen = () => Object.values(S.games || {}).some((g) => !g.decided);
  // En medio de la mano (hasta que se anota) el servidor no deja cambiarse de lugar: solo los que miran toman
  // un lugar, y el que se levantó vuelve solo al suyo.
  const canSit = (k) => !S.handOpen || (S.you.seat < 0 && (S.you.left == null || S.you.left < 0 || S.you.left === k));
  const myTurn = () => seated() && Object.values(S.games || {}).some((g) => !g.declare && g.turn === S.you.seat) && !myPending().length;
  // Los tantos que se están diciendo en mi ámbito (o null).
  const myDeclare = () => (S.games && S.games[myScope()] && S.games[myScope()].declare) || null;
  const canSay = (key) => (S.can || []).includes(key);

  // Los que ganaron la primera baza de su mano (en la pico, de su mano a mano).
  function firstWinners() {
    const seats = new Set();
    for (const g of Object.values(S.games || {})) {
      if (g.tricks[0] >= 0) g.seats.filter((x) => teamOf(x) === g.tricks[0]).forEach((x) => seats.add(x));
    }
    return seats;
  }

  // Si la última baza fue parda, la define la próxima.
  function pardaNote() {
    const g = S.games && S.games[activePair() !== null ? String(activePair()) : 'all'];
    return g && !g.decided && g.tricks.length && g.tricks[g.tricks.length - 1] === -1 ? '🤝 Parda: gana quien gane la próxima' : '';
  }

  function seatName(seat) {
    const s = S.seats[seat];
    return s ? s.name : `Asiento ${seat + 1}`;
  }

  // ---------- Render ----------

  function render() {
    renderHand(); // antes que los lugares: en perspectiva tu cartel se ubica según dónde empieza la mano
    renderSeats();
    renderCards();
    renderDeck();
    renderScore();
    renderTopbar();
    if (tipFor && !tipFor.isConnected) hideTip();
    else if (tipFor && tipFor.classList.contains('tcard')) {
      // Si la carta del cartel se dio vuelta, el cartel se actualiza.
      const c = cardById(tipFor.dataset.id);
      if (c && c.s) $('#cardTip').innerHTML = `<b>${cardLabel(c)}</b>${c.up ? '' : ' · tapada'}`;
      else hideTip();
    }
  }

  function renderSeats() {
    const mySeat = S.you.seat;
    // En el celular, qué tan de cerca se ve la mesa (ver style.css): con cartas mostradas al final de la mano, un poco menos.
    const shown = new Set(S.cards.filter((c) => c.zone === 'table' && c.seat >= 0 && Math.hypot(c.x, c.y) > PLAY_R[S.mode] + 0.07).map((c) => c.seat));
    tableEl.dataset.n = S.mode;
    tableEl.classList.toggle('shown', shown.size > 0);
    // En pantallas angostas la mesa ocupa todo el ancho: los carteles de los costados se acercan al centro para no cortarse.
    // Lo mismo arriba y abajo cuando la mesa ocupa todo el alto (celular acostado).
    const half = (tableEl.offsetWidth || 2) / 2;
    const wrap = $('#tableWrap');
    const maxX = (wrap.offsetWidth / 2 - 60) / half;
    const maxY = (wrap.offsetHeight / 2 - 40) / half;
    const handOver = handOverTable();
    // En la computadora, con la mesa inclinada, el lugar de enfrente puede subir hasta el medio de la barra de arriba,
    // que está libre: si no, en pantallas petisas baja hasta sus propias cartas y se corre entero al costado.
    const roof = tilted() && !handOver ? $('#topbar').offsetHeight : 0;
    let html = '';
    const first = firstWinners();
    for (let k = 0; k < S.mode; k++) {
      const pos = project(seatScreen(k, 0.94));
      pos.x = clamp(pos.x, -maxX, maxX);
      pos.y = clamp(pos.y, -maxY - roof / half, maxY);
      // En perspectiva tu lugar queda debajo de tu mano: tu cartel va arriba de ella, a un costado.
      if (k === mySeat && handOver) {
        const top = $('#hand').getBoundingClientRect().top - tableEl.getBoundingClientRect().top;
        pos.x = -maxX;
        pos.y = (top - 20) / half - 1;
      }
      const s = S.seats[k];
      const team = TEAM_COLORS[teamOf(k)];
      const rival = isPico() && mySeat >= 0 && k === rivalOf(mySeat);
      const turn = turnSeats().includes(k);
      const talking = !!$(`#bubbles [data-seat="${k}"]:not(.out)`);
      const cls = ['seat', k === mySeat ? 'me' : '', rival ? 'rival' : '', s && !s.connected ? 'off' : '', turn ? 'turn' : '', talking ? 'talking' : '', seatTyping(k) ? 'typing' : ''].join(' ');
      let inner = '';
      if (turn) inner += turnArrow(pos);
      if (k !== mySeat && S.handCounts[k]) inner += `<div class="fan">${'<i class="mini back"></i>'.repeat(S.handCounts[k])}</div>`;
      const badges = [];
      // Antes de repartir, «Reparte» el que le toca; ya repartidas, «Repartió» el que dio.
      if (handOpen() ? k === S.dealer : k === S.nextDealer) badges.push(`<span class="badge dealer">${handOpen() ? 'Repartió' : 'Reparte'}</span>`);
      if (isManoSeat(k)) badges.push('<span class="badge mano">Mano</span>');
      const duel = isPico() && S.duel ? S.duel.order.indexOf(k % 3) : -1;
      if (duel >= 0) {
        const state = duel < S.duel.active ? 'done' : duel === S.duel.active ? 'now' : '';
        badges.push(`<span class="badge duel ${state}" style="--duel:${DUEL_COLORS[duel]}" title="Mano a mano ${duel + 1} de ${S.duel.order.length}">⚔ ${duel + 1}</span>`);
      }
      if (badges.length) inner += `<div class="badges">${badges.join('')}</div>`;
      const crown = first.has(k) ? '<span class="first" title="Ganó la primera">👑 1era</span>' : '';
      if (s && s.connected) {
        inner += `<div class="plate" style="--team:${team}"><span class="dot" style="background:${SEAT_COLORS[k]}"></span><span class="name">${esc(s.name)}</span>${crown}${TYPING_DOTS}</div>`;
      } else if (s && canSit(k)) {
        inner += `<button class="plate" style="--team:${team}" data-sit="${k}" title="Ocupar este lugar (se queda con sus cartas)"><span class="dot" style="background:${SEAT_COLORS[k]}"></span><span class="name">${esc(s.name)}</span>${crown}${TYPING_DOTS}</button>`;
      } else if (s) {
        inner += `<div class="plate" style="--team:${team}"><span class="dot" style="background:${SEAT_COLORS[k]}"></span><span class="name">${esc(s.name)}</span>${crown}${TYPING_DOTS}</div>`;
      } else if (canSit(k)) {
        inner += `<button class="plate empty" style="--team:${team}" data-sit="${k}">${mySeat >= 0 ? 'Cambiarme acá' : 'Sentarme acá'}</button>`;
      } else {
        inner += `<div class="plate empty" style="--team:${team}">Lugar libre</div>`;
      }
      html += `<div class="${cls}" style="left:${pct(pos.x)};top:${pct(pos.y)}">${inner}</div>`;
    }
    $('#seats').innerHTML = html;
    // Si con sus cartas y marcas un cartel igual se sale de la pantalla (celular acostado, 6 en la mesa), se corre para adentro.
    // Y si así queda encima de las cartas que jugó ese lugar (en el celular la mesa se ve de cerca), se corre al costado.
    const box = wrap.getBoundingClientRect();
    const t = tableEl.getBoundingClientRect();
    // En perspectiva la mano está encima de la mesa: los carteles se quedan arriba de ella.
    const floor = handOver ? $('#hand').getBoundingClientRect().top : box.bottom;
    const inside = (r) => [
      Math.max(0, box.left + 4 - r.left) - Math.max(0, r.right - box.right + 4),
      Math.max(0, box.top + 6 - roof - r.top) - Math.max(0, r.bottom - floor + 4),
    ];
    const els = $$('#seats .seat');
    const zones = els.map((_, k) => tricksBoxes(k, t, shown.has(k)));
    zones.push({ main: deckBox(t), show: NONE }); // el mazo y la muestra tampoco se tapan
    const rects = els.map((el) => el.getBoundingClientRect());
    const plates = rects.map((r) => shift(r, ...inside(r)));
    const moves = rects.map(() => [0, 0]);
    // Dos vueltas: en la segunda cada uno ya sabe dónde quedaron los demás.
    for (let pass = 0; pass < 2; pass++) {
      rects.forEach((r, k) => {
        moves[k] = dodgeTricks(k, r, zones, plates, inside);
        plates[k] = shift(r, ...moves[k]);
      });
    }
    els.forEach((el, k) => {
      const [dx, dy] = moves[k];
      el._dodge = [dx, dy];
      if (dx || dy) el.style.translate = `${dx}px ${dy}px`;
    });
    $$('#seats .turn-arrow').forEach(placeArrow);
  }

  // En el celular la mesa se ve de cerca y no entra entera (ver style.css).
  const cropped = () => {
    const wrap = $('#tableWrap');
    return tableEl.offsetWidth > wrap.clientWidth + 1 || tableEl.offsetHeight > wrap.clientHeight + 1;
  };
  const shift = (r, dx, dy) => ({ left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy });
  const bounds = (a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) });
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  // Dónde caen las cartas jugadas frente a cada lugar (radios como PLAY_R del servidor, más medio largo de carta):
  // la fila de las bazas y, más afuera, la de «Mostrar» (solo si ya hay cartas ahí). En pantalla, como rectángulos derechos.
  const PLAY_R = { 2: 0.42, 4: 0.5, 6: 0.52 };
  const NONE = { left: 0, right: 0, top: 0, bottom: 0 };
  function tricksBoxes(seat, t, shown) {
    const a = rad(seatAngle(seat) - myAngle());
    const u = { x: Math.sin(a), y: Math.cos(a) };
    const v = { x: Math.cos(a), y: -Math.sin(a) };
    const R = PLAY_R[S.mode];
    const rect = (r0, r1) => {
      const xs = [];
      const ys = [];
      for (const r of [r0, r1]) {
        for (const s of [-0.23, 0.23]) {
          const q = project({ x: u.x * r + v.x * s, y: u.y * r + v.y * s });
          xs.push(t.left + ((1 + q.x) / 2) * t.width);
          ys.push(t.top + ((1 + q.y) / 2) * t.height);
        }
      }
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    return { main: rect(R - 0.12, R + 0.12), show: shown ? rect(R + 0.12, R + 0.25) : NONE, u, v };
  }
  // El mazo con la muestra al costado (ver renderDeck y #deck .muestra-card), girados como el mazo.
  function deckBox(t) {
    const w = S.deckCount ? $('#deck').offsetWidth || ($('.tcard') || {}).offsetWidth : 0;
    if (!w) return NONE;
    const p = toScreen(S.deckPos.x, S.deckPos.y);
    const a = rad(S.deckPos.rot + myAngle());
    const xs = [];
    const ys = [];
    for (const x of [-1.85 * w - 10, 0.5 * w]) {
      for (const y of [-1.04 * w, 1.04 * w]) {
        const q = project({
          x: p.x + ((x * Math.cos(a) - y * Math.sin(a)) * 2) / t.width,
          y: p.y + ((x * Math.sin(a) + y * Math.cos(a)) * 2) / t.height,
        });
        xs.push(t.left + ((1 + q.x) / 2) * t.width);
        ys.push(t.top + ((1 + q.y) / 2) * t.height);
      }
    }
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }
  // Si el cartel tapa las cartas de su lugar, se corre a lo largo del borde de la mesa: de las posiciones que
  // entran en la pantalla, la que menos tapa (cartas de cualquier lugar, las de las bazas más que las mostradas,
  // y sobre todo otros carteles). A igual costo, la que menos se mueve, hacia afuera de la mesa si está en
  // diagonal o hacia su derecha (mirando desde su lugar).
  function dodgeTricks(seat, r, zones, plates, inside) {
    const [ix, iy] = inside(r);
    const base = shift(r, ix, iy);
    const own = zones[seat];
    const cost = (q) => zones.reduce((s, z, k) => s + 2 * overlap(q, z.main) + overlap(q, z.show) + (k === seat || !plates[k] ? 0 : 4 * overlap(q, plates[k])), 0);
    const deck = zones[zones.length - 1].main;
    if (!overlap(base, own.main) && !overlap(base, own.show) && !overlap(base, deck)) return [ix, iy];
    const vertical = Math.abs(own.u.x) > Math.abs(own.u.y);
    const out = vertical ? own.u.y : own.u.x;
    const side = vertical ? own.v.y : own.v.x;
    const dir = Math.abs(out) > 0.1 ? Math.sign(out) : Math.sign(side) || 1;
    const [a0, a1] = vertical ? [base.top, base.bottom] : [base.left, base.right];
    const moves = [0];
    for (const z of own.show === NONE ? [own.main] : [own.main, bounds(own.main, own.show)]) {
      const [lo, hi] = vertical ? [z.top, z.bottom] : [z.left, z.right];
      moves.push(dir > 0 ? hi + 4 - a0 : lo - 4 - a1, dir > 0 ? lo - 4 - a1 : hi + 4 - a0);
    }
    // También pegado a los otros carteles, por si no hay lugar libre y conviene tapar un poco las cartas
    // (sin irse más lejos que lo que hace falta para destapar las suyas).
    const far = Math.max(...moves.map(Math.abs));
    plates.forEach((p, k) => {
      if (k === seat) return;
      for (const m of vertical ? [p.bottom + 4 - a0, p.top - 4 - a1] : [p.right + 4 - a0, p.left - 4 - a1]) if (Math.abs(m) <= far) moves.push(m);
    });
    let best = null;
    for (const m of moves) {
      const q0 = vertical ? shift(base, 0, m) : shift(base, m, 0);
      const [fx, fy] = inside(q0);
      const q = shift(q0, fx, fy);
      const c = cost(q);
      const d = [q.left - r.left, q.top - r.top];
      const len = Math.abs(d[0]) + Math.abs(d[1]);
      if (!best || c < best.c - 1 || (Math.abs(c - best.c) <= 1 && len < best.len - 1)) best = { c, len, d };
    }
    return best.d;
  }

  // Flecha que señala al que le toca: va del lado del centro de la mesa y apunta a su cartel.
  function turnArrow(pos) {
    const mid = project({ x: 0, y: 0 });
    const len = Math.hypot(pos.x - mid.x, pos.y - mid.y) || 1;
    const ux = (mid.x - pos.x) / len;
    const uy = (mid.y - pos.y) / len;
    const rot = (Math.atan2(ux, -uy) * 180) / Math.PI;
    return `<i class="turn-arrow" aria-hidden="true" data-ux="${ux.toFixed(3)}" data-uy="${uy.toFixed(3)}" style="--rot:${rot.toFixed(1)}deg"></i>`;
  }
  // Sale del centro del cartel hacia el centro de la mesa hasta salir del lugar (cartas, carteles), y ahí se pone.
  function placeArrow(el) {
    const seat = el.parentElement;
    const plate = $('.plate', seat);
    const ux = +el.dataset.ux;
    const uy = +el.dataset.uy;
    const cx = plate.offsetLeft + plate.offsetWidth / 2;
    const cy = plate.offsetTop + plate.offsetHeight / 2;
    const reach = (c, u, size) => (u > 0.01 ? (size - c) / u : u < -0.01 ? c / -u : Infinity);
    const t = Math.min(reach(cx, ux, seat.offsetWidth), reach(cy, uy, seat.offsetHeight)) + 17;
    el.style.left = `${(cx + ux * t).toFixed(1)}px`;
    el.style.top = `${(cy + uy * t).toFixed(1)}px`;
  }

  function renderCards() {
    const layer = $('#cards');
    // La carta de muestra no va suelta en la mesa: se dibuja al lado del mazo (ver renderDeck).
    const table = S.cards.filter((c) => c.zone === 'table' && c.id !== S.muestra);
    const order = table.slice().sort((a, b) => a.z - b.z);
    const seen = new Set();
    for (const c of table) {
      seen.add(c.id);
      let el = cardEls.get(c.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'tcard fresh';
        el.dataset.id = c.id;
        // Arranca desde el lugar de quien la jugó (o desde el mazo) y vuela a su posición.
        const from = c.seat >= 0 ? seatScreen(c.seat, 0.95) : toScreen(S.deckPos.x, S.deckPos.y);
        el.style.left = pct(from.x);
        el.style.top = pct(from.y);
        el._rot = c.rot + myAngle();
        el.style.transform = `translate(-50%, -50%) rotate(${el._rot}deg)`;
        layer.appendChild(el);
        cardEls.set(c.id, el);
        el.getBoundingClientRect();
      }
      const key = `${c.s || ''}${c.r || ''}${c.up ? 'u' : 'd'}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.innerHTML = c.s ? CardArt.face(c.s, c.r) : '';
        el.classList.toggle('back', !c.s);
        el.classList.toggle('peek', !!c.s && !c.up);
      }
      // Solo las cartas de la baza en juego llevan el color del dueño; tu última carta se puede dar vuelta.
      el.classList.toggle('mine', canFlip(c));
      if (c.seat >= 0) el.style.setProperty('--owner', SEAT_COLORS[c.seat]);
      el.classList.toggle('owned', c.seat >= 0 && !c.past);
      el.style.zIndex = 10 + order.indexOf(c);
      el.title = c.s && c.up ? `${c.r} de ${SUIT_NAMES[c.s]}` : '';
      placeCard(el, c);
    }
    for (const [id, el] of cardEls) {
      if (!seen.has(id)) {
        el.remove();
        cardEls.delete(id);
      }
    }
  }

  function placeCard(el, c) {
    const p = toScreen(c.x, c.y);
    el.style.left = pct(p.x);
    el.style.top = pct(p.y);
    el._rot = nearAngle(c.rot + myAngle(), el._rot);
    el.style.transform = `translate(-50%, -50%) rotate(${el._rot}deg)`;
  }

  function renderDeck() {
    const el = $('#deck');
    el.hidden = !S.deckCount;
    if (!S.deckCount) return;
    el.classList.add('back');
    const p = toScreen(S.deckPos.x, S.deckPos.y);
    el.style.left = pct(p.x);
    el.style.top = pct(p.y);
    el._rot = nearAngle(S.deckPos.rot + myAngle(), el._rot);
    el.style.transform = `translate(-50%, -50%) rotate(${el._rot}deg)`;
    const span = $('span', el);
    span.textContent = S.deckCount;
    span.style.transform = `rotate(${-el._rot}deg)`;
    // La muestra va boca arriba al costado del mazo, más grande para que se vea bien.
    const m = muestraCard();
    let mc = $('.muestra-card', el);
    if (!m && mc) mc.remove();
    if (m) {
      if (!mc) {
        mc = document.createElement('div');
        mc.className = 'muestra-card';
        el.appendChild(mc);
      }
      if (mc.dataset.key !== m.s + m.r) {
        mc.dataset.key = m.s + m.r;
        mc.innerHTML = CardArt.face(m.s, m.r);
        mc.setAttribute('aria-label', `Muestra: ${m.r} de ${SUIT_NAMES[m.s]}`);
      }
    }
    const layers = Math.min(6, Math.ceil(S.deckCount / 6));
    el.style.boxShadow = Array.from({ length: layers }, (_, i) => `${i + 1}px ${i + 1}px 0 ${i % 2 ? '#fbf6ea' : '#6d1717'}`)
      .concat('0 6px 14px rgba(0,0,0,.5)').join(',');
  }

  // Cartel con el valor y el palo de una carta al pasar el mouse por encima (es local: solo lo ve quien lo pasa).
  // La muestra además se agranda, y en el celular se muestra al tocarla.
  let tipFor = null;
  let tipScale = 1;
  let tipTimer = null;
  const cardLabel = (c) => `${c.r} de ${SUIT_NAMES[c.s]}`;

  function showTip(el, html, scale = 1) {
    const tip = $('#cardTip');
    // Si la carta elegida tiene los botones Jugar / Tapada arriba, el cartel va por encima de ellos.
    const actions = $('.hand-actions', el);
    const r = el.getBoundingClientRect();
    const top = actions ? Math.min(r.top, actions.getBoundingClientRect().top) : r.top + r.height / 2 - (r.height / 2) * scale;
    const above = top - 10;
    tip.classList.toggle('below', above < 40);
    tip.style.left = `${clamp(r.left + r.width / 2, 90, innerWidth - 90)}px`;
    tip.style.top = `${above < 40 ? r.top + r.height / 2 + (r.height / 2) * scale + 10 : above}px`;
    tip.innerHTML = html;
    tip.hidden = false;
    tipFor = el;
    tipScale = scale;
  }

  function hideTip() {
    clearTimeout(tipTimer);
    $('#cardTip').hidden = true;
    $('#deck').classList.remove('zoom');
    tipFor = null;
  }

  function zoomMuestra(touch) {
    const deck = $('#deck');
    const mc = $('.muestra-card', deck);
    const m = muestraCard();
    if (!mc || !m) return hideTip();
    if (tipFor !== mc) {
      hideTip();
      showTip(mc, `Muestra: <b>${cardLabel(m)}</b>`, 1.9); // se agranda desde el centro
      deck.classList.add('zoom');
    }
    clearTimeout(tipTimer);
    if (touch) tipTimer = setTimeout(hideTip, 2500);
  }

  $('#deck').addEventListener('pointerover', (e) => {
    if (e.target.closest('.muestra-card')) zoomMuestra(e.pointerType === 'touch');
  });
  for (const sel of ['#deck', '#cards', '#hand']) {
    $(sel).addEventListener('pointerout', (e) => {
      if (tipFor && e.pointerType !== 'touch' && !tipFor.contains(e.relatedTarget)) hideTip();
    });
  }
  // En la mesa y en la mano, solo con mouse: en el celular tocar una carta es elegirla o jugarla.
  $('#cards').addEventListener('pointerover', (e) => {
    const el = e.target.closest('.tcard');
    const c = el && cardById(el.dataset.id);
    if (e.pointerType === 'touch' || drag || !c || !c.s || tipFor === el) return;
    showTip(el, `<b>${cardLabel(c)}</b>${c.up ? '' : ' · tapada'}`);
  });
  $('#hand').addEventListener('pointerover', (e) => {
    const el = e.target.closest('.hcard');
    const c = el && cardById(el.dataset.id);
    // Con la mano escondida no: las cartas que asoman ya se ven.
    if (e.pointerType === 'touch' || drag || !c || !c.s || tipFor === el || prefs.tucked) return;
    showTip(el, `<b>${cardLabel(c)}</b>`);
  });

  // Repartir solo para quien le toca (o cualquiera en la primera mano, o si el que reparte se desconectó),
  // y recién cuando los equipos están completos.
  function dealTurn() {
    const nd = S.nextDealer;
    const dealerSeat = nd >= 0 ? S.seats[nd] : null;
    const missing = S.seats.filter((s) => !s).length;
    // Tampoco mientras se juega la mano.
    const canDeal = seated() && !missing && !handOpen() && (!dealerSeat || !dealerSeat.connected || nd === S.you.seat);
    // Quién reparte ya lo dice el cartel de su lugar en la mesa.
    const waitMsg = missing ? (missing === 1 ? 'Falta 1 jugador' : `Faltan ${missing} jugadores`) : '';
    return { canDeal, dealerSeat, waitMsg };
  }

  function myHand() {
    return S.cards.filter((c) => c.zone === 'hand').sort((a, b) => a.hi - b.hi);
  }

  function renderHand() {
    const el = $('#hand');
    const hand = myHand();
    const existing = new Map($$('.hcard', el).map((n) => [n.dataset.id, n]));
    // Sin cartas queda el aviso (o el botón de repartir) en el lugar de la mano; se rehace solo si cambia,
    // así un toque a medio hacer sobre el botón no se pierde con cada estado.
    // El botón de repartir va grande en el medio aunque te hayan quedado cartas (queda encima de ellas;
    // para dejarlas a la vista está «Mostrar»).
    let empty = '';
    const { canDeal, waitMsg } = dealTurn();
    const next = S.mode === 6 ? `próxima: ${S.nextRound === 'pico' ? 'pico' : 'redonda'}` : '';
    if (seated() && canDeal) {
      empty = `<div class="empty-hand deal-here${hand.length ? ' over' : ''}"><button class="btn primary" data-deal>Repartir</button>${next ? `<span>${next}</span>` : ''}</div>`;
    } else if (!hand.length) {
      const msg = [!seated() ? 'Tocá un lugar libre para sentarte' : esc(waitMsg), next].filter(Boolean).join(' · ');
      if (msg) empty = `<p class="empty-hand">${msg}</p>`;
    }
    $$('.empty-hand', el).forEach((n) => n.dataset.html !== empty && n.remove());
    hand.forEach((c, i) => {
      let n = existing.get(c.id);
      if (!n) {
        n = document.createElement('div');
        n.className = 'hcard';
        n.dataset.id = c.id;
        n.style.animationDelay = `${i * 90}ms`;
      }
      // En la pico, mientras tu pareja espera, tus cartas llegan boca abajo y se dan vuelta cuando te toca.
      const key = c.s ? c.s + c.r : 'oculta';
      if (n.dataset.key !== key) {
        n.dataset.key = key;
        n.innerHTML = c.s ? CardArt.face(c.s, c.r) : '';
        n.classList.toggle('back', !c.s);
        n.setAttribute('aria-label', c.s ? `${c.r} de ${SUIT_NAMES[c.s]}` : 'Carta oculta hasta tu turno');
      }
      existing.delete(c.id);
      n.classList.toggle('selected', c.id === selected);
      n.style.setProperty('--owner', SEAT_COLORS[S.you.seat]);
      n.style.setProperty('--fan', i - (hand.length - 1) / 2); // lugar en el abanico (solo en el celular parado)
      $$('.hand-actions', n).forEach((a) => a.remove());
      if (c.id === selected && c.s && myTurn()) {
        const up = mustHide(c) ? '' : '<button class="btn" data-act="up">Jugar</button>';
        n.insertAdjacentHTML('beforeend', `<div class="hand-actions">${up}<button class="btn" data-act="down">Tapada</button></div>`);
      }
      if (el.children[i] !== n) el.insertBefore(n, el.children[i] || null);
    });
    for (const n of existing.values()) n.remove();
    $('#handToggle').hidden = !hand.length;
    $('#handWrap').classList.toggle('tucked', prefs.tucked && hand.length > 0);
    if (empty && !$('.empty-hand', el)) {
      el.insertAdjacentHTML('beforeend', empty);
      $('.empty-hand', el).dataset.html = empty;
    }

    if (tipFor && tipFor.isConnected && tipFor.classList.contains('hcard')) {
      // Se reacomoda cuando la carta elegida termina de subir.
      const el = tipFor;
      setTimeout(() => tipFor === el && el.isConnected && showTip(el, $('#cardTip').innerHTML, tipScale), 220);
    }

    const info = $('#handInfo');
    const t = prefs.helper && seated() ? myTantos() : null;
    info.innerHTML = t ? `${t.flor ? 'Tenés flor' : 'Tu envido'}: <b>${t.value}</b>` : '';
  }

  function renderScore() {
    const mine = seated() ? teamOf(S.you.seat) : -1;
    const half = S.target / 2;
    $('#scoreTarget').textContent = `a ${S.target}`;
    $('#score').innerHTML = [0, 1].map((t) => {
      const title = mine < 0 ? `Equipo ${t + 1}` : t === mine ? 'Nosotros' : 'Ellos';
      const who = S.seats.map((s, k) => (s && teamOf(k) === t ? esc(s.name) : null)).filter(Boolean).join(', ');
      const pts = S.score[t];
      const stage = pts >= S.target ? '¡ganaron!' : pts < half ? `${pts} malas` : `${pts - half} buenas`;
      return `<div class="team ${pts >= S.target ? 'won' : ''}" style="--team:${TEAM_COLORS[t]}">
        <h3>${title}</h3>
        <div class="pts">${pts}<small>${stage}</small></div>
        ${fosforos(pts, S.target)}
        <div class="who">${who || '—'}</div>
        ${seated() ? `<div class="adj">
          <button class="btn" data-score="${t}" data-d="-1" aria-label="Restar un punto">−</button>
          <button class="btn" data-score="${t}" data-d="1" aria-label="Sumar un punto">+</button>
        </div>` : ''}
      </div>`;
    }).join('');

    // Tanteador compacto de la barra superior (en celulares el panel lateral va escondido): solo los números,
    // el de tu equipo primero, cada uno en el color de su equipo.
    const label = (t) => (mine < 0 ? `Equipo ${t + 1}` : t === mine ? 'Nosotros' : 'Ellos');
    const first = mine === 1 ? 1 : 0;
    const second = 1 - first;
    $('#sideBtn').innerHTML = `<span style="color:${TEAM_COLORS[first]}">${S.score[first]}</span>` +
      `<span class="muted">/</span><span style="color:${TEAM_COLORS[second]}">${S.score[second]}</span>`;
    $('#sideBtn').title = `${label(first)} ${S.score[first]} · ${label(second)} ${S.score[second]} (tanteador)`;

    const watching = S.spectators.map((p) => esc(p.name));
    $('#people').innerHTML = watching.length ? `Mirando: ${watching.join(', ')}` : '';
  }

  // Los puntos se cuentan con fósforos en cuadraditos de 5: arriba las malas, abajo las buenas.
  function fosforos(n, target) {
    const groups = target / 5;
    const perRow = groups / 2;
    const box = 20, gap = 8, pad = 4, rowGap = 12;
    const w = pad * 2 + perRow * box + (perRow - 1) * gap;
    const h = pad * 2 + 2 * box + rowGap;
    const mid = pad + box + rowGap / 2;
    let out = `<svg class="fosforos" viewBox="0 0 ${w} ${h}" role="img" aria-label="${n} de ${target} puntos">`;
    out += `<line x1="${pad}" x2="${w - pad}" y1="${mid}" y2="${mid}" stroke="rgba(255,240,210,.25)" stroke-dasharray="2 3"/>`;
    for (let g = 0; g < groups; g++) {
      const x = pad + (g % perRow) * (box + gap);
      const y = pad + Math.floor(g / perRow) * (box + rowGap);
      const k = clamp(n - g * 5, 0, 5);
      const i = 1.5;
      const sticks = [
        [x + i, y, x + box - i, y], [x + box, y + i, x + box, y + box - i],
        [x + box - i, y + box, x + i, y + box], [x, y + box - i, x, y + i],
        [x + 2, y + 2, x + box - 2, y + box - 2],
      ];
      out += `<rect x="${x}" y="${y}" width="${box}" height="${box}" fill="none" stroke="rgba(255,240,210,.08)"/>`;
      for (let s = 0; s < k; s++) {
        const [x1, y1, x2, y2] = sticks[s];
        out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8d3a8" stroke-width="2.2" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="2.2" fill="#d0452f"/>`;
      }
    }
    return out + '</svg>';
  }

  function renderTopbar() {
    $('#roomCode').textContent = S.code;
    const tag = $('#roundTag');
    tag.hidden = !(S.mode === 6 && S.round && S.dealer >= 0);
    // En el celular «mano a mano» no entra entre los carteles de los costados: queda «Pico · 1 de 3».
    tag.innerHTML = !isPico() ? 'Redonda' : activePair() !== null ? `Pico · <span class="long">mano a mano </span>${S.duel.active + 1} de ${S.duel.order.length}` : 'Pico';
    tag.classList.toggle('pico', isPico());

    const on = seated();
    const waiting = waitingTurn();
    $$('#calls .btn, .tools .btn').forEach((b) => (b.disabled = !on));
    // En la pico, los que esperan su mano a mano no cantan (las señas sí).
    $$('#calls .btn').forEach((b) => !['senas', 'frases', 'emotes'].includes(b.dataset.menu) && waiting && (b.disabled = true));
    // Envido, flor, truco, tantos y mazo aparecen solo cuando hay algo que se pueda cantar.
    $('[data-menu="envido"]').hidden = !MENUS.envido.some(([k]) => canSay(k));
    // Tantos: «Tengo N» (los tuyos, si los pasás) o «Son buenas», cuando te toca hablar.
    $('#tantosBtn').hidden = !canSay('tantos');
    $('#tantosBtn').textContent = `Tengo ${S.myTantos}`;
    $('#calls [data-say="buenas"]').hidden = !canSay('buenas');
    // Flor: con una sola opción (cantarla, o subir a contraflor al resto) el botón la canta directo;
    // para contestar una flor con varias opciones abre el menú.
    const flor = MENUS.flor.filter(([k]) => canSay(k));
    const fb = $('#florBtn');
    fb.hidden = !flor.length;
    if (flor.length === 1) {
      delete fb.dataset.menu;
      fb.dataset.say = flor[0][0];
      fb.textContent = flor[0][1];
    } else {
      delete fb.dataset.say;
      fb.dataset.menu = 'flor';
      fb.textContent = 'Flor ▴';
    }
    $('[data-say="mazo"]').hidden = !canSay('mazo');
    const truco = TRUCO_STEPS.find(([k]) => canSay(k));
    $('#trucoBtn').hidden = !truco;
    if (truco) {
      $('#trucoBtn').dataset.say = truco[0];
      $('#trucoBtn').textContent = truco[1];
    }
    const open = $('#menu').dataset.key;
    if (open && MENUS[open]) {
      const btn = $(`[data-menu="${open}"]`);
      if (!btn || btn.hidden) closeMenu();
      else openMenu(btn, open, true);
    }
    $('#senasBtn').hidden = S.mode === 2;
    $('#handWrap').classList.toggle('my-turn', myTurn());

    const { canDeal, waitMsg } = dealTurn();
    // El de repartir está grande en el lugar de la mano (ver renderHand).
    // Terminada la mano, el que se quedó con cartas las puede mostrar hasta que se reparta.
    $('#showBtn').hidden = !on || !S.roundOver || !myHand().length;
    $('#dealInfo').hidden = canDeal || !waitMsg;
    $('#dealInfo').textContent = waitMsg;

    // Quiero / No quiero solo aparecen si el rival cantó algo que todavía no se respondió
    // (en una pico, solo dentro de tu mano a mano). A la flor contestan todos los que esperan (en la redonda,
    // también los compañeros): flor, o pasar con «Tiene» (a la del otro equipo) o «Paso» (a la de un compañero).
    const pending = myPending();
    const toAnswer = on ? pending.find((c) => (c.key === 'flor' ? c.waiting.includes(S.you.seat) : c.team !== teamOf(S.you.seat))) : null;
    for (const key of ['quiero', 'noquiero', 'tiene', 'paso']) $(`#calls [data-say="${key}"]`).hidden = !canSay(key);
    const shown = toAnswer || pending[0];
    const info = $('#pendingInfo');
    info.classList.toggle('mine', !!toAnswer);
    if (shown) {
      info.textContent = toAnswer
        ? `${seatName(shown.seat)} cantó ${shown.text} — ${shown.key !== 'flor' ? '¿querés?' : shown.team === teamOf(S.you.seat) ? '¿tenés flor?' : '¿tiene?'}`
        : `Esperando respuesta: ${shown.text}`;
    } else if (myDeclare()) {
      const d = myDeclare();
      const best = d.best ? `va ganando ${seatName(d.best.seat)} con ${d.best.value}` : '';
      const mine = d.speaker === S.you.seat;
      info.textContent = mine
        ? (d.best ? `Tus tantos: ${best} · ¿los pasás?` : 'Decí tus tantos')
        : [`Tantos: le toca a ${seatName(d.speaker)}`, best].filter(Boolean).join(' · ');
      info.classList.toggle('mine', mine);
      info.hidden = false;
    } else {
      const parda = pardaNote();
      let main = '';
      if (myTurn()) main = activePair() !== null ? `Te toca · ⚔ contra ${seatName(rivalOf(S.you.seat))}` : 'Te toca';
      else if (activePair() !== null) main = on && !waiting ? `⚔ Contra ${seatName(rivalOf(S.you.seat))}` : `⚔ Juegan ${pairNames(activePair())}`;
      info.textContent = [main, parda].filter(Boolean).join(' · ');
      info.classList.toggle('mine', myTurn());
      info.hidden = !main && !parda;
    }
    if (shown) info.hidden = false;
    $('#standBtn').textContent = on ? 'Levantarme (mirar)' : 'Estás mirando';
    $('#standBtn').disabled = !on;
  }

  // ---------- Ayudas: muestra, piezas y tantos ----------

  function muestraCard() {
    const m = S && S.cards.find((c) => c.id === S.muestra);
    return m && m.s ? m : null;
  }

  // Cuenta las 3 cartas que me dieron, aunque ya haya jugado alguna.
  function myTantos() {
    const mine = S.cards.filter((c) => c.seat === S.you.seat && c.s && c.id !== S.muestra).slice(0, 3);
    return TrucoRules.tantos(mine, muestraCard());
  }

  function renderHierarchy() {
    const m = muestraCard();
    const mini = (s, r, cap = '') => `<div class="rank-card"><div class="face">${CardArt.face(s, r)}</div>${cap}</div>`;
    let html = '<h3>Jerarquía de las cartas</h3>';
    if (m) {
      html += `<div class="rank-row"><span class="lbl">Carta de muestra</span><div class="rank-cards">${mini(m.s, m.r)}</div></div>`;
      const piezas = [2, 4, 5, 11, 10].map((r) => (r === m.r ? [12, r] : [r, r]));
      html += `<div class="rank-row"><span class="lbl">Muestras</span><div class="rank-cards">${piezas.map(([r, orig]) => mini(m.s, r, `vale ${PIEZA_VAL[orig]}`)).join('')}</div></div>`;
      if (PIEZA_VAL[m.r]) html += `<p class="muted small">La carta de muestra es una muestra, así que el 12 de ${SUIT_NAMES[m.s]} toma su lugar.</p>`;
    } else {
      html += '<p class="muted small">Cuando se reparta, acá vas a ver las muestras según la carta de muestra.</p>';
    }
    html += `<div class="rank-row"><span class="lbl">Matas</span><div class="rank-cards">${mini('e', 1)}${mini('b', 1)}${mini('e', 7)}${mini('o', 7)}</div></div>`;
    html += '<div class="rank-row"><span class="lbl">Después</span><span class="rank-text">3 · 2 · 1 de copa y de oro · 12 · 11 · 10 · 7 de copa y de basto · 6 · 5 · 4</span></div>';
    html += '<p class="muted small">Envido con muestra: su valor más la carta más alta de las otras dos (10, 11 y 12 valen 0). ' +
      'Flor: tres del mismo palo, una muestra y dos del mismo palo, o dos muestras.</p>';
    $('#hierarchy').innerHTML = html;
  }

  // ---------- Registro, globos, señas y cursores ----------

  function addLogEntry(e) {
    const log = $('#log');
    const el = document.createElement('div');
    el.className = `entry ${e.kind}`;
    const who = e.name ? `<b style="color:${e.seat >= 0 ? SEAT_COLORS[e.seat] : 'inherit'}">${esc(e.name)}</b>` : '';
    if (e.kind === 'say') el.innerHTML = `${who}: <span class="txt">${esc(e.text)}</span>`;
    // El chat lleva su globito y va en cursiva: que nadie crea que «truco» escrito es un truco cantado.
    else if (e.kind === 'chat') el.innerHTML = `<span class="chat-ico" aria-label="Chat">💬</span>${who}: <span class="txt">${esc(e.text)}</span>`;
    else if (e.kind === 'score') el.innerHTML = e.delta ? `⚠ ${scoreChange(e, who)}` : `${who} anotó ${esc(e.text)}`;
    else if (e.kind === 'sena') el.innerHTML = `${who} ${e.html}`;
    else if (e.kind === 'result' && e.items) el.textContent = resultLine(e.items);
    else el.textContent = e.text;
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.appendChild(el);
    while (log.children.length > 150) log.firstChild.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  // Cambio de puntos hecho a mano: «⚠ Mati le sumó 2 a Ellos · Nos 12 – Ellos 14».
  function scoreChange(e, who) {
    const mine = seated() ? teamOf(S.you.seat) : -1;
    const side = (t) => (mine < 0 ? `Equipo ${t + 1}` : t === mine ? 'Nos' : 'Ellos');
    const n = Math.abs(e.delta);
    const first = mine === 1 ? 1 : 0;
    return `${who} le ${e.delta > 0 ? 'sumó' : 'restó'} ${n} ${n === 1 ? 'punto' : 'puntos'} a ${side(e.team)}` +
      ` · ${side(first)} ${e.score[first]} – ${side(1 - first)} ${e.score[1 - first]}`;
  }

  // Los puntos se pueden corregir a mano: para que nadie los toque sin que se note, a toda la mesa le aparece
  // un aviso grande de quién y cuánto, y queda resaltado en el registro.
  let scoreAlertTimer;
  function showScoreAlert(e) {
    if (!S || !e.delta) return;
    const el = $('#scoreAlert');
    const who = `<b style="color:${e.seat >= 0 ? SEAT_COLORS[e.seat] : 'inherit'}">${esc(e.name)}</b>`;
    el.innerHTML = `⚠ ${scoreChange(e, who)}`;
    el.hidden = false;
    el.classList.remove('in');
    el.getBoundingClientRect();
    el.classList.add('in');
    if (matchMedia(DRAWER_MQ).matches && !$('#side').classList.contains('open')) $('#sideBtn').classList.add('unread');
    clearTimeout(scoreAlertTimer);
    scoreAlertTimer = setTimeout(() => (el.hidden = true), 7000);
  }
  $('#scoreAlert').addEventListener('click', () => ($('#scoreAlert').hidden = true));

  // Resultado de la mano en una línea: "Envido +2 Nos (35) · Truco +2 Ellos".
  function resultLine(items) {
    const mine = seated() ? teamOf(S.you.seat) : -1;
    const side = (t) => (mine < 0 ? `Eq. ${t + 1}` : t === mine ? 'Nos' : 'Ellos');
    return items.map((i) => (i.team === null
      ? `${i.label}${i.who ? ` (${i.who})` : ''}`
      : `${i.label} +${i.pts} ${i.who || side(i.team)}${i.detail != null ? ` (${i.detail})` : ''}`)).join(' · ');
  }

  function showBubble(seat, text, kind, html = false) {
    if (!S || !(seat >= 0) || seat >= S.mode) return;
    const layer = $('#bubbles');
    const old = layer.querySelector(`[data-seat="${seat}"]`);
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = `bubble ${kind}`;
    el.dataset.seat = seat;
    if (html) el.innerHTML = text;
    else el.textContent = text;
    const p = project(seatScreen(seat, 0.76));
    el.style.left = pct(p.x);
    el.style.top = pct(p.y);
    layer.appendChild(el);
    const t = tableEl.getBoundingClientRect();
    const box = $('#tableWrap').getBoundingClientRect();
    const seatEl = $('#seats').children[seat];
    if (cropped() && seatEl) {
      // En el celular el globo va pegado al cartel, que se corrió para no tapar sus cartas: del lado al que se
      // corrió o, si no, del lado del centro de la mesa.
      const g = seatEl.getBoundingClientRect();
      const w = el.offsetWidth / 2;
      const h = el.offsetHeight / 2;
      const dy = (seatEl._dodge || [0, 0])[1];
      let up = dy ? dy < 0 : g.top + g.bottom > t.top + t.bottom;
      // Si de ese lado no entra en la pantalla, del otro.
      if (up ? g.top - 8 - 2 * h < box.top + 6 : g.bottom + 8 + 2 * h > box.bottom - 4) up = !up;
      const cx = clamp((g.left + g.right) / 2, box.left + 4 + w, box.right - 4 - w);
      const cy = clamp(up ? g.top - 4 - h : g.bottom + 4 + h, box.top + 6 + h, box.bottom - 4 - h);
      el.style.left = `${cx - t.left}px`;
      el.style.top = `${cy - t.top}px`;
    } else {
      // En una pantalla angosta el globo de los lugares de los costados se salía: se corre para adentro.
      const cx = t.left + ((1 + p.x) / 2) * t.width;
      const half = el.offsetWidth / 2;
      const dx = Math.max(0, box.left + 4 - (cx - half)) - Math.max(0, cx + half - box.right + 4);
      if (dx) el.style.translate = `${dx}px 0`;
    }
    // Mientras habla, la flecha de turno se esconde para no quedar debajo del globito.
    const talking = (on) => $('#seats').children[seat]?.classList.toggle('talking', on);
    talking(true);
    clearTimeout(bubbleTimers.get(seat));
    bubbleTimers.set(seat, setTimeout(() => {
      el.classList.add('out');
      talking(false);
      setTimeout(() => el.remove(), 400);
    }, kind === 'say' ? 3200 : 4500));
  }

  function onSena(m) {
    const sena = SENAS[m.key];
    if (!sena) return;
    showBubble(m.seat, `${senaFace(sena)} ${esc(sena[2])}`, 'sena', true);
    addLogEntry({ kind: 'sena', seat: m.seat, name: seatName(m.seat), html: `${senaFace(sena)} ${esc(sena[2])}` });
  }

  // Reacción grande y animada sobre el lugar del que la mandó.
  function showEmote(seat, k, text) {
    if (!S || !emoteOf(k) || !(seat >= 0) || seat >= S.mode) return;
    const layer = $('#bubbles');
    layer.querySelector(`[data-emote-seat="${seat}"]`)?.remove();
    const [, cap, name] = emoteOf(k);
    const caption = text || cap;
    const el = document.createElement('div');
    el.className = `emote e-${k}`;
    el.dataset.emoteSeat = seat;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${seatName(seat)}: ${name}`);
    el.innerHTML = `<div class="emote-fig">${emoteFace(k)}${'<i class="fx"></i>'.repeat(EMOTE_FX[k] || 0)}</div>` +
      (caption ? `<div class="emote-cap">${caption}</div>` : '');
    const p = project(seatScreen(seat, 0.5));
    el.style.left = pct(p.x);
    el.style.top = pct(p.y);
    layer.appendChild(el);
    // Igual que los globos: en una pantalla angosta se corre para adentro.
    const t = tableEl.getBoundingClientRect();
    const box = $('#tableWrap').getBoundingClientRect();
    const cx = t.left + ((1 + p.x) / 2) * t.width;
    const half = el.offsetWidth / 2;
    const dx = Math.max(0, box.left + 4 - (cx - half)) - Math.max(0, cx + half - box.right + 4);
    if (dx) el.style.translate = `${dx}px 0`;
    if (!text) sfx('emote');
    clearTimeout(emoteTimers.get(seat));
    emoteTimers.set(seat, setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
    }, 2600));
  }

  function sendEmote(k) {
    if (needSeat() || !EMOTES[k]) return;
    // El servidor deja pasar una cada EMOTE_GAP: acá se avisa en lugar de perderla callada.
    if (Date.now() - lastEmoteAt < EMOTE_GAP) return toast('Esperá un cachito para mandar otra.');
    lastEmoteAt = Date.now();
    send({ t: 'emote', k });
    closeMenu();
  }

  // «Está escribiendo»: puntitos en el cartel del lugar y una línea abajo del chat.
  const TYPING_DOTS = '<span class="tdots" aria-hidden="true"><i></i><i></i><i></i></span>';
  const seatTyping = (k) => [...typers.values()].some((t) => t.seat === k);

  function onTyping(m) {
    const old = typers.get(m.id);
    if (old) clearTimeout(old.timer);
    if (m.on) {
      // Por si se pierde el aviso de que dejó de escribir: se apaga solo, un poco después que en el servidor.
      const timer = setTimeout(() => onTyping({ id: m.id, on: false }), 6500);
      typers.set(m.id, { seat: m.seat, name: m.name, timer });
    } else {
      typers.delete(m.id);
    }
    renderTyping();
  }

  function renderTyping() {
    if (S) $$('#seats .seat').forEach((el, k) => el.classList.toggle('typing', seatTyping(k)));
    const names = [...typers.values()].map((t) => esc(t.name));
    const el = $('#typing');
    el.hidden = !names.length;
    if (!names.length) return;
    const who = names.length === 1 ? `<b>${names[0]}</b> está` : names.length === 2 ? `<b>${names[0]}</b> y <b>${names[1]}</b> están` : 'Varios están';
    el.innerHTML = `${who} escribiendo<span class="tdots inline" aria-hidden="true"><i></i><i></i><i></i></span>`;
  }

  // Lo que escribo yo: se avisa al primer carácter y cada 3 s mientras sigo; se apaga al mandar, borrar o salir.
  let typingSentAt = 0;
  function myTyping(on) {
    if (on && Date.now() - typingSentAt < 3000) return;
    if (!on && !typingSentAt) return;
    typingSentAt = on ? Date.now() : 0;
    send({ t: 'typing', on });
  }

  // Mensajes sin leer: en el celular el chat está en el cajón y el botón del globito los cuenta.
  function setUnread(n) {
    unreadChat = n;
    const badge = $('#chatBtn .count');
    badge.hidden = !n;
    badge.textContent = n > 9 ? '9+' : n;
    $('#chatBtn').setAttribute('aria-label', n ? `Abrir el chat (${n} sin leer)` : 'Abrir el chat');
  }
  function countUnread() {
    if (matchMedia(DRAWER_MQ).matches && !$('#side').classList.contains('open')) setUnread(unreadChat + 1);
  }

  function onCursor(m) {
    if (!S) return;
    const color = m.seat >= 0 ? SEAT_COLORS[m.seat] : '#dddddd';
    let c = cursors.get(m.id);
    if (!c) {
      c = { el: document.createElement('div'), key: '' };
      c.el.className = 'cursor';
      $('#cursors').appendChild(c.el);
      cursors.set(m.id, c);
    }
    const key = color + m.name;
    if (c.key !== key) {
      c.key = key;
      c.el.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 1l5.5 14 2-6 6-2z" fill="${color}" stroke="#120d09"/></svg><span style="background:${color}">${esc(m.name)}</span>`;
    }
    const q = toScreen(m.x, m.y);
    const p = project(q);
    c.el.style.left = pct(p.x);
    c.el.style.top = pct(p.y);
    c.el.classList.remove('idle');
    clearTimeout(c.timer);
    c.timer = setTimeout(() => c.el.classList.add('idle'), 2500);
  }

  // Modal de confirmación propio (en lugar de confirm/prompt del navegador). Devuelve true si se acepta;
  // tocar afuera, Escape o Cancelar cuentan como no.
  function ask({ title, text = '', html = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false, onOpen }) {
    const dlg = $('#confirm');
    $('#confirmTitle').textContent = title;
    if (html) $('#confirmBody').innerHTML = html;
    else $('#confirmBody').textContent = text;
    $('#confirmOk').textContent = ok;
    $('#confirmOk').className = `btn ${danger ? 'no' : 'primary'}`;
    $('#confirmOk').disabled = false;
    $('#confirmCancel').textContent = cancel;
    $('#confirmCancel').hidden = !cancel;
    closeMenu();
    dlg.returnValue = '';
    dlg.showModal();
    $('#confirmOk').focus();
    if (onOpen) onOpen(dlg);
    return new Promise((resolve) => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    });
  }

  let toastTimer;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ---------- Sonidos ----------

  let actx = null;
  function sfx(kind) {
    if (!prefs.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime;
      if (kind === 'card' || kind === 'deal') {
        const reps = kind === 'deal' ? 5 : 1;
        for (let i = 0; i < reps; i++) {
          const len = 0.06;
          const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * len), actx.sampleRate);
          const d = buf.getChannelData(0);
          for (let j = 0; j < d.length; j++) d[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / d.length, 3);
          const src = actx.createBufferSource();
          src.buffer = buf;
          const f = actx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.value = 2200;
          f.Q.value = 0.8;
          const g = actx.createGain();
          g.gain.value = 0.5;
          src.connect(f).connect(g).connect(actx.destination);
          src.start(t + i * 0.08);
        }
      } else if (kind === 'call') {
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(660, t);
        o.frequency.setValueAtTime(880, t + 0.08);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        o.connect(g).connect(actx.destination);
        o.start(t);
        o.stop(t + 0.26);
      } else if (kind === 'emote') {
        // Un «pop» corto y bajito.
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(420, t);
        o.frequency.exponentialRampToValueAtTime(980, t + 0.09);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.09, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.connect(g).connect(actx.destination);
        o.start(t);
        o.stop(t + 0.17);
      }
    } catch { /* sin audio */ }
  }

  // ---------- Acciones ----------

  function needSeat() {
    if (seated()) return false;
    toast('Sentate en un lugar libre para jugar.');
    return true;
  }

  function say(key) {
    if (needSeat()) return;
    send({ t: 'say', key });
  }

  function playError() {
    if (waitingTurn()) return `Esperá tu turno: ahora juegan ${pairNames(activePair())}.`;
    if (myPending().length) return 'Primero hay que responder el canto.';
    if (myTurn()) return null;
    const turn = (S.games && S.games[myScope()] || {}).turn;
    return turn >= 0 ? `Le toca a ${seatName(turn)}.` : 'Ahora no se puede tirar.';
  }

  async function playCard(id, up) {
    if (playError()) return toast(playError());
    const c = cardById(id);
    const forced = !!c && mustHide(c);
    // Tirar tapada a propósito pide confirmación: en la primera o la segunda es como irte al mazo (solo vos);
    // en la tercera, la carta no vale para la baza.
    if (!up && !forced) {
      const left = myHand().length > 1;
      const ok = await ask({
        title: '¿Jugar tapada?',
        text: left ? 'Es como irte al mazo: no jugás más esta mano.' : 'Va boca abajo y no vale para ganar la baza.',
        ok: 'Jugar tapada',
        danger: left,
      });
      if (!ok) return;
      if (playError()) return toast(playError());
    }
    selected = null;
    if (up && forced) toast('En la pico, las muestras van tapadas.');
    send({ t: 'play', id, up: up && !forced });
    $('#handWrap').classList.remove('peek');
  }

  // ---------- Mano escondida ----------

  function setTucked(on) {
    prefs.tucked = on;
    sset('localStorage', 'truco.tucked', on ? '1' : '0');
    const b = $('#handToggle');
    const label = on ? 'Mostrar las cartas' : 'Esconder las cartas';
    b.textContent = on ? '▴' : '▾';
    b.title = label;
    b.setAttribute('aria-label', label);
    $('#handWrap').classList.remove('peek');
    if (S) {
      renderHand();
      renderSeats();
    }
  }
  $('#handToggle').addEventListener('click', () => setTucked(!prefs.tucked));
  setTucked(prefs.tucked);

  // Tu última carta tirada se puede dar vuelta, aunque sea de la baza anterior. Las cartas de la mesa no se mueven.
  const canFlip = (c) => !!c && seated() && c.seat === S.you.seat && c.last;
  function tryFlip(c) {
    if (canFlip(c)) send({ t: 'flip', id: c.id });
  }


  // ---------- Arrastre de la mano a la mesa ----------

  // En el celular la mesa es más grande que la pantalla: lo que queda fuera de la vista (debajo de la mano) no cuenta.
  function inView(e) {
    const b = $('#tableWrap').getBoundingClientRect();
    // En perspectiva la mano está encima de la mesa: soltar sobre la mano no es jugar.
    const bottom = handOverTable() ? Math.min(b.bottom, $('#hand').getBoundingClientRect().top) : b.bottom;
    return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= bottom;
  }
  function overTable(e) {
    const w = clientToWorld(e.clientX, e.clientY);
    return Math.hypot(w.x, w.y) < 0.9 && inView(e);
  }

  document.addEventListener('pointerdown', (e) => {
    lastPointerType = e.pointerType;
  }, true);

  // Doble toque en tu última carta de la mesa: darla vuelta.
  $('#cards').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.tcard');
    if (!el || e.button !== 0) return;
    const c = cardById(el.dataset.id);
    if (!canFlip(c)) return;
    e.preventDefault();
    const now = performance.now();
    if (now - (lastTap.get(c.id) || 0) < 350) {
      lastTap.delete(c.id);
      tryFlip(c);
    } else {
      lastTap.set(c.id, now);
    }
  });

  $('#hand').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.hcard');
    if (!el || e.button !== 0 || e.target.closest('button')) return;
    // Con la mano escondida, en el celular el primer toque solo la hace asomar.
    const wrap = $('#handWrap');
    if (wrap.classList.contains('tucked') && !wrap.classList.contains('peek') && e.pointerType !== 'mouse') {
      e.preventDefault();
      wrap.classList.add('peek');
      return;
    }
    e.preventDefault();
    drag = { id: el.dataset.id, el, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
  });

  window.addEventListener('pointermove', (e) => {
    if (S && !drag && !$('#game').hidden) sendCursor(e);
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      drag.moved = true;
      hideTip();
      closeMenu();
      const c = cardById(drag.id);
      ghost.innerHTML = c ? CardArt.face(c.s, c.r) : '';
      ghost.style.width = `${drag.el.offsetWidth}px`;
      ghost.hidden = false;
      drag.el.classList.add('lifted');
    }
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
    // En perspectiva la carta se va acostando a medida que se acerca a la mesa (ver #ghost en style.css).
    if (tilted()) {
      const top = $('#hand').getBoundingClientRect().top;
      ghost.style.setProperty('--lay', clamp((top - e.clientY) / (top * 0.35), 0, 1).toFixed(3));
    }
  });

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    const now = performance.now();
    ghost.hidden = true;
    d.el.classList.remove('lifted');
    if (cancelled) return;
    // Soltada sobre la mesa se juega, y va sola a su lugar.
    if (d.moved) {
      if (overTable(e)) playCard(d.id, !e.shiftKey);
    } else if (now - (lastTap.get(d.id) || 0) < 350) {
      lastTap.delete(d.id);
      playCard(d.id, true);
    } else {
      lastTap.set(d.id, now);
      selected = selected === d.id ? null : d.id;
      renderHand();
    }
  }
  window.addEventListener('pointerup', (e) => endDrag(e, false));
  window.addEventListener('pointercancel', (e) => endDrag(e, true));

  function sendCursor(e) {
    const now = performance.now();
    if (now - lastCursorSend < 70) return;
    const r = tableEl.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom || !inView(e)) return;
    lastCursorSend = now;
    const w = clientToWorld(e.clientX, e.clientY);
    send({ t: 'cur', x: +w.x.toFixed(3), y: +w.y.toFixed(3) });
  }

  // Clic derecho en la mano: jugar tapada (en táctil se ignora el toque largo).
  // Clic derecho (o doble clic) en tu última carta de la mesa: darla vuelta.
  $('#cards').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.tcard');
    if (!el) return;
    e.preventDefault();
    if (lastPointerType !== 'touch') tryFlip(cardById(el.dataset.id));
  });
  $('#hand').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.hcard');
    if (!el) return;
    e.preventDefault();
    if (lastPointerType !== 'touch') playCard(el.dataset.id, false);
  });

  $('#hand').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) playCard(b.closest('.hcard').dataset.id, b.dataset.act === 'up');
  });

  $('#seats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sit]');
    if (b) send({ t: 'sit', seat: Number(b.dataset.sit) });
  });

  $('#score').addEventListener('click', (e) => {
    const b = e.target.closest('[data-score]');
    if (b) send({ t: 'score', team: Number(b.dataset.score), d: Number(b.dataset.d) });
  });

  // ---------- Cantos y menú ----------

  function closeMenu() {
    const menu = $('#menu');
    menu.hidden = true;
    menu.dataset.key = '';
  }

  // Con refresh, vuelve a armar el menú abierto (por ejemplo si cambió lo que se puede cantar).
  function openMenu(btn, key, refresh = false) {
    const menu = $('#menu');
    if (!refresh && !menu.hidden && menu.dataset.key === key) return closeMenu();
    menu.dataset.key = key;
    let html = '';
    if (MENUS[key]) {
      // Solo las opciones que se pueden cantar ahora.
      html = MENUS[key].filter(([k]) => canSay(k))
        .map(([k, label]) => `<button class="btn" data-say="${k}">${k === 'tantos' ? `Tengo ${S.myTantos}` : label}</button>`).join('');
    } else if (key === 'senas') {
      html = '<div class="menu-note">Solo las ve tu equipo</div>' +
        Object.entries(SENAS).map(([k, sena]) => `<button class="btn sena" data-sena="${k}">${senaFace(sena)}${sena[2]}</button>`).join('');
    } else if (key === 'frases') {
      const btn = (f) => (S.mode === 2 && TEAM_FRASES.has(f) ? '' : `<button class="btn" data-frase="${FRASES.indexOf(f)}">${esc(f)}</button>`);
      html = (canSay('truco') ? `<div class="menu-cat">Cantar</div><button class="btn call-frase" data-bravo>${TRUCO_BRAVO}</button>` : '') +
        FRASE_GRUPOS.map(([title, list]) => {
          const items = list.map(btn).join('');
          return items ? `<div class="menu-cat">${title}</div>${items}` : '';
        }).join('');
    } else if (key === 'emotes') {
      html = Object.keys(EMOTES).map((k) => `<button class="btn emo-pick" data-emote="${k}" title="${EMOTES[k][2]}" aria-label="${EMOTES[k][2]}">${emoteFace(k)}</button>`).join('');
    }
    menu.classList.toggle('two-cols', key === 'frases');
    menu.innerHTML = html;
    menu.style.maxHeight = '';
    // Se mide desde la izquierda: si quedó cerca del borde derecho, el menú se angosta y se mediría mal.
    menu.style.left = '0px';
    menu.hidden = false;
    const r = btn.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    // Va arriba del botón si entra (o si arriba hay más lugar); si no entra en ningún lado, se achica y se desplaza.
    const above = r.top - 16;
    const below = innerHeight - r.bottom - 16;
    const up = m.height <= above || above >= below;
    const h = Math.min(m.height, up ? above : below);
    if (h < m.height) menu.style.maxHeight = `${h}px`;
    menu.style.left = `${clamp(r.left + r.width / 2 - m.width / 2, 8, innerWidth - m.width - 8)}px`;
    menu.style.top = `${up ? r.top - h - 8 : r.bottom + 8}px`;
  }

  $('#calls').addEventListener('click', async (e) => {
    const b = e.target.closest('.btn');
    if (!b || needSeat()) return;
    if (b.dataset.menu) return openMenu(b, b.dataset.menu);
    closeMenu();
    if (b.dataset.say === 'mazo' && myHand().length &&
      !(await ask({ title: '¿Te vas al mazo?', text: 'Tus cartas vuelven al mazo y no jugás esta mano.', ok: 'Me voy al mazo', danger: true }))) return;
    say(b.dataset.say);
  });

  $('#menu').addEventListener('click', (e) => {
    const b = e.target.closest('.btn');
    if (!b) return;
    if (b.dataset.say) {
      say(b.dataset.say);
      closeMenu();
    } else if (b.dataset.sena) {
      send({ t: 'sena', key: b.dataset.sena });
      closeMenu();
    } else if ('bravo' in b.dataset) {
      if (!needSeat()) send({ t: 'say', key: 'truco', bravo: true });
      closeMenu();
    } else if (b.dataset.frase) {
      send({ t: 'chat', text: FRASES[Number(b.dataset.frase)] });
      closeMenu();
    } else if (b.dataset.emote) {
      sendEmote(b.dataset.emote);
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#menu, [data-menu]')) closeMenu();
    // Con la mano escondida, tocar afuera la vuelve a bajar (y suelta la carta elegida).
    if (!e.target.closest('#handWrap, dialog')) {
      $('#handWrap').classList.remove('peek');
      if (prefs.tucked && selected && S) {
        selected = null;
        renderHand();
      }
    }
    // En celular, tocar fuera del cajón del tanteador lo cierra.
    if (!e.target.closest('#side, #sideBtn, #chatBtn, dialog')) $('#side').classList.remove('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });

  // ---------- Botones de la mesa ----------

  const dealNow = async () => {
    if (needSeat()) return;
    // Si la partida ya terminó, repartir es empezar otra de cero.
    if (S.score.includes(S.target)) {
      const mine = teamOf(S.you.seat);
      const ok = await ask({ title: '¿Comenzar una partida nueva?', text: `Terminó ${S.score[mine]} a ${S.score[1 - mine]} (nosotros a ellos). El tanteador vuelve a 0.`, ok: 'Nueva partida' });
      if (ok) send({ t: 'deal', fresh: true });
      return;
    }
    send({ t: 'deal' });
  };
  $('#showBtn').addEventListener('click', () => !needSeat() && send({ t: 'show' }));
  $('#hand').addEventListener('click', (e) => {
    if (e.target.closest('[data-deal]')) dealNow();
  });

  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#chatInput');
    const text = input.value.trim();
    if (text) {
      typingSentAt = 0; // el servidor apaga el «escribiendo» al recibir el mensaje
      send({ t: 'chat', text });
    } else myTyping(false);
    input.value = '';
  });
  $('#chatInput').addEventListener('input', (e) => myTyping(!!e.target.value.trim()));
  $('#chatInput').addEventListener('blur', () => myTyping(false));

  $('#copyLink').addEventListener('click', async () => {
    let origin = location.origin;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && lan.length) origin = lan[0];
    const url = `${origin}/?sala=${room}`;
    try {
      await navigator.clipboard.writeText(url);
      toast(`Enlace copiado: ${url}`);
    } catch {
      // Sin acceso al portapapeles (por ejemplo en http): se muestra el enlace seleccionado para copiarlo a mano.
      ask({
        title: 'Invitá a tus amigos',
        html: `<p>Copiá este enlace y pasáselo:</p><input class="link-input" readonly value="${esc(url)}" aria-label="Enlace de la sala">`,
        ok: 'Listo',
        cancel: '',
        onOpen: (dlg) => $('.link-input', dlg).select(),
      });
    }
  });

  $('#sideBtn').addEventListener('click', () => {
    $('#side').classList.toggle('open');
    $('#sideBtn').classList.remove('unread');
    if ($('#side').classList.contains('open')) setUnread(0);
  });
  // El globito abre el mismo cajón, con el chat al final y resaltado (con teclado, ya para escribir).
  $('#chatBtn').addEventListener('click', () => {
    const side = $('#side');
    if (side.classList.contains('open')) return side.classList.remove('open');
    side.classList.add('open');
    setUnread(0);
    const log = $('#log');
    log.scrollTop = log.scrollHeight;
    const form = $('#chatForm');
    form.classList.remove('flash');
    form.getBoundingClientRect();
    form.classList.add('flash');
    if (lastPointerType !== 'touch') $('#chatInput').focus({ preventScroll: true });
  });
  $('#sideClose').addEventListener('click', () => $('#side').classList.remove('open'));

  // ---------- Diálogos ----------

  // Respaldo para cerrar tocando afuera donde no existe closedby="any".
  for (const dlg of $$('dialog')) {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dlg.addEventListener('click', (e) => {
        if (e.target !== dlg) return;
        const r = dlg.getBoundingClientRect();
        const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right;
        if (!inside) dlg.close();
      });
    }
  }

  $('#helpBtn').addEventListener('click', () => {
    renderHierarchy();
    $('#help').showModal();
  });

  // Hasta cuándo hay rondas pico: mientras ningún equipo llega a esos puntos.
  function picoLabel(n, target) {
    if (n <= 0) return 'Ninguna';
    if (n >= target) return 'Toda la partida';
    return n === target / 2 ? `Hasta las buenas (${n})` : `Hasta ${n} puntos`;
  }
  let picoDrag = false;

  function renderSettings() {
    // Los ajustes de la partida solo los ve quien creó la sala (o cualquiera si se desconectó).
    $('#matchSet').hidden = !S.you.host;
    $('#resetScoreBtn').hidden = !S.you.host;
    $$('#modeSeg .btn').forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === S.mode));
    $('#targetSel').value = S.target;
    $('#picoSet').hidden = S.mode !== 6;
    const range = $('#picoRange');
    if (!picoDrag) {
      range.max = S.target;
      range.value = S.picoUntil;
      $('#picoOut').textContent = picoLabel(S.picoUntil, S.target);
    }
    $('#soundToggle').checked = prefs.sound;
    $('#helperToggle').checked = prefs.helper;
    // El que creó la sala puede sacar a cualquiera (sentado o mirando).
    $('#playersSet').hidden = !S.you.owner;
    if (!S.you.owner) return;
    const people = S.seats.map((p, k) => p && { ...p, seat: k }).filter(Boolean).concat(S.spectators.map((p) => ({ ...p, seat: -1 })));
    $('#playersList').innerHTML = people.map((p) => `<div class="player-row">
        <span class="who"><span class="dot" style="background:${p.seat >= 0 ? SEAT_COLORS[p.seat] : 'var(--muted)'}"></span><span>${esc(p.name)}${p.seat < 0 ? ' (mirando)' : ''}${p.connected ? '' : ' (desconectado)'}</span></span>
        ${p.id === S.you.id ? '<span class="muted small">Vos</span>' : `<button class="btn no" data-kick="${esc(p.id)}" data-name="${esc(p.name)}">Sacar</button>`}
      </div>`).join('');
  }
  $('#playersList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-kick]');
    if (!b) return;
    const ok = await ask({ title: `¿Sacar a ${b.dataset.name}?`, text: 'Sale de la sala y no puede volver a entrar. Su lugar queda libre.', ok: 'Sacar', danger: true });
    if (ok) send({ t: 'kick', id: b.dataset.kick });
  });

  $('#settingsBtn').addEventListener('click', () => {
    renderSettings();
    $('#settings').showModal();
  });
  $('#modeSeg').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-n]');
    if (!b || Number(b.dataset.n) === S.mode) return;
    const n = Number(b.dataset.n);
    if (!(await ask({ title: `¿Mesa para ${n} jugadores?`, text: 'Se juntan las cartas y los que sobren quedan mirando.', ok: 'Cambiar' }))) return;
    send({ t: 'mode', n });
    $('#settings').close();
  });
  $('#targetSel').addEventListener('change', (e) => send({ t: 'target', v: Number(e.target.value) }));
  $('#picoRange').addEventListener('input', (e) => {
    picoDrag = true;
    $('#picoOut').textContent = picoLabel(Number(e.target.value), S.target);
  });
  $('#picoRange').addEventListener('change', (e) => {
    picoDrag = false;
    send({ t: 'pico', v: Number(e.target.value) });
  });
  $('#soundToggle').addEventListener('change', (e) => {
    prefs.sound = e.target.checked;
    sset('localStorage', 'truco.sound', prefs.sound ? '1' : '0');
  });
  $('#helperToggle').addEventListener('change', (e) => {
    prefs.helper = e.target.checked;
    sset('localStorage', 'truco.helper', prefs.helper ? '1' : '0');
    if (S) renderHand();
  });
  $('#resetScoreBtn').addEventListener('click', async () => {
    if (!(await ask({ title: '¿Reiniciar el tanteador?', text: 'Los dos equipos vuelven a cero.', ok: 'Reiniciar', danger: true }))) return;
    send({ t: 'resetScore' });
    $('#settings').close();
  });
  $('#standBtn').addEventListener('click', () => {
    send({ t: 'stand' });
    $('#settings').close();
  });
  $('#leaveBtn').addEventListener('click', async () => {
    if (!(await ask({ title: '¿Salir de la sala?', text: 'Tu lugar queda libre para otro jugador.', ok: 'Salir', danger: true }))) return;
    send({ t: 'leave' });
    $('#settings').close();
    leaveLocal();
  });

  // ---------- Entrada ----------

  const nameInput = $('#nameInput');
  const codeInput = $('#codeInput');
  nameInput.value = sget('localStorage', 'truco.name') || '';

  function myName() {
    return nameInput.value.trim().slice(0, 18);
  }

  // Con un enlace de invitación, la entrada pone primero "entrar a la sala"; si no, "crear una sala".
  function setInvite(invited) {
    $('#lobby').classList.toggle('invited', invited);
    $('#joinTitle').textContent = invited ? 'Te invitaron a una sala' : '¿Tenés un código?';
    $('#joinBtn').textContent = invited ? 'Entrar a la sala' : 'Entrar';
    $('#createTitle').textContent = invited ? 'O creá otra sala' : 'Crear una sala';
  }

  function requireName() {
    const name = myName();
    if (name) {
      sset('localStorage', 'truco.name', name);
      return name;
    }
    toast('Primero poné tu nombre.');
    nameInput.focus();
    return null;
  }

  function joinRoom() {
    const name = requireName();
    if (!name) return;
    const code = codeInput.value.trim().toUpperCase();
    if (code.length !== 4) {
      toast('El código de la sala tiene 4 letras.');
      return codeInput.focus();
    }
    room = code;
    send({ t: 'join', room: code, name, pid });
  }

  $('#joinBtn').addEventListener('click', joinRoom);
  codeInput.addEventListener('keydown', (e) => e.key === 'Enter' && joinRoom());
  nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && codeInput.value && joinRoom());
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, '');
  });
  $$('.btn.mode').forEach((b) => b.addEventListener('click', () => {
    const name = requireName();
    if (name) send({ t: 'join', create: true, mode: Number(b.dataset.mode), target: prefs.target, public: $('input[name="roomVis"][value="public"]').checked, name, pid });
  }));
  $('#createTarget').value = prefs.target;
  $('#createTarget').addEventListener('change', (e) => {
    prefs.target = Number(e.target.value);
    sset('localStorage', 'truco.target', String(prefs.target));
  });

  // Toda sala nace privada: "pública" hay que elegirlo cada vez, no queda recordado de la anterior.
  function setRoomPublic(on) {
    $(`input[name="roomVis"][value="${on ? 'public' : 'private'}"]`).checked = true;
    $('#visHint').textContent = on ? 'Aparece en la entrada y puede entrar cualquiera.' : 'Solo se entra con el código o el enlace.';
  }
  $$('input[name="roomVis"]').forEach((r) => r.addEventListener('change', () => setRoomPublic(r.value === 'public')));
  setRoomPublic(false);

  // ---------- Salas públicas ----------

  const MODE_NAMES = { 2: 'Mano a mano', 4: '2 contra 2', 6: '3 contra 3' };
  let publicRooms = [];
  let wantSeat = false; // entró por una fila que tenía lugar: si se llenó en el camino, se le avisa que quedó mirando

  // La lista se actualiza sola: las filas se reusan por código y solo se toca lo que cambió, así un cambio
  // no corta un toque a medio hacer, no pierde el foco ni mueve el scroll.
  function renderPublicRooms(list) {
    publicRooms = list;
    const box = $('#roomsList');
    const rows = new Map([...box.children].map((li) => [li.dataset.code, li]));
    const off = !ws || ws.readyState !== 1;
    let at = box.firstElementChild;
    for (const r of list) {
      let li = rows.get(r.code);
      rows.delete(r.code);
      if (!li) {
        li = document.createElement('li');
        li.dataset.code = r.code;
        li.innerHTML = '<button class="btn room-row"></button>';
      }
      const full = r.seated >= r.mode;
      const what = `${MODE_NAMES[r.mode]} · a ${r.target}`;
      const html = `<span class="room-seats">${r.seated}/${r.mode}</span>
        <span class="room-text"><strong>Sala de ${esc(r.host)}</strong><small>${what}${r.playing ? ' · <span class="room-playing">Jugando</span>' : ''}</small></span>
        <span class="room-go">${full ? 'Mirar' : 'Entrar'} ›</span>`;
      const btn = li.firstElementChild;
      if (li.dataset.html !== html) {
        li.dataset.html = html;
        btn.innerHTML = html;
        btn.classList.toggle('full', full);
        btn.setAttribute('aria-label', `Sala de ${r.host}. ${what} puntos. ${r.seated} de ${r.mode} lugares ocupados.${r.playing ? ' Ya están jugando.' : ''} ${full ? 'Está llena: entrás a mirar.' : 'Entrar.'}`);
      }
      btn.disabled = off;
      if (li === at) at = at.nextElementSibling;
      else box.insertBefore(li, at);
    }
    for (const li of rows.values()) li.remove();
    $('#roomsBlock').hidden = false;
    $('#roomsEmpty').hidden = list.length > 0;
  }

  // Sin nombre, se lo pide en un modal y sigue a esa misma sala, sin tener que volver a tocarla.
  async function askNameFor(r) {
    const full = r.seated >= r.mode;
    return ask({
      title: '¿Cómo te llamás?',
      html: `<p>Para ${full ? 'mirar la partida de' : 'entrar a la sala de'} ${esc(r.host)}.</p><input id="askName" maxlength="18" autocomplete="nickname" placeholder="Ej: Pocho" aria-label="Tu nombre">`,
      ok: full ? 'Mirar' : 'Entrar',
      onOpen: () => {
        const input = $('#askName');
        const okBtn = $('#confirmOk');
        okBtn.disabled = true;
        input.addEventListener('input', () => {
          nameInput.value = input.value;
          okBtn.disabled = !myName();
        });
        // Enter acá apretaría el primer botón del formulario, que es Cancelar.
        input.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (myName()) okBtn.click();
        });
        input.focus();
      },
    });
  }

  async function enterPublicRoom(r) {
    if (!myName() && !(await askNameFor(r))) return;
    const name = requireName();
    if (!name) return;
    // Mientras escribía el nombre pudo cerrarse.
    if (!publicRooms.some((x) => x.code === r.code)) return toast('Esa sala ya no está.');
    wantSeat = r.seated < r.mode;
    room = r.code;
    send({ t: 'join', room: r.code, name, pid });
  }

  $('#roomsList').addEventListener('click', (e) => {
    const li = e.target.closest('li');
    const r = li && publicRooms.find((x) => x.code === li.dataset.code);
    if (r) enterPublicRoom(r);
  });

  // Con ?sala=XXXX en el enlace se completa el código; si estabas en esa sala (o en alguna, al abrir la página sin
  // enlace) y cerraste o recargaste, se vuelve a entrar sola.
  const urlRoom = (params.get('sala') || (demoPid ? '' : kept('truco.room')) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  setInvite(!!urlRoom);
  if (demoPid && params.get('nombre')) {
    nameInput.value = params.get('nombre').slice(0, 18);
    if (urlRoom) room = urlRoom;
    else if ([2, 4, 6].includes(Number(params.get('crear')))) pendingCreate = Number(params.get('crear'));
    // El director de la demo lee el estado y los tantos de cada jugador.
    window.trucoDemo = { state: () => S, tantos: () => (S && seated() ? myTantos() : null) };
  } else if (urlRoom) {
    codeInput.value = urlRoom;
    if (myName() && kept('truco.room') === urlRoom) room = urlRoom;
    else (myName() ? $('#joinBtn') : nameInput).focus();
  }

  new ResizeObserver(() => S && renderSeats()).observe($('#tableWrap'));

  setConn(false);
  connect();

  // App instalable (PWA): el service worker va con la misma versión que app.js, así cada deploy lo renueva.
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname))) {
    addEventListener('load', () => navigator.serviceWorker.register(`/sw.js${MY_VERSION ? `?v=${MY_VERSION}` : ''}`).catch(() => {}));
  }
})();
