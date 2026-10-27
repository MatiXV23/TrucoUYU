'use strict';

// Dibujo de la baraja española en SVG (sin imágenes externas).
window.CardArt = (() => {
  const INK = { o: '#9a6b00', c: '#b3261e', e: '#1f4e8c', b: '#2f6b2a' };
  const ROBE = { o: '#e0a52a', c: '#c9362b', e: '#2f62a8', b: '#3f8a3a' };

  // Cada palo se dibuja en una caja de 40x40.
  const SYM = {
    o: '<circle cx="20" cy="20" r="17" fill="#f3c63f" stroke="#8a5a00" stroke-width="2"/>' +
      '<circle cx="20" cy="20" r="11.5" fill="#f8d96a" stroke="#c48a00" stroke-width="1.5"/>' +
      '<circle cx="20" cy="20" r="5" fill="#e0a400" stroke="#8a5a00" stroke-width="1.2"/>',
    c: '<path d="M7 7h26c0 11-5.5 16-13 16S7 18 7 7z" fill="#d43b2f" stroke="#7a1a12" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<rect x="6" y="5" width="28" height="3.5" rx="1.5" fill="#f0b43a" stroke="#7a5a12"/>' +
      '<path d="M17.5 23h5l-1 7h-3z" fill="#f0b43a" stroke="#7a5a12"/>' +
      '<path d="M11 36c0-4 4-6 9-6s9 2 9 6z" fill="#f0b43a" stroke="#7a5a12" stroke-width="1.2"/>',
    e: '<path d="M20 1.5l3.6 6V26h-7.2V7.5z" fill="#a9cdf0" stroke="#1f4e8c" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M20 6v19" stroke="#1f4e8c" stroke-width=".8" opacity=".6"/>' +
      '<rect x="9.5" y="25.5" width="21" height="3.6" rx="1.8" fill="#f0b43a" stroke="#7a5a12"/>' +
      '<rect x="18" y="29" width="4" height="6.5" fill="#1f4e8c"/>' +
      '<circle cx="20" cy="37" r="2.6" fill="#f0b43a" stroke="#7a5a12"/>',
    b: '<path d="M14.5 3.5c4-2.5 11-1.5 12 3.5.4 2-.6 3.6-1.3 5L22.6 36c-.4 2.6-4.8 2.6-5.2 0L13.3 11.5c-.8-2-.6-6 1.2-8z" fill="#8bb85a" stroke="#355a1c" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M15.5 5.5c2-1 5-1 6.5 0" stroke="#c9e39a" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
      '<circle cx="18.2" cy="12" r="1.6" fill="#355a1c"/><circle cx="22" cy="18.5" r="1.4" fill="#355a1c"/>' +
      '<circle cx="18.6" cy="25" r="1.3" fill="#355a1c"/><circle cx="21" cy="31" r="1.1" fill="#355a1c"/>',
  };

  const PIPS = {
    1: [[50, 77]],
    2: [[50, 46], [50, 108]],
    3: [[50, 42], [50, 77], [50, 112]],
    4: [[34, 46], [66, 46], [34, 108], [66, 108]],
    5: [[34, 44], [66, 44], [50, 77], [34, 110], [66, 110]],
    6: [[34, 42], [66, 42], [34, 77], [66, 77], [34, 112], [66, 112]],
    7: [[34, 40], [66, 40], [50, 59], [34, 78], [66, 78], [34, 114], [66, 114]],
  };
  const PIP_SIZE = { 1: 50, 2: 30, 3: 27, 4: 27, 5: 25, 6: 24, 7: 22 };
  // Las "pintas": cortes en el marco que identifican el palo aun viendo solo el borde.
  const CUTS = { o: 0, c: 1, e: 2, b: 3 };
  const NAMES = { 10: 'SOTA', 11: 'CABALLO', 12: 'REY' };

  function sym(s, cx, cy, size) {
    return `<g transform="translate(${cx} ${cy}) scale(${size / 40}) translate(-20 -20)">${SYM[s]}</g>`;
  }

  function figure(s, r) {
    const robe = ROBE[s];
    let g = `<rect x="20" y="22" width="60" height="110" rx="4" fill="#f6ecd6" stroke="${INK[s]}" stroke-width="1.2"/>`;
    if (r === 11) {
      g += '<g stroke="#3a2a1a" stroke-width="1.1">' +
        '<path d="M36 117l-2 13M44 120v11M58 120v11M66 116l2 13" stroke="#6b4421" stroke-width="3.2" stroke-linecap="round"/>' +
        '<ellipse cx="51" cy="111" rx="24" ry="11" fill="#8a5a33"/>' +
        '<path d="M31 109c-7-12-5-22-1-27l8-1c2 9 3 17 4 25z" fill="#8a5a33"/>' +
        '<circle cx="31.5" cy="88" r="1.1" fill="#1a120a" stroke="none"/></g>';
      g += `<path d="M39 106l2-28q9-8 18 0l2 28z" fill="${robe}" stroke="#3a2a1a" stroke-width="1.2"/>`;
    } else {
      g += `<path d="M35 128l5-50q10-8 20 0l5 50z" fill="${robe}" stroke="#3a2a1a" stroke-width="1.2"/>`;
      g += '<path d="M42 92h16" stroke="#f3d27a" stroke-width="2"/>';
    }
    g += `<path d="M41 82q-9 6-10 20" stroke="${robe}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
    g += `<path d="M59 82q7 5 8 14" stroke="${robe}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
    g += '<circle cx="50" cy="65" r="9" fill="#f2cfa5" stroke="#3a2a1a" stroke-width="1.1"/>';
    g += '<path d="M41 63q9-14 18 0q-2-7-9-8q-7 1-9 8z" fill="#6b4421"/>';
    if (r === 12) {
      g += '<path d="M41.5 57l1.5-10 4 5 3-7 3 7 4-5 1.5 10z" fill="#f2c230" stroke="#8a5a00" stroke-width="1"/>';
      g += '<path d="M43.5 67q6.5 12 13 0q-6.5 4-13 0z" fill="#8a6a4a"/>';
    } else if (r === 10) {
      g += `<path d="M40 60q10-11 20 0z" fill="${robe}" stroke="#3a2a1a" stroke-width="1"/>`;
      g += '<path d="M58 57q8-7 7-15" stroke="#e8e0c8" stroke-width="2.4" fill="none" stroke-linecap="round"/>';
    } else {
      g += `<path d="M41 60q9-10 18 0l2 1h-22z" fill="#3a2a1a"/>`;
    }
    g += sym(s, 68, 100, 22);
    g += `<text x="50" y="143" text-anchor="middle" font-size="7.5" letter-spacing="1" font-family="Georgia,serif" fill="${INK[s]}">${NAMES[r]}</text>`;
    return g;
  }

  const cache = {};
  function face(s, r) {
    const key = s + r;
    if (cache[key]) return cache[key];
    const ink = INK[s];
    let frame = `<rect x="5" y="5" width="90" height="144" rx="5" fill="none" stroke="${ink}" stroke-width="1.4"/>`;
    for (let i = 0; i < CUTS[s]; i++) {
      const x = 50 + (i - (CUTS[s] - 1) / 2) * 9;
      frame += `<rect x="${x - 2.6}" y="3" width="5.2" height="4" fill="#fbf6ea"/><rect x="${x - 2.6}" y="147" width="5.2" height="4" fill="#fbf6ea"/>`;
    }
    const body = r <= 7 ? PIPS[r].map(([x, y]) => sym(s, x, y, PIP_SIZE[r])).join('') : figure(s, r);
    const fs = r >= 10 ? 14 : 17;
    const idx = `<text x="13.5" y="24" text-anchor="middle" font-size="${fs}" font-weight="700" font-family="Georgia,'Times New Roman',serif" fill="${ink}">${r}</text>${sym(s, 13.5, 34, 10)}`;
    cache[key] = `<svg viewBox="0 0 100 154" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<rect x="1" y="1" width="98" height="152" rx="8" fill="#fbf6ea" stroke="#c9b991" stroke-width="1.5"/>` +
      `${frame}${body}${idx}<g transform="rotate(180 50 77)">${idx}</g></svg>`;
    return cache[key];
  }

  function suit(s, size = 16) {
    return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">${SYM[s]}</svg>`;
  }

  return { face, suit };
})();
