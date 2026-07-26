/*
 * SIGNALIS web UI — event wiring and view rendering.
 * Loads after calendar.js + pkz.js; uses window.SignalisCalendar / SignalisPkz.
 */

(function () {
  const C = window.SignalisCalendar;
  const P = window.SignalisPkz;

  // -------------------------------------------------------------------------
  // Tab switching
  // -------------------------------------------------------------------------
  const tabs = document.querySelectorAll('.tab');
  const panes = document.querySelectorAll('.tab-content');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const id = tab.dataset.tab;
      tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === id));
      panes.forEach(p => p.classList.toggle('active', p.id === `tab-${id}`));
    });
  });

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === 'class') e.className = attrs[k];
        else if (k === 'text') e.textContent = attrs[k];
        else if (k.startsWith('on') && typeof attrs[k] === 'function') {
          e.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else {
          e.setAttribute(k, attrs[k]);
        }
      }
    }
    for (const kid of kids) {
      if (kid == null) continue;
      e.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    }
    return e;
  }

  function clearNode(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  // Render a converted display to a target node. Mirrors the Python tool's
  // formatting (right-padded labels, ranges with ~, canon hints inline).
  function renderConversion(target, out) {
    clearNode(target);
    if (out.error) {
      target.appendChild(el('div', { class: 'error', text: out.error }));
      target.appendChild(el('div', { text: '' }));
      target.appendChild(el('div', { class: 'help', text: 'Formats:' }));
      [
        'Vineta:   YY/MM/DD     e.g. 84/12/20',
        'Rotfront: S.Pc         e.g. 18.6a or -6.20a',
        'Leng:     YY-PP-C      e.g. 59-21-D (cycle in hex)',
        'Heimat:   h:YY-PP-C    e.g. h:59-21-3',
        'Kitezh:   k:YY/MM/DD   e.g. k:52/07/02',
        'Buyan:    OO-B.C       e.g. b:14-3.5 or 14-3.5',
        'Svarog:   s:SD-r.SH    e.g. s:161-c.05 (rotation a/b/c)',
        'Penrose:  <number>     e.g. 3000',
      ].forEach(t => target.appendChild(el('div', { class: 'help', text: '  ' + t })));
      return;
    }
    if (out.header) appendConvLine(target, out.header, true);
    for (const r of out.rows) appendConvLine(target, r, false);
  }

  // A stacked conversion block: date line, then the canon value and PKZ
  // segment each on their own indented line, with spacing between entries.
  function appendConvLine(target, item, isHeader) {
    const entry = el('div', { class: isHeader ? 'conv-entry conv-header' : 'conv-entry' });
    entry.appendChild(el('div', { class: 'conv-date', text: `  ${labelPad(item.label)} ${item.text}` }));
    if (item.hint) {
      entry.appendChild(el('div', { class: 'conv-sub' },
        '            ', el('span', { class: 'hint', text: item.hint })));
    }
    if (item.pkz) {
      entry.appendChild(el('div', { class: 'conv-sub' },
        '            ', el('span', { class: 'pkz-tag' },
          el('span', { class: 'pkz-key', text: 'PKZ ' }), item.pkz)));
    }
    target.appendChild(entry);
  }

  function labelPad(label) {
    // Match Python's `{label:<9}` left-justify in a 9-wide field.
    return (label + '         ').slice(0, 9);
  }

  // -------------------------------------------------------------------------
  // CONVERT tab
  // -------------------------------------------------------------------------
  const convInput = document.getElementById('conv-input');
  const convOut = document.getElementById('conv-out');
  const convHints = document.getElementById('conv-hints');

  function runConvert() {
    const txt = convInput.value.trim();
    if (!txt) { clearNode(convOut); return; }
    // Try arithmetic first.
    const arith = C.tryArithmetic(txt);
    if (arith && arith.error) {
      renderConversion(convOut, { error: arith.error });
      return;
    }
    if (arith && arith.result) {
      clearNode(convOut);
      convOut.appendChild(el('div', { class: 'header', text: `  ${txt}` }));
      const out = C.convertAndDisplay(arith.result, convHints.checked);
      renderConversion(_appendBelow(convOut), out);
      return;
    }
    const out = C.convertAndDisplay(txt, convHints.checked);
    renderConversion(convOut, out);
  }

  function _appendBelow(target) {
    // Returns a child node we can fill, to keep header + body separated.
    const sub = el('div');
    target.appendChild(el('div', { text: '' }));
    target.appendChild(sub);
    return sub;
  }

  document.getElementById('conv-go').addEventListener('click', runConvert);
  convInput.addEventListener('keydown', e => { if (e.key === 'Enter') runConvert(); });
  convHints.addEventListener('change', () => { if (convInput.value.trim()) runConvert(); });
  document.getElementById('conv-today').addEventListener('click', () => {
    const t = C.todaysServerDate();
    convInput.value = C.formatVineta(t);
    runConvert();
  });
  document.getElementById('conv-clear').addEventListener('click', () => {
    convInput.value = '';
    clearNode(convOut);
    convInput.focus();
  });

  // -------------------------------------------------------------------------
  // AGE tab
  // -------------------------------------------------------------------------
  const ageFrom = document.getElementById('age-from');
  const ageTo = document.getElementById('age-to');
  const ageOut = document.getElementById('age-out');

  function parseDateInput(s) {
    const v = String(s).trim();
    if (!v) return null;
    if (v.toLowerCase() === 'today') return C.todaysServerDate();
    const [t, parsed] = C.autoParse(v);
    if (parsed === null) return null;
    return C.toVineta(t, parsed);
  }

  function runAge() {
    clearNode(ageOut);
    const fromV = parseDateInput(ageFrom.value);
    if (!fromV) {
      ageOut.appendChild(el('div', { class: 'error', text: `Could not parse 'from' date: '${ageFrom.value}'` }));
      return;
    }
    let toV;
    if (!ageTo.value.trim()) {
      toV = C.todaysServerDate();
    } else {
      toV = parseDateInput(ageTo.value);
      if (!toV) {
        ageOut.appendChild(el('div', { class: 'error', text: `Could not parse 'to' date: '${ageTo.value}'` }));
        return;
      }
    }

    // Auto-sort older -> newer to match the Python tool's 'age <d1> <d2>'.
    let a = fromV, b = toV;
    if (C.vinetaDayNumber(a) > C.vinetaDayNumber(b)) { [a, b] = [b, a]; }

    ageOut.appendChild(el('div', { text: `  From: ${C.formatVineta(a)}` }));
    ageOut.appendChild(el('div', { text: `  To:   ${C.formatVineta(b)}` }));
    ageOut.appendChild(el('div', { text: `  Age:  ${C.formatAge(a, b)}` }));
  }

  document.getElementById('age-go').addEventListener('click', runAge);
  document.getElementById('age-today').addEventListener('click', () => {
    ageTo.value = C.formatVineta(C.todaysServerDate());
    runAge();
  });
  [ageFrom, ageTo].forEach(inp => {
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') runAge(); });
  });

  // -------------------------------------------------------------------------
  // ARITHMETIC tab
  // -------------------------------------------------------------------------
  const arithInput = document.getElementById('arith-input');
  const arithOut = document.getElementById('arith-out');
  const arithHints = document.getElementById('arith-hints');

  function runArith() {
    clearNode(arithOut);
    const txt = arithInput.value.trim();
    if (!txt) return;
    const r = C.tryArithmetic(txt);
    if (!r) {
      arithOut.appendChild(el('div', { class: 'error', text: 'Not a recognised arithmetic expression.' }));
      arithOut.appendChild(el('div', { class: 'help', text: 'Example: 84/12/20 + 30d' }));
      return;
    }
    if (r.error) {
      arithOut.appendChild(el('div', { class: 'error', text: r.error }));
      return;
    }
    arithOut.appendChild(el('div', { class: 'header', text: `  ${txt}` }));
    arithOut.appendChild(el('div', { text: '' }));
    const out = C.convertAndDisplay(r.result, arithHints.checked);
    renderConversion(_appendBelow(arithOut), out);
  }

  document.getElementById('arith-go').addEventListener('click', runArith);
  document.getElementById('arith-clear').addEventListener('click', () => {
    arithInput.value = '';
    clearNode(arithOut);
    arithInput.focus();
  });
  arithInput.addEventListener('keydown', e => { if (e.key === 'Enter') runArith(); });
  arithHints.addEventListener('change', () => { if (arithInput.value.trim()) runArith(); });

  // -------------------------------------------------------------------------
  // PKZ GENERATE tab
  // -------------------------------------------------------------------------
  const pkzName = document.getElementById('pkz-name');
  const pkzPlanet = document.getElementById('pkz-planet');
  const pkzDate = document.getElementById('pkz-date');
  const pkzAltsWrap = document.getElementById('pkz-alts-wrap');
  const pkzOverride = document.getElementById('pkz-override');
  const pkzResult = document.getElementById('pkz-result');

  let pkzChosenPrefix = null;

  function runPropose() {
    clearNode(pkzAltsWrap);
    clearNode(pkzResult);
    pkzChosenPrefix = null;
    let first, last;
    try {
      [first, last] = P.splitName(pkzName.value);
    } catch (e) {
      pkzAltsWrap.appendChild(el('div', { class: 'error', text: e.message }));
      return;
    }
    const planet = pkzPlanet.value;
    const dateStr = pkzDate.value.trim();

    // Encode the date part first so it appears in the output before the prefix proposals.
    let encodedDate = null;
    try {
      if (dateStr) {
        const vdate = P.parseVinetan(dateStr);
        encodedDate = P.encodePkzDate(planet, vdate);
        pkzAltsWrap.appendChild(el('div', { text: `  Date (-> ${P.PLANET_NAMES[planet]}): ${encodedDate}` }));
      } else {
        pkzAltsWrap.appendChild(el('div', { class: 'help', text: '  (Enter a date to see date encoding.)' }));
      }
    } catch (e) {
      pkzAltsWrap.appendChild(el('div', { class: 'error', text: e.message }));
    }

    // Full-canon short-circuit: if user entered a known canon record, show it.
    if (dateStr) {
      const fullCanon = P.lookupCanonicalFull(first, last, planet, dateStr);
      if (fullCanon) {
        pkzAltsWrap.appendChild(el('div', { text: '' }));
        pkzAltsWrap.appendChild(el('div', { class: 'header', text: `  ${first} ${last} matches the canonical record:` }));
        pkzAltsWrap.appendChild(el('div', { text: `  ${fullCanon}` }));
        pkzChosenPrefix = fullCanon.split('-')[0];
        pkzOverride.value = '';
        return;
      }
    }

    // If the name+planet match a Medical-Database entry, use the canonical prefix.
    const canonPrefix = P.lookupCanonicalPrefix(first, last, planet);
    pkzAltsWrap.appendChild(el('div', { text: '' }));
    pkzAltsWrap.appendChild(el('div', { class: 'header', text: '  LNMFNM proposals:' }));

    if (canonPrefix) {
      const wrap = el('div', { class: 'alts-grid' });
      const r = el('input', { type: 'radio', name: 'pkz-alt', id: 'pkz-alt-canon', value: canonPrefix, checked: 'checked' });
      r.addEventListener('change', () => { pkzChosenPrefix = canonPrefix; });
      wrap.appendChild(r);
      wrap.appendChild(el('label', { for: 'pkz-alt-canon' },
        el('span', { class: 'alt-prefix', text: canonPrefix }),
        ' — ',
        el('span', { class: 'alt-label', text: 'canonical (from Medical Database)' })
      ));
      pkzAltsWrap.appendChild(wrap);
      pkzChosenPrefix = canonPrefix;
      return;
    }

    const alts = P.proposeAlternatives(first, last);
    if (!alts.length) {
      pkzAltsWrap.appendChild(el('div', { class: 'error', text: 'No prefix proposals could be generated.' }));
      return;
    }
    const wrap = el('div', { class: 'alts-grid' });
    alts.forEach((a, i) => {
      const id = `pkz-alt-${i}`;
      const r = el('input', {
        type: 'radio',
        name: 'pkz-alt',
        id,
        value: a.prefix,
      });
      if (i === 0) { r.setAttribute('checked', 'checked'); pkzChosenPrefix = a.prefix; }
      r.addEventListener('change', () => { pkzChosenPrefix = a.prefix; });
      wrap.appendChild(r);
      wrap.appendChild(el('label', { for: id },
        el('span', { class: 'alt-prefix', text: a.prefix }),
        ' — ',
        el('span', { class: 'alt-label', text: a.label + (i === 0 ? ' (default)' : '') })
      ));
    });
    pkzAltsWrap.appendChild(wrap);
  }

  function runBuild() {
    clearNode(pkzResult);
    let first, last;
    try {
      [first, last] = P.splitName(pkzName.value);
    } catch (e) {
      pkzResult.appendChild(el('div', { class: 'error', text: e.message }));
      return;
    }
    const planet = pkzPlanet.value;
    const dateStr = pkzDate.value.trim();
    if (!dateStr) {
      pkzResult.appendChild(el('div', { class: 'error', text: 'Please enter a Vinetan birthdate (YY/MM/DD).' }));
      return;
    }
    const override = pkzOverride.value.trim();
    try {
      const pkz = P.generatePkz(first, last, planet, dateStr, override || (pkzChosenPrefix || null));
      pkzResult.appendChild(el('div', { class: 'header', text: `  PKZ: ${pkz}` }));
    } catch (e) {
      pkzResult.appendChild(el('div', { class: 'error', text: e.message }));
    }
  }

  document.getElementById('pkz-propose').addEventListener('click', runPropose);
  document.getElementById('pkz-build').addEventListener('click', runBuild);
  document.getElementById('pkz-clear').addEventListener('click', () => {
    pkzName.value = '';
    pkzDate.value = '';
    pkzOverride.value = '';
    clearNode(pkzAltsWrap);
    clearNode(pkzResult);
    pkzChosenPrefix = null;
  });


  // -------------------------------------------------------------------------
  // Initial focus
  // -------------------------------------------------------------------------
  convInput.focus();
})();
