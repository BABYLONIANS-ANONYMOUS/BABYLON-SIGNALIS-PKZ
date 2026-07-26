/*
 * SIGNALIS Calendar Conversion — JavaScript port of signalis_calendar.py
 *
 * Foundation by rlucine ("Timeline Deduction & Date Conversion Algorithms").
 * Web port, Heimat/Kitezh/Buyan calendar constructions, and further
 * refinements by merc.
 *
 * Converts between Vineta, Rotfront, Leng, Heimat, Kitezh, Buyan, Svarog, and
 * Penrose-512 mission cycles. Math based on rlucine's reverse-engineering;
 * Heimat/Kitezh/Buyan/Svarog constructed from their planetary characteristics.
 *
 * Penrose anchor: Cycle 3000 = Vineta 84/12/20. 1 Penrose cycle = 1 Rotfront
 * cycle (21.3 h).
 *
 * Two distinct integer divisions are used:
 *   - cDiv(a, b): C-style, truncates toward zero. Needed for JDN math.
 *   - Math.floor(a / b): floors toward -inf. Used for cycle conversions.
 * Modulo also differs: JS % returns sign of dividend; the mod() helper below
 * gives a non-negative remainder for the spots the original code did `% N`
 * with a possibly-negative `a`.
 */

// ---------------------------------------------------------------------------
// Integer helpers
// ---------------------------------------------------------------------------

function cDiv(a, b) {
  // C-style truncation toward zero (Python `int(a/b)` for integers, not //).
  return Math.trunc(a / b);
}

function cMod(a, b) {
  // C-style modulo: a - cDiv(a, b) * b. Sign of dividend.
  return a - cDiv(a, b) * b;
}

function mod(a, b) {
  // Python-style modulo: result has sign of divisor (always non-negative for
  // positive b). Use this where Python wrote `a % b` and a could be negative.
  return ((a % b) + b) % b;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Rotfront (Europa-analog)
const DAYS_PER_YEAR = 365.25;
const EUROPA_DAYS_PER_ROTATION = 3.551181;
const CYCLES_PER_PERIOD = 4;
const SEASONS_PER_YEAR = 1.0;
const CYCLES_PER_DAY = CYCLES_PER_PERIOD / EUROPA_DAYS_PER_ROTATION; // ~1.12638
const CYCLES_PER_SEASON = CYCLES_PER_DAY * DAYS_PER_YEAR / SEASONS_PER_YEAR;

const SEASONS_PER_LEAP = 11;
const CYCLE_OFFSET_PER_LEAP = -8;
const CYCLES_PER_REGULAR_SEASON = Math.ceil(CYCLES_PER_SEASON); // 412
const CYCLES_PER_LEAP_SEASON = CYCLES_PER_REGULAR_SEASON + CYCLE_OFFSET_PER_LEAP; // 404
const CYCLES_PER_LEAP_ITERATION =
  CYCLES_PER_REGULAR_SEASON * SEASONS_PER_LEAP + CYCLE_OFFSET_PER_LEAP; // 4524

// Leng (Eris-analog)
const ERIS_DAYS_PER_ROTATION = 15.786;
const LCYCLES_PER_LPERIOD = 16;
const LCYCLES_PER_DAY = LCYCLES_PER_LPERIOD / ERIS_DAYS_PER_ROTATION; // ~1.01355
const LCYCLES_PER_REGULAR_YEAR = 368;
const YEARS_PER_LENG_LEAP = 7;
const LCYCLE_OFFSET_PER_LEAP = 16;
const LCYCLES_PER_LEAP_YEAR = LCYCLES_PER_REGULAR_YEAR + LCYCLE_OFFSET_PER_LEAP; // 384
const LCYCLES_PER_LEAP_ITERATION =
  LCYCLES_PER_REGULAR_YEAR * YEARS_PER_LENG_LEAP + LCYCLE_OFFSET_PER_LEAP; // 2592

// Heimat (Titan-analog)
const TITAN_DAYS_PER_ROTATION = 15.945421;
const HCYCLES_PER_HPERIOD = 16;
const HCYCLES_PER_DAY = HCYCLES_PER_HPERIOD / TITAN_DAYS_PER_ROTATION; // ~1.00342
const HCYCLES_PER_REGULAR_YEAR = 368;
const YEARS_PER_HEIMAT_LEAP = 11;
const HCYCLE_OFFSET_PER_LEAP = -16;
const HCYCLES_PER_LEAP_YEAR = HCYCLES_PER_REGULAR_YEAR + HCYCLE_OFFSET_PER_LEAP; // 352
const HCYCLES_PER_LEAP_ITERATION =
  HCYCLES_PER_REGULAR_YEAR * YEARS_PER_HEIMAT_LEAP + HCYCLE_OFFSET_PER_LEAP; // 4032

// Kitezh (Mars-analog) — uses year-aligned integer ratios, not floats.
const KITEZH_MONTHS_REGULAR = [30, 28, 30, 29, 30, 30, 30, 30, 29, 30, 30, 30]; // 356
const KITEZH_MONTHS_LEAP    = [30, 29, 30, 29, 30, 30, 30, 30, 29, 30, 30, 30]; // 357

// Buyan (Venus-analog)
const VENUS_ORBITAL_PERIOD = 224.701;
const BCIRCUITS_PER_BLOCK = 7;
const BBLOCKS_PER_ORBIT = 8;
const BCIRCUITS_PER_REGULAR_ORBIT = 56;
const ORBITS_PER_BUYAN_LEAP = 6;
const BCIRCUIT_OFFSET_PER_LEAP = 1;
const BCIRCUITS_PER_LEAP_ORBIT = BCIRCUITS_PER_REGULAR_ORBIT + BCIRCUIT_OFFSET_PER_LEAP; // 57
const BCIRCUITS_PER_LEAP_ITERATION =
  BCIRCUITS_PER_REGULAR_ORBIT * ORBITS_PER_BUYAN_LEAP + BCIRCUIT_OFFSET_PER_LEAP; // 337
const BCIRCUITS_PER_DAY =
  BCIRCUITS_PER_LEAP_ITERATION / (ORBITS_PER_BUYAN_LEAP * VENUS_ORBITAL_PERIOD);

// Svarog (Mercury-analog). Base unit = the real sidereal spin (58.646 d). The
// 3:2 resonance gives 3 rotations = 1 solar day. The rotation is subdivided into
// 59 shifts (~0.994 d) the way Leng/Heimat subdivide theirs into 16 cycles, so
// it converts through a rate and carries a lower/upper bound like the rest.
const MERCURY_ROTATION_DAYS = 58.646;
const SSHIFTS_PER_ROTATION = 59;
const SROTATIONS_PER_SOLAR_DAY = 3;
const SSHIFTS_PER_SOLAR_DAY = SSHIFTS_PER_ROTATION * SROTATIONS_PER_SOLAR_DAY; // 177
const SSHIFTS_PER_DAY = SSHIFTS_PER_ROTATION / MERCURY_ROTATION_DAYS; // ~1.00604

// ---------------------------------------------------------------------------
// Julian Day Number (C-style truncation division)
// ---------------------------------------------------------------------------

function julianDayNumber(year, month, day) {
  const m = cDiv(month - 14, 12);
  const a = cDiv(1461 * (year + 4800 + m), 4);
  const b = cDiv(367 * (month - 2 - 12 * m), 12);
  const c = cDiv(3 * cDiv(year + 4900 + m, 100), 4);
  return a + b - c + day - 32075;
}

function dateOfJulianDayNumber(jdn) {
  const f = jdn + 1401 + cDiv(cDiv(4 * jdn + 274277, 146097) * 3, 4) - 38;
  const e = 4 * f + 3;
  // Python uses floor-mod here (`e % 1461`, `h % 153`, `% 12`). For realistic
  // jdn values e/h are positive so floor == trunc, but mod() keeps the math
  // correct if we ever hand it a deep pre-epoch jdn.
  const g = cDiv(mod(e, 1461), 4);
  const h = 5 * g + 2;
  const day = cDiv(mod(h, 153), 5) + 1;
  const month = mod(cDiv(h, 153) + 2, 12) + 1;
  const year = cDiv(e, 1461) - 4716 + cDiv(14 - month, 12);
  return { year, month, day };
}

// Epoch anchors
const ROTFRONT_BASE_DATE = julianDayNumber(41, 11, 22);
const LENG_BASE_DATE = julianDayNumber(1, 1, 1);
const HEIMAT_BASE_DATE = LENG_BASE_DATE;
const BUYAN_BASE_DATE = LENG_BASE_DATE;
const SVAROG_BASE_DATE = LENG_BASE_DATE;

// ---------------------------------------------------------------------------
// Vineta
// ---------------------------------------------------------------------------

function vinetaDayNumber(v) {
  return julianDayNumber(v.year, v.month, v.day);
}

function dateOfVinetaDayNumber(vdn) {
  return dateOfJulianDayNumber(vdn);
}

function pad2(n) {
  const s = String(Math.abs(n));
  const padded = s.length >= 2 ? s : '0' + s;
  return n < 0 ? '-' + padded : padded;
}

function pad3(n) {
  const s = String(Math.abs(n));
  let padded = s;
  while (padded.length < 3) padded = '0' + padded;
  return n < 0 ? '-' + padded : padded;
}

function formatVineta(v) {
  return `${pad2(v.year)}/${pad2(v.month)}/${pad2(v.day)}`;
}

function isVinetaLeap(year) {
  return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
}

function kitezhMonths(year) {
  return isVinetaLeap(year) ? KITEZH_MONTHS_LEAP : KITEZH_MONTHS_REGULAR;
}

// ---------------------------------------------------------------------------
// Rotfront
// ---------------------------------------------------------------------------

function rotfrontCycleNumber(r) {
  const season = r.season;
  const period = r.period;
  const cycle = r.cycle;
  // Python: int(math.floor(season / SEASONS_PER_LEAP)) — floor, NOT trunc.
  const iterations = Math.floor(season / SEASONS_PER_LEAP);
  let seasons = season % SEASONS_PER_LEAP;
  if (seasons < 0) seasons += SEASONS_PER_LEAP;
  const cycles =
    iterations * CYCLES_PER_LEAP_ITERATION + seasons * CYCLES_PER_REGULAR_SEASON;
  return cycles + (period - 1) * CYCLES_PER_PERIOD + cycle;
}

function dateOfRotfrontCycleNumber(rcn) {
  let cycles = rcn;
  // Python: math.floor — handles negatives correctly for leap-iteration step.
  const iterations = Math.floor(cycles / CYCLES_PER_LEAP_ITERATION);
  cycles -= iterations * CYCLES_PER_LEAP_ITERATION;

  // C-style for seasons.
  let seasons = cDiv(cycles, CYCLES_PER_REGULAR_SEASON);
  cycles -= seasons * CYCLES_PER_REGULAR_SEASON;

  let season = SEASONS_PER_LEAP * iterations + seasons;

  if (cycles < 0) {
    season -= 1;
    // Python: `if season % SEASONS_PER_LEAP != 0` — floor mod, but for these
    // values the sign agrees; use mod() to be safe with negative `season`.
    if (mod(season, SEASONS_PER_LEAP) !== 0) {
      cycles += CYCLES_PER_REGULAR_SEASON;
    } else {
      cycles += CYCLES_PER_LEAP_SEASON;
    }
  }

  let period = 1 + cDiv(cycles, CYCLES_PER_PERIOD);
  let cycle = cycles % CYCLES_PER_PERIOD;
  if (cycle < 0) cycle += CYCLES_PER_PERIOD;

  return { season, period, cycle };
}

function formatRotfront(r) {
  const rcn = rotfrontCycleNumber(r);
  const cycleLetter = String.fromCharCode('a'.charCodeAt(0) + r.cycle);
  if (rcn < 0) {
    // Display quirk: "negative zero" season offset.
    return `-${Math.abs(r.season + 1)}.${r.period}${cycleLetter}`;
  }
  return `${r.season}.${r.period}${cycleLetter}`;
}

// ---------------------------------------------------------------------------
// Leng
// ---------------------------------------------------------------------------

function lengCycleNumber(l) {
  const year = l.year;
  const period = l.period;
  const cycle = l.cycle;
  // Python pairs c_div (trunc) with `%` (floor-mod). Match exactly.
  const iterations = cDiv(year, YEARS_PER_LENG_LEAP);
  const years = mod(year, YEARS_PER_LENG_LEAP);
  const cycles =
    iterations * LCYCLES_PER_LEAP_ITERATION + years * LCYCLES_PER_REGULAR_YEAR;
  return cycles + period * LCYCLES_PER_LPERIOD + cycle;
}

function dateOfLengCycleNumber(lcn) {
  let cycles = lcn;
  const iterations = cDiv(cycles, LCYCLES_PER_LEAP_ITERATION);
  cycles -= iterations * LCYCLES_PER_LEAP_ITERATION;
  let years = cDiv(cycles, LCYCLES_PER_REGULAR_YEAR);
  cycles -= years * LCYCLES_PER_REGULAR_YEAR;

  if (years >= YEARS_PER_LENG_LEAP) {
    years -= 1;
    cycles += LCYCLES_PER_REGULAR_YEAR;
  }

  const year = iterations * YEARS_PER_LENG_LEAP + years;
  const period = cDiv(cycles, LCYCLES_PER_LPERIOD);
  const cycle = mod(cycles, LCYCLES_PER_LPERIOD);

  return { year, period, cycle };
}

function hexCycle(c) {
  return c.toString(16).toUpperCase();
}

function formatLeng(l) {
  return `${pad2(l.year)}-${pad2(l.period)}-${hexCycle(l.cycle)}`;
}

// ---------------------------------------------------------------------------
// Heimat
// ---------------------------------------------------------------------------

function heimatCycleNumber(h) {
  const iterations = cDiv(h.year, YEARS_PER_HEIMAT_LEAP);
  const years = mod(h.year, YEARS_PER_HEIMAT_LEAP);
  const cycles =
    iterations * HCYCLES_PER_LEAP_ITERATION + years * HCYCLES_PER_REGULAR_YEAR;
  return cycles + h.period * HCYCLES_PER_HPERIOD + h.cycle;
}

function dateOfHeimatCycleNumber(hcn) {
  let cycles = hcn;
  const iterations = cDiv(cycles, HCYCLES_PER_LEAP_ITERATION);
  cycles -= iterations * HCYCLES_PER_LEAP_ITERATION;
  let years = cDiv(cycles, HCYCLES_PER_REGULAR_YEAR);
  cycles -= years * HCYCLES_PER_REGULAR_YEAR;

  if (years >= YEARS_PER_HEIMAT_LEAP) {
    years -= 1;
    cycles += HCYCLES_PER_REGULAR_YEAR;
  }

  const year = iterations * YEARS_PER_HEIMAT_LEAP + years;
  const period = cDiv(cycles, HCYCLES_PER_HPERIOD);
  const cycle = mod(cycles, HCYCLES_PER_HPERIOD);

  return { year, period, cycle };
}

function formatHeimat(h) {
  return `${pad2(h.year)}-${pad2(h.period)}-${hexCycle(h.cycle)}`;
}

// ---------------------------------------------------------------------------
// Kitezh (Mars) — integer year-aligned ratio, no float drift
// ---------------------------------------------------------------------------

function vinetaToKitezh(v, offset) {
  if (offset === undefined) offset = 0;
  let year = v.year;
  const jan1Jdn = julianDayNumber(year, 1, 1);
  const currentJdn = julianDayNumber(year, v.month, v.day);
  let daysElapsed = (currentJdn - jan1Jdn) + offset;

  let daysInYear = isVinetaLeap(year) ? 366 : 365;
  if (daysElapsed >= daysInYear) {
    daysElapsed -= daysInYear;
    year += 1;
    daysInYear = isVinetaLeap(year) ? 366 : 365;
  }

  const months = kitezhMonths(year);
  const totalSols = months.reduce((a, b) => a + b, 0);
  // Python uses floor div for non-negative values here; cDiv == floor for those.
  let solOfYear = Math.floor((daysElapsed * totalSols) / daysInYear);
  if (solOfYear >= totalSols) solOfYear = totalSols - 1;

  let remaining = solOfYear;
  for (let i = 0; i < months.length; i++) {
    if (remaining < months[i]) {
      return { year, month: i + 1, day: remaining + 1 };
    }
    remaining -= months[i];
  }
  return { year, month: 12, day: months[months.length - 1] };
}

function kitezhToVineta(k, offset) {
  if (offset === undefined) offset = 0;
  let year = k.year;
  const months = kitezhMonths(year);
  const totalSols = months.reduce((a, b) => a + b, 0);
  let solOfYear = 0;
  for (let i = 0; i < k.month - 1; i++) solOfYear += months[i];
  solOfYear += (k.day - 1) + offset;

  if (solOfYear >= totalSols) {
    solOfYear -= totalSols;
    year += 1;
  }

  const daysInYear = isVinetaLeap(year) ? 366 : 365;
  const dayOfYear = Math.floor((solOfYear * daysInYear) / totalSols);

  const jan1Jdn = julianDayNumber(year, 1, 1);
  return dateOfVinetaDayNumber(jan1Jdn + dayOfYear);
}

function formatKitezh(k) {
  return `${pad2(k.year)}/${pad2(k.month)}/${pad2(k.day)}`;
}

// ---------------------------------------------------------------------------
// Buyan
// ---------------------------------------------------------------------------

function buyanCircuitNumber(b) {
  const iterations = cDiv(b.orbit, ORBITS_PER_BUYAN_LEAP);
  const orbits = mod(b.orbit, ORBITS_PER_BUYAN_LEAP);
  const circuits =
    iterations * BCIRCUITS_PER_LEAP_ITERATION +
    orbits * BCIRCUITS_PER_REGULAR_ORBIT;
  return circuits + b.block * BCIRCUITS_PER_BLOCK + b.circuit;
}

function dateOfBuyanCircuitNumber(bcn) {
  let circuits = bcn;
  const iterations = cDiv(circuits, BCIRCUITS_PER_LEAP_ITERATION);
  circuits -= iterations * BCIRCUITS_PER_LEAP_ITERATION;
  let orbits = cDiv(circuits, BCIRCUITS_PER_REGULAR_ORBIT);
  circuits -= orbits * BCIRCUITS_PER_REGULAR_ORBIT;

  if (orbits >= ORBITS_PER_BUYAN_LEAP) {
    orbits -= 1;
    circuits += BCIRCUITS_PER_REGULAR_ORBIT;
  }

  let orbit = iterations * ORBITS_PER_BUYAN_LEAP + orbits;

  if (circuits < 0) {
    orbit -= 1;
    const borrowedIter = cDiv(orbit, ORBITS_PER_BUYAN_LEAP);
    const borrowedPos = orbit - borrowedIter * ORBITS_PER_BUYAN_LEAP;
    if (borrowedPos === ORBITS_PER_BUYAN_LEAP - 1) {
      circuits += BCIRCUITS_PER_LEAP_ORBIT;
    } else {
      circuits += BCIRCUITS_PER_REGULAR_ORBIT;
    }
  }

  let block, circuit;
  if (circuits >= 49) {
    block = 7;
    circuit = circuits - 49;
  } else {
    block = cDiv(circuits, BCIRCUITS_PER_BLOCK);
    circuit = circuits % BCIRCUITS_PER_BLOCK;
  }
  return { orbit, block, circuit };
}

function formatBuyan(b) {
  return `${pad2(b.orbit)}-${b.block}.${b.circuit}`;
}

// ---------------------------------------------------------------------------
// Svarog — rotation subdivided into 59 shifts; converts through a rate
// ---------------------------------------------------------------------------

function svarogShiftNumber(s) {
  return (s.solarDay - 1) * SSHIFTS_PER_SOLAR_DAY
    + s.rotation * SSHIFTS_PER_ROTATION
    + s.shift;
}

function dateOfSvarogShiftNumber(ssn) {
  // Python floor //,% — Math.floor + mod() keep rotation/shift non-negative pre-epoch.
  const solarDay = Math.floor(ssn / SSHIFTS_PER_SOLAR_DAY) + 1;
  const rem = mod(ssn, SSHIFTS_PER_SOLAR_DAY);
  const rotation = Math.floor(rem / SSHIFTS_PER_ROTATION);
  const shift = rem % SSHIFTS_PER_ROTATION;
  return { solarDay, rotation, shift };
}

function formatSvarog(s) {
  const rotLetter = String.fromCharCode('a'.charCodeAt(0) + s.rotation);
  return `${pad2(s.solarDay)}-${rotLetter}.${pad2(s.shift)}`;
}

// ---------------------------------------------------------------------------
// Cross-calendar
// ---------------------------------------------------------------------------

function rotfrontToVineta(r, offset) {
  if (offset === undefined) offset = 0;
  const rcn = rotfrontCycleNumber(r);
  const vdn = Math.floor(ROTFRONT_BASE_DATE + (rcn + offset) / CYCLES_PER_DAY);
  return dateOfVinetaDayNumber(vdn);
}

function vinetaToRotfront(v, offset) {
  if (offset === undefined) offset = 0;
  const days = vinetaDayNumber(v);
  const rcn = Math.floor((days - ROTFRONT_BASE_DATE + offset) * CYCLES_PER_DAY);
  return dateOfRotfrontCycleNumber(rcn);
}

function lengToVineta(l, offset) {
  if (offset === undefined) offset = 0;
  const lcn = lengCycleNumber(l) - LCYCLES_PER_REGULAR_YEAR;
  const vdn = Math.floor(LENG_BASE_DATE + (lcn + offset) / LCYCLES_PER_DAY);
  return dateOfVinetaDayNumber(vdn);
}

function vinetaToLeng(v, offset) {
  if (offset === undefined) offset = 0;
  const vdn = vinetaDayNumber(v);
  const lcn =
    LCYCLES_PER_REGULAR_YEAR +
    Math.floor((vdn - LENG_BASE_DATE + offset) * LCYCLES_PER_DAY);
  return dateOfLengCycleNumber(lcn);
}

function heimatToVineta(h, offset) {
  if (offset === undefined) offset = 0;
  const hcn = heimatCycleNumber(h) - HCYCLES_PER_REGULAR_YEAR;
  const vdn = Math.floor(HEIMAT_BASE_DATE + (hcn + offset) / HCYCLES_PER_DAY);
  return dateOfVinetaDayNumber(vdn);
}

function vinetaToHeimat(v, offset) {
  if (offset === undefined) offset = 0;
  const vdn = vinetaDayNumber(v);
  const hcn =
    HCYCLES_PER_REGULAR_YEAR +
    Math.floor((vdn - HEIMAT_BASE_DATE + offset) * HCYCLES_PER_DAY);
  return dateOfHeimatCycleNumber(hcn);
}

function buyanToVineta(b, offset) {
  if (offset === undefined) offset = 0;
  const bcn = buyanCircuitNumber(b) - BCIRCUITS_PER_REGULAR_ORBIT;
  const vdn = Math.floor(BUYAN_BASE_DATE + (bcn + offset) / BCIRCUITS_PER_DAY);
  return dateOfVinetaDayNumber(vdn);
}

function vinetaToBuyan(v, offset) {
  if (offset === undefined) offset = 0;
  const vdn = vinetaDayNumber(v);
  const bcn =
    BCIRCUITS_PER_REGULAR_ORBIT +
    Math.floor((vdn - BUYAN_BASE_DATE + offset) * BCIRCUITS_PER_DAY);
  return dateOfBuyanCircuitNumber(bcn);
}

function svarogToVineta(s, offset) {
  if (offset === undefined) offset = 0;
  const ssn = svarogShiftNumber(s);
  const vdn = Math.floor(SVAROG_BASE_DATE + (ssn + offset) / SSHIFTS_PER_DAY);
  return dateOfVinetaDayNumber(vdn);
}

function vinetaToSvarog(v, offset) {
  if (offset === undefined) offset = 0;
  const vdn = vinetaDayNumber(v);
  const ssn = Math.floor((vdn - SVAROG_BASE_DATE + offset) * SSHIFTS_PER_DAY);
  return dateOfSvarogShiftNumber(ssn);
}

// ---------------------------------------------------------------------------
// Penrose
// ---------------------------------------------------------------------------

const PENROSE_ANCHOR_RCN = rotfrontCycleNumber(
  vinetaToRotfront({ year: 84, month: 12, day: 20 }, 0)
);

function penroseCycleToRotfront(cycle) {
  return dateOfRotfrontCycleNumber(PENROSE_ANCHOR_RCN + cycle - 3000);
}

function rotfrontToPenroseCycle(r) {
  return 3000 + rotfrontCycleNumber(r) - PENROSE_ANCHOR_RCN;
}

function penroseCycleToVineta(cycle) {
  return rotfrontToVineta(penroseCycleToRotfront(cycle), 0);
}

// ---------------------------------------------------------------------------
// Server reference date & age
// ---------------------------------------------------------------------------

const SERVER_YEAR_OFFSET = 2026 - 78; // 1948

function todaysServerDate() {
  const t = new Date();
  return {
    year: t.getFullYear() - SERVER_YEAR_OFFSET,
    month: t.getMonth() + 1,
    day: t.getDate(),
  };
}

function daysInVinetaMonth(year, month) {
  if ([1, 3, 5, 7, 8, 10, 12].includes(month)) return 31;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return isVinetaLeap(year) ? 29 : 28;
}

function vinetaAge(birth, reference) {
  const birthJdn = vinetaDayNumber(birth);
  const refJdn = vinetaDayNumber(reference);
  const totalDays = refJdn - birthJdn;

  let fromD, toD;
  if (totalDays >= 0) {
    fromD = birth; toD = reference;
  } else {
    fromD = reference; toD = birth;
  }

  let years = toD.year - fromD.year;
  let months = toD.month - fromD.month;
  let days = toD.day - fromD.day;

  if (days < 0) {
    months -= 1;
    let prevMonth = toD.month - 1;
    let prevYear = toD.year;
    if (prevMonth === 0) { prevMonth = 12; prevYear -= 1; }
    days += daysInVinetaMonth(prevYear, prevMonth);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days, totalDays };
}

function formatAge(birth, reference) {
  const { years, months, days, totalDays } = vinetaAge(birth, reference);
  if (totalDays === 0) return '0 days (current reference date)';

  const parts = [];
  if (years) parts.push(`${years} year${years !== 1 ? 's' : ''}`);
  if (months) parts.push(`${months} month${months !== 1 ? 's' : ''}`);
  if (days || parts.length === 0) parts.push(`${days} day${days !== 1 ? 's' : ''}`);
  const ageStr = parts.join(', ');

  const absTotal = Math.abs(totalDays);
  const refStr = formatVineta(reference);
  if (totalDays > 0) return `${ageStr} (${absTotal} days as of ${refStr})`;
  return `${ageStr} in the future (${absTotal} days from ${refStr})`;
}

// ---------------------------------------------------------------------------
// Generic to-Vineta dispatch
// ---------------------------------------------------------------------------

function toVineta(dateType, parsed) {
  switch (dateType) {
    case 'vineta':   return parsed;
    case 'rotfront': return rotfrontToVineta(parsed, 0);
    case 'leng':     return lengToVineta(parsed, 0);
    case 'heimat':   return heimatToVineta(parsed, 0);
    case 'kitezh':   return kitezhToVineta(parsed, 0);
    case 'buyan':    return buyanToVineta(parsed, 0);
    case 'svarog':   return svarogToVineta(parsed, 0);
    case 'penrose':  return penroseCycleToVineta(parsed);
    default:         return null;
  }
}

// ---------------------------------------------------------------------------
// Date arithmetic
// ---------------------------------------------------------------------------

function vinetaAddDays(v, days) {
  return dateOfVinetaDayNumber(vinetaDayNumber(v) + days);
}

function vinetaAddMonths(v, months) {
  const total = v.month - 1 + months;
  // Python uses floor div here — Math.floor is correct for negatives.
  const newYear = v.year + Math.floor(total / 12);
  const newMonth = mod(total, 12) + 1;
  const maxDay = daysInVinetaMonth(newYear, newMonth);
  return { year: newYear, month: newMonth, day: Math.min(v.day, maxDay) };
}

function vinetaAddYears(v, years) {
  const newYear = v.year + years;
  let newDay = v.day;
  if (v.month === 2 && newDay === 29 && !isVinetaLeap(newYear)) newDay = 28;
  return { year: newYear, month: v.month, day: newDay };
}

// ---------------------------------------------------------------------------
// String parsing
// ---------------------------------------------------------------------------

function parseVineta(s) {
  const parts = s.split('/');
  if (parts.length !== 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  if (!/^-?\d+$/.test(parts[0]) || !/^-?\d+$/.test(parts[1]) || !/^-?\d+$/.test(parts[2])) return null;
  return { year: y, month: m, day: d };
}

function parseRotfront(s) {
  let negative = false;
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  if (!s.includes('.')) return null;
  const i = s.indexOf('.');
  const seasonStr = s.slice(0, i);
  const rest = s.slice(i + 1);
  if (!rest) return null;
  const last = rest[rest.length - 1];
  if (!'abcd'.includes(last)) return null;
  const cycle = last.charCodeAt(0) - 'a'.charCodeAt(0);
  const periodStr = rest.slice(0, -1);
  if (!/^-?\d+$/.test(seasonStr) || !/^-?\d+$/.test(periodStr)) return null;
  let season = parseInt(seasonStr, 10);
  const period = parseInt(periodStr, 10);
  if (negative) season = -1 - season; // negative-zero quirk
  return { season, period, cycle };
}

function parseLeng(s) {
  const parts = s.split('-');
  if (parts.length !== 3) return null;
  if (!/^-?\d+$/.test(parts[0]) || !/^-?\d+$/.test(parts[1])) return null;
  if (!/^[0-9a-fA-F]+$/.test(parts[2])) return null;
  return {
    year: parseInt(parts[0], 10),
    period: parseInt(parts[1], 10),
    cycle: parseInt(parts[2], 16),
  };
}

function parseBuyan(s) {
  if (!s.includes('-') || !s.includes('.')) return null;
  const i = s.indexOf('-');
  const orbitStr = s.slice(0, i);
  const rest = s.slice(i + 1);
  if (!rest.includes('.')) return null;
  const j = rest.indexOf('.');
  const blockStr = rest.slice(0, j);
  const circuitStr = rest.slice(j + 1);
  if (!/^-?\d+$/.test(orbitStr) || !/^-?\d+$/.test(blockStr) || !/^-?\d+$/.test(circuitStr)) return null;
  return {
    orbit: parseInt(orbitStr, 10),
    block: parseInt(blockStr, 10),
    circuit: parseInt(circuitStr, 10),
  };
}

function parseSvarog(s) {
  // SD-r.SH, rotation a-c. Split from the right so a negative solar day parses.
  if (!s.includes('-') || !s.includes('.')) return null;
  const dot = s.lastIndexOf('.');
  const shiftStr = s.slice(dot + 1);
  const head = s.slice(0, dot);
  const dash = head.lastIndexOf('-');
  if (dash <= 0) return null;
  const sdStr = head.slice(0, dash);
  const rotStr = head.slice(dash + 1).trim().toLowerCase();
  let rotation;
  if (rotStr.length === 1 && 'abc'.includes(rotStr)) {
    rotation = rotStr.charCodeAt(0) - 'a'.charCodeAt(0);
  } else if (/^-?\d+$/.test(rotStr)) {
    rotation = parseInt(rotStr, 10);
  } else {
    return null;
  }
  if (rotation < 0 || rotation > 2) return null;
  if (!/^-?\d+$/.test(sdStr) || !/^-?\d+$/.test(shiftStr)) return null;
  return { solarDay: parseInt(sdStr, 10), rotation, shift: parseInt(shiftStr, 10) };
}

function autoParse(input) {
  const s = String(input).trim();
  const sLower = s.toLowerCase();

  if (sLower.startsWith('h:') || sLower.startsWith('heimat:')) {
    const rest = s.slice(s.indexOf(':') + 1).trim();
    const parsed = parseLeng(rest);
    if (parsed) return ['heimat', parsed];
  }
  if (sLower.startsWith('k:') || sLower.startsWith('kitezh:')) {
    const rest = s.slice(s.indexOf(':') + 1).trim();
    const parsed = parseVineta(rest);
    if (parsed) return ['kitezh', parsed];
  }
  if (sLower.startsWith('b:') || sLower.startsWith('buyan:')) {
    const rest = s.slice(s.indexOf(':') + 1).trim();
    const parsed = parseBuyan(rest);
    if (parsed) return ['buyan', parsed];
  }
  if (sLower.startsWith('s:') || sLower.startsWith('svarog:')) {
    const rest = s.slice(s.indexOf(':') + 1).trim();
    const parsed = parseSvarog(rest);
    if (parsed) return ['svarog', parsed];
  }

  if (s.includes('/')) {
    const p = parseVineta(s);
    if (p) return ['vineta', p];
  }
  if (s.includes('.') && 'abcd'.includes(s[s.length - 1])) {
    const p = parseRotfront(s);
    if (p) return ['rotfront', p];
  }
  if (s.includes('-') && s.includes('.') && !s.startsWith('-')) {
    const p = parseBuyan(s);
    if (p) return ['buyan', p];
  }
  if (s.includes('-') && !s.startsWith('-')) {
    const p = parseLeng(s);
    if (p) return ['leng', p];
  }
  if (s.startsWith('-') && s.includes('.')) {
    const p = parseRotfront(s);
    if (p) return ['rotfront', p];
  }
  if (/^-?\d+$/.test(s)) {
    return ['penrose', parseInt(s, 10)];
  }
  return [null, null];
}

// ---------------------------------------------------------------------------
// Display: full conversion with canon hints. Returns an array of {label, text}
// rows (or a string heading for the first row) so the UI can render however
// it wants. Mirrors convert_and_display() in the Python script.
// ---------------------------------------------------------------------------

function rangeStr(s1, s2) {
  return s1 === s2 ? s1 : `${s1} ~ ${s2}`;
}

// Compact PKZ date (the DDDDDD part) for a date dict in `planet`'s calendar.
function compactDate(planet, d) {
  if (planet === 'V' || planet === 'K') {
    return `${pad2(d.year)}${pad2(d.month)}${pad2(d.day)}`;
  }
  if (planet === 'R') {
    const letter = String.fromCharCode(97 + d.cycle);
    if (d.season < 0) {
      return `(-${pad2(Math.abs(d.season + 1))}${pad2(d.period)}${letter})`;
    }
    return `${pad2(d.season)}${pad2(d.period)}${letter}`;
  }
  if (planet === 'L' || planet === 'H') {
    return `${pad2(d.year)}${pad2(d.period)}${d.cycle.toString(16).toUpperCase()}`;
  }
  if (planet === 'B') {
    return `${pad3(d.orbit)}${d.block}${d.circuit}`;
  }
  if (planet === 'S') {
    const letter = String.fromCharCode(97 + d.rotation);
    return `${pad3(d.solarDay)}${letter}${pad2(d.shift)}`;
  }
  return null;
}

// 'P-DDDDDD' PKZ suffix: planet code plus the compact birthdate.
function pkzTail(planet, d) {
  return `${planet}-${compactDate(planet, d)}`;
}

function formatLine(label, lowerStr, upperStr, opts, showHints) {
  // opts: { canon?: 'upper'|'lower', canonValue?: string, pkz?: string }
  const row = { label, text: rangeStr(lowerStr, upperStr) };
  if (showHints && lowerStr !== upperStr && opts) {
    if (opts.canonValue !== undefined && opts.canonValue !== null) {
      row.hint = `canon: ${opts.canonValue}`;
    } else if (opts.canon === 'upper' || opts.canon === 'lower') {
      row.hint = `canon: ${opts.canon}, ${opts.canon === 'upper' ? upperStr : lowerStr}`;
    }
  }
  // PKZ tail shows even when the range collapses or hints are off.
  if (opts && opts.pkz) row.pkz = opts.pkz;
  return row;
}

function buyanPair(v1, v2) {
  return [formatBuyan(vinetaToBuyan(v1, 0)), formatBuyan(vinetaToBuyan(v2, 1))];
}

function kitezhPair(v1, v2) {
  return [formatKitezh(vinetaToKitezh(v1, 0)), formatKitezh(vinetaToKitezh(v2, 1))];
}

function svarogPair(v1, v2) {
  return [formatSvarog(vinetaToSvarog(v1, 0)), formatSvarog(vinetaToSvarog(v2, 1))];
}

// Convert an input string into a list of display rows.
// Returns { header: {label, text}, rows: [{label, text, hint?}, ...] }
// or { error: <string> } if parsing failed.
function convertAndDisplay(input, showHints) {
  if (showHints === undefined) showHints = true;
  const [dateType, parsed] = autoParse(input);
  if (!dateType) {
    return { error: `Could not parse: '${input}'` };
  }

  const out = { header: null, rows: [] };
  const fl = (label, lo, hi, opts) => out.rows.push(formatLine(label, lo, hi, opts, showHints));

  if (dateType === 'vineta') {
    out.header = { label: 'Vineta:', text: formatVineta(parsed), pkz: pkzTail('V', parsed) };
    const r1 = vinetaToRotfront(parsed, 0);
    const r2 = vinetaToRotfront(parsed, 1);
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canon: 'lower', pkz: pkzTail('R', r1) });
    const l1 = vinetaToLeng(parsed, 0);
    const l2 = vinetaToLeng(parsed, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canon: 'upper', pkz: pkzTail('L', l2) });
    const h1 = vinetaToHeimat(parsed, 0);
    const h2 = vinetaToHeimat(parsed, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canon: 'upper', pkz: pkzTail('H', h2) });
    const [kLo, kHi] = kitezhPair(parsed, parsed);
    fl('Kitezh:', kLo, kHi, { canon: 'upper', pkz: pkzTail('K', vinetaToKitezh(parsed, 1)) });
    const [bLo, bHi] = buyanPair(parsed, parsed);
    fl('Buyan:', bLo, bHi, { canon: 'upper', pkz: pkzTail('B', vinetaToBuyan(parsed, 1)) });
    const [sLo, sHi] = svarogPair(parsed, parsed);
    fl('Svarog:', sLo, sHi, { canon: 'upper', pkz: pkzTail('S', vinetaToSvarog(parsed, 1)) });
    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canon: 'lower' });
    return out;
  }

  if (dateType === 'rotfront') {
    out.header = { label: 'Rotfront:', text: formatRotfront(parsed), pkz: pkzTail('R', parsed) };
    out.rows.push({ label: 'Penrose:', text: `Cycle ${rotfrontToPenroseCycle(parsed)}` });
    const v1 = rotfrontToVineta(parsed, 0);
    const v2 = rotfrontToVineta(parsed, 1);
    const canonV = v2;
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'upper', pkz: pkzTail('V', canonV) });

    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });

    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });

    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });

    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });

    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });

    return out;
  }

  if (dateType === 'leng') {
    out.header = { label: 'Leng:', text: formatLeng(parsed), pkz: pkzTail('L', parsed) };
    const v1 = lengToVineta(parsed, 0);
    const v2 = lengToVineta(parsed, 1);
    const canonV = v1;
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'lower', pkz: pkzTail('V', canonV) });

    const r1 = vinetaToRotfront(v1, 0);
    const r2 = vinetaToRotfront(v2, 1);
    const canonR = vinetaToRotfront(canonV, 1);
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canonValue: formatRotfront(canonR), pkz: pkzTail('R', canonR) });

    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });

    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });

    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });

    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });

    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    const canonP = `Cycle ${rotfrontToPenroseCycle(canonR)}`;
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canonValue: canonP });
    return out;
  }

  if (dateType === 'heimat') {
    out.header = { label: 'Heimat:', text: formatHeimat(parsed), pkz: pkzTail('H', parsed) };
    const v1 = heimatToVineta(parsed, 0);
    const v2 = heimatToVineta(parsed, 1);
    const canonV = v1;
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'lower', pkz: pkzTail('V', canonV) });

    const r1 = vinetaToRotfront(v1, 0);
    const r2 = vinetaToRotfront(v2, 1);
    const canonR = vinetaToRotfront(canonV, 1);
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canonValue: formatRotfront(canonR), pkz: pkzTail('R', canonR) });

    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });

    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });

    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });

    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });

    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    const canonP = `Cycle ${rotfrontToPenroseCycle(canonR)}`;
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canonValue: canonP });
    return out;
  }

  if (dateType === 'kitezh') {
    out.header = { label: 'Kitezh:', text: formatKitezh(parsed), pkz: pkzTail('K', parsed) };
    const v1 = kitezhToVineta(parsed, 0);
    const v2 = kitezhToVineta(parsed, 1);
    const canonV = v1;
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'lower', pkz: pkzTail('V', canonV) });

    const r1 = vinetaToRotfront(v1, 0);
    const r2 = vinetaToRotfront(v2, 1);
    const canonR = vinetaToRotfront(canonV, 0); // day-aligned source -> offset=0
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canonValue: formatRotfront(canonR), pkz: pkzTail('R', canonR) });

    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });

    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });

    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });

    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });

    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    const canonP = `Cycle ${rotfrontToPenroseCycle(canonR)}`;
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canonValue: canonP });
    return out;
  }

  if (dateType === 'buyan') {
    out.header = { label: 'Buyan:', text: formatBuyan(parsed), pkz: pkzTail('B', parsed) };
    const v1 = buyanToVineta(parsed, 0);
    const v2 = buyanToVineta(parsed, 1);
    const canonV = v1;
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'lower', pkz: pkzTail('V', canonV) });

    const r1 = vinetaToRotfront(v1, 0);
    const r2 = vinetaToRotfront(v2, 1);
    const canonR = vinetaToRotfront(canonV, 0);
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canonValue: formatRotfront(canonR), pkz: pkzTail('R', canonR) });

    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });

    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });

    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });

    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });

    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    const canonP = `Cycle ${rotfrontToPenroseCycle(canonR)}`;
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canonValue: canonP });
    return out;
  }

  if (dateType === 'svarog') {
    out.header = { label: 'Svarog:', text: formatSvarog(parsed), pkz: pkzTail('S', parsed) };
    const v1 = svarogToVineta(parsed, 0);
    const v2 = svarogToVineta(parsed, 1);
    const canonV = v1; // S input: canon V is the lower bound (like K/B)
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'lower', pkz: pkzTail('V', canonV) });

    const r1 = vinetaToRotfront(v1, 0);
    const r2 = vinetaToRotfront(v2, 1);
    const canonR = vinetaToRotfront(canonV, 0);
    fl('Rotfront:', formatRotfront(r1), formatRotfront(r2), { canonValue: formatRotfront(canonR), pkz: pkzTail('R', canonR) });

    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });

    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });

    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });

    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });

    const p1 = rotfrontToPenroseCycle(r1);
    const p2 = rotfrontToPenroseCycle(r2);
    const canonP = `Cycle ${rotfrontToPenroseCycle(canonR)}`;
    fl('Penrose:', `Cycle ${p1}`, `Cycle ${p2}`, { canonValue: canonP });
    return out;
  }

  if (dateType === 'penrose') {
    const cycle = parsed;
    const r = penroseCycleToRotfront(cycle);
    const v1 = rotfrontToVineta(r, 0);
    const v2 = rotfrontToVineta(r, 1);
    const canonV = v2;
    out.header = { label: 'Penrose:', text: `Cycle ${cycle}` };
    out.rows.push({ label: 'Rotfront:', text: formatRotfront(r), pkz: pkzTail('R', r) });
    fl('Vineta:', formatVineta(v1), formatVineta(v2), { canon: 'upper', pkz: pkzTail('V', canonV) });
    const l1 = vinetaToLeng(v1, 0);
    const l2 = vinetaToLeng(v2, 1);
    const canonL = vinetaToLeng(canonV, 1);
    fl('Leng:', formatLeng(l1), formatLeng(l2), { canonValue: formatLeng(canonL), pkz: pkzTail('L', canonL) });
    const h1 = vinetaToHeimat(v1, 0);
    const h2 = vinetaToHeimat(v2, 1);
    const canonH = vinetaToHeimat(canonV, 1);
    fl('Heimat:', formatHeimat(h1), formatHeimat(h2), { canonValue: formatHeimat(canonH), pkz: pkzTail('H', canonH) });
    const [kLo, kHi] = kitezhPair(v1, v2);
    const canonK = vinetaToKitezh(canonV, 1);
    fl('Kitezh:', kLo, kHi, { canonValue: formatKitezh(canonK), pkz: pkzTail('K', canonK) });
    const [bLo, bHi] = buyanPair(v1, v2);
    const canonB = vinetaToBuyan(canonV, 1);
    fl('Buyan:', bLo, bHi, { canonValue: formatBuyan(canonB), pkz: pkzTail('B', canonB) });
    const [sLo, sHi] = svarogPair(v1, v2);
    const canonS = vinetaToSvarog(canonV, 1);
    fl('Svarog:', sLo, sHi, { canonValue: formatSvarog(canonS), pkz: pkzTail('S', canonS) });
    return out;
  }

  return { error: `Could not parse: '${input}'` };
}

// ---------------------------------------------------------------------------
// Date arithmetic parsing
// ---------------------------------------------------------------------------

const ARITHMETIC_RE = /^(.+?)\s+([+-])\s+(\d+)\s*([dwmyDWMY])$/;

function tryArithmetic(input) {
  const m = ARITHMETIC_RE.exec(String(input).trim());
  if (!m) return null;
  const dateStr = m[1].trim();
  const op = m[2];
  let n = parseInt(m[3], 10);
  const unit = m[4].toLowerCase();
  if (op === '-') n = -n;

  const [dt, parsed] = autoParse(dateStr);
  if (parsed === null) return { error: `Could not parse date: '${dateStr}'` };
  const v = toVineta(dt, parsed);
  if (!v) return { error: `Could not convert to Vineta: '${dateStr}'` };

  let result;
  if (unit === 'd') result = vinetaAddDays(v, n);
  else if (unit === 'w') result = vinetaAddDays(v, n * 7);
  else if (unit === 'm') result = vinetaAddMonths(v, n);
  else if (unit === 'y') result = vinetaAddYears(v, n);
  else return null;

  return { result: formatVineta(result) };
}

// ---------------------------------------------------------------------------
// Export to window namespace for plain-script use
// ---------------------------------------------------------------------------

window.SignalisCalendar = {
  // Helpers
  cDiv, cMod, mod,
  // Parsing
  parseVineta, parseRotfront, parseLeng, parseBuyan, parseSvarog, autoParse,
  // Formatting
  formatVineta, formatRotfront, formatLeng, formatHeimat, formatKitezh, formatBuyan, formatSvarog,
  // Conversions
  vinetaToRotfront, rotfrontToVineta,
  vinetaToLeng, lengToVineta,
  vinetaToHeimat, heimatToVineta,
  vinetaToKitezh, kitezhToVineta,
  vinetaToBuyan, buyanToVineta,
  vinetaToSvarog, svarogToVineta,
  penroseCycleToRotfront, penroseCycleToVineta, rotfrontToPenroseCycle,
  // Math primitives (PKZ uses these)
  julianDayNumber, vinetaDayNumber, dateOfVinetaDayNumber,
  // Misc
  toVineta, todaysServerDate, vinetaAddDays, vinetaAddMonths, vinetaAddYears,
  vinetaAge, formatAge, daysInVinetaMonth, isVinetaLeap,
  // Top-level UI helpers
  convertAndDisplay, tryArithmetic,
};
