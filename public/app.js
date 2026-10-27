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
    flor: [['flor', 'Flor'], ['contraflor', 'Contraflor'], ['alresto', 'Contraflor al resto'], ['achico', 'Con flor me achico']],
    truco: [['truco', 'Truco'], ['retruco', 'Quiero retruco'], ['vale4', 'Quiero vale cuatro']],
  };
  // [gesto, descripción del gesto, qué significa]
  const SENAS = {
    ancho_e: ['🤨', 'Levanta las cejas', '1 de espada'],
    ancho_b: ['😉', 'Guiña un ojo', '1 de basto'],
    siete_e: ['😏', 'Tuerce la boca a la derecha', '7 de espada'],
    siete_o: ['😒', 'Tuerce la boca a la izquierda', '7 de oro'],
    tres: ['😬', 'Muerde el labio', 'Un 3'],
    pieza: ['😛', 'Saca la punta de la lengua', 'Una pieza'],
    flor: ['😮‍💨', 'Infla los cachetes', 'Flor'],
    envido: ['🙂', 'Sonríe', 'Buen envido'],
    nada: ['😑', 'Cierra los ojos', 'Nada'],
  };

  // ---------- Preferencias y almacenamiento ----------

  function sget(area, k) {
    try { return window[area].getItem(k); } catch { return null; }
  }
  function sset(area, k, v) {
    try { window[area].setItem(k, v); } catch { /* sin almacenamiento: seguimos igual */ }
  }

  let pid = sget('sessionStorage', 'truco.pid');
  if (!pid) {
    pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    sset('sessionStorage', 'truco.pid', pid);
  }
  const prefs = {
    sound: sget('localStorage', 'truco.sound') !== '0',
    helper: sget('localStorage', 'truco.helper') !== '0',
  };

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
      case 'hello': lan = m.lan || []; break;
      case 'state': onState(m); break;
      case 'logs': $('#log').innerHTML = ''; m.entries.forEach(addLogEntry); break;
      case 'log':
        addLogEntry(m.entry);
        if (m.entry.kind === 'deal') sfx('deal');
        if (m.entry.kind === 'chat') {
          showBubble(m.entry.seat, m.entry.text, 'chat');
          if (matchMedia(DRAWER_MQ).matches && !$('#side').classList.contains('open')) $('#sideBtn').classList.add('unread');
        }
        break;
      case 'say': showBubble(m.seat, m.text, 'say'); sfx('call'); break;
      case 'sena': onSena(m); break;
      case 'mv': onRemoteMove(m); break;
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
      sset('sessionStorage', 'truco.room', room);
      history.replaceState(null, '', `?sala=${room}`);
      $('#lobby').hidden = true;
      $('#game').hidden = false;
    }
    if (selected && !S.cards.some((c) => c.id === selected && c.zone === 'hand')) selected = null;
    render();
  }

  function leaveLocal() {
    S = null;
    room = null;
    selected = null;
    drag = null;
    sset('sessionStorage', 'truco.room', '');
    cardEls.clear();
    cursors.clear();
    $('#cards').innerHTML = '';
    $('#cursors').innerHTML = '';
    $('#bubbles').innerHTML = '';
    $('#hand').innerHTML = '';
    history.replaceState(null, '', location.pathname);
    $('#game').hidden = true;
    $('#lobby').hidden = false;
    setInvite(false);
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
  function clientToWorld(cx, cy) {
    const r = tableEl.getBoundingClientRect();
    return toWorld(((cx - r.left) / r.width) * 2 - 1, ((cy - r.top) / r.height) * 2 - 1);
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

  // Cantos sin responder en mi ámbito: toda la mesa en una redonda, mi duelo en una pico.
  function myPending() {
    const scope = isPico() && seated() ? String(S.you.seat % 3) : 'all';
    const pending = S.pending[scope] || {};
    return ['envido', 'truco'].map((cat) => pending[cat]).filter(Boolean);
  }

  function seatName(seat) {
    const s = S.seats[seat];
    return s ? s.name : `Asiento ${seat + 1}`;
  }

  // ---------- Render ----------

  function render() {
    renderSeats();
    renderCards();
    renderDeck();
    renderHand();
    renderScore();
    renderTopbar();
  }

  function renderSeats() {
    const mySeat = S.you.seat;
    // En pantallas angostas la mesa ocupa todo el ancho: los carteles de los costados se acercan al centro para no cortarse.
    // Lo mismo arriba y abajo cuando la mesa ocupa todo el alto (celular acostado).
    const half = (tableEl.offsetWidth || 2) / 2;
    const wrap = $('#tableWrap');
    const maxX = (wrap.offsetWidth / 2 - 60) / half;
    const maxY = (wrap.offsetHeight / 2 - 40) / half;
    let html = '';
    for (let k = 0; k < S.mode; k++) {
      const pos = seatScreen(k, 0.94);
      pos.x = clamp(pos.x, -maxX, maxX);
      pos.y = clamp(pos.y, -maxY, maxY);
      const s = S.seats[k];
      const team = TEAM_COLORS[teamOf(k)];
      const rival = isPico() && mySeat >= 0 && k === rivalOf(mySeat);
      const cls = ['seat', k === mySeat ? 'me' : '', rival ? 'rival' : '', s && !s.connected ? 'off' : ''].join(' ');
      let inner = '';
      if (k !== mySeat && S.handCounts[k]) inner += `<div class="fan">${'<i class="mini back"></i>'.repeat(S.handCounts[k])}</div>`;
      const badges = [];
      if (k === S.dealer) badges.push('<span class="badge dealer">Reparte</span>');
      if (isManoSeat(k)) badges.push('<span class="badge mano">Mano</span>');
      if (isPico()) badges.push(`<span class="badge duel" style="--duel:${DUEL_COLORS[k % 3]}" title="Mano a mano ${(k % 3) + 1}">⚔ ${(k % 3) + 1}</span>`);
      if (badges.length) inner += `<div class="badges">${badges.join('')}</div>`;
      if (s && s.connected) {
        inner += `<div class="plate" style="--team:${team}"><span class="dot" style="background:${SEAT_COLORS[k]}"></span><span class="name">${esc(s.name)}</span></div>`;
      } else if (s) {
        inner += `<button class="plate" style="--team:${team}" data-sit="${k}" title="Ocupar este lugar (se queda con sus cartas)"><span class="dot" style="background:${SEAT_COLORS[k]}"></span><span class="name">${esc(s.name)}</span></button>`;
      } else {
        inner += `<button class="plate empty" style="--team:${team}" data-sit="${k}">${mySeat >= 0 ? 'Cambiarme acá' : 'Sentarme acá'}</button>`;
      }
      html += `<div class="${cls}" style="left:${pct(pos.x)};top:${pct(pos.y)}">${inner}</div>`;
    }
    $('#seats').innerHTML = html;
  }

  function renderCards() {
    const layer = $('#cards');
    const table = S.cards.filter((c) => c.zone === 'table');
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
      el.classList.toggle('muestra', c.id === S.muestra && c.up);
      el.style.zIndex = c.id === S.muestra ? 2 : 10 + order.indexOf(c);
      el.title = c.s && c.up ? `${c.r} de ${SUIT_NAMES[c.s]}` : '';
      if (!(drag && drag.id === c.id && drag.moved)) placeCard(el, c);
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
    const layers = Math.min(6, Math.ceil(S.deckCount / 6));
    el.style.boxShadow = Array.from({ length: layers }, (_, i) => `${i + 1}px ${i + 1}px 0 ${i % 2 ? '#fbf6ea' : '#6d1717'}`)
      .concat('0 6px 14px rgba(0,0,0,.5)').join(',');
  }

  // Repartir solo para quien le toca (o cualquiera en la primera mano, o si el que reparte se desconectó).
  function dealTurn() {
    const nd = S.nextDealer;
    const dealerSeat = nd >= 0 ? S.seats[nd] : null;
    const canDeal = seated() && (!dealerSeat || !dealerSeat.connected || nd === S.you.seat);
    return { canDeal, dealerSeat };
  }

  function myHand() {
    return S.cards.filter((c) => c.zone === 'hand').sort((a, b) => a.hi - b.hi);
  }

  function renderHand() {
    const el = $('#hand');
    const hand = myHand();
    const existing = new Map($$('.hcard', el).map((n) => [n.dataset.id, n]));
    $$('.empty-hand', el).forEach((n) => n.remove());
    hand.forEach((c, i) => {
      let n = existing.get(c.id);
      if (!n) {
        n = document.createElement('div');
        n.className = 'hcard';
        n.dataset.id = c.id;
        n.innerHTML = CardArt.face(c.s, c.r);
        n.style.animationDelay = `${i * 90}ms`;
        n.setAttribute('aria-label', `${c.r} de ${SUIT_NAMES[c.s]}`);
      }
      existing.delete(c.id);
      n.classList.toggle('selected', c.id === selected);
      $$('.hand-actions', n).forEach((a) => a.remove());
      if (c.id === selected) {
        n.insertAdjacentHTML('beforeend', '<div class="hand-actions"><button class="btn" data-act="up">Jugar</button><button class="btn" data-act="down">Tapada</button></div>');
      }
      if (el.children[i] !== n) el.insertBefore(n, el.children[i] || null);
    });
    for (const n of existing.values()) n.remove();
    if (!hand.length) {
      const { canDeal, dealerSeat } = dealTurn();
      let msg = !seated()
        ? 'Estás mirando. Tocá un lugar libre de la mesa para sentarte.'
        : canDeal
          ? 'Sin cartas en la mano. Tocá «Repartir» para dar.'
          : `Sin cartas en la mano. Esperá a que reparta ${esc(dealerSeat.name)}.`;
      if (S.mode === 6) msg += ` Próxima: ronda ${S.nextRound === 'pico' ? 'pico (mano a mano)' : 'redonda'}.`;
      el.insertAdjacentHTML('beforeend', `<p class="empty-hand">${msg}</p>`);
    }

    const info = $('#handInfo');
    const t = prefs.helper && seated() ? myTantos() : null;
    info.innerHTML = t ? `${t.flor ? 'Tenés flor' : 'Tu envido'}: <b>${t.value}</b>` : '';
  }

  function renderScore() {
    const mine = seated() ? teamOf(S.you.seat) : -1;
    const half = S.target / 2;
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
        <div class="adj">
          <button class="btn" data-score="${t}" data-d="-1" aria-label="Restar un punto">−</button>
          <button class="btn" data-score="${t}" data-d="1" aria-label="Sumar un punto">+</button>
        </div>
      </div>`;
    }).join('');

    // Tanteador compacto de la barra superior (en celulares el panel lateral va escondido).
    const label = (t) => (mine < 0 ? `E${t + 1}` : t === mine ? 'Nos' : 'Ellos');
    const first = mine === 1 ? 1 : 0;
    const second = 1 - first;
    $('#sideBtn').innerHTML = `<span style="color:${TEAM_COLORS[first]}">${label(first)} ${S.score[first]}</span>` +
      `<span class="muted">·</span><span style="color:${TEAM_COLORS[second]}">${S.score[second]} ${label(second)}</span>`;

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
    const m = muestraCard();
    const parts = [];
    if (S.dealer >= 0) {
      if (S.mode === 6 && S.round) parts.push(isPico() ? '<b>Ronda pico</b>' : 'Ronda redonda');
      parts.push(`Reparte ${esc(seatName(S.dealer))}`);
      if (isPico() && seated()) parts.push(`Tu rival: ${esc(seatName(rivalOf(S.you.seat)))}`);
      else if (S.mano >= 0) parts.push(`Mano: ${esc(seatName(S.mano))}`);
      if (m) parts.push(`Muestra: ${m.r} de ${SUIT_NAMES[m.s]}`);
    } else {
      parts.push('Cuando estén todos, tocá «Repartir».');
    }
    $('#turnInfo').innerHTML = parts.join(' · ');
    const tag = $('#roundTag');
    tag.hidden = !(S.mode === 6 && S.round && S.dealer >= 0);
    tag.textContent = isPico() ? 'Pico · mano a mano' : 'Redonda';
    tag.classList.toggle('pico', isPico());

    const on = seated();
    $$('#calls .btn, .tools .btn').forEach((b) => (b.disabled = !on));
    $('#senasBtn').hidden = S.mode === 2;

    const { canDeal, dealerSeat } = dealTurn();
    $('#dealBtn').hidden = !canDeal;
    $('#dealInfo').hidden = canDeal || !dealerSeat;
    $('#dealInfo').textContent = dealerSeat ? `Reparte ${dealerSeat.name}` : '';

    // Quiero / No quiero solo aparecen si el rival cantó algo que todavía no se respondió
    // (en una pico, solo dentro de tu mano a mano).
    const pending = myPending();
    const toAnswer = on ? pending.find((c) => c.team !== teamOf(S.you.seat)) : null;
    $$('[data-say="quiero"], [data-say="noquiero"]').forEach((b) => (b.hidden = !toAnswer));
    const shown = toAnswer || pending[0];
    const info = $('#pendingInfo');
    info.classList.toggle('mine', !!toAnswer);
    if (shown) {
      info.textContent = toAnswer
        ? `${seatName(shown.seat)} cantó ${shown.text} — ¿querés?`
        : `Esperando respuesta: ${shown.text}`;
    } else if (isPico() && on && S.cards.some((c) => c.zone === 'hand')) {
      info.textContent = `⚔ Ronda pico: jugás contra ${seatName(rivalOf(S.you.seat))}`;
    }
    info.hidden = !shown && !(isPico() && on && S.cards.some((c) => c.zone === 'hand'));
    $('#standBtn').textContent = on ? 'Levantarme (mirar)' : 'Estás mirando';
    $('#standBtn').disabled = !on;
  }

  // ---------- Ayudas: muestra, piezas y tantos ----------

  function muestraCard() {
    const m = S && S.cards.find((c) => c.id === S.muestra);
    return m && m.s ? m : null;
  }

  function piezaValue(c, m) {
    if (!m || c.s !== m.s) return 0;
    if (PIEZA_VAL[c.r]) return PIEZA_VAL[c.r];
    // Si la muestra es pieza, el rey de ese palo toma su valor.
    if (c.r === 12 && PIEZA_VAL[m.r]) return PIEZA_VAL[m.r];
    return 0;
  }

  const envVal = (c) => (c.r >= 10 ? 0 : c.r);
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  function tantos(cards, m) {
    if (!cards.length || !m) return null;
    const pv = cards.map((c) => piezaValue(c, m));
    const piezas = pv.filter((v) => v > 0).sort((a, b) => b - a);
    const others = cards.filter((c, i) => !pv[i]);
    if (cards.length === 3) {
      const flor = piezas.length >= 2 ||
        (piezas.length === 1 && others[0].s === others[1].s) ||
        (piezas.length === 0 && others.every((c) => c.s === others[0].s));
      if (flor) {
        const value = piezas.length
          ? piezas[0] + sum(piezas.slice(1).map((v) => v % 10)) + sum(others.map(envVal))
          : 20 + sum(others.map(envVal));
        return { flor: true, value };
      }
    }
    if (piezas.length) return { flor: false, value: piezas[0] + Math.max(0, ...others.map(envVal)) };
    let best = Math.max(0, ...cards.map(envVal));
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        if (cards[i].s === cards[j].s) best = Math.max(best, 20 + envVal(cards[i]) + envVal(cards[j]));
      }
    }
    return { flor: false, value: best };
  }

  // Cuenta las 3 cartas que me dieron, aunque ya haya jugado alguna.
  function myTantos() {
    const mine = S.cards.filter((c) => c.seat === S.you.seat && c.s && c.id !== S.muestra).slice(0, 3);
    return tantos(mine, muestraCard());
  }

  function renderHierarchy() {
    const m = muestraCard();
    const mini = (s, r, cap = '') => `<div class="rank-card"><div class="face">${CardArt.face(s, r)}</div>${cap}</div>`;
    let html = '<h3>Jerarquía de las cartas</h3>';
    if (m) {
      html += `<div class="rank-row"><span class="lbl">Muestra</span><div class="rank-cards">${mini(m.s, m.r)}</div></div>`;
      const piezas = [2, 4, 5, 11, 10].map((r) => (r === m.r ? [12, r] : [r, r]));
      html += `<div class="rank-row"><span class="lbl">Piezas</span><div class="rank-cards">${piezas.map(([r, orig]) => mini(m.s, r, `vale ${PIEZA_VAL[orig]}`)).join('')}</div></div>`;
      if (PIEZA_VAL[m.r]) html += `<p class="muted small">La muestra es pieza, así que el 12 de ${SUIT_NAMES[m.s]} toma su lugar.</p>`;
    } else {
      html += '<p class="muted small">Cuando se reparta, acá vas a ver las piezas según la muestra.</p>';
    }
    html += `<div class="rank-row"><span class="lbl">Matas</span><div class="rank-cards">${mini('e', 1)}${mini('b', 1)}${mini('e', 7)}${mini('o', 7)}</div></div>`;
    html += '<div class="rank-row"><span class="lbl">Después</span><span class="rank-text">3 · 2 · 1 de copa y de oro · 12 · 11 · 10 · 7 de copa y de basto · 6 · 5 · 4</span></div>';
    html += '<p class="muted small">Envido con pieza: el valor de la pieza más la carta más alta de las otras dos (10, 11 y 12 valen 0). ' +
      'Flor: tres del mismo palo, una pieza y dos del mismo palo, o dos piezas.</p>';
    $('#hierarchy').innerHTML = html;
  }

  // ---------- Registro, globos, señas y cursores ----------

  function addLogEntry(e) {
    const log = $('#log');
    const el = document.createElement('div');
    el.className = `entry ${e.kind}`;
    const who = e.name ? `<b style="color:${e.seat >= 0 ? SEAT_COLORS[e.seat] : 'inherit'}">${esc(e.name)}</b>` : '';
    if (e.kind === 'say') el.innerHTML = `${who}: <span class="txt">${esc(e.text)}</span>`;
    else if (e.kind === 'chat') el.innerHTML = `${who}: ${esc(e.text)}`;
    else if (e.kind === 'score') el.innerHTML = `${who} anotó ${esc(e.text)}`;
    else el.textContent = e.text;
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.appendChild(el);
    while (log.children.length > 150) log.firstChild.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  function showBubble(seat, text, kind) {
    if (!S || !(seat >= 0) || seat >= S.mode) return;
    const layer = $('#bubbles');
    const old = layer.querySelector(`[data-seat="${seat}"]`);
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = `bubble ${kind}`;
    el.dataset.seat = seat;
    el.textContent = text;
    const p = seatScreen(seat, 0.76);
    el.style.left = pct(p.x);
    el.style.top = pct(p.y);
    layer.appendChild(el);
    clearTimeout(bubbleTimers.get(seat));
    bubbleTimers.set(seat, setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
    }, kind === 'say' ? 3200 : 4500));
  }

  function onSena(m) {
    const [emoji, gesture, meaning] = SENAS[m.key] || [];
    if (!emoji) return;
    const mine = m.seat === S.you.seat;
    showBubble(m.seat, `${emoji} ${meaning}`, 'sena');
    addLogEntry({ kind: 'sys', text: `${mine ? 'Hiciste' : `${seatName(m.seat)} hizo`} una seña: ${emoji} ${gesture.toLowerCase()} → ${meaning.toLowerCase()} (solo la ve tu equipo)` });
  }

  function onRemoteMove(m) {
    const c = cardById(m.id);
    if (!c) return;
    c.x = m.x;
    c.y = m.y;
    const el = cardEls.get(m.id);
    if (el && !(drag && drag.id === m.id)) placeCard(el, c);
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
    const p = toScreen(m.x, m.y);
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
      }
    } catch { /* sin audio */ }
  }

  // ---------- Acciones ----------

  function needSeat() {
    if (seated()) return false;
    toast('Sentate en un lugar libre para jugar.');
    return true;
  }

  function say(key, n) {
    if (needSeat()) return;
    send({ t: 'say', key, n });
  }

  function playCard(id, up) {
    selected = null;
    send({ t: 'play', id, up });
  }

  function tryFlip(c) {
    if (!c) return;
    if (c.seat !== S.you.seat && c.seat !== -1) return toast('Solo podés dar vuelta tus propias cartas.');
    send({ t: 'flip', id: c.id });
  }

  const cardsInHands = () => S.handCounts.some((n) => n > 0);

  // ---------- Arrastre (mesa y mano) ----------

  function overTable(e) {
    const w = clientToWorld(e.clientX, e.clientY);
    return Math.hypot(w.x, w.y) < 0.9;
  }
  function overHand(e) {
    const r = $('#handBar').getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 10 && e.clientY <= r.bottom;
  }

  document.addEventListener('pointerdown', (e) => {
    lastPointerType = e.pointerType;
  }, true);

  $('#cards').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.tcard');
    if (!el || e.button !== 0 || !seated()) return;
    const c = cardById(el.dataset.id);
    if (!c) return;
    e.preventDefault();
    const w = clientToWorld(e.clientX, e.clientY);
    drag = { kind: 'table', id: c.id, el, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, ox: w.x - c.x, oy: w.y - c.y, moved: false, last: 0 };
  });

  $('#hand').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.hcard');
    if (!el || e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    drag = { kind: 'hand', id: el.dataset.id, el, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
  });

  window.addEventListener('pointermove', (e) => {
    if (S && !drag && !$('#game').hidden) sendCursor(e);
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      drag.moved = true;
      closeMenu();
      if (drag.kind === 'table') {
        drag.el.classList.add('dragging');
        send({ t: 'grab', id: drag.id });
      } else {
        const c = cardById(drag.id);
        ghost.innerHTML = c ? CardArt.face(c.s, c.r) : '';
        ghost.style.width = `${drag.el.offsetWidth}px`;
        ghost.hidden = false;
        drag.el.classList.add('lifted');
      }
    }
    if (drag.kind === 'table') {
      const c = cardById(drag.id);
      if (!c) return;
      const w = clientToWorld(e.clientX, e.clientY);
      c.x = clamp(w.x - drag.ox, -1.05, 1.05);
      c.y = clamp(w.y - drag.oy, -1.05, 1.05);
      const p = toScreen(c.x, c.y);
      drag.el.style.left = pct(p.x);
      drag.el.style.top = pct(p.y);
      const now = performance.now();
      if (now - drag.last > 50) {
        drag.last = now;
        send({ t: 'mv', id: c.id, x: c.x, y: c.y });
      }
      $('#hand').classList.toggle('drop-target', c.seat === S.you.seat && c.id !== S.muestra && overHand(e));
    } else {
      ghost.style.left = `${e.clientX}px`;
      ghost.style.top = `${e.clientY}px`;
    }
  });

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    $('#hand').classList.remove('drop-target');
    const now = performance.now();
    if (d.kind === 'table') {
      d.el.classList.remove('dragging');
      const c = cardById(d.id);
      if (!c) return;
      if (d.moved) {
        if (!cancelled && c.seat === S.you.seat && c.id !== S.muestra && overHand(e)) send({ t: 'take', id: d.id });
        else send({ t: 'drop', id: d.id, x: c.x, y: c.y });
      } else if (!cancelled) {
        if (now - (lastTap.get(d.id) || 0) < 350) {
          lastTap.delete(d.id);
          tryFlip(c);
        } else {
          lastTap.set(d.id, now);
        }
      }
      return;
    }
    ghost.hidden = true;
    d.el.classList.remove('lifted');
    if (cancelled) return;
    if (d.moved) {
      if (overTable(e)) {
        const w = clientToWorld(e.clientX, e.clientY);
        selected = null;
        send({ t: 'play', id: d.id, x: w.x, y: w.y, up: !e.shiftKey });
      }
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
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    lastCursorSend = now;
    const w = clientToWorld(e.clientX, e.clientY);
    send({ t: 'cur', x: +w.x.toFixed(3), y: +w.y.toFixed(3) });
  }

  // Clic derecho: dar vuelta en la mesa, jugar tapada desde la mano (en táctil se ignora el toque largo).
  $('#cards').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.tcard');
    if (!el) return;
    e.preventDefault();
    if (lastPointerType !== 'touch' && seated()) tryFlip(cardById(el.dataset.id));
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

  function openMenu(btn, key) {
    const menu = $('#menu');
    if (!menu.hidden && menu.dataset.key === key) return closeMenu();
    menu.dataset.key = key;
    let html = '';
    if (MENUS[key]) {
      html = MENUS[key].map(([k, label]) => `<button class="btn" data-say="${k}">${label}</button>`).join('');
    } else if (key === 'tantos') {
      const t = prefs.helper ? myTantos() : null;
      html = `<div class="menu-row"><input type="number" id="tantosInput" min="0" max="47" inputmode="numeric" value="${t ? t.value : ''}" aria-label="Tus tantos"><button class="btn primary" data-tantos>Cantar</button></div>` +
        '<button class="btn" data-say="buenas">Son buenas</button>';
    } else if (key === 'senas') {
      html = '<div class="menu-note">Solo las ve tu equipo</div>' +
        Object.entries(SENAS).map(([k, [emoji, gesture, meaning]]) => `<button class="btn sena" data-sena="${k}" title="${gesture}"><span>${emoji}</span>${meaning}</button>`).join('');
    }
    menu.innerHTML = html;
    menu.hidden = false;
    const r = btn.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    menu.style.left = `${clamp(r.left + r.width / 2 - m.width / 2, 8, innerWidth - m.width - 8)}px`;
    menu.style.top = `${r.top - m.height - 8 < 8 ? r.bottom + 8 : r.top - m.height - 8}px`;
    const input = $('#tantosInput');
    if (input && lastPointerType !== 'touch') input.select();
  }

  function cantarTantos() {
    const n = parseInt($('#tantosInput').value, 10);
    if (!(n >= 0 && n <= 47)) return toast('Poné un número entre 0 y 47.');
    say('tantos', n);
    closeMenu();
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
    } else if ('tantos' in b.dataset) {
      cantarTantos();
    }
  });
  $('#menu').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'tantosInput') cantarTantos();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#menu, [data-menu]')) closeMenu();
    // En celular, tocar fuera del cajón del tanteador lo cierra.
    if (!e.target.closest('#side, #sideBtn, dialog')) $('#side').classList.remove('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });

  // ---------- Botones de la mesa ----------

  $('#dealBtn').addEventListener('click', async () => {
    if (needSeat()) return;
    if (cardsInHands() &&
      !(await ask({ title: '¿Repartir de nuevo?', text: 'Todavía hay cartas en las manos. Se juntan todas y se reparte otra mano.', ok: 'Repartir' }))) return;
    send({ t: 'deal' });
  });
  $('#showBtn').addEventListener('click', () => {
    if (!myHand().length) return toast('No tenés cartas en la mano.');
    send({ t: 'show' });
  });
  $('#gatherBtn').addEventListener('click', async () => {
    if (S.cards.length &&
      !(await ask({ title: '¿Juntar las cartas?', text: 'Todas las cartas de la mesa y de las manos vuelven al mazo.', ok: 'Juntar', danger: true }))) return;
    send({ t: 'gather' });
  });

  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#chatInput');
    const text = input.value.trim();
    if (text) send({ t: 'chat', text });
    input.value = '';
  });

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

  function renderSettings() {
    $$('#modeSeg .btn').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.n) === S.mode);
      b.disabled = !S.you.host;
    });
    $$('#targetSeg .btn').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === S.target));
    $('#modeNote').hidden = S.you.host;
    $('#soundToggle').checked = prefs.sound;
    $('#helperToggle').checked = prefs.helper;
  }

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
  $('#targetSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    send({ t: 'target', v: Number(b.dataset.v) });
    $('#settings').close();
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
    if (name) send({ t: 'join', create: true, mode: Number(b.dataset.mode), name, pid });
  }));

  // Con ?sala=XXXX en el enlace se completa el código; si recargaste la página estando en esa sala, se vuelve a entrar sola.
  const urlRoom = (new URLSearchParams(location.search).get('sala') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  setInvite(!!urlRoom);
  if (urlRoom) {
    codeInput.value = urlRoom;
    if (myName() && sget('sessionStorage', 'truco.room') === urlRoom) room = urlRoom;
    else (myName() ? $('#joinBtn') : nameInput).focus();
  }

  new ResizeObserver(() => S && renderSeats()).observe($('#tableWrap'));

  setConn(false);
  connect();
})();
