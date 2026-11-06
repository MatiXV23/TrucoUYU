'use strict';

// Servidor de la mesa de truco: sirve los archivos estáticos y mantiene las salas por WebSocket.
// El servidor es la única fuente de verdad: cada cliente recibe solo lo que puede ver.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const rules = require('./public/rules.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const SUITS = ['o', 'c', 'e', 'b'];
const SUIT_NAMES = { o: 'oro', c: 'copa', e: 'espada', b: 'basto' };
const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const MODES = [2, 4, 6];
const TARGETS = [20, 30, 40, 50, 60];
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 500;

const CALLS = {
  envido: '¡Envido!',
  real: '¡Real envido!',
  falta: '¡Falta envido!',
  flor: '¡Flor!',
  contraflor: '¡Contraflor!',
  alresto: '¡Contraflor al resto!',
  tiene: 'Tiene',
  paso: 'Paso',
  truco: '¡Truco!',
  retruco: '¡Quiero retruco!',
  vale4: '¡Quiero vale cuatro!',
  quiero: '¡Quiero!',
  noquiero: 'No quiero',
  tantos: 'Tengo',
  buenas: 'Son buenas',
  mazo: 'Me voy al mazo',
};
// Cantos que esperan respuesta (quiero / no quiero). El envido va antes que el truco, así que se
// guardan por separado: si cantan envido con un truco pendiente, primero se responde el envido.
const PENDING = { envido: 'envido', real: 'envido', falta: 'envido', contraflor: 'envido', alresto: 'envido', truco: 'truco', retruco: 'truco', vale4: 'truco' };
const TRUCO_POINTS = { truco: 1, retruco: 2, vale4: 3 };
const TRUCO_NAMES = { truco: 'truco', retruco: 'retruco', vale4: 'vale cuatro' };
const TRUCO_LEVELS = { 2: 'Truco', 3: 'Retruco', 4: 'Vale cuatro' };
const ENVIDO_POINTS = { envido: 2, real: 3 };
const ENVIDO_NAMES = { envido: 'Envido', real: 'Real envido', falta: 'Falta envido' };
const SENAS = ['p2', 'p4', 'p5', 'p11', 'p10', 'unos', 'sietes', 'tres', 'dos', 'uno', 'nada'];
// Reacciones rápidas (las dibuja el cliente): las mandan solo los sentados, de a una cada EMOTE_GAP ms.
const EMOTES = ['risa', 'llanto', 'bronca', 'pienso', 'aplauso', 'mate', 'truco', 'sueno', 'ojo', 'canchero', 'arriba', 'chau', 'ciervo', 'nino', 'bambi', 'trebol'];
const EMOTE_GAP = 1500;
// «Está escribiendo»: si no llega otro aviso en este tiempo, se apaga solo.
const TYPING_TTL = 5000;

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

// Posición del i-ésimo lugar frente a un asiento: en la primera fila va una carta por baza (1ª, 2ª y 3ª, de
// izquierda a derecha para el que las tira) y en la segunda, más afuera, las que se muestran al final.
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

function createRoom(mode, target = 30, isPublic = false) {
  const room = {
    code: newCode(),
    public: isPublic, // las públicas aparecen en la entrada; a las privadas se llega solo con el código
    mode,
    seats: Array(mode).fill(null),
    players: new Map(),
    banned: new Set(), // los que sacó el que creó la sala: no pueden volver a entrar
    hostId: null,
    cards: [],
    deck: [],
    deckPos: { x: 0, y: 0, rot: 0 },
    muestra: null,
    dealer: -1,
    mano: -1,
    nextDealer: -1,
    score: [0, 0],
    target,
    picoUntil: target / 2, // en 3 contra 3 hay rondas pico mientras ningún equipo llega a estos puntos (de entrada, las buenas)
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
  room.duel = null;
  room.games = null;
  room.dealt = {};
  room.scored = true;
  room.hand = (room.hand || 0) + 1;
}

// ---------- Rondas pico (3 contra 3) ----------
// Mientras ningún equipo llega a room.picoUntil (de entrada, las buenas) se alternan una mano redonda
// (todos juntos) y una pico. Con 0 no hay picos; con los puntos del partido, hay toda la partida.
// En la pico cada uno juega mano a mano contra el que tiene enfrente: las parejas son fijas toda la
// partida (0-3, 1-4, 2-5) y juegan de a una, empezando por la de la mano y siguiendo la ronda.
// Los que esperan no ven sus cartas hasta que les toca, y en los dos primeros mano a mano las muestras
// van tapadas (solo las ve el rival), así los que juegan después no saben cuáles ya salieron.

const isPico = (room) => room.round === 'pico';
const rivalOf = (seat) => (seat + 3) % 6;
const pairOf = (seat) => seat % 3;
const pairSeats = (pair) => [pair, pair + 3];

// Terminada la ronda (también si se cortó a mitad) ya no juega nadie.
function activePair(room) {
  return isPico(room) && room.duel && !room.scored && room.duel.active < room.duel.order.length ? room.duel.order[room.duel.active] : null;
}

// Lugar de la pareja de un asiento en el orden de la pico (0, 1 o 2), o -1 si no es pico.
const duelIndex = (room, seat) => (isPico(room) && room.duel ? room.duel.order.indexOf(pairOf(seat)) : -1);
const hidesPiezas = (room, seat) => duelIndex(room, seat) >= 0 && duelIndex(room, seat) < 2;
const handHidden = (room, seat) => duelIndex(room, seat) > room.duel?.active;
const duelNames = (room, pair) => `${seatName(room, pair)} y ${seatName(room, pair + 3)}`;

function finishDuel(room, pair) {
  if (activePair(room) !== pair) return;
  room.duel.active++;
  // Un mano a mano que ya se definió mientras esperaba (sacaron a uno de la sala) se saltea.
  while (activePair(room) !== null && room.games[String(activePair(room))].result) room.duel.active++;
  // El último lo anota endRound y sus cartas quedan en la mesa hasta que reparta el que sigue.
  if (activePair(room) === null) return endRound(room);
  scoreDuel(room, pair);
  if (room.score.includes(room.target)) {
    for (const g of Object.values(room.games)) g.cut = true;
    endRound(room);
  }
}

// Termina un mano a mano de la pico que no es el último: se anotan sus puntos y sus cartas vuelven al mazo
// (tapadas, sin mostrar los tantos: los que siguen no tienen que saber qué muestras salieron).
function scoreDuel(room, pair) {
  const g = room.games[String(pair)];
  if (!g || g.scored) return;
  const { add, items } = tally(room, [g]);
  g.scored = true;
  addResult(room, add, items);
  const seats = pairSeats(pair);
  for (const c of room.cards) {
    if (!seats.includes(c.seat) || (c.zone !== 'hand' && c.zone !== 'table')) continue;
    Object.assign(c, { zone: 'deck', seat: -1, up: false });
    room.deck.unshift(c);
  }
}

const waiting = (room, seat) => activePair(room) !== null && pairOf(seat) !== activePair(room);

function waitTurn(room, p) {
  if (!waiting(room, p.seat)) return false;
  const pair = activePair(room);
  send(p.ws, { t: 'error', msg: `Esperá tu turno: ahora juegan ${duelNames(room, pair)}.` });
  return true;
}

function nextRoundType(room) {
  if (room.mode !== 6 || Math.max(...room.score) >= room.picoUntil) return 'redonda';
  return room.round === 'redonda' ? 'pico' : 'redonda';
}

function picoText(room) {
  const n = room.picoUntil;
  if (n <= 0) return 'Sin rondas pico.';
  if (n >= room.target) return 'Rondas pico toda la partida.';
  return n === room.target / 2 ? `Rondas pico hasta las buenas (${n}).` : `Rondas pico hasta los ${n} puntos.`;
}

// Los cantos se responden dentro de su ámbito: toda la mesa en una redonda, cada duelo en una pico.
function scopeOf(room, seat) {
  return isPico(room) ? String(seat % 3) : 'all';
}

function pendingFor(room, seat) {
  const scope = scopeOf(room, seat);
  return room.pending[scope] || (room.pending[scope] = { envido: null, truco: null });
}

// El canto pendiente que le toca querer o no querer a un jugador (el envido primero). La flor no se quiere:
// se contesta con "tiene" (ver florToAnswer).
function answerable(room, seat) {
  const pending = pendingFor(room, seat);
  for (const cat of ['envido', 'truco']) {
    const call = pending[cat];
    if (call && call.key !== 'flor' && call.team !== seat % 2) return { cat, ...call };
  }
  return null;
}

// Una flor cantada espera que contesten los demás de la mano que todavía no tiraron en la primera (ni
// cantaron envido ni la flor): en una redonda, toda la mesa (los compañeros también pueden cantar la suya);
// en una pico, el rival del mano a mano. Se contesta con flor (o, a una flor del rival, contraflor o
// contraflor al resto) o pasando: «Tiene» los del otro equipo, «Paso» los compañeros. Así contestan todos,
// tengan flor o no, y no se sabe quién la tiene. Devuelve esa flor si a este jugador le falta contestar.
function florToAnswer(room, seat) {
  const call = pendingFor(room, seat).envido;
  return call && call.key === 'flor' && call.waiting.includes(seat) ? call : null;
}

// Los que tienen que contestar el canto pendiente de una mano (a la flor, los que todavía no contestaron).
function answerers(room, g) {
  const pending = pendingFor(room, g.seats[0]);
  const call = pending.envido || pending.truco;
  if (!call || g.result || g.cut) return [];
  if (call.key === 'flor') return call.waiting;
  return g.seats.filter((x) => x % 2 !== call.team && !g.folded.includes(x));
}

function teamNames(room, team) {
  const names = room.seats.map((id, k) => (id && k % 2 === team ? room.players.get(id).name : null)).filter(Boolean);
  return names.length ? names.join(', ') : `equipo ${team + 1}`;
}

// ---------- Arbitraje: bazas, fin de la mano y puntos ----------
// Cada ámbito (toda la mesa en una redonda, cada pareja en una pico) lleva su juego: las bazas, el truco
// querido, el envido y las flores. Al terminar la mano se anotan los puntos con un desglose en el chat;
// el tanteador se puede seguir corrigiendo a mano.

function newGame(seats, mano) {
  return { seats, mano, plays: {}, trickCards: [[], [], []], tricks: [], lead: mano, level: 1, raiser: null, envido: null, declare: null, flores: [], ceded: [], florChain: [], contra: null, florRejected: null, declared: [], folded: [], sangEnvido: [], rejected: null, result: null };
}

const gameOf = (room, seat) => room.games && room.games[scopeOf(room, seat)];
const dist = (from, seat) => (seat - from + 6) % 6;
const faltaPoints = (room) => Math.max(1, room.target - Math.max(...room.score));
// Flor: 3 por cada flor del equipo que tiene la más alta. Contraflor querida: 6 (4 en la pico). Al resto: lo que le falta al que va
// ganando para terminar el partido (6 en la pico).
const florPoints = (room, key) => (key === 'contraflor' ? (isPico(room) ? 4 : 6) : key === 'alresto' ? (isPico(room) ? 6 : faltaPoints(room)) : 3);
const FLOR_NAMES = { flor: 'Flor', contraflor: 'Contraflor', alresto: 'Contraflor al resto' };
const envidoPoints = (room, keys) => (keys.includes('falta') ? faltaPoints(room) : keys.reduce((t, k) => t + ENVIDO_POINTS[k], 0));

const inGame = (g, seat) => !!g && !g.result && !g.cut && g.seats.includes(seat) && !g.folded.includes(seat);

// A quién le toca tirar: en la baza en juego, el primero que falta empezando por el que la abrió.
function turnOf(room, g) {
  if (!g || g.result || g.cut || g.tricks.length >= 3) return -1;
  if (isPico(room) && pairOf(g.seats[0]) !== activePair(room)) return -1;
  const cards = g.trickCards[g.tricks.length];
  const start = Math.max(0, g.seats.indexOf(g.lead));
  for (let i = 0; i < g.seats.length; i++) {
    const s = g.seats[(start + i) % g.seats.length];
    if (!g.folded.includes(s) && !cards.some((c) => c.seat === s)) return s;
  }
  return -1;
}

// Las cartas de la baza en juego. Las de bazas ya definidas quedan sin el color del dueño.
function inPlay(room) {
  const ids = new Set();
  for (const g of Object.values(room.games || {})) {
    if (!g.result && g.tricks.length < 3) for (const c of g.trickCards[g.tricks.length]) ids.add(c.id);
  }
  return ids;
}

// La última carta que tiró cada jugador: esa la puede dar vuelta aunque la baza ya se haya definido.
function lastPlayed(room) {
  const ids = new Set();
  for (const g of Object.values(room.games || {})) {
    for (const seat of g.seats) {
      const t = (g.plays[seat] || 0) - 1;
      const c = t >= 0 && g.trickCards[t].find((x) => x.seat === seat);
      if (c) ids.add(c.id);
    }
  }
  return ids;
}

// ---------- Los tantos del envido ----------
// Querido el envido, se dicen los tantos en orden empezando por la mano. Habla solo el equipo que va
// perdiendo: el primero de ese equipo que todavía no habló. Si los pasa dice el número; si no, "son buenas".
// Los que se saltearon porque su equipo iba ganando hablan después si los pasan. Así no se muestra de más.

function speakerOf(g) {
  const d = g.declare;
  if (!d || d.done) return -1;
  if (!d.best) return d.order[0];
  const losing = 1 - (d.best.seat % 2);
  const next = d.order.find((x) => x % 2 === losing && !(x in d.spoken));
  return next === undefined ? -1 : next;
}
const declaring = (g) => speakerOf(g) >= 0;
// Pasar los tantos: más, o los mismos estando más cerca de la mano.
const beats = (d, seat, value) => !d.best || value > d.best.value || (value === d.best.value && d.order.indexOf(seat) < d.order.indexOf(d.best.seat));

function startDeclare(g) {
  g.declare = { order: g.seats.filter((x) => !g.folded.includes(x)), spoken: {}, best: null, done: false };
}

function declareStep(g, seat, value) {
  const d = g.declare;
  d.spoken[seat] = value;
  if (value !== null) d.best = { seat, value };
  if (speakerOf(g) < 0) d.done = true;
}

function playError(room, seat) {
  const g = gameOf(room, seat);
  if (!inGame(g, seat)) return 'No estás jugando esta mano.';
  const pending = pendingFor(room, seat);
  if (pending.envido || pending.truco) return 'Primero hay que responder el canto.';
  if (declaring(g)) return 'Primero se dicen los tantos.';
  const turn = turnOf(room, g);
  return turn === seat ? null : `Le toca a ${seatName(room, turn)}.`;
}

// Los tantos que le toca cantar a un jugador (los suyos, calculados por la mesa), o null si no es el momento.
function declareValue(room, seat) {
  const g = gameOf(room, seat);
  const cards = room.dealt[seat];
  if (!g || !cards) return null;
  if (g.contra) return g.flores.includes(seat) ? rules.flor(cards, room.muestraCard) : null;
  if (g.envido && g.envido.status === 'quiero' && !g.flores.length) return rules.envido(cards, room.muestraCard);
  return null;
}

// Qué se puede cantar en cada momento. Devuelve por qué no, o null si se puede.
const ENVIDO_ORDER = ['envido', 'real', 'falta'];
function callError(room, seat, key) {
  const g = gameOf(room, seat);
  const team = seat % 2;
  const pending = pendingFor(room, seat);
  const hasFlor = () => !!room.dealt[seat] && rules.flor(room.dealt[seat], room.muestraCard) !== null;
  const rivalFlor = () => g.flores.some((x) => x % 2 !== team);
  if (key === 'quiero' || key === 'noquiero') return answerable(room, seat) ? null : 'No hay ningún canto para responder.';
  if (!inGame(g, seat)) return 'No estás jugando esta mano.';
  // Los tantos se cantan recién cuando los piden: envido querido (o contraflor querida, los que tienen flor).
  if ((key === 'tantos' || key === 'buenas') && g.declare && !g.declare.done) {
    if (speakerOf(g) !== seat) return 'No te toca decir los tantos.';
    if (key === 'buenas' && !g.declare.best) return 'La mano dice sus tantos primero.';
    const pasa = beats(g.declare, seat, declareValue(room, seat));
    if (key === 'tantos' && !pasa) return 'No los pasás: son buenas.';
    if (key === 'buenas' && pasa) return 'Los pasás: cantá tus tantos.';
    return null;
  }
  if (key === 'tantos' || key === 'buenas') {
    if (!g.contra || declareValue(room, seat) === null) return 'Los tantos se cantan cuando quieren el envido.';
    if (g.declared.includes(seat)) return 'Ya cantaste tus tantos.';
    // Con lo que ya cantó el otro equipo: si te ganan son buenas, si no hay que cantarlos (empate: el más cerca de la mano).
    const mine = declareValue(room, seat);
    const sung = Object.entries(g.florSung || {}).filter(([x]) => x % 2 !== team);
    const pierde = sung.some(([x, v]) => v > mine || (v === mine && dist(g.mano, +x) < dist(g.mano, seat)));
    if (key === 'buenas' && !sung.length) return 'Todavía no cantaron tantos del otro equipo.';
    if (key === 'buenas' && !pierde) return 'Los pasás: cantá tus tantos.';
    if (key === 'tantos' && pierde) return 'No los pasás: son buenas.';
    return null;
  }
  if (key === 'mazo') return null;

  if (ENVIDO_NAMES[key]) {
    if (g.flores.length) return 'Con flor no hay envido.';
    if (g.envido && g.envido.status !== 'pending') return 'El envido ya se jugó.';
    if (g.tricks.length) return 'El envido se canta en la primera.';
    if (g.level > 1) return 'Con el truco querido ya no hay envido.';
    // A un truco recién cantado en la primera, si del equipo que lo tiene que contestar falta jugar alguno,
    // se le puede cantar envido sin contestarlo: el truco queda sin efecto hasta que se vuelva a cantar.
    if (pending.truco) {
      const played = g.trickCards[0];
      const someoneLeft = g.seats.some((x) => x % 2 === team && !g.folded.includes(x) && !played.some((c) => c.seat === x));
      if (pending.truco.team === team || pending.truco.key !== 'truco' || g.tricks.length || !someoneLeft) return 'Con el truco cantado ya no hay envido.';
    }
    // Se canta en tu turno; revirar (o contestar así un truco) se puede siempre que te lo canten.
    if (!pending.envido && !pending.truco && turnOf(room, g) !== seat) return 'El envido se canta en tu turno.';
    if (pending.envido) {
      if (pending.envido.team === team) return 'Esperá la respuesta.';
      const keys = g.envido.chain.map((c) => c.key);
      const top = Math.max(...keys.map((k) => ENVIDO_ORDER.indexOf(k)));
      const i = ENVIDO_ORDER.indexOf(key);
      // Se revira las veces que se quiera (envido +2, real envido +3, falta envido) sin bajar:
      // envido envido envido sí, envido sobre un real envido no. Sobre la falta no hay nada más.
      if (i < top) return 'Hay que cantar algo igual o más alto.';
      if (top === ENVIDO_ORDER.indexOf('falta')) return 'Ya cantaron la falta.';
    }
    return null;
  }
  if (key === 'flor') {
    if (!hasFlor()) return 'No tenés flor.';
    if (g.flores.includes(seat)) return 'Ya cantaste flor.';
    if (g.ceded.includes(seat)) return 'Ya contestaste la flor sin cantarla.';
    if (g.contra || g.florRejected) return 'La flor ya se jugó.';
    if (g.tricks.length) return 'La flor se canta en la primera.';
    if (g.plays[seat]) return 'La flor se canta antes de tirar la primera carta.';
    if (g.sangEnvido.includes(seat)) return 'Cantaste envido: la flor se cantaba en su lugar.';
    if (g.envido && g.envido.status !== 'pending') return 'El envido ya se jugó.';
    // En tu turno, para contestar una flor, o mientras hay un envido sin contestar (de cualquier equipo):
    // la flor lo anula. Con una flor (o una contraflor) sin contestar, solo los que la contestan.
    const answering = florToAnswer(room, seat) || (pending.envido && ENVIDO_NAMES[pending.envido.key]);
    if (!answering && pending.envido) return 'Esperá la respuesta.';
    if (!answering && turnOf(room, g) !== seat) return 'La flor se canta en tu turno.';
    return null;
  }
  // Pasar la flor: «Tiene» a la flor del otro equipo, «Paso» a la de un compañero (solo en la redonda).
  if (key === 'tiene' || key === 'paso') {
    const call = florToAnswer(room, seat);
    if (!call) return 'No hay ninguna flor para contestar.';
    return (call.team === team) === (key === 'paso') ? null : 'No se puede cantar eso.';
  }
  if (key === 'contraflor' || key === 'alresto') {
    if (!rivalFlor()) return 'Solo se contesta una flor del rival.';
    if (!hasFlor()) return 'No tenés flor.';
    if (g.ceded.includes(seat)) return 'Ya contestaste la flor sin cantarla.';
    if (g.contra || g.florRejected) return 'La contraflor ya se jugó.';
    // Contestar con contraflor es cantar la flor propia: si ya tiró en la primera sin cantarla, la perdió.
    if (!g.flores.includes(seat) && g.plays[seat]) return 'La flor se canta antes de tirar la primera carta.';
    if (!g.flores.includes(seat) && g.sangEnvido.includes(seat)) return 'Cantaste envido: la flor se cantaba en su lugar.';
    const call = pending.envido;
    // A una flor sin contestar la suben solo los que la contestan (también un compañero del que la cantó,
    // si ya cantaron flor en el otro equipo); el resto espera que terminen.
    const answering = florToAnswer(room, seat);
    if (call && call.key === 'flor' && !answering) return 'Esperá que contesten la flor.';
    if (call && call.team === team && !answering) return 'Esperá la respuesta.';
    if (key === 'contraflor' && call && call.key !== 'flor') return 'Ya cantaron contraflor.';
    if (key === 'alresto' && call && call.key === 'alresto') return 'Ya cantaron contraflor al resto.';
    if (!call && turnOf(room, g) !== seat) return 'La contraflor se canta en tu turno.';
    return null;
  }
  if (TRUCO_POINTS[key]) {
    // Con el envido (o la flor) sin definir, el truco espera.
    if (pending.envido || declaring(g)) return 'Primero se define el envido.';
    const n = TRUCO_POINTS[key];
    const call = pending.truco;
    if (call) {
      if (call.team === team) return 'Esperá la respuesta.';
      return TRUCO_POINTS[call.key] === n - 1 ? null : `No se puede cantar ${TRUCO_NAMES[key]} ahora.`;
    }
    // Sin canto pendiente: el truco lo canta cualquiera; el retruco y el vale cuatro, el equipo que quiso el anterior.
    if (g.level !== n) return `No se puede cantar ${TRUCO_NAMES[key]} ahora.`;
    if (g.raiser !== null && g.raiser !== team) return 'Le toca subir al otro equipo.';
    // Como el envido y la flor, se canta en tu turno (contestar uno que te cantaron se puede siempre).
    if (turnOf(room, g) !== seat) return 'El truco se canta en tu turno.';
    return null;
  }
  return 'No se puede cantar eso.';
}

// La carta número k que tira cada jugador va a la baza k.
function recordPlay(room, p, c, forcedDown) {
  const g = gameOf(room, p.seat);
  if (!inGame(g, p.seat)) return;
  const t = g.plays[p.seat] || 0;
  if (t >= 3) return;
  g.plays[p.seat] = t + 1;
  // Tapar una carta a propósito la deja sin valor; las muestras tapadas de la pico valen igual.
  const power = c.up || forcedDown ? rules.power(c, room.muestraCard) : 0;
  g.trickCards[t].push({ seat: p.seat, id: c.id, power, up: !!c.up });
  resolveTricks(room, g);
}

function resolveTricks(room, g) {
  while (!g.result && g.tricks.length < 3) {
    const cards = g.trickCards[g.tricks.length];
    const playing = g.seats.filter((x) => !g.folded.includes(x));
    if (!playing.every((x) => cards.some((c) => c.seat === x))) return;
    const best = [-1, -1];
    const bestSeat = [null, null];
    for (const c of cards) {
      if (c.power > best[c.seat % 2]) {
        best[c.seat % 2] = c.power;
        bestSeat[c.seat % 2] = c.seat;
      }
    }
    const winner = best[0] === best[1] ? -1 : best[0] > best[1] ? 0 : 1;
    g.tricks.push(winner);
    if (winner >= 0) g.lead = bestSeat[winner];
    const hand = rules.handWinner(g.tricks, g.mano % 2);
    if (hand !== null) decide(room, g, hand, g.level, 'mano');
  }
}

// Se definió la mano de un ámbito. En la redonda se anotan los puntos enseguida; en la pico, un rato
// después se anota ese mano a mano, se juntan sus cartas y pasa la siguiente pareja.
// Cuando termina la ronda, las cartas quedan en la mesa hasta que reparta el que sigue.
function decide(room, g, team, points, reason) {
  if (g.result) return;
  g.result = { team, points, reason };
  const hand = room.hand;
  const later = (fn, ms = 2500) => setTimeout(() => {
    if (room.hand !== hand) return;
    fn();
    sync(room);
  }, ms);
  if (isPico(room)) {
    const pair = pairOf(g.seats[0]);
    later(() => finishDuel(room, pair));
    return;
  }
  endRound(room);
}

// Lo que suma cada equipo con lo que se definió de la mano (los tantos, la flor no cantada y el truco), los
// renglones del desglose y las cartas que se muestran. No cambia nada: endRound lo anota. En la pico, los
// mano a mano que ya se anotaron al terminar no vuelven a contar.
function tally(room, games = Object.values(room.games).filter((g) => !g.scored)) {
  const pico = isPico(room);
  const add = [0, 0];
  const items = [];
  const m = room.muestraCard;
  const show = []; // cartas que se muestran al final: los tantos del ganador del envido y las flores cantadas
  for (const g of games) {
    const credit = (team, pts, label, detail = null) => {
      add[team] += pts;
      items.push({ label, pts, team, detail, who: pico ? seatName(room, g.seats.find((x) => x % 2 === team)) : null });
    };
    // Ganador entre los dos equipos según un valor; empate: el más cerca de la mano.
    const priority = g.seats.slice().sort((a, b) => dist(g.mano, a) - dist(g.mano, b));
    const winnerBy = (valueOf) => {
      const [a, b] = [0, 1].map((t) => priority.filter((x) => x % 2 === t).reduce((w, x) => (w === null || valueOf(x) > valueOf(w) ? x : w), null));
      if (a === null || b === null) return a ?? b;
      if (valueOf(a) !== valueOf(b)) return valueOf(a) > valueOf(b) ? a : b;
      return priority.indexOf(a) < priority.indexOf(b) ? a : b;
    };

    if (g.flores.length) {
      // La flor anula el envido.
      const florOf = (x) => (g.flores.includes(x) ? rules.flor(room.dealt[x], m) : -1);
      for (const x of g.flores) show.push(...room.dealt[x].map((c) => ({ ...c, seat: x })));
      if (g.contra) {
        const w = winnerBy(florOf);
        credit(w % 2, florPoints(room, g.contra), FLOR_NAMES[g.contra], florOf(w));
      } else if (g.florRejected) {
        // No quisieron: el que la cantó se lleva lo que valía lo anterior (la flor, o la contraflor si era al resto sobre ella).
        const { team, key, prev } = g.florRejected;
        credit(team, florPoints(room, prev), `${FLOR_NAMES[key]} no querida`);
      } else {
        // Con flores de los dos equipos se comparan con la más alta de cada uno, y el que gana cobra 3 por cada
        // flor cantada de su equipo (dos compañeros con flor: 6).
        const w = winnerBy(florOf);
        const n = g.flores.filter((x) => x % 2 === w % 2).length;
        credit(w % 2, 3 * n, n > 1 ? `${n} flores` : 'Flor', florOf(w));
      }
    } else if (g.envido && g.envido.status !== 'pending') {
      const keys = g.envido.chain.map((c) => c.key);
      const name = keys.includes('falta') ? ENVIDO_NAMES.falta : keys.includes('real') ? ENVIDO_NAMES.real : ENVIDO_NAMES.envido;
      if (g.envido.status === 'quiero') {
        const tantosOf = (x) => rules.envido(room.dealt[x] || [], m);
        const w = g.declare && g.declare.done && g.declare.best ? g.declare.best.seat : winnerBy(tantosOf);
        credit(w % 2, envidoPoints(room, keys), name, tantosOf(w));
        show.push(...rules.envidoCards(room.dealt[w], m).map((c) => ({ ...c, seat: w })));
      } else {
        const caller = g.envido.chain[g.envido.chain.length - 1].team;
        credit(caller, keys.length > 1 ? envidoPoints(room, keys.slice(0, -1)) : 1, `${name} no querido`);
      }
    }

    // Flor no cantada que se jugó entera boca arriba: 3 para el otro equipo.
    for (const x of g.seats) {
      if (g.flores.includes(x) || rules.flor(room.dealt[x] || [], m) === null) continue;
      if (g.trickCards.flat().filter((c) => c.seat === x && c.up).length === 3) credit(1 - (x % 2), 3, 'Flor no cantada');
    }

    if (g.result) {
      const { team, points, reason } = g.result;
      const label = reason === 'noquiero' ? `${TRUCO_LEVELS[TRUCO_POINTS[g.rejected] + 1]} no querido`
        : reason === 'mazo' ? 'Mazo' : g.level > 1 ? TRUCO_LEVELS[g.level] : 'Mano';
      credit(team, points, label);
    } else {
      items.push({ label: 'Sin terminar', pts: 0, team: null, who: pico ? duelNames(room, pairOf(g.seats[0])) : null });
    }
  }
  return { add, items, show };
}

// Anota la mano y deja una línea en el chat, por ejemplo "Envido +2 Nos (35) · Truco +2 Ellos".
// Cada renglón va con el equipo; el navegador lo muestra como Nos / Ellos (en la pico, con el nombre).
function endRound(room) {
  if (room.scored || !room.games) return;
  room.scored = true;
  room.pending = {}; // lo que quedó sin contestar ya no cuenta
  const { add, items, show } = tally(room);
  addResult(room, add, items);
  for (const x of show) {
    const c = room.cards.find((k) => k.s === x.s && k.r === x.r);
    // Las que se jugaron tapadas se dan vuelta donde están; las que no se jugaron van a la segunda fila.
    if (c.zone === 'table') {
      c.up = true;
      continue;
    }
    if (c.zone === 'deck') room.deck.splice(room.deck.indexOf(c), 1); // se fue al mazo
    Object.assign(c, freeSlot(room, x.seat, 3), { zone: 'table', seat: x.seat, up: true, z: ++room.z });
  }
}

// Suma los puntos al tanteador y deja el desglose en el chat.
function addResult(room, add, items) {
  // Si con esto alguno ganó el partido, lo que quedó sin jugar no hace falta mostrarlo.
  if ([0, 1].some((t) => add[t] && room.score[t] + add[t] >= room.target)) items = items.filter((i) => i.team !== null);
  for (const t of [0, 1]) room.score[t] = Math.min(room.target, room.score[t] + add[t]);
  const text = items.map((i) => (i.team === null ? `${i.label}${i.who ? ` (${i.who})` : ''}`
    : `${i.label} +${i.pts} ${i.who || teamNames(room, i.team)}${i.detail != null ? ` (${i.detail})` : ''}`)).join(' · ');
  if (items.length) addLog(room, { kind: 'result', items, text });
  for (const t of [0, 1]) if (add[t] && room.score[t] === room.target) addLog(room, { kind: 'deal', text: `¡Ganó ${teamNames(room, t)}!` });
}

const handOpen = (room) => !!room.games && !room.scored;

// Si con lo que ya se definió (el envido, la flor, o un mano a mano de la pico) un equipo llega a los puntos
// del partido, la mano se corta ahí: no tiene sentido seguir jugándola.
function cutIfWon(room) {
  if (!handOpen(room)) return;
  const games = Object.values(room.games);
  if (games.some((g) => pendingFor(room, g.seats[0]).envido || declaring(g))) return;
  const { add } = tally(room);
  if (![0, 1].some((t) => add[t] && room.score[t] + add[t] >= room.target)) return;
  for (const g of games) g.cut = true;
  endRound(room);
}

// Al mazo: sus cartas vuelven al mazo y deja de jugar la mano. Si se fue todo el equipo (o el jugador, en la
// pico), la mano es del otro. Le pasa también al que sacan de la sala o se va en medio de una mano.
function fold(room, seat) {
  const g = gameOf(room, seat);
  if (!inGame(g, seat)) return;
  for (const c of room.cards) {
    if (c.zone === 'hand' && c.seat === seat) {
      Object.assign(c, { zone: 'deck', seat: -1, up: false });
      room.deck.unshift(c);
    }
  }
  g.folded.push(seat);
  if (g.declare && !g.declare.done && !(seat in g.declare.spoken)) {
    g.declare.order = g.declare.order.filter((x) => x !== seat);
    if (speakerOf(g) < 0) g.declare.done = true;
  }
  // El que se va al mazo ya no contesta la flor.
  const fl = florToAnswer(room, seat);
  if (fl) {
    fl.waiting = fl.waiting.filter((x) => x !== seat);
    if (!fl.waiting.length) pendingFor(room, seat).envido = null;
  }
  const team = seat % 2;
  if (g.seats.filter((x) => x % 2 === team).every((x) => g.folded.includes(x))) decide(room, g, 1 - team, g.level, 'mazo');
  else resolveTricks(room, g);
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
  endRound(room); // si la mano anterior quedó sin anotar, se anota lo que se pueda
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
  for (const seat of order) room.dealt[seat] = room.cards.filter((c) => c.zone === 'hand' && c.seat === seat).map((c) => ({ s: c.s, r: c.r }));
  // Orden de los mano a mano de la pico: el de la mano primero y después siguiendo la ronda.
  const pairs = [...new Set(order.map(pairOf))].filter((pair) => pairSeats(pair).every((x) => room.seats[x]));
  room.duel = isPico(room) ? { order: pairs, active: 0 } : null;
  const byOrder = (seats) => seats.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  room.games = isPico(room)
    ? Object.fromEntries(pairs.map((pair) => [String(pair), newGame(byOrder(pairSeats(pair)), byOrder(pairSeats(pair))[0])]))
    : { all: newGame(order.slice(), mano) };
  room.scored = false;

  // El mazo va al medio de la mesa, apenas corrido hacia el que reparte y a su derecha, para que con la muestra
  // (que va a su izquierda) queden centrados y lejos de las cartas que juega el que repartió.
  const a = seatAngle(room, dealer);
  const c0 = polar(0.03, a);
  const side = 0.1;
  const p0 = { x: c0.x + Math.cos(rad(a)) * side, y: c0.y - Math.sin(rad(a)) * side };
  room.deckPos = { x: p0.x, y: p0.y, rot: -a };
  const m = room.deck.pop();
  const off = 0.07;
  Object.assign(m, { zone: 'table', seat: -1, up: true, z: 1, rot: -a + 90, x: p0.x + Math.cos(rad(a)) * off, y: p0.y - Math.sin(rad(a)) * off });
  room.muestra = m.id;
  room.muestraCard = { s: m.s, r: m.r };
  const kind = room.mode === 6 ? (isPico(room) ? 'Pico · ' : 'Redonda · ') : '';
  addLog(room, { kind: 'deal', text: `${kind}Reparte ${seatName(room, dealer)} · muestra ${cardName(m)}` });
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

// Avisa a los demás que el jugador está (o dejó de estar) escribiendo en el chat.
function setTyping(room, p, on) {
  clearTimeout(p.typingTimer);
  if (on) p.typingTimer = setTimeout(() => setTyping(room, p, false), TYPING_TTL);
  else if (!p.typing) return;
  p.typing = on;
  broadcast(room, { t: 'typing', id: p.id, seat: p.seat, name: p.name, on }, p);
}

function viewFor(room, me) {
  const mySeat = me.seat;
  const handCounts = Array(room.mode).fill(0);
  const cards = [];
  const live = inPlay(room);
  const last = lastPlayed(room);
  for (const c of room.cards) {
    if (c.zone === 'deck') continue;
    if (c.zone === 'hand') {
      handCounts[c.seat]++;
      // En la pico, la pareja que espera no ve sus cartas hasta que le toca.
      if (c.seat === mySeat) cards.push(handHidden(room, c.seat) ? { id: c.id, zone: 'hand', seat: c.seat, hi: c.hi } : { id: c.id, zone: 'hand', seat: c.seat, s: c.s, r: c.r, hi: c.hi });
      continue;
    }
    const v = { id: c.id, zone: 'table', seat: c.seat, x: c.x, y: c.y, rot: c.rot, up: c.up, z: c.z, past: c.seat >= 0 && !live.has(c.id), last: last.has(c.id) };
    // Una carta tapada la ve su dueño y, en la pico, también su rival del mano a mano.
    const peek = mySeat >= 0 && (c.seat === mySeat || (isPico(room) && c.seat >= 0 && rivalOf(c.seat) === mySeat));
    if (c.up || peek) Object.assign(v, { s: c.s, r: c.r });
    cards.push(v);
  }
  return {
    t: 'state',
    you: { id: me.id, seat: mySeat, host: canAdmin(room, me), owner: room.hostId === me.id, left: leftSeat(room, me) },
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
    duel: room.duel,
    games: Object.fromEntries(Object.entries(room.games || {}).map(([k, g]) => [k, {
      seats: g.seats, tricks: g.tricks, lead: g.lead, decided: !!(g.result || g.cut), played: g.trickCards[Math.min(g.tricks.length, 2)].map((c) => c.seat),
      turn: turnOf(room, g),
      answer: answerers(room, g),
      declare: declaring(g) ? { speaker: speakerOf(g), best: g.declare.best } : null,
    }])),
    myTantos: mySeat >= 0 ? declareValue(room, mySeat) : null,
    can: mySeat >= 0 && room.games && !waiting(room, mySeat) ? Object.keys(CALLS).filter((k) => !callError(room, mySeat, k)) : [],
    nextRound: nextRoundType(room),
    roundOver: !!room.games && room.scored,
    handOpen: handOpen(room),
    score: room.score,
    target: room.target,
    picoUntil: room.picoUntil,
    handCounts,
    cards,
  };
}

const notAdmin = (p) => send(p.ws, { t: 'error', msg: 'Solo quien creó la sala cambia los ajustes de la partida.' });

// Quien creó la sala la administra; si se desconecta, puede hacerlo cualquiera para que la mesa no quede trabada.
function canAdmin(room, p) {
  const host = room.players.get(room.hostId);
  return room.hostId === p.id || !host || !host.connected;
}

function sync(room) {
  room.lastActive = Date.now();
  for (const p of room.players.values()) send(p.ws, viewFor(room, p));
  if (room.public) announceRooms();
}

// ---------- Salas públicas ----------
// La lista de la entrada: va a las conexiones que todavía no están en ninguna sala, así que no hace falta unirse
// para verla. Una sala pública sin nadie conectado no se muestra: entrarías a una mesa vacía de gente que ya no está.

const PUBLIC_ROOMS_MAX = 30;

function publicRooms() {
  const list = [];
  for (const room of rooms.values()) {
    if (!room.public || ![...room.players.values()].some((p) => p.connected)) continue;
    const host = room.players.get(room.hostId);
    list.push({ code: room.code, host: host ? host.name : '', mode: room.mode, target: room.target, seated: room.seats.filter(Boolean).length, playing: !!room.games });
  }
  // Primero las que tienen lugar; adentro de cada grupo, por antigüedad, así las filas no saltan cuando aparece una nueva.
  return list.sort((a, b) => (a.seated >= a.mode) - (b.seated >= b.mode)).slice(0, PUBLIC_ROOMS_MAX);
}

const sendRooms = (ws) => send(ws, { t: 'rooms', rooms: publicRooms() });

// sync() corre en cada jugada: se agrupan los cambios y solo se avisa si la lista cambió de verdad.
let roomsTimer = null;
let lastRooms = '';
function announceRooms() {
  if (roomsTimer) return;
  roomsTimer = setTimeout(() => {
    roomsTimer = null;
    const data = JSON.stringify({ t: 'rooms', rooms: publicRooms() });
    if (data === lastRooms) return;
    lastRooms = data;
    for (const ws of wss.clients) if (!ws.ctx && ws.readyState === 1) ws.send(data);
  }, 250);
}

// ---------- Mensajes ----------

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18);
}

function onJoin(ws, msg) {
  const name = cleanName(msg.name);
  const pid = typeof msg.pid === 'string' && /^[a-z0-9]{8,40}$/i.test(msg.pid) ? msg.pid : null;
  if (!name || !pid) return send(ws, { t: 'error', msg: 'Falta tu nombre.' });
  // Un doble toque en «crear» manda dos pedidos: vale el primero. Si no, la sala anterior queda abandonada y figura conectada.
  if (msg.create && ws.ctx) return;

  let room;
  if (msg.create) {
    if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: 'El servidor está lleno. Probá en un rato.' });
    room = createRoom(MODES.includes(msg.mode) ? msg.mode : 4, TARGETS.includes(msg.target) ? msg.target : 30, msg.public === true);
    if (room.public) addLog(room, { kind: 'sys', text: 'Sala pública: aparece en la entrada y puede entrar cualquiera.' });
  } else {
    room = rooms.get(String(msg.room || '').toUpperCase().trim());
    if (!room) return send(ws, { t: 'error', msg: 'Esa sala no existe (o se cerró).', fatal: true });
    if (room.banned.has(pid)) return send(ws, { t: 'error', msg: 'Te sacaron de esta sala.', fatal: true });
    if (ws.ctx && ws.ctx.room !== room) disconnected(ws); // una conexión está en una sola sala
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
    if (free >= 0) takeSeat(room, p, free);
    if (!room.hostId) room.hostId = pid;
    addLog(room, { kind: 'sys', text: `${name} entró a la sala.` });
  }
  ws.ctx = { room, pid };
  send(ws, { t: 'logs', entries: room.log });
  sync(room);
}

// Las cartas de una mano son de cada lugar, no de la persona: lo repartido, las bazas, el turno, los cantos y
// las parejas de la pico se llevan por lugar. Por eso en medio de la mano nadie de la mesa se cambia de lugar.
// Sí se puede levantar (su lugar queda con sus cartas, como el de uno que se desconecta) y volver a ese lugar;
// los que miran pueden tomar un lugar vacío o de un desconectado y siguen con sus cartas.
const SEAT_LOCKED = 'No podés cambiarte de lugar en medio de la mano.';

// El último lugar que dejó en esta mano (al levantarse, o porque otro tomó su lugar mientras estaba desconectado).
const leftSeat = (room, p) => (p.left && p.left.hand === room.hand ? p.left.seat : -1);

function seatLocked(room, p, seat) {
  if (!handOpen(room)) return false;
  if (p.seat >= 0) return true;
  const left = leftSeat(room, p);
  return left >= 0 && left !== seat;
}

function leaveSeat(room, p) {
  if (p.seat < 0) return;
  p.left = { hand: room.hand, seat: p.seat };
  if (room.seats[p.seat] === p.id) room.seats[p.seat] = null;
  p.seat = -1;
}

// Las cartas sin jugar de una mano terminada vuelven al mazo (tapadas).
function toDeck(room, c) {
  Object.assign(c, { zone: 'deck', seat: -1, up: false });
  room.deck.unshift(c);
}

function takeSeat(room, p, seat) {
  if (!handOpen(room)) {
    // Entre manos, las que le sobraron a cada uno (para mostrarlas) van con él; las que dejó en el lugar nuevo
    // otro que ya no está vuelven al mazo, así no se juntan dos manos ni se ven cartas ajenas.
    // Las que ya están en la mesa quedan donde están, frente al lugar desde el que se jugaron.
    const from = p.seat >= 0 ? p.seat : leftSeat(room, p) === seat ? seat : -1;
    if (from !== seat) {
      for (const c of room.cards) if (c.zone === 'hand' && c.seat === seat) toDeck(room, c);
      if (from >= 0) for (const c of room.cards) if (c.zone === 'hand' && c.seat === from) c.seat = seat;
    }
  }
  if (p.seat >= 0) room.seats[p.seat] = null;
  room.seats[seat] = p.id;
  p.seat = seat;
}

function sit(room, p, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat >= room.mode || seat === p.seat) return;
  if (seatLocked(room, p, seat)) return send(p.ws, { t: 'error', msg: SEAT_LOCKED });
  const otherId = room.seats[seat];
  if (otherId) {
    const other = room.players.get(otherId);
    if (other && other.connected) return send(p.ws, { t: 'error', msg: 'Ese lugar está ocupado.' });
    if (other) leaveSeat(room, other);
    room.seats[seat] = null;
  }
  takeSeat(room, p, seat);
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
      setTyping(room, p, false);
      if (text) addLog(room, { kind: 'chat', ...by, text });
      return;
    }
    case 'typing': {
      const now = Date.now();
      if (msg.on && p.typing && now - (p.lastTyping || 0) < 1000) return;
      p.lastTyping = now;
      return setTyping(room, p, !!msg.on);
    }
    case 'emote': {
      if (!seated || !EMOTES.includes(msg.k)) return;
      const now = Date.now();
      if (now - (p.lastEmote || 0) < EMOTE_GAP) return;
      p.lastEmote = now;
      return broadcast(room, { t: 'emote', seat: p.seat, k: msg.k });
    }
    case 'cur':
      if (isNum(msg.x) && isNum(msg.y)) broadcast(room, { t: 'cur', id: p.id, seat: p.seat, name: p.name, x: msg.x, y: msg.y }, p);
      return;
    case 'leave': {
      if (seated) {
        fold(room, p.seat);
        room.seats[p.seat] = null;
      }
      setTyping(room, p, false);
      room.players.delete(p.id);
      ws.ctx = null;
      sendRooms(ws);
      if (room.hostId === p.id) room.hostId = room.players.keys().next().value || null;
      addLog(room, { kind: 'sys', text: `${p.name} se fue de la sala.` });
      return sync(room);
    }
    case 'sit':
      sit(room, p, msg.seat);
      return sync(room);
    // En medio de la mano el lugar queda con sus cartas: lo puede retomar él o tomarlo otro que esté mirando.
    case 'stand':
      if (seated) leaveSeat(room, p);
      return sync(room);
    case 'mode':
      if (canAdmin(room, p)) setMode(room, msg.n);
      return sync(room);
    // Los ajustes de la partida los cambia solo quien creó la sala (o cualquiera si se desconectó).
    case 'target':
      if (!canAdmin(room, p)) return notAdmin(p);
      if (TARGETS.includes(msg.v)) {
        // El límite de las picos guarda la proporción: si eran hasta las buenas, siguen siendo hasta las buenas.
        if (msg.v !== room.target) room.picoUntil = clamp(Math.round((room.picoUntil * msg.v) / room.target / 5) * 5, 0, msg.v);
        room.target = msg.v;
        room.score = room.score.map((s) => Math.min(s, msg.v));
        addLog(room, { kind: 'sys', text: `Se juega a ${msg.v} puntos.` });
      }
      return sync(room);
    case 'score': {
      // Los que miran no tocan el tanteador.
      if (!seated) return send(ws, { t: 'error', msg: 'Para tocar el tanteador tenés que estar sentado.' });
      const team = msg.team === 1 ? 1 : 0;
      const d = clamp(Math.trunc(msg.d) || 0, -5, 5);
      const before = room.score[team];
      room.score[team] = clamp(before + d, 0, room.target);
      if (room.score[team] !== before) {
        const delta = room.score[team] - before;
        // Va con el cambio y el tanteador nuevo: en la mesa se avisa bien visible a todos quién tocó los puntos.
        addLog(room, { kind: 'score', ...by, team, delta, score: room.score.slice(), text: `${delta > 0 ? '+' : ''}${delta} al equipo ${team + 1} (${room.score[0]} a ${room.score[1]})` });
        if (room.score[team] === room.target) addLog(room, { kind: 'deal', text: `¡Ganó el equipo ${team + 1}!` });
      }
      return sync(room);
    }
    case 'pico': {
      if (!canAdmin(room, p)) return notAdmin(p);
      const n = isNum(msg.v) ? clamp(Math.trunc(msg.v), 0, room.target) : room.picoUntil;
      if (n === room.picoUntil) return;
      room.picoUntil = n;
      addLog(room, { kind: 'sys', text: picoText(room) });
      return sync(room);
    }
    case 'resetScore':
      if (!canAdmin(room, p)) return notAdmin(p);
      room.score = [0, 0];
      room.round = null; // la alternancia de rondas pico vuelve a empezar con una redonda
      addLog(room, { kind: 'sys', text: `${p.name} reinició el tanteador.` });
      return sync(room);
    // Solo el que creó la sala saca gente. El lugar queda libre (con sus cartas, para el que se siente).
    case 'kick': {
      const q = room.players.get(msg.id);
      if (room.hostId !== p.id || !q || q === p) return;
      if (q.seat >= 0) {
        fold(room, q.seat);
        room.seats[q.seat] = null;
      }
      room.players.delete(q.id);
      room.banned.add(q.id);
      clearTimeout(q.goneTimer);
      if (q.ws) {
        send(q.ws, { t: 'kicked' });
        q.ws.ctx = null;
        sendRooms(q.ws);
      }
      addLog(room, { kind: 'sys', text: `${p.name} sacó a ${q.name} de la sala.` });
      return sync(room);
    }
  }

  if (!seated) return;

  switch (msg.t) {
    case 'say': {
      let text = CALLS[msg.key];
      if (!text) return;
      if (waitTurn(room, p)) return;
      const why = callError(room, p.seat, msg.key);
      if (why) return send(p.ws, { t: 'error', msg: why });
      if (msg.key === 'tantos') text = `Tengo ${declareValue(room, p.seat)}`;
      if (msg.key === 'truco' && msg.bravo) text = '¡Truco hijoeunagranputa!';
      const team = p.seat % 2;
      const pending = pendingFor(room, p.seat);
      const g = gameOf(room, p.seat);
      let rejected = null;
      if (msg.key === 'quiero' || msg.key === 'noquiero') {
        const call = answerable(room, p.seat);
        pending[call.cat] = null;
        const yes = msg.key === 'quiero';
        if (g && call.cat === 'truco') {
          if (yes) {
            g.level = TRUCO_POINTS[call.key] + 1;
            g.raiser = team; // el que quiere es el que puede subir
          } else {
            rejected = call;
          }
        } else if (g && (call.key === 'contraflor' || call.key === 'alresto')) {
          if (yes) g.contra = call.key;
          else g.florRejected = { team: call.team, key: call.key, prev: g.florChain[g.florChain.length - 2] || 'flor' };
        } else if (g && g.envido) {
          g.envido.status = yes ? 'quiero' : 'noquiero';
          if (yes && !g.flores.length) startDeclare(g);
        }
      } else if (PENDING[msg.key]) {
        pending[PENDING[msg.key]] = { key: msg.key, seat: p.seat, team, text };
        if (ENVIDO_NAMES[msg.key]) {
          pending.truco = null; // si había un truco sin contestar, el envido lo interrumpe: hay que volver a cantarlo
          g.envido = g.envido || { chain: [], status: 'pending' };
          g.envido.chain.push({ key: msg.key, team });
          g.sangEnvido.push(p.seat);
        } else if (msg.key === 'contraflor' || msg.key === 'alresto') {
          g.florChain.push(msg.key);
          if (!g.flores.includes(p.seat)) g.flores.push(p.seat); // contestar con contraflor es cantar la flor propia
        }
      } else if (msg.key === 'flor') {
        g.flores.push(p.seat);
        const call = florToAnswer(room, p.seat);
        if (call) {
          // Contestar flor con flor: queda cantada (al final se comparan) y siguen contestando los demás.
          call.waiting = call.waiting.filter((x) => x !== p.seat);
          if (!call.waiting.length) pending.envido = null;
        } else {
          // La flor anula el envido, y ahora la contestan todos los demás de la mano (en la pico, el rival).
          // Solo los que todavía no tiraron en la primera ni cantaron envido: tuvieron su momento de cantar
          // flor (con flor, se canta en lugar del envido). Si no queda nadie, queda sin respuesta.
          g.envido = null;
          const waiting = g.seats.filter((x) => x !== p.seat && (!isPico(room) || x % 2 !== team) && !g.folded.includes(x)
            && !g.plays[x] && !g.sangEnvido.includes(x) && !g.flores.includes(x) && !g.ceded.includes(x));
          pending.envido = waiting.length ? { key: 'flor', seat: p.seat, team, text, waiting } : null;
        }
      } else if (msg.key === 'tiene' || msg.key === 'paso') {
        const call = pending.envido;
        g.ceded.push(p.seat);
        call.waiting = call.waiting.filter((x) => x !== p.seat);
        if (!call.waiting.length) pending.envido = null;
      } else if (msg.key === 'tantos' || msg.key === 'buenas') {
        g.declared.push(p.seat);
        if (g.contra && msg.key === 'tantos') (g.florSung ||= {})[p.seat] = declareValue(room, p.seat);
        if (g.declare && !g.declare.done) declareStep(g, p.seat, msg.key === 'tantos' ? declareValue(room, p.seat) : null);
      }
      broadcast(room, { t: 'say', seat: p.seat, key: msg.key, text });
      addLog(room, { kind: 'say', ...by, text });
      if (rejected) {
        g.rejected = rejected.key;
        decide(room, g, rejected.team, TRUCO_POINTS[rejected.key], 'noquiero');
      }
      if (msg.key === 'mazo') fold(room, p.seat);
      cutIfWon(room);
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
      // No se reparte hasta que los equipos estén completos.
      const missing = room.mode - occupied(room).length;
      if (missing) return send(p.ws, { t: 'error', msg: missing === 1 ? 'Falta 1 jugador para repartir.' : `Faltan ${missing} jugadores para repartir.` });
      // Ni hasta que termine la mano. Si alguien se desconecta se lo espera; si no vuelve, el que creó la sala
      // lo puede sacar y se va al mazo.
      if (handOpen(room)) return send(p.ws, { t: 'error', msg: 'Todavía se está jugando la mano.' });
      // Reparte solo a quien le toca (si está desconectado, cualquiera puede repartir por él).
      const nd = room.nextDealer;
      const turn = nd >= 0 && room.players.get(room.seats[nd]);
      if (turn && turn.connected && nd !== p.seat) return send(p.ws, { t: 'error', msg: `Le toca repartir a ${turn.name}.` });
      // Con la partida terminada se reparte solo empezando una nueva (el cliente lo pregunta antes).
      if (room.score.includes(room.target)) {
        if (!msg.fresh) return send(p.ws, { t: 'error', msg: 'La partida terminó. Empezá una nueva para repartir.' });
        room.score = [0, 0];
        room.round = null;
        addLog(room, { kind: 'sys', text: 'Empieza una partida nueva.' });
      }
      deal(room, p);
      return sync(room);
    }
    // Terminada la mano (y hasta que se reparta), el que se quedó con cartas las puede mostrar: van boca
    // arriba a la mesa, frente a su lugar. En la pico vale también para los que no llegaron a jugar.
    case 'show': {
      if (handOpen(room)) return send(p.ws, { t: 'error', msg: 'Las cartas se muestran cuando termina la mano.' });
      const hand = room.cards.filter((c) => c.zone === 'hand' && c.seat === p.seat).sort((a, b) => a.hi - b.hi);
      if (!hand.length) return;
      for (const c of hand) Object.assign(c, freeSlot(room, p.seat, 3), { zone: 'table', up: true, z: ++room.z });
      broadcast(room, { t: 'sfx', kind: 'card' });
      addLog(room, { kind: 'sys', text: `${p.name} mostró sus cartas: ${hand.map(cardName).join(', ')}.` });
      return sync(room);
    }
    case 'play': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'hand' || c.seat !== p.seat || waitTurn(room, p)) return;
      const why = playError(room, p.seat);
      if (why) return send(p.ws, { t: 'error', msg: why });
      // Una carta por vez: si gana la baza y le toca abrir la siguiente, un doble toque no tira dos cartas.
      if (Date.now() - (p.lastPlay || 0) < 800) return send(p.ws, { t: 'error', msg: 'Una carta por vez.' });
      p.lastPlay = Date.now();
      // Cada carta va a su lugar fijo: el de la baza que se juega.
      const pos = slotPos(room, p.seat, Math.min(gameOf(room, p.seat).plays[p.seat] || 0, 2));
      // En los dos primeros mano a mano de la pico las muestras van tapadas.
      const forcedDown = hidesPiezas(room, p.seat) && rules.isPieza(c, room.muestraCard);
      Object.assign(c, pos, { zone: 'table', up: !!msg.up && !forcedDown, z: ++room.z });
      broadcast(room, { t: 'sfx', kind: 'card' });
      // Tapar a propósito en la primera o la segunda es irse al mazo (solo él): no juega las siguientes.
      // En la tercera no hay más para jugar, y las muestras de la pico van tapadas por obligación: esas no cuentan.
      const leaves = !msg.up && !forcedDown && (gameOf(room, p.seat).plays[p.seat] || 0) < 2;
      recordPlay(room, p, c, forcedDown);
      if (leaves) {
        addLog(room, { kind: 'sys', text: `${p.name} jugó tapada y queda fuera de esta mano.` });
        fold(room, p.seat);
      }
      cutIfWon(room);
      return sync(room);
    }
    // Dar vuelta la última carta propia. Lo que vale en la baza se fijó al tirarla: una tapada sigue sin valer.
    case 'flip': {
      const c = findCard(room, msg.id);
      if (!c || c.zone !== 'table' || c.seat !== p.seat || !lastPlayed(room).has(c.id)) return;
      if (!c.up && hidesPiezas(room, c.seat) && rules.isPieza(c, room.muestraCard)) {
        return send(p.ws, { t: 'error', msg: 'En la pico, las muestras de los dos primeros mano a mano van tapadas.' });
      }
      c.up = !c.up;
      broadcast(room, { t: 'sfx', kind: 'card' });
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
    if (pathname === '/index.html') data = Buffer.from(data.toString().replace(/(src|href)="(app\.js|cards\.js|rules\.js|style\.css)"/g, `$1="$2?v=${ASSET_VERSION}"`));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// Cloudflare cachea JS y CSS por horas aunque pidamos no-cache: el HTML (que no se cachea) los pide
// con ?v=<hash del contenido>, así cada versión nueva usa otra URL. El service worker se registra
// con la misma versión (desde app.js), así que también entra en el hash.
const ASSET_VERSION = crypto.createHash('sha1')
  .update(['app.js', 'cards.js', 'rules.js', 'style.css', 'sw.js'].map((f) => fs.readFileSync(path.join(PUBLIC_DIR, f))).join(''))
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

function disconnected(ws) {
  const ctx = ws.ctx;
  if (!ctx) return;
  const p = ctx.room.players.get(ctx.pid);
  if (p && p.ws === ws) {
    setTyping(ctx.room, p, false);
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
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (data) => onMessage(ws, data.toString()));
  ws.on('close', () => disconnected(ws));
  send(ws, { t: 'hello', lan: lanUrls(), v: ASSET_VERSION });
  sendRooms(ws);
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
