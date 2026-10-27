'use strict';

// Servidor de la mesa de truco: sirve los archivos estáticos y mantiene las salas por WebSocket.
// El servidor es la única fuente de verdad: cada cliente recibe solo lo que puede ver.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const SUITS = ['o', 'c', 'e', 'b'];
const SUIT_NAMES = { o: 'oro', c: 'copa', e: 'espada', b: 'basto' };
const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const MODES = [2, 4, 6];
const TARGETS = [30, 40];
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 500;

const CALLS = {
  envido: '¡Envido!',
  real: '¡Real envido!',
  falta: '¡Falta envido!',
  flor: '¡Flor!',
  contraflor: '¡Contraflor!',
  alresto: '¡Contraflor al resto!',
  achico: 'Con flor me achico',
  truco: '¡Truco!',
  retruco: '¡Quiero retruco!',
  vale4: '¡Quiero vale cuatro!',
  quiero: '¡Quiero!',
  noquiero: 'No quiero',
  buenas: 'Son buenas',
  mazo: 'Me voy al mazo',
};
// Cantos que esperan respuesta (quiero / no quiero). El envido va antes que el truco, así que se
// guardan por separado: si cantan envido con un truco pendiente, primero se responde el envido.
const PENDING = { envido: 'envido', real: 'envido', falta: 'envido', contraflor: 'envido', alresto: 'envido', truco: 'truco', retruco: 'truco', vale4: 'truco' };
const TRUCO_POINTS = { truco: 1, retruco: 2, vale4: 3 };
const TRUCO_NAMES = { truco: 'truco', retruco: 'retruco', vale4: 'vale cuatro' };
const SENAS = ['pieza', 'ancho_e', 'ancho_b', 'siete_e', 'siete_o', 'tres', 'flor', 'envido', 'nada'];

// Geometría de la mesa: coordenadas con centro (0,0) y radio 1. El asiento 0 está abajo (ángulo 0)
// y los ángulos crecen hacia la derecha de cada jugador (sentido en que se juega al truco).
const CARD_W = 0.13;
const PLAY_R = { 2: 0.42, 4: 0.5, 6: 0.52 };
const rad = (d) => (d * Math.PI) / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function seatAngle(room, seat) {
  return (360 * seat) / room.mode;
}

function polar(r, deg) {
  return { x: r * Math.sin(rad(deg)), y: r * Math.cos(rad(deg)) };
}

// Posición del i-ésimo lugar frente a un asiento: fila de 3 cartas, la segunda fila (al mostrar) más afuera.
function slotPos(room, seat, i) {
  const a = seatAngle(room, seat);
  const row = Math.floor(i / 3);
  const col = i % 3;
  const p = polar(PLAY_R[room.mode] + row * 0.13, a);
  const off = (col - 1) * CARD_W * 1.08 + row * 0.03;
  return { x: p.x + Math.cos(rad(a)) * off, y: p.y - Math.sin(rad(a)) * off, rot: -a };
}

function freeSlot(room, seat, from) {
  const mine = room.cards.filter((c) => c.zone === 'table' && c.seat === seat);
  for (let i = from; ; i++) {
    const s = slotPos(room, seat, i);
    if (!mine.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < CARD_W * 0.7)) return s;
  }
}

// ---------- Salas ----------

const rooms = new Map();

function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function createRoom(mode) {
  const room = {
    code: newCode(),
    mode,
    seats: Array(mode).fill(null),
    players: new Map(),
    hostId: null,
    cards: [],
    deck: [],
    deckPos: { x: 0, y: 0, rot: 0 },
    muestra: null,
    dealer: -1,
    mano: -1,
    nextDealer: -1,
    score: [0, 0],
    target: 30,
    z: 10,
    log: [],
    lastActive: Date.now(),
  };
  for (const s of SUITS) for (const r of RANKS) room.cards.push({ id: '', s, r, zone: 'deck', seat: -1, x: 0, y: 0, rot: 0, up: false, z: 0, hi: 0 });
  gather(room);
  rooms.set(room.code, room);
  return room;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Junta todas las cartas al mazo. Los ids se renuevan para que no delaten qué carta está tapada.
function gather(room) {
  for (const c of room.cards) {
    Object.assign(c, { zone: 'deck', seat: -1, up: false, id: crypto.randomBytes(5).toString('hex') });
  }
  room.deck = shuffle(room.cards.slice());
  room.muestra = null;
  room.pending = {};
  room.hand = (room.hand || 0) + 1;
}

// ---------- Rondas pico (3 contra 3) ----------
// Mientras ningún equipo está en las buenas se alternan una mano redonda (todos juntos) y una pico,
// en la que cada uno juega mano a mano contra el que tiene enfrente. Después, solo redondas.

const isPico = (room) => room.round === 'pico';
const rivalOf = (seat) => (seat + 3) % 6;

function nextRoundType(room) {
  if (room.mode !== 6 || Math.max(...room.score) >= room.target / 2) return 'redonda';
  return room.round === 'redonda' ? 'pico' : 'redonda';
}

// Los cantos se responden dentro de su ámbito: toda la mesa en una redonda, cada duelo en una pico.
function scopeOf(room, seat) {
  return isPico(room) ? String(seat % 3) : 'all';
}

function pendingFor(room, seat) {
  const scope = scopeOf(room, seat);
  return room.pending[scope] || (room.pending[scope] = { envido: null, truco: null });
}

// El canto pendiente que le toca responder a un jugador (el envido primero).
function answerable(room, seat) {
  const pending = pendingFor(room, seat);
  for (const cat of ['envido', 'truco']) {
    const call = pending[cat];
    if (call && call.team !== seat % 2) return { cat, ...call };
  }
  return null;
}

function teamNames(room, team) {
  const names = room.seats.map((id, k) => (id && k % 2 === team ? room.players.get(id).name : null)).filter(Boolean);
  return names.length ? names.join(', ') : `equipo ${team + 1}`;
}

// No quisieron el truco: quien lo cantó se lleva los puntos y la mano se termina.
// En una ronda pico solo se termina ese duelo; los otros dos siguen jugando.
function trucoRejected(room, call) {
  const pts = TRUCO_POINTS[call.key];
  room.score[call.team] = Math.min(room.target, room.score[call.team] + pts);
  const pico = isPico(room);
  const duel = pico ? ` (${seatName(room, call.seat)} contra ${seatName(room, rivalOf(call.seat))})` : '';
  addLog(room, {
    kind: 'deal',
    text: `No quisieron el ${TRUCO_NAMES[call.key]}${duel}: ${pts} ${pts === 1 ? 'punto' : 'puntos'} para ${teamNames(room, call.team)} (${room.score[0]} a ${room.score[1]}). ${pico ? 'Se terminó ese mano a mano.' : 'Se terminó la mano.'}`,
  });
  if (room.score[call.team] === room.target) addLog(room, { kind: 'deal', text: `¡Ganó el equipo ${call.team + 1}!` });
  // Un momento para que se vea el "No quiero" antes de levantar las cartas (salvo que ya hayan repartido otra).
  const hand = room.hand;
  const duelSeats = [call.seat, rivalOf(call.seat)];
  setTimeout(() => {
    if (room.hand !== hand) return;
    if (!pico) gather(room);
    else {
      for (const c of room.cards) {
        if (c.zone !== 'deck' && c.id !== room.muestra && duelSeats.includes(c.seat)) {
          Object.assign(c, { zone: 'deck', seat: -1, up: false });
          room.deck.unshift(c);
        }
      }
    }
    sync(room);
  }, 2000);
}

function occupied(room) {
  return room.seats.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
}

function nextOccupied(room, seat) {
  for (let i = 1; i <= room.mode; i++) {
    const s = (seat + i) % room.mode;
    if (room.seats[s]) return s;
  }
  return -1;
}

const cardName = (c) => `${c.r} de ${SUIT_NAMES[c.s]}`;
const findCard = (room, id) => room.cards.find((c) => c.id === id);

function deal(room, p) {
  const occ = occupied(room);
  if (!occ.length) return;
  let dealer = room.nextDealer;
  if (dealer < 0 || !room.seats[dealer]) dealer = p.seat >= 0 ? p.seat : occ[0];
  const roundType = nextRoundType(room);
  gather(room);
  room.round = roundType;
  const mano = occ.length > 1 ? nextOccupied(room, dealer) : dealer;
  room.dealer = dealer;
  room.mano = mano;
  room.nextDealer = mano;

  const order = [];
  for (let s = mano, i = 0; i < occ.length; i++, s = nextOccupied(room, s)) order.push(s);
  for (let round = 0; round < 3; round++) {
    for (const seat of order) Object.assign(room.deck.pop(), { zone: 'hand', seat, hi: round });
  }

  const a = seatAngle(room, dealer);
  const p0 = polar(0.2, a);
  room.deckPos = { x: p0.x, y: p0.y, rot: -a };
  const m = room.deck.pop();
  const off = 0.07;
  Object.assign(m, { zone: 'table', seat: -1, up: true, z: 1, rot: -a + 90, x: p0.x + Math.cos(rad(a)) * off, y: p0.y - Math.sin(rad(a)) * off });
  room.muestra = m.id;
  const kind = room.mode === 6 ? (isPico(room) ? 'Ronda pico (mano a mano). ' : 'Ronda redonda. ') : '';
  addLog(room, { kind: 'deal', text: `${kind}Reparte ${seatName(room, dealer)}. Es mano ${seatName(room, mano)}. Muestra: ${cardName(m)}.` });
}

function seatName(room, seat) {
  const p = room.players.get(room.seats[seat]);
  return p ? p.name : `Asiento ${seat + 1}`;
}

function addLog(room, entry) {
  entry.ts = Date.now();
  room.log.push(entry);
  if (room.log.length > 150) room.log.shift();
  broadcast(room, { t: 'log', entry });
}

function broadcast(room, msg, except) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (p.ws && p !== except && p.ws.readyState === 1) p.ws.send(data);
  }
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function viewFor(room, me) {
  const mySeat = me.seat;
  const handCounts = Array(room.mode).fill(0);
  const cards = [];
  for (const c of room.cards) {
    if (c.zone === 'deck') continue;
    if (c.zone === 'hand') {
      handCounts[c.seat]++;
      if (c.seat === mySeat) cards.push({ id: c.id, zone: 'hand', seat: c.seat, s: c.s, r: c.r, hi: c.hi });
      continue;
    }
    const v = { id: c.id, zone: 'table', seat: c.seat, x: c.x, y: c.y, rot: c.rot, up: c.up, z: c.z };
    if (c.up || (mySeat >= 0 && c.seat === mySeat)) Object.assign(v, { s: c.s, r: c.r });
    cards.push(v);
  }
  return {
    t: 'state',
    you: { id: me.id, seat: mySeat, host: canAdmin(room, me) },
    code: room.code,
    mode: room.mode,
    seats: room.seats.map((id) => {
      const p = id && room.players.get(id);
      return p ? { id: p.id, name: p.name, connected: p.connected } : null;
    }),
    spectators: [...room.players.values()].filter((p) => p.seat < 0 && p.connected).map((p) => ({ id: p.id, name: p.name, connected: p.connected })),
    deckCount: room.deck.length,
    deckPos: room.deckPos,
    muestra: room.muestra,
    dealer: room.dealer,
    mano: room.mano,
    nextDealer: room.nextDealer >= 0 && room.seats[room.nextDealer] ? room.nextDealer : -1,
    pending: room.pending,
    round: room.round || null,
    nextRound: nextRoundType(room),
    score: room.score,
    target: room.target,
    handCounts,
    cards,
  };
}

// Quien creó la sala la administra; si se desconecta, puede hacerlo cualquiera para que la mesa no quede trabada.
function canAdmin(room, p) {
  const host = room.players.get(room.hostId);
  return room.hostId === p.id || !host || !host.connected;
}

function sync(room) {
  room.lastActive = Date.now();
  for (const p of room.players.values()) send(p.ws, viewFor(room, p));
}

// ---------- Mensajes ----------

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18);
}

function onJoin(ws, msg) {
  const name = cleanName(msg.name);
  const pid = typeof msg.pid === 'string' && /^[a-z0-9]{8,40}$/i.test(msg.pid) ? msg.pid : null;
  if (!name || !pid) return send(ws, { t: 'error', msg: 'Falta tu nombre.' });

  let room;
  if (msg.create) {
    if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: 'El servidor está lleno. Probá en un rato.' });
    room = createRoom(MODES.includes(msg.mode) ? msg.mode : 4);
  } else {
    room = rooms.get(String(msg.room || '').toUpperCase().trim());
    if (!room) return send(ws, { t: 'error', msg: 'Esa sala no existe (o se cerró).', fatal: true });
  }

  let p = room.players.get(pid);
  if (p) {
    if (p.ws && p.ws !== ws) p.ws.close(4000, 'replaced');
    Object.assign(p, { ws, name, connected: true });
    clearTimeout(p.goneTimer);
    if (p.announcedGone) {
      p.announcedGone = false;
      addLog(room, { kind: 'sys', text: `${p.name} volvió.` });
    }
  } else {
    p = { id: pid, name, ws, seat: -1, connected: true };
    room.players.set(pid, p);
    const free = room.seats.indexOf(null);
    if (free >= 0) {
      room.seats[free] = pid;
      p.seat = free;
    }
    if (!room.hostId) room.hostId = pid;
    addLog(room, { kind: 'sys', text: `${name} entró a la sala.` });
  }
  ws.ctx = { room, pid };
  send(ws, { t: 'logs', entries: room.log });
  sync(room);
}

function sit(room, p, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat >= room.mode || seat === p.seat) return;
  const otherId = room.seats[seat];
  if (otherId) {
    const other = room.players.get(otherId);
    if (other && other.connected) return send(p.ws, { t: 'error', msg: 'Ese lugar está ocupado.' });
    if (other) other.seat = -1;
  }
  if (p.seat >= 0) {
    // Las cartas viajan con el jugador cuando cambia de lugar.
    for (const c of room.cards) if (c.seat === p.seat && c.zone !== 'deck') c.seat = seat;
    room.seats[p.seat] = null;
  }
  room.seats[seat] = p.id;
  p.seat = seat;
}

function setMode(room, n) {
  if (!MODES.includes(n) || n === room.mode) return;
  gather(room);
  room.mode = n;
  const seated = room.seats.filter(Boolean);
  room.seats = Array(n).fill(null);
  for (const p of room.players.values()) p.seat = -1;
  seated.slice(0, n).forEach((id, i) => {
    room.seats[i] = id;
    room.players.get(id).seat = i;
  });
  Object.assign(room, { dealer: -1, mano: -1, nextDealer: -1, round: null, deckPos: { x: 0, y: 0, rot: 0 } });
  addLog(room, { kind: 'sys', text: `La mesa ahora es para ${n} jugadores.` });
}

// Límite simple de mensajes por conexión (unos 50 por segundo, con ráfagas de hasta 100).
function allowed(ws) {
  const now = Date.now();
  ws.tokens = Math.min(100, (ws.tokens ?? 100) + (now - (ws.lastMsg || now)) * 0.05);
  ws.lastMsg = now;
  if (ws.tokens < 1) return false;
  ws.tokens -= 1;
  return true;
}

function onMessage(ws, raw) {
  if (raw.length > 4096 || !allowed(ws)) return;
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'ping') return send(ws, { t: 'pong' });
  if (msg.t === 'join') return onJoin(ws, msg);

  const ctx = ws.ctx;
  if (!ctx) return;
  const { room } = ctx;
  const p = room.players.get(ctx.pid);
  if (!p || p.ws !== ws) return;
  room.lastActive = Date.now();
  const seated = p.seat >= 0;
  const by = { seat: p.seat, name: p.name };

  switch (msg.t) {
    case 'chat': {
      const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 240);
      if (text) addLog(room, { kind: 'chat', ...by, text });
      return;
    }
    case 'cur':
      if (isNum(msg.x) && isNum(msg.y)) broadcast(room, { t: 'cur', id: p.id, seat: p.seat, name: p.name, x: msg.x, y: msg.y }, p);
      return;
    case 'leave': {
      if (seated) room.seats[p.seat] = null;
      room.players.delete(p.id);
      ws.ctx = null;
      if (room.hostId === p.id) room.hostId = room.players.keys().next().value || null;
      addLog(room, { kind: 'sys', text: `${p.name} se fue de la sala.` });
      return sync(room);
    }
    case 'sit':
      sit(room, p, msg.seat);
      return sync(room);
    case 'stand':
      if (seated) {
        room.seats[p.seat] = null;
        p.seat = -1;
      }
      return sync(room);
    case 'mode':
      if (canAdmin(room, p)) setMode(room, msg.n);
      return sync(room);
    case 'target':
      if (TARGETS.includes(msg.v)) {
        room.target = msg.v;
        room.score = room.score.map((s) => Math.min(s, msg.v));
        addLog(room, { kind: 'sys', text: `Se juega a ${msg.v} puntos.` });
      }
      return sync(room);
    case 'score': {
      const team = msg.team === 1 ? 1 : 0;
      const d = clamp(Math.trunc(msg.d) || 0, -5, 5);
      const before = room.score[team];
      room.score[team] = clamp(before + d, 0, room.target);
      if (room.score[team] !== before) {
        const delta = room.score[team] - before;
        addLog(room, { kind: 'score', ...by, team, text: `${delta > 0 ? '+' : ''}${delta} al equipo ${team + 1} (${room.score[0]} a ${room.score[1]})` });
        if (room.score[team] === room.target) addLog(room, { kind: 'deal', text: `¡Ganó el equipo ${team + 1}!` });
      }
      return sync(room);
    }
    case 'resetScore':
      room.score = [0, 0];
      room.round = null; // la alternancia de rondas pico vuelve a empezar con una redonda
      addLog(room, { kind: 'sys', text: `${p.name} reinició el tanteador.` });
      return sync(room);
  }

  if (!seated) return;

  switch (msg.t) {
    case 'say': {
      let text = CALLS[msg.key];
      if (msg.key === 'tantos' && Number.isInteger(msg.n) && msg.n >= 0 && msg.n <= 47) text = `Tengo ${msg.n}`;
      if (!text) return;
      const team = p.seat % 2;
      const pending = pendingFor(room, p.seat);
      let rejected = null;
      if (msg.key === 'quiero' || msg.key === 'noquiero') {
        const call = answerable(room, p.seat);
        if (!call) return send(p.ws, { t: 'error', msg: 'No hay ningún canto para responder.' });
        pending[call.cat] = null;
        if (msg.key === 'noquiero' && call.cat === 'truco') rejected = call;
      } else if (PENDING[msg.key]) {
        pending[PENDING[msg.key]] = { key: msg.key, seat: p.seat, team, text };
      } else if (msg.key === 'flor') {
        pending.envido = null; // la flor anula el envido
      } else if (msg.key === 'achico') {
        const call = answerable(room, p.seat);
        if (call && call.cat === 'envido') pending.envido = null;
      }
      if (msg.key === 'mazo') {
        for (const c of room.cards) {
          if (c.zone === 'hand' && c.seat === p.seat) {
            Object.assign(c, { zone: 'deck', seat: -1, up: false });
            room.deck.unshift(c);
          }
        }
      }
      broadcast(room, { t: 'say', seat: p.seat, key: msg.key, text });
      addLog(room, { kind: 'say', ...by, text });
      if (rejected) trucoRejected(room, rejected);
      return sync(room);
    }
    case 'sena': {
      if (!SENAS.includes(msg.key)) return;
      const team = p.seat % 2;
      for (const q of room.players.values()) {
        if (q.seat >= 0 && q.seat % 2 === team) send(q.ws, { t: 'sena', seat: p.seat, key: msg.key });
      }
      return;
    }
    case 'deal': {
      // Reparte solo a quien le toca (si está desconectado, cualquiera puede repartir por él).
      const nd = room.nextDealer;
      const turn = nd >= 0 && room.players.get(room.seats[nd]);
      if (turn && turn.connected && nd !== p.seat) return send(p.ws, { t: 'error', msg: `Le toca repartir a ${turn.name}.` });
      deal(room, p);
      return sync(room);
    }
    case 'gather':
      gather(room);
      addLog(room, { kind: 'sys', text: `${p.name} juntó las cartas.` });
      return sync(room);
    case 'play': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'hand' || c.seat !== p.seat) return;
      const pos = isNum(msg.x) && isNum(msg.y)
        ? { x: clamp(msg.x, -1, 1), y: clamp(msg.y, -1, 1), rot: -seatAngle(room, p.seat) }
        : freeSlot(room, p.seat, 0);
      Object.assign(c, pos, { zone: 'table', up: !!msg.up, z: ++room.z });
      broadcast(room, { t: 'sfx', kind: 'card' });
      return sync(room);
    }
    case 'show': {
      const hand = room.cards.filter((c) => c.zone === 'hand' && c.seat === p.seat).sort((a, b) => a.hi - b.hi);
      for (const c of hand) Object.assign(c, freeSlot(room, p.seat, 3), { zone: 'table', up: true, z: ++room.z });
      if (hand.length) addLog(room, { kind: 'sys', text: `${p.name} mostró sus cartas.` });
      return sync(room);
    }
    case 'grab': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table') return;
      c.z = c.id === room.muestra ? 1 : ++room.z;
      return sync(room);
    }
    case 'mv': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table' || !isNum(msg.x) || !isNum(msg.y)) return;
      c.x = clamp(msg.x, -1.05, 1.05);
      c.y = clamp(msg.y, -1.05, 1.05);
      broadcast(room, { t: 'mv', id: c.id, x: c.x, y: c.y }, p);
      return;
    }
    case 'drop': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table' || !isNum(msg.x) || !isNum(msg.y)) return;
      c.x = clamp(msg.x, -1.05, 1.05);
      c.y = clamp(msg.y, -1.05, 1.05);
      return sync(room);
    }
    case 'flip': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table' || (c.seat !== p.seat && c.seat !== -1)) return;
      c.up = !c.up;
      broadcast(room, { t: 'sfx', kind: 'card' });
      return sync(room);
    }
    case 'take': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table' || c.seat !== p.seat) return;
      const hi = Math.max(-1, ...room.cards.filter((h) => h.zone === 'hand' && h.seat === p.seat).map((h) => h.hi)) + 1;
      Object.assign(c, { zone: 'hand', up: false, hi });
      return sync(room);
    }
  }
}

// ---------- HTTP + WebSocket ----------

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    if (pathname === '/index.html') data = Buffer.from(data.toString().replace(/(src|href)="(app\.js|cards\.js|style\.css)"/g, `$1="$2?v=${ASSET_VERSION}"`));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// Cloudflare cachea JS y CSS por horas aunque pidamos no-cache: el HTML (que no se cachea) los pide
// con ?v=<hash del contenido>, así cada versión nueva usa otra URL.
const ASSET_VERSION = crypto.createHash('sha1')
  .update(['app.js', 'cards.js', 'style.css'].map((f) => fs.readFileSync(path.join(PUBLIC_DIR, f))).join(''))
  .digest('hex')
  .slice(0, 10);

// Dentro de Docker las IPs son internas del contenedor y no le sirven a nadie.
const IN_DOCKER = fs.existsSync('/.dockerenv');

function lanUrls() {
  const urls = [];
  if (IN_DOCKER) return urls;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) urls.push(`http://${ni.address}:${PORT}`);
  }
  return urls;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (data) => onMessage(ws, data.toString()));
  ws.on('close', () => {
    const ctx = ws.ctx;
    if (!ctx) return;
    const p = ctx.room.players.get(ctx.pid);
    if (p && p.ws === ws) {
      p.ws = null;
      p.connected = false;
      sync(ctx.room);
      // Bloquear el celular corta la conexión unos segundos: solo se avisa si no vuelve enseguida.
      clearTimeout(p.goneTimer);
      p.goneTimer = setTimeout(() => {
        if (p.connected || !ctx.room.players.has(p.id)) return;
        p.announcedGone = true;
        addLog(ctx.room, { kind: 'sys', text: `${p.name} se desconectó.` });
      }, 15000);
    }
  });
  send(ws, { t: 'hello', lan: lanUrls() });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

// Las salas vacías se borran después de una hora sin nadie conectado.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = [...room.players.values()].some((p) => p.connected);
    if (!anyone && now - room.lastActive > 3600 * 1000) rooms.delete(code);
  }
}, 5 * 60 * 1000);

server.listen(PORT, () => {
  console.log(IN_DOCKER ? `Truco uruguayo escuchando en el puerto ${PORT} del contenedor` : `Truco uruguayo listo en http://localhost:${PORT}`);
  for (const u of lanUrls()) console.log(`  En tu red local: ${u}`);
});
