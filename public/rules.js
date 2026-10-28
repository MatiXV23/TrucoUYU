'use strict';

// Reglas de las cartas del truco uruguayo, compartidas por el servidor (require) y el navegador (window.TrucoRules).
// Las cartas son { s: 'o' | 'c' | 'e' | 'b', r: 1..7 | 10..12 } y la muestra es la carta que se da vuelta.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TrucoRules = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Las "muestras" (piezas): 2, 4, 5, 11 y 10 del palo de la muestra, en ese orden.
  // Si la carta de muestra es una de ellas, el 12 de ese palo toma su lugar.
  const PIEZAS = [2, 4, 5, 11, 10];
  const PIEZA_VALUE = { 2: 30, 4: 29, 5: 28, 11: 27, 10: 27 };
  const BASE = { 3: 80, 2: 79, 1: 78, 12: 77, 11: 76, 10: 75, 7: 74, 6: 73, 5: 72, 4: 71 };

  function piezaRank(c, m) {
    if (!m || c.s !== m.s) return -1;
    if (c.r === 12 && PIEZAS.includes(m.r)) return PIEZAS.indexOf(m.r);
    if (c.r === m.r) return -1;
    return PIEZAS.indexOf(c.r);
  }

  const isPieza = (c, m) => piezaRank(c, m) >= 0;
  const piezaValue = (c, m) => (isPieza(c, m) ? PIEZA_VALUE[PIEZAS[piezaRank(c, m)]] : 0);

  // Fuerza para las bazas: muestras, después las matas y después el resto.
  function power(c, m) {
    const rank = piezaRank(c, m);
    if (rank >= 0) return 100 - rank;
    if (c.s === 'e' && c.r === 1) return 90;
    if (c.s === 'b' && c.r === 1) return 89;
    if (c.s === 'e' && c.r === 7) return 88;
    if (c.s === 'o' && c.r === 7) return 87;
    return BASE[c.r];
  }

  const faceValue = (c) => (c.r >= 10 ? 0 : c.r);
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  // Envido: con muestra, su valor más la carta más alta de las otras; si no, 20 más dos del mismo palo,
  // o la carta más alta.
  function envido(cards, m) {
    const values = cards.map((c) => piezaValue(c, m));
    const best = Math.max(0, ...values);
    if (best) {
      const i = values.indexOf(best);
      return best + Math.max(0, ...cards.filter((_, k) => k !== i).map(faceValue));
    }
    let v = Math.max(0, ...cards.map(faceValue));
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        if (cards[i].s === cards[j].s) v = Math.max(v, 20 + faceValue(cards[i]) + faceValue(cards[j]));
      }
    }
    return v;
  }

  // Las cartas que forman el envido (para mostrarlas): la muestra y la más alta de las otras, las dos del
  // mismo palo, o la carta más alta.
  function envidoCards(cards, m) {
    const values = cards.map((c) => piezaValue(c, m));
    const best = Math.max(0, ...values);
    const highest = (list) => list.reduce((w, c) => (faceValue(c) > faceValue(w) ? c : w), list[0]);
    if (best) {
      const i = values.indexOf(best);
      const top = highest(cards.filter((_, k) => k !== i));
      return top && faceValue(top) > 0 ? [cards[i], top] : [cards[i]];
    }
    let pair = null;
    let v = -1;
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const s = faceValue(cards[i]) + faceValue(cards[j]);
        if (cards[i].s === cards[j].s && s > v) [pair, v] = [[cards[i], cards[j]], s];
      }
    }
    return pair || [highest(cards)];
  }

  // Flor: tres del mismo palo, una muestra y dos del mismo palo, o dos muestras. Devuelve su valor o null.
  function flor(cards, m) {
    if (cards.length !== 3) return null;
    const values = cards.map((c) => piezaValue(c, m));
    const piezas = values.filter(Boolean).sort((a, b) => b - a);
    const others = cards.filter((_, i) => !values[i]);
    const has = piezas.length >= 2 ||
      (piezas.length === 1 && others[0].s === others[1].s) ||
      (piezas.length === 0 && others.every((c) => c.s === others[0].s));
    if (!has) return null;
    return piezas.length
      ? piezas[0] + sum(piezas.slice(1).map((v) => v % 10)) + sum(others.map(faceValue))
      : 20 + sum(others.map(faceValue));
  }

  function tantos(cards, m) {
    if (!cards.length || !m) return null;
    const f = flor(cards, m);
    return f !== null ? { flor: true, value: f } : { flor: false, value: envido(cards, m) };
  }

  // Quién gana la mano según las bazas (0 o 1 = equipo, -1 = parda). Devuelve null si todavía no se sabe.
  // Primera parda: define la segunda. Segunda o tercera parda: gana el que ganó la primera. Todas pardas: la mano.
  function handWinner(tricks, manoTeam) {
    const wins = [0, 0];
    for (const t of tricks) if (t >= 0) wins[t]++;
    if (wins[0] >= 2) return 0;
    if (wins[1] >= 2) return 1;
    const [a, b, c] = tricks;
    if (tricks.length >= 2) {
      if (a === -1 && b !== -1) return b;
      if (a !== -1 && b === -1) return a;
    }
    if (tricks.length === 3) {
      if (a === -1 && b === -1) return c !== -1 ? c : manoTeam;
      return a;
    }
    return null;
  }

  return { PIEZAS, piezaRank, isPieza, piezaValue, power, envido, envidoCards, flor, tantos, handWinner };
});
