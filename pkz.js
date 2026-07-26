/*
 * Signalis PKZ (Personenkennzahl) — JavaScript port of signalis_pkz.py
 *
 * Heuristic, canonical-lookup table, and PKZ tool by merc.
 * Underlying calendar math foundation by rlucine.
 *
 * Format: LNMFNM-P-D{5,6}
 *   LNMFNM  6-7 char surname-initial+given-name digest
 *   P       planet code V/R/L/K/H/B/S
 *   D       compact birthdate in that planet's calendar
 *
 * Depends on calendar.js (loaded first via plain <script> tag in index.html).
 */

const C = window.SignalisCalendar;

const PLANETS = ['V', 'R', 'L', 'K', 'H', 'B', 'S'];

const PLANET_NAMES = {
  V: 'Vineta',
  R: 'Rotfront',
  L: 'Leng',
  K: 'Kitezh',
  H: 'Heimat',
  B: 'Buyan',
  S: 'Svarog',
};

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

// The 11 canonical PKZs from the in-game Medical Database. Used as a lookup
// fallback when the heuristic can't reproduce the canon (a few were authored
// by hand and don't follow the rule the others do).
const CANONICAL_PKZS = [
  ['Gabriele',  'Ang',     'R', '43/06/09', 'NGGBRL-R-0156d'],
  ['Roswita',   'Fong',    'V', '35/02/02', 'FORSWT-V-350202'],
  ['Waltraud',  'Gao',     'R', '44/08/17', 'GAWLTR-R-0276b'],
  ['Erika',     'Itou',    'V', '56/05/24', 'ITERIK-V-560524'],
  ['Isolde',    'Itou',    'V', '56/05/24', 'ITISLD-V-560524'],
  ['Ulrike',    'Kho',     'K', '52/07/02', 'KHULRK-K-520702'],
  ['Saskia',    'Li',      'R', '71/04/08', 'LISSKI-R-2939b'],
  ['Rebecca',   'Liang',   'V', '50/01/06', 'LNGRBCC-V-500106'],
  ['Nikolai',   'Nguyen',  'R', '63/02/11', 'NGNKOL-R-2122c'],
  ['Ariane',    'Yeong',   'L', '59/12/12', 'YNGARN-L-5921D'],
  ['Siegfried', 'Yi',      'R', '60/01/14', 'YSGFRD-R-1815a'],
];

// ---------------------------------------------------------------------------
// Name parsing / romanization
// ---------------------------------------------------------------------------

const UMLAUT_MAP = [
  ['ä', 'ae'], ['Ä', 'AE'],
  ['ö', 'oe'], ['Ö', 'OE'],
  ['ü', 'ue'], ['Ü', 'UE'],
  ['ß', 'ss'],
];

function romanize(s) {
  let out = String(s);
  for (const [src, dst] of UMLAUT_MAP) {
    out = out.split(src).join(dst);
  }
  // Keep ASCII letters only, uppercase. /[A-Z]/i after toUpperCase keeps only
  // ASCII alphabetic chars.
  return out.toUpperCase().split('').filter(c => /[A-Z]/.test(c)).join('');
}

function splitName(fullName) {
  const parts = String(fullName).trim().split(/\s+/);
  if (parts.length < 2) {
    throw new Error(`Need at least first and last name; got: '${fullName}'`);
  }
  return [parts.slice(0, -1).join(' '), parts[parts.length - 1]];
}

// ---------------------------------------------------------------------------
// LNMFNM heuristic — preserves Python's exact logic
// ---------------------------------------------------------------------------

function isVowelInContext(c, i) {
  if (VOWELS.has(c)) return true;
  if (c === 'Y' && i > 0) return true;
  return false;
}

function structuralConsonants(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (!isVowelInContext(s[i], i)) out += s[i];
  }
  return out;
}

function shrinkGivenName(name, target) {
  let chars = name.split('');
  if (chars.length <= target) return chars.join('');

  // Pass 1: drop all non-initial instances of any vowel that appears >= 2
  // times in non-initial positions. (Saskia -> SSKI, Rebecca -> RBCC, etc.)
  const vowelCounts = {};
  for (let i = 0; i < chars.length; i++) {
    if (i > 0 && isVowelInContext(chars[i], i)) {
      vowelCounts[chars[i]] = (vowelCounts[chars[i]] || 0) + 1;
    }
  }
  const repeated = new Set(
    Object.keys(vowelCounts).filter(k => vowelCounts[k] >= 2)
  );
  if (repeated.size > 0) {
    chars = chars.filter(
      (c, i) => i === 0 || !(repeated.has(c) && isVowelInContext(c, i))
    );
  }

  // Pass 2: drop rightmost non-initial vowel.
  while (chars.length > target) {
    let idx = -1;
    for (let i = chars.length - 1; i > 0; i--) {
      if (isVowelInContext(chars[i], i)) { idx = i; break; }
    }
    if (idx < 0) break;
    chars.splice(idx, 1);
  }

  // Pass 3: drop trailing consonants.
  while (chars.length > target) chars.pop();

  return chars.join('');
}

function proposeSurnamePrefix(surname) {
  const s = romanize(surname);
  if (!s) return '';
  const cons = structuralConsonants(s);

  // Long surname (>=5) with >=3 structural cons -> 3-cons skeleton.
  // Liang -> LNG, Nguyen -> NGN, Yeong -> YNG.
  if (s.length >= 5 && cons.length >= 3) return cons.slice(0, 3);

  // Short surname starting with vowel + >=2 cons -> drop vowel, 2 cons.
  // Ang -> NG.
  if (s.length <= 4 && VOWELS.has(s[0]) && cons.length >= 2) {
    return cons.slice(0, 2);
  }

  // Default: first 2 letters as written. Fong->FO, Gao->GA, Itou->IT, Kho->KH, Li->LI.
  return s.slice(0, 2);
}

function proposeGivenPrefix(given, targetLen) {
  const g = romanize(given);
  if (!g || targetLen <= 0) return '';

  let result = shrinkGivenName(g, targetLen);

  // Liang/Rebecca 7-char anomaly: when targeted truncation would chop a
  // doubled consonant cluster, extend by 1 to preserve doubling.
  if (targetLen < g.length) {
    const extended = shrinkGivenName(g, targetLen + 1);
    if (
      extended.length >= 2 &&
      extended[extended.length - 1] === extended[extended.length - 2] &&
      !VOWELS.has(extended[extended.length - 1]) &&
      extended[extended.length - 1] !== 'Y'
    ) {
      result = extended;
    }
  }
  return result;
}

function proposeLnmfnm(first, last) {
  const sp = proposeSurnamePrefix(last);
  const gp = proposeGivenPrefix(first, 6 - sp.length);
  return sp + gp;
}

// ---------------------------------------------------------------------------
// Alternative strategies
// ---------------------------------------------------------------------------

function proposeLiteral(first, last) {
  const s = romanize(last).slice(0, 2);
  const g = romanize(first).slice(0, 6 - s.length);
  return s + g;
}

function proposeConsonantsOnly(first, last) {
  const s = romanize(last);
  const g = romanize(first);
  const sCons = structuralConsonants(s);
  const gCons = structuralConsonants(g);
  const sp = sCons.length >= 3 ? sCons.slice(0, 3) : s.slice(0, 2);
  let gp = gCons.slice(0, 6 - sp.length);
  // Pad with vowels if consonants ran out.
  if (sp.length + gp.length < 6) {
    for (const c of g) {
      if (VOWELS.has(c) && !gp.includes(c)) {
        gp += c;
        if (sp.length + gp.length >= 6) break;
      }
    }
  }
  return sp + gp.slice(0, 6 - sp.length);
}

function proposeDropDuplicate(first, last) {
  const sp = proposeSurnamePrefix(last);
  let g = romanize(first);
  if (sp && g && sp[sp.length - 1] === g[0] && g.length > 1) {
    g = g.slice(1);
  }
  const gp = proposeGivenPrefix(g, 6 - sp.length);
  return sp + gp;
}

function proposeAlternatives(first, last) {
  const strategies = [
    ['consonant skeleton', proposeLnmfnm],
    ['literal first letters', proposeLiteral],
    ['duplicate-drop variant', proposeDropDuplicate],
    ['consonants only', proposeConsonantsOnly],
  ];
  const seen = new Set();
  const out = [];
  for (const [label, fn] of strategies) {
    let p;
    try { p = fn(first, last); } catch (_e) { continue; }
    if (p && !seen.has(p)) {
      seen.add(p);
      out.push({ label, prefix: p });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Vinetan parsing + date encoding
// ---------------------------------------------------------------------------

function parseVinetan(s) {
  const parts = String(s).trim().split('/');
  if (parts.length !== 3) {
    throw new Error(`Vinetan date must be YY/MM/DD; got: '${s}'`);
  }
  if (!parts.every(p => /^-?\d+$/.test(p))) {
    throw new Error(`Vinetan date must be YY/MM/DD; got: '${s}'`);
  }
  return {
    year: parseInt(parts[0], 10),
    month: parseInt(parts[1], 10),
    day: parseInt(parts[2], 10),
  };
}

function pad(n, width) {
  const s = String(Math.abs(n));
  let padded = s;
  while (padded.length < width) padded = '0' + padded;
  return (n < 0 ? '-' : '') + padded;
}

function requireNonNegative(date, fields, planet) {
  for (const f of fields) {
    if (date[f] < 0) {
      const pn = PLANET_NAMES[planet] || planet;
      throw new Error(
        `Date is pre-${pn}-epoch (${f}=${date[f]}). A ${pn}-born character can't have a Vinetan birthdate before that calendar's epoch.`
      );
    }
  }
}

function encodePkzDate(planet, vdate) {
  if (planet === 'V') {
    requireNonNegative(vdate, ['year', 'month', 'day'], planet);
    return `${pad(vdate.year, 2)}${pad(vdate.month, 2)}${pad(vdate.day, 2)}`;
  }
  if (planet === 'K') {
    const k = C.vinetaToKitezh(vdate, 1);
    requireNonNegative(k, ['year', 'month', 'day'], planet);
    return `${pad(k.year, 2)}${pad(k.month, 2)}${pad(k.day, 2)}`;
  }
  if (planet === 'R') {
    const r = C.vinetaToRotfront(vdate, 0);
    const letter = String.fromCharCode('a'.charCodeAt(0) + r.cycle);
    // Pre-Rotfront-epoch dates land with a negative season. Apply the same
    // display-side adjustment formatRotfront uses (stored -7 -> displayed -6)
    // and wrap the whole compact form in parens with a leading minus, e.g.
    // season=-7, period=20, cycle=0 -> "(-0620a)".
    if (r.season < 0) {
      const displaySeason = Math.abs(r.season + 1);
      return `(-${pad(displaySeason, 2)}${pad(r.period, 2)}${letter})`;
    }
    return `${pad(r.season, 2)}${pad(r.period, 2)}${letter}`;
  }
  if (planet === 'L') {
    const l = C.vinetaToLeng(vdate, 1);
    requireNonNegative(l, ['year', 'period', 'cycle'], planet);
    return `${pad(l.year, 2)}${pad(l.period, 2)}${l.cycle.toString(16).toUpperCase()}`;
  }
  if (planet === 'H') {
    const h = C.vinetaToHeimat(vdate, 1);
    requireNonNegative(h, ['year', 'period', 'cycle'], planet);
    return `${pad(h.year, 2)}${pad(h.period, 2)}${h.cycle.toString(16).toUpperCase()}`;
  }
  if (planet === 'B') {
    const b = C.vinetaToBuyan(vdate, 1);
    requireNonNegative(b, ['orbit', 'block', 'circuit'], planet);
    return `${pad(b.orbit, 3)}${b.block}${b.circuit}`;
  }
  if (planet === 'S') {
    const s = C.vinetaToSvarog(vdate, 1);
    requireNonNegative(s, ['solarDay', 'rotation', 'shift'], planet);
    const letter = String.fromCharCode('a'.charCodeAt(0) + s.rotation);
    return `${pad(s.solarDay, 3)}${letter}${pad(s.shift, 2)}`;
  }
  throw new Error(`Unknown planet code: '${planet}' (must be one of V/R/L/K/H/B/S)`);
}

// ---------------------------------------------------------------------------
// PKZ parsing + decoding
// ---------------------------------------------------------------------------

const PKZ_RE = /^([A-Za-z]{5,7})-([VRLKHBSvrlkhbs])-([A-Za-z0-9]{4,6})$/;

function parsePkz(pkz) {
  const m = PKZ_RE.exec(String(pkz).trim());
  if (!m) {
    throw new Error(
      `Not a valid PKZ format: '${pkz}'. Expected LNMFNM-P-DDDDDD where ` +
      `LNMFNM is 5-7 letters, P is V/R/L/K/H/B/S, and DDDDDD is 4-6 alphanumerics.`
    );
  }
  return {
    prefix: m[1].toUpperCase(),
    planet: m[2].toUpperCase(),
    dateStr: m[3],
  };
}

function decodePkzDate(planet, dateStr) {
  const p = planet.toUpperCase();
  if (p === 'V') {
    if (dateStr.length !== 6 || !/^\d+$/.test(dateStr)) {
      throw new Error(`Vineta date should be 6 digits (YYMMDD); got '${dateStr}'`);
    }
    return {
      year: parseInt(dateStr.slice(0, 2), 10),
      month: parseInt(dateStr.slice(2, 4), 10),
      day: parseInt(dateStr.slice(4, 6), 10),
    };
  }
  if (p === 'K') {
    if (dateStr.length !== 6 || !/^\d+$/.test(dateStr)) {
      throw new Error(`Kitezh date should be 6 digits (YYMMDD); got '${dateStr}'`);
    }
    return {
      year: parseInt(dateStr.slice(0, 2), 10),
      month: parseInt(dateStr.slice(2, 4), 10),
      day: parseInt(dateStr.slice(4, 6), 10),
    };
  }
  if (p === 'R') {
    if (dateStr.length !== 5 || !/^\d{4}$/.test(dateStr.slice(0, 4))) {
      throw new Error(`Rotfront date should be 4 digits + cycle letter (YYPPc); got '${dateStr}'`);
    }
    const letter = dateStr[4].toLowerCase();
    if (!'abcd'.includes(letter)) {
      throw new Error(`Rotfront cycle must be a/b/c/d; got '${dateStr[4]}'`);
    }
    return {
      season: parseInt(dateStr.slice(0, 2), 10),
      period: parseInt(dateStr.slice(2, 4), 10),
      cycle: letter.charCodeAt(0) - 'a'.charCodeAt(0),
    };
  }
  if (p === 'L' || p === 'H') {
    if (dateStr.length !== 5 || !/^\d{4}$/.test(dateStr.slice(0, 4))) {
      throw new Error(`${PLANET_NAMES[p]} date should be 4 digits + hex cycle (YYPPC); got '${dateStr}'`);
    }
    const cycleStr = dateStr[4];
    if (!/^[0-9a-fA-F]$/.test(cycleStr)) {
      throw new Error(`${PLANET_NAMES[p]} cycle must be hex 0-F; got '${cycleStr}'`);
    }
    return {
      year: parseInt(dateStr.slice(0, 2), 10),
      period: parseInt(dateStr.slice(2, 4), 10),
      cycle: parseInt(cycleStr, 16),
    };
  }
  if (p === 'B') {
    if (dateStr.length !== 5 || !/^\d+$/.test(dateStr)) {
      throw new Error(`Buyan date should be 5 digits (OOOBC); got '${dateStr}'`);
    }
    return {
      orbit: parseInt(dateStr.slice(0, 3), 10),
      block: parseInt(dateStr[3], 10),
      circuit: parseInt(dateStr[4], 10),
    };
  }
  if (p === 'S') {
    if (dateStr.length !== 6 || !/^\d{3}$/.test(dateStr.slice(0, 3)) || !/^\d{2}$/.test(dateStr.slice(4, 6))) {
      throw new Error(`Svarog date should be 3 digits + rotation letter + 2 digits (SSSrSH); got '${dateStr}'`);
    }
    const letter = dateStr[3].toLowerCase();
    if (!'abc'.includes(letter)) {
      throw new Error(`Svarog rotation must be a/b/c; got '${dateStr[3]}'`);
    }
    return {
      solarDay: parseInt(dateStr.slice(0, 3), 10),
      rotation: letter.charCodeAt(0) - 'a'.charCodeAt(0),
      shift: parseInt(dateStr.slice(4, 6), 10),
    };
  }
  throw new Error(`Unknown planet code: '${planet}'`);
}

function reverseLookupCanonical(pkzStr) {
  const s = String(pkzStr).trim();
  for (const [first, last, planet, vdateStr, full] of CANONICAL_PKZS) {
    if (full === s) return { first, last, planet, vinetanDate: vdateStr };
  }
  return null;
}

function decodePkz(pkzStr) {
  const out = parsePkz(pkzStr);
  out.planetName = PLANET_NAMES[out.planet];
  out.date = decodePkzDate(out.planet, out.dateStr);
  out.canonical = reverseLookupCanonical(pkzStr);
  return out;
}

function planetDateToCalInput(planet, date) {
  if (planet === 'V') return C.formatVineta(date);
  if (planet === 'R') return C.formatRotfront(date);
  if (planet === 'L') return C.formatLeng(date);
  if (planet === 'H') return 'h:' + C.formatHeimat(date);
  if (planet === 'K') return 'k:' + C.formatKitezh(date);
  if (planet === 'B') return C.formatBuyan(date);
  if (planet === 'S') return 's:' + C.formatSvarog(date);
  return null;
}

// Convert decoded date dict back to Vineta using canon V bound per planet.
function dateToVineta(planet, date) {
  if (planet === 'V') return date;
  if (planet === 'K') return C.kitezhToVineta(date, 0);
  if (planet === 'R') return C.rotfrontToVineta(date, 1);
  if (planet === 'L') return C.lengToVineta(date, 0);
  if (planet === 'H') return C.heimatToVineta(date, 0);
  if (planet === 'B') return C.buyanToVineta(date, 0);
  if (planet === 'S') return C.svarogToVineta(date, 0);
  return null;
}

function formatPlanetDate(planet, date) {
  if (planet === 'V') return C.formatVineta(date);
  if (planet === 'R') return C.formatRotfront(date);
  if (planet === 'L') return C.formatLeng(date);
  if (planet === 'H') return C.formatHeimat(date);
  if (planet === 'K') return C.formatKitezh(date);
  if (planet === 'B') return C.formatBuyan(date);
  if (planet === 'S') return C.formatSvarog(date);
  return '?';
}

// ---------------------------------------------------------------------------
// Validity check
// ---------------------------------------------------------------------------

function checkPkz(pkzStr) {
  const lines = [];
  let components;
  try {
    components = parsePkz(pkzStr);
  } catch (e) {
    lines.push(`Format:    INVALID -- ${e.message}`);
    return { ok: false, lines };
  }
  const planet = components.planet;
  lines.push(`Format:    valid (${components.prefix.length} letters + planet + ${components.dateStr.length}-char date)`);

  if (PLANETS.includes(planet)) {
    lines.push(`Planet:    ${planet} (${PLANET_NAMES[planet]}) - valid`);
  } else {
    lines.push(`Planet:    ${planet} - INVALID (must be V/R/L/K/H/B/S)`);
    return { ok: false, lines };
  }

  try {
    const date = decodePkzDate(planet, components.dateStr);
    lines.push(`Date:      ${components.dateStr} - parses correctly`);
    for (const k of Object.keys(date)) {
      if (date[k] < 0) {
        lines.push(`Pre-epoch: YES (${k}=${date[k]}) -- a ${PLANET_NAMES[planet]}-born character can't have a pre-epoch date`);
        return { ok: false, lines };
      }
    }
    lines.push(`Pre-epoch: no`);
  } catch (e) {
    lines.push(`Date:      INVALID -- ${e.message}`);
    return { ok: false, lines };
  }
  return { ok: true, lines };
}

// ---------------------------------------------------------------------------
// Canonical-name lookups + end-to-end generation
// ---------------------------------------------------------------------------

function lookupCanonicalPrefix(first, last, planet) {
  const fn = String(first).trim().toLowerCase();
  const ln = String(last).trim().toLowerCase();
  const p = String(planet).toUpperCase().trim();
  for (const [cf, cl, cp, _vd, full] of CANONICAL_PKZS) {
    if (cf.toLowerCase() === fn && cl.toLowerCase() === ln && cp === p) {
      return full.split('-')[0];
    }
  }
  return null;
}

function lookupCanonicalFull(first, last, planet, vinetanDate) {
  const fn = String(first).trim().toLowerCase();
  const ln = String(last).trim().toLowerCase();
  const p = String(planet).toUpperCase().trim();
  const d = String(vinetanDate).trim();
  for (const [cf, cl, cp, cv, full] of CANONICAL_PKZS) {
    if (
      cf.toLowerCase() === fn &&
      cl.toLowerCase() === ln &&
      cp === p &&
      cv === d
    ) return full;
  }
  return null;
}

function generatePkz(first, last, planet, vinetanDateStr, lnmfnmOverride) {
  const p = String(planet).toUpperCase().trim();
  if (!PLANETS.includes(p)) {
    throw new Error(`Planet code must be one of V/R/L/K/H/B/S; got: '${planet}'`);
  }

  if (!lnmfnmOverride) {
    const fullCanon = lookupCanonicalFull(first, last, p, vinetanDateStr);
    if (fullCanon) return fullCanon;
  }

  let prefix;
  if (lnmfnmOverride) {
    prefix = String(lnmfnmOverride).trim().toUpperCase();
  } else {
    const canon = lookupCanonicalPrefix(first, last, p);
    prefix = canon ? canon : proposeLnmfnm(first, last);
  }

  const vdate = parseVinetan(vinetanDateStr);
  const datePart = encodePkzDate(p, vdate);
  return `${prefix}-${p}-${datePart}`;
}

// ---------------------------------------------------------------------------
// Canon round-trip self-test
// ---------------------------------------------------------------------------

function testCanon() {
  const results = [];
  let prefixHits = 0;
  let dateHits = 0;
  let fullHits = 0;

  for (const [first, last, planet, vdateStr, expected] of CANONICAL_PKZS) {
    const [eP, ePlanet, eD] = expected.split('-');

    const proposedPrefix = proposeLnmfnm(first, last);
    const prefixOk = proposedPrefix === eP;
    if (prefixOk) prefixHits++;

    let dateOk = null;
    let actualDate = null;
    try {
      const vdate = parseVinetan(vdateStr);
      actualDate = encodePkzDate(planet, vdate);
      dateOk = actualDate === eD;
      if (dateOk) dateHits++;
    } catch (e) {
      actualDate = `(error: ${e.message})`;
      dateOk = false;
    }

    const fullOk = prefixOk && dateOk === true;
    if (fullOk) fullHits++;

    results.push({
      name: `${first} ${last}`,
      expected,
      proposedPrefix, expectedPrefix: eP,
      actualDate, expectedDate: eD,
      prefixOk, dateOk, fullOk,
    });
  }
  return {
    results,
    prefixHits, dateHits, fullHits,
    total: CANONICAL_PKZS.length,
  };
}

// ---------------------------------------------------------------------------
// Export to window
// ---------------------------------------------------------------------------

window.SignalisPkz = {
  PLANETS, PLANET_NAMES, CANONICAL_PKZS,
  // Naming
  romanize, splitName, structuralConsonants,
  proposeLnmfnm, proposeAlternatives,
  proposeSurnamePrefix, proposeGivenPrefix,
  // Date
  parseVinetan, encodePkzDate, decodePkzDate,
  // PKZ
  parsePkz, decodePkz, reverseLookupCanonical,
  lookupCanonicalPrefix, lookupCanonicalFull,
  generatePkz, checkPkz, testCanon,
  // Display helpers
  planetDateToCalInput, dateToVineta, formatPlanetDate,
};
