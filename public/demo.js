'use strict';

// Demo local: abre 6 jugadores reales (cada uno en su iframe, con su propia conexión) y los hace jugar
// solos tocando la interfaz como lo haría una persona: repartir, jugar cartas, cantar y responder.
// Las bazas, el fin de la mano y los puntos los arbitra la mesa; el director solo juega.
(() => {
  const NAMES = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'];
  const GRID_ORDER = [0, 2, 4, 1, 3, 5]; // arriba un equipo, abajo el otro
  const SUIT = { o: 'oro', c: 'copa', e: 'espada', b: 'basto' };
  const MENU_OF = { envido: 'envido', real: 'envido', falta: 'envido', flor: 'flor' };
  const CHAT_WIN = ['¡Vamos arriba!', '¡Esa es la que va!', 'Buena, compañero', 'Así se juega'];
  const { power, isPieza, piezaRank } = window.TrucoRules;
  // Mismo orden que el menú «Frases» de la mesa.
  const FRASES = ['Sí', 'No', 'Vení', 'Voy', 'Vamos al pie', 'Salgo con algo', 'Vamos al codo', 'Vengan', 'Hacé primera', 'Gritale',
    'Los tantos', 'Tengo tantos', '¿Tantos?', 'Te queda algo', 'Complicalo', 'Lo complico', '¿Hago primera?', '¿Qué hacemos?',
    'Esa nació muerta', 'Calzó justito', 'Agarrate Catalina', 'Ta brava', 'Puro verso', 'Te la vi venir',
    'Ni loco', 'Tranqui, que es larga', 'Buena, compañero', 'Cantá si sos guapo', 'La próxima es nuestra', '¡Vamo arriba!',
    'Hoy no es tu día', 'Mirá lo que tengo', '¿Te achicaste?', 'Esa la tenía guardada', 'Bien jugada', 'Seguí participando'];

  const players = []; // por asiento: { seat, el, iframe }
  let speed = 1;
  let paused = false;
  let H = null; // la mano en curso
  let lastHand = null; // muestra de la última mano jugada, para reconocer cuándo ya repartieron otra
  let afterHand = false;
  const queue = []; // acciones pendientes, una por paso

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = Math.random;
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const team = (seat) => seat % 2;
  const name = (seat) => NAMES[seat];
  const narrate = (t) => (document.getElementById('narration').textContent = t);

  // ---------- Acceso a cada jugador ----------

  const win = (p) => p.iframe.contentWindow;
  const api = (p) => win(p) && win(p).trucoDemo;
  const st = (p) => api(p) && api(p).state();
  const $in = (p, sel) => p.iframe.contentDocument.querySelector(sel);
  const click = (p, sel) => {
    const el = $in(p, sel);
    if (el) el.click();
    return !!el;
  };
  const handOf = (p) => st(p).cards.filter((c) => c.zone === 'hand' && c.s);

  function say(p, key) {
    if (MENU_OF[key] && !$in(p, `#calls [data-say="${key}"]`)) {
      click(p, `#calls [data-menu="${MENU_OF[key]}"]`);
      click(p, `#menu [data-say="${key}"]`);
    } else {
      click(p, `#calls [data-say="${key}"]`);
    }
  }

  // Habla el que le toca: "Tengo N" (los calcula la mesa) si los pasa, "Son buenas" si no.
  function singTantos(g) {
    const d = (st(players[0]).games[g.scope] || {}).declare;
    if (!d) return;
    const p = players[d.speaker];
    const v = api(p).state().myTantos;
    const pasa = click(p, '#calls [data-say="tantos"]:not([hidden])');
    if (!pasa) click(p, '#calls [data-say="buenas"]:not([hidden])');
    highlight(d.speaker);
    narrate(pasa ? `${name(d.speaker)}: tengo ${v}.` : `${name(d.speaker)}: son buenas.`);
  }

  function chat(p, text) {
    $in(p, '#chatInput').value = text;
    $in(p, '#chatForm').requestSubmit();
  }

  // Toca la carta (la selecciona) y después "Jugar" (o "Tapada", la única opción para las muestras en la pico).
  function playCard(p, card) {
    const W = win(p);
    const el = $in(p, `.hcard[data-id="${card.id}"]`);
    if (!el) return false;
    const opts = { bubbles: true, button: 0, pointerId: 41, pointerType: 'mouse' };
    el.dispatchEvent(new W.PointerEvent('pointerdown', opts));
    W.dispatchEvent(new W.PointerEvent('pointerup', opts));
    return click(p, `.hcard[data-id="${card.id}"] [data-act="up"]`) || click(p, `.hcard[data-id="${card.id}"] [data-act="down"]`);
  }

  function highlight(seat) {
    players.forEach((p) => p.el.classList.toggle('turn', p.seat === seat));
  }

  // ---------- La mano ----------

  const dist = (from, seat) => (seat - from + 6) % 6;
  const orderFrom = (g, leader) => g.seats.slice().sort((a, b) => dist(leader, a) - dist(leader, b));
  const nextOpponent = (g, seat) => orderFrom(g, seat).find((x) => team(x) !== team(seat));

  function newHand(s) {
    const pico = s.round === 'pico';
    const occ = s.seats.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    // En la pico, los mano a mano en el orden en que se juegan (de a uno).
    const groups = (pico ? s.duel.order.map((pair) => ({ scope: String(pair), seats: [pair, pair + 3] })) : [{ scope: 'all', seats: occ }])
      .map(({ scope, seats }) => {
        const mano = seats.slice().sort((a, b) => dist(s.mano, a) - dist(s.mano, b))[0];
        return { scope, seats, mano, trick: 0, current: [], envido: false, truco: false, done: false };
      });
    const m = s.cards.find((c) => c.id === s.muestra);
    return { key: s.muestra, pico, muestra: m && m.s ? { s: m.s, r: m.r } : null, groups, sena: !pico };
  }

  function deal(s) {
    if (Math.max(...s.score) >= s.target) return gameOver(s);
    const dealer = players.find((p) => {
      const b = $in(p, '#dealBtn');
      return b && !b.hidden;
    });
    if (!dealer) return;
    const kind = s.nextRound === 'pico' ? ' · ronda pico (de a una pareja)' : ' · ronda redonda';
    narrate(`${name(dealer.seat)} reparte${kind}.`);
    highlight(dealer.seat);
    click(dealer, '#dealBtn');
    queue.push(() => $in(dealer, '#confirm').open && click(dealer, '#confirmOk'));
  }

  function step() {
    if (queue.length) return queue.shift()();
    const s = st(players[0]);
    if (!s) return;
    const inHands = s.handCounts.some((n) => n > 0);
    if (H) {
      if (!H.groups.every((g) => g.done)) return planNext(s);
      lastHand = H.key;
      afterHand = true;
      H = null;
      return;
    }
    if (afterHand) {
      if (inHands || s.cards.length) return; // esperando que la mesa junte las cartas sola
      afterHand = false;
    }
    if (inHands && s.muestra && s.muestra !== lastHand) {
      H = newHand(s);
      return;
    }
    deal(s);
  }

  function planNext(s) {
    const g = H.groups.find((x) => !x.done);
    const game = s.games[g.scope];
    if (!game) return;
    if (game.decided) {
      g.done = true;
      if (rand() < 0.4) queue.push(() => chat(players[game.lead], pick(CHAT_WIN)));
      return;
    }
    if (H.pico && (!s.duel || s.duel.order[s.duel.active] !== g.seats[0] % 3)) return; // esperando que pase esta pareja
    if (game.tricks.length !== g.trick) {
      g.trick = game.tricks.length;
      g.current = [];
    }
    if (H.sena) {
      H.sena = false;
      if (rand() < 0.7) return sena();
    }
    const fresh = !game.played.length;
    if (g.trick === 0 && fresh && !g.envido) {
      g.envido = true;
      if (rand() < 0.5) return envido(g, game.lead);
    }
    if (g.trick === 1 && fresh && !g.truco) {
      g.truco = true;
      if (rand() < 0.6) return truco(g, game.lead);
    }
    const seat = orderFrom(g, game.lead).find((x) => !game.played.includes(x));
    if (seat !== undefined) playNext(g, seat);
  }

  function chooseCard(g, seat, hand) {
    const pw = (c) => power(c, H.muestra);
    const sorted = hand.slice().sort((a, b) => pw(a) - pw(b));
    if (!g.current.length) return g.trick === 0 ? pick(sorted) : sorted[sorted.length - 1];
    const rivalBest = Math.max(0, ...g.current.filter((x) => team(x.seat) !== team(seat)).map((x) => pw(x.card)));
    const mateBest = Math.max(0, ...g.current.filter((x) => team(x.seat) === team(seat)).map((x) => pw(x.card)));
    if (mateBest > rivalBest) return sorted[0]; // ya la gana un compañero: tira la más baja
    return sorted.find((c) => pw(c) > rivalBest) || sorted[0];
  }

  function playNext(g, seat) {
    const p = players[seat];
    const hand = handOf(p);
    if (!hand.length) return;
    const card = chooseCard(g, seat, hand);
    if (!playCard(p, card)) return;
    g.current.push({ seat, card: { s: card.s, r: card.r } });
    highlight(seat);
    const hidden = H.pico && H.groups.indexOf(g) < 2 && H.muestra && isPieza(card, H.muestra);
    narrate(hidden
      ? `${name(seat)} tira una muestra tapada (solo la ve ${name((seat + 3) % 6)}).`
      : `${name(seat)} juega el ${card.r} de ${SUIT[card.s]}.`);
  }

  function envido(g, lead) {
    const caller = orderFrom(g, lead)[0];
    const resp = nextOpponent(g, caller);
    say(players[caller], 'envido');
    highlight(caller);
    narrate(`${name(caller)} canta envido.`);
    const quiere = rand() < 0.7;
    queue.push(() => {
      say(players[resp], quiere ? 'quiero' : 'noquiero');
      highlight(resp);
      narrate(`${name(resp)}: ${quiere ? '¡quiero!' : 'no quiero.'}`);
    });
    if (!quiere) return;
    // Los tantos se dicen desde la mano; habla solo el equipo que va perdiendo.
    for (let i = 0; i < g.seats.length; i++) queue.push(() => singTantos(g));
  }

  function truco(g, lead) {
    const caller = orderFrom(g, lead)[0];
    const resp = nextOpponent(g, caller);
    say(players[caller], 'truco');
    highlight(caller);
    narrate(`${name(caller)} canta ¡truco!`);
    const r = rand();
    if (r < 0.25) {
      queue.push(() => {
        say(players[resp], 'noquiero');
        highlight(resp);
        narrate(`${name(resp)} no quiere: se termina ${H.pico ? 'ese mano a mano' : 'la mano'}.`);
      });
    } else if (r < 0.5) {
      queue.push(() => {
        say(players[resp], 'retruco');
        highlight(resp);
        narrate(`${name(resp)}: ¡quiero retruco!`);
      });
      queue.push(() => {
        say(players[caller], 'quiero');
        highlight(caller);
        narrate(`${name(caller)}: ¡quiero! Se juega por 3.`);
      });
    } else {
      queue.push(() => {
        say(players[resp], 'quiero');
        highlight(resp);
        narrate(`${name(resp)}: ¡quiero! Se juega por 2.`);
      });
    }
  }

  // Alguien le hace a su equipo la seña de su mejor carta (solo la ven sus compañeros); si no tiene nada, tira una frase.
  const PIEZA_SENAS = ['p2', 'p4', 'p5', 'p11', 'p10'];
  function sena() {
    const p = pick(players);
    const hand = handOf(p);
    const m = H.muestra;
    const has = (s, r) => hand.some((c) => c.s === s && c.r === r);
    const ranks = m ? hand.map((c) => piezaRank(c, m)).filter((r) => r >= 0) : [];
    const key = ranks.length ? PIEZA_SENAS[Math.min(...ranks)]
      : has('e', 1) || has('b', 1) ? 'unos' : has('e', 7) || has('o', 7) ? 'sietes'
        : hand.some((c) => c.r === 3 && !(m && isPieza(c, m))) ? 'tres' : hand.some((c) => c.r === 2) ? 'dos'
          : hand.some((c) => c.r === 1) ? 'uno' : rand() < 0.5 ? 'nada' : null;
    highlight(p.seat);
    if (!key) {
      const i = Math.floor(rand() * FRASES.length);
      click(p, '#calls [data-menu="frases"]');
      click(p, `#menu [data-frase="${i}"]`);
      return narrate(`${name(p.seat)}: «${FRASES[i]}»`);
    }
    click(p, '#calls [data-menu="senas"]');
    click(p, `#menu [data-sena="${key}"]`);
    narrate(`${name(p.seat)} le hace una seña a su equipo (solo la ven ellos).`);
  }

  function gameOver(s) {
    const w = s.score[0] >= s.target ? 0 : 1;
    const p = players.find((x) => team(x.seat) === w);
    narrate(`¡Ganó el equipo ${w + 1}! Arranca la revancha.`);
    chat(p, '¡Ganamos! ¿La revancha?');
    queue.push(() => click(p, '#resetScoreBtn'));
    queue.push(() => click(p, '#confirmOk'));
  }

  // ---------- Armado de la mesa ----------

  async function waitFor(fn, ms = 20000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        const v = fn();
        if (v) return v;
      } catch { /* el iframe todavía está cargando */ }
      await sleep(100);
    }
    throw new Error('La demo no pudo armar la mesa.');
  }

  async function boot() {
    const grid = document.getElementById('grid');
    for (const seat of GRID_ORDER) {
      const el = document.createElement('section');
      el.className = 'player';
      el.style.setProperty('--team', seat % 2 ? 'var(--teamB)' : 'var(--teamA)');
      el.innerHTML = `<div class="who">${NAMES[seat]} <span>Equipo ${(seat % 2) + 1} · tocá para ampliar</span></div><div class="frame"><iframe title="Pantalla de ${NAMES[seat]}"></iframe></div>`;
      el.querySelector('.who').addEventListener('click', () => el.classList.toggle('big'));
      grid.appendChild(el);
      const iframe = el.querySelector('iframe');
      const frame = el.querySelector('.frame');
      new ResizeObserver(() => {
        const scale = Math.min(frame.clientWidth / 760, frame.clientHeight / 640);
        iframe.style.transform = `scale(${scale})`;
      }).observe(frame);
      players[seat] = { seat, el, iframe };
    }
    const tag = Date.now().toString(36); // identidades nuevas en cada demo
    players[0].iframe.src = `/?crear=6&nombre=Ana&jugador=demo${tag}0&sonido=1`;
    const code = await waitFor(() => st(players[0]) && st(players[0]).code);
    for (let seat = 1; seat < 6; seat++) {
      narrate(`Sala ${code}: entra ${NAMES[seat]}…`);
      players[seat].iframe.src = `/?sala=${code}&nombre=${NAMES[seat]}&jugador=demo${tag}${seat}`;
      await waitFor(() => st(players[seat]) && st(players[seat]).you.seat === seat);
    }
    narrate(`Sala ${code} completa. ¡Arranca la partida!`);
    for (;;) {
      await sleep(1150 / speed);
      if (paused) continue;
      try {
        step();
      } catch (e) {
        console.warn('demo:', e);
      }
    }
  }

  document.getElementById('pause').addEventListener('click', (e) => {
    paused = !paused;
    e.target.textContent = paused ? 'Seguir' : 'Pausar';
  });
  document.getElementById('speed').addEventListener('change', (e) => (speed = Number(e.target.value)));
  document.getElementById('restart').addEventListener('click', () => location.reload());

  boot().catch((e) => narrate(e.message));
})();
