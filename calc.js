/*
  Krëato quote calculator: shared logic for the sales view (index.html)
  and the owner view (owner.html). Plain JS, no build step.
  Exposes window.Kreato.
*/
(function (global) {
  'use strict';

  /* ---------- Defaults (used if rates.json can't be loaded) ---------- */
  var DEFAULT_RATES = {
    version: 1,
    currency: 'INR',
    teamPay: {
      post: { static: 500, motion: 500 },
      carousel: { static: 800, motion: 1200 },
      reel: 550,
      prep: 100
    },
    // 'worst' = cost each format at the higher of its static/motion pay (client price is the same for both)
    costBasis: 'worst',
    photography: { mode: 'piece', perPiece: 1100, perHour: 1100, hoursPerSession: 2, piecesPerSession: 6 },
    directionMonthly: 8000,
    tools: [
      { name: 'ChatGPT Plus', cost: 2000 },
      { name: 'Claude Max', cost: 8500 },
      { name: 'Canva', cost: 500 },
      { name: 'Google Workspace', cost: 150 },
      { name: 'SIM + domain', cost: 400 }
    ],
    plannedPiecesPerMonth: 40,
    commissionRate: 0.10,
    minMonthly: 20000,
    minMargin: 0.30,
    roundTo: 500,
    suggestedMultiplier: 1.35,
    maxMultiplier: 1.6,
    terms: [3, 6, 12],
    minTerm: 3,
    upfront: {
      '3': { bonusPieces: 1, discount: 0 },
      '6': { bonusPieces: 0, discount: 0.05 },
      '12': { bonusPieces: 0, discount: 0.08 }
    },
    capacity: { people: 4, piecesPerPerson: 5, committedPieces: 0 },
    categories: ['Food & beverage', 'Fashion & apparel', 'Beauty & wellness', 'Hospitality', 'Real estate',
      'Retail / D2C', 'Education', 'Healthcare', 'Tech / SaaS', 'Other'],
    salesTeam: [],
    sheetUrl: '',
    // SHA-256 of the default owner passphrase "kreato-owner". Change it in the owner view.
    ownerPassHash: 'a0e99aa73e669907423dceb54fe8e0d3d26db4f7106697e322d44b1b1638fbee'
  };

  var SIGNALS = [
    ['established', 'Established brand, active on several platforms'],
    ['premium', 'Premium pricing'],
    ['shoot', 'Shoot needed'],
    ['deadline', 'Tight deadline']
  ];

  var DELIVERABLES = [
    ['post', 'Posts (static or motion)'],
    ['carousel', 'Carousels (static or motion)'],
    ['reel', 'Reels'],
    ['photo', 'Photography pieces'],
    ['prep', 'Photo prep pieces']
  ];

  /* ---------- Helpers ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function merge(base, over) {
    var out = clone(base);
    if (!isObj(over)) return out;
    Object.keys(over).forEach(function (k) {
      if (isObj(out[k]) && isObj(over[k])) out[k] = merge(out[k], over[k]);
      else out[k] = clone(over[k]);
    });
    return out;
  }
  function mergeRates(data) { return merge(DEFAULT_RATES, data); }
  function toNum(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function toCount(v) { var n = Math.floor(toNum(v)); return n > 0 ? n : 0; }
  function roundUp(x, step) { step = step > 0 ? step : 1; return Math.ceil(x / step - 1e-9) * step; }
  function inr(n) {
    n = Math.round(toNum(n));
    var s = Math.abs(n).toLocaleString('en-IN');
    return (n < 0 ? '−₹' : '₹') + s;
  }
  function pct(x) { return (Math.round(toNum(x) * 1000) / 10) + '%'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function termList(r) {
    var minTerm = toCount(r.minTerm) || 1;
    var seen = {};
    return (r.terms || []).map(toCount).filter(function (t) {
      if (t < minTerm || seen[t]) return false;
      seen[t] = true; return true;
    }).sort(function (a, b) { return a - b; });
  }

  async function sha256(text) {
    if (!global.crypto || !global.crypto.subtle) return null;
    var buf = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  async function loadRates() {
    try {
      var res = await fetch('rates.json?v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      return { rates: mergeRates(data), source: 'file' };
    } catch (err) {
      return { rates: clone(DEFAULT_RATES), source: 'defaults', error: String(err) };
    }
  }

  /* ---------- Core calculation ---------- */
  function calculate(r, inp) {
    inp = inp || {};
    var tp = r.teamPay || {};
    var q = function (k) { return toCount(inp[k]); };

    var basis = r.costBasis === 'static' ? 'static' : 'worst';
    var payOf = function (v) {
      if (!isObj(v)) return { rate: toNum(v), note: '' };
      var st = toNum(v.static), mo = toNum(v.motion);
      if (basis === 'static') return { rate: st, note: 'static rate' };
      return { rate: Math.max(st, mo), note: mo >= st ? 'motion rate' : 'static rate' };
    };
    var lines = [
      ['post', 'Posts', tp.post],
      ['carousel', 'Carousels', tp.carousel],
      ['reel', 'Reels', tp.reel],
      ['prep', 'Photo prep', tp.prep]
    ].map(function (x) {
      var qty = q(x[0]), pay = payOf(x[2]);
      return { key: x[0], label: x[1], qty: qty, rate: pay.rate, note: pay.note, amount: qty * pay.rate };
    });
    var teamCost = lines.reduce(function (s, l) { return s + l.amount; }, 0);
    var pieces = q('post') + q('carousel') + q('reel');

    // Photography
    var ph = r.photography || {};
    var photoQty = q('photo');
    var photoCost = 0, photoDetail = '', sessions = 0;
    if (ph.mode === 'session') {
      var pps = Math.max(1, toCount(ph.piecesPerSession) || 1);
      var hrs = toNum(ph.hoursPerSession);
      sessions = photoQty ? Math.ceil(photoQty / pps) : 0;
      photoCost = sessions * hrs * toNum(ph.perHour);
      photoDetail = sessions + ' session' + (sessions === 1 ? '' : 's') + ' × ' + hrs + ' h × ' + inr(ph.perHour);
    } else {
      photoCost = photoQty * toNum(ph.perPiece);
      photoDetail = photoQty + ' × ' + inr(ph.perPiece);
    }

    // Tools + direction
    var toolsTotal = (r.tools || []).reduce(function (s, t) { return s + toNum(t.cost); }, 0);
    var planned = Math.max(1, toNum(r.plannedPiecesPerMonth) || 1);
    var toolPerPiece = toolsTotal / planned;
    var toolsShare = toolPerPiece * pieces;
    var direction = toNum(r.directionMonthly);
    var costs = teamCost + photoCost + toolsShare + direction;

    // Floor / suggested / max
    var commissionOn = !!inp.commissionOn;
    var cRate = commissionOn ? toNum(r.commissionRate) : 0;
    var mRate = toNum(r.minMargin);
    var step = toNum(r.roundTo) || 500;
    var denom = 1 - cRate - mRate;
    var denomBad = denom <= 0.01;
    if (denomBad) denom = 0.01;
    var floorRaw = costs / denom;
    var floor = roundUp(Math.max(floorRaw, toNum(r.minMonthly)), step);
    var suggested = roundUp(floor * (toNum(r.suggestedMultiplier) || 1), step);
    var max = Math.max(suggested, roundUp(floor * (toNum(r.maxMultiplier) || 1), step));

    var sig = inp.signals || {};
    var signalCount = SIGNALS.filter(function (s) { return !!sig[s[0]]; }).length;
    var recommended = roundUp(suggested + (max - suggested) * signalCount / SIGNALS.length, step);

    var quoted = toNum(inp.quoted);
    var priceIsQuoted = quoted > 0;
    var price = priceIsQuoted ? quoted : recommended;
    var commission = price * cRate;
    var profit = price - costs - commission;
    var margin = price > 0 ? profit / price : 0;

    // Terms
    var perPieceValue = pieces > 0 ? price / pieces : 0;
    var bonusCostPerPiece = payOf(tp.post).rate + toolPerPiece;
    var terms = termList(r).map(function (t) {
      var deal = (r.upfront || {})[String(t)] || {};
      var d = toNum(deal.discount);
      var bonus = toCount(deal.bonusPieces);
      var listTotal = price * t;
      var discountAmt = Math.round(listTotal * d);
      var upfrontTotal = listTotal - discountAmt;
      return {
        months: t, listTotal: listTotal, discount: d, discountAmt: discountAmt,
        upfrontTotal: upfrontTotal, upfrontMonthly: upfrontTotal / t,
        bonusPieces: bonus, bonusValue: bonus * perPieceValue, hasDeal: d > 0 || bonus > 0
      };
    });
    var selMonths = toCount(inp.term);
    var sel = terms.filter(function (x) { return x.months === selMonths; })[0] || terms[0] || null;
    var upfront = !!inp.upfront;
    var term = null;
    if (sel) {
      var paid = upfront ? sel.upfrontTotal : sel.listTotal;
      var bonusPieces = upfront ? sel.bonusPieces : 0;
      var bonusCost = bonusPieces * bonusCostPerPiece;
      var termCommission = paid * cRate;
      var termCosts = costs * sel.months + bonusCost;
      var termProfit = paid - termCosts - termCommission;
      term = {
        months: sel.months, upfront: upfront, paid: paid, effectiveMonthly: paid / sel.months,
        savings: upfront ? sel.discountAmt : 0, discount: upfront ? sel.discount : 0,
        bonusPieces: bonusPieces, bonusValue: upfront ? sel.bonusValue : 0, bonusCost: bonusCost,
        termCommission: termCommission, termCosts: termCosts, termProfit: termProfit,
        termMargin: paid > 0 ? termProfit / paid : 0
      };
    }

    // Capacity
    var cap = r.capacity || {};
    var ppp = Math.max(1, toNum(cap.piecesPerPerson) || 1);
    var capacity = toNum(cap.people) * ppp;
    var committed = toCount(cap.committedPieces);
    var load = pieces + committed;
    var extraPeople = load > capacity ? Math.ceil((load - capacity) / ppp) : 0;

    // Warnings (never show % savings to sales; rupees only)
    var warnings = [];
    if (denomBad) warnings.push({ level: 'danger', text: 'Commission plus minimum margin adds up to 100% or more, so the floor cannot be worked out. Fix the pricing rules.' });
    if (pieces === 0) warnings.push({ level: 'info', text: 'Add at least one post, carousel or reel to price this quote.' });
    if (priceIsQuoted && quoted < floor) {
      warnings.push({ level: 'danger', text: 'Quoted ' + inr(quoted) + ' is below the floor of ' + inr(floor) + '. Do not send this price.' });
    }
    if (term && upfront && term.discount > 0 && term.effectiveMonthly < floor) {
      var needed = roundUp(floor / (1 - term.discount), step);
      warnings.push({ level: 'danger', text: 'The upfront discount brings the effective monthly price to ' + inr(term.effectiveMonthly) +
        ', below the floor of ' + inr(floor) + '. Quote at least ' + inr(needed) + ' a month, or drop the upfront discount.' });
    }
    if (extraPeople > 0) {
      warnings.push({ level: 'warn', text: load + ' pieces a month (' + pieces + ' in this quote + ' + committed + ' already committed) is more than the team can make (' +
        capacity + '). This needs ' + extraPeople + ' more ' + (extraPeople === 1 ? 'person' : 'people') + '.' });
    }

    return {
      lines: lines, teamCost: teamCost, pieces: pieces,
      photoQty: photoQty, photoCost: photoCost, photoDetail: photoDetail, photoMode: ph.mode === 'session' ? 'session' : 'piece', sessions: sessions,
      toolsTotal: toolsTotal, planned: planned, toolPerPiece: toolPerPiece, toolsShare: toolsShare,
      direction: direction, costs: costs,
      commissionOn: commissionOn, commissionRate: cRate, minMargin: mRate,
      floorRaw: floorRaw, floor: floor, suggested: suggested, max: max,
      signalCount: signalCount, recommended: recommended,
      quoted: quoted, priceIsQuoted: priceIsQuoted, price: price,
      commission: commission, profit: profit, margin: margin,
      terms: terms, term: term,
      capacity: capacity, committed: committed, load: load, extraPeople: extraPeople,
      warnings: warnings
    };
  }

  /* ---------- Client-facing summary ---------- */
  function buildSummary(inp, res) {
    var parts = [];
    var add = function (n, one, many) { if (n > 0) parts.push(n + ' ' + (n === 1 ? one : many)); };
    add(toCount(inp.post), 'post', 'posts');
    add(toCount(inp.carousel), 'carousel', 'carousels');
    add(toCount(inp.reel), 'reel', 'reels');
    add(toCount(inp.photo), 'photography piece', 'photography pieces');
    var out = [];
    out.push('Krëato × ' + (inp.company || 'Proposal'));
    out.push('');
    out.push('Every month: ' + (parts.length ? parts.join(', ') : 'to be confirmed'));
    out.push('Monthly fee: ' + inr(res.price));
    if (res.term) {
      var t = res.term;
      out.push('Term: ' + t.months + ' months, ' + (t.upfront ? 'paid upfront' : 'billed monthly'));
      out.push('Total for the term: ' + inr(t.paid));
      if (t.savings > 0) out.push('You save ' + inr(t.savings) + ' by paying upfront');
      if (t.bonusPieces > 0) out.push('Includes ' + t.bonusPieces + ' bonus piece' + (t.bonusPieces === 1 ? '' : 's') +
        (t.bonusValue > 0 ? ' (worth ' + inr(t.bonusValue) + ')' : '') + ' for paying upfront');
    }
    return out.join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && global.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fall through */ }
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  async function saveQuote(url, payload) {
    // no-cors + text/plain keeps this a "simple" request, so Apps Script accepts it without CORS preflight.
    // The response is opaque: we can only know the request left the device.
    await fetch(url, {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
  }

  /* ---------- UI ---------- */
  function formHTML() {
    var steppers = DELIVERABLES.map(function (d) {
      return '<div class="stepper"><span class="stepper-label">' + d[1] + '</span>' +
        '<div class="stepper-ctl"><button type="button" class="step" data-step="-1" data-for="' + d[0] + '" aria-label="Less ' + d[1] + '">−</button>' +
        '<input name="' + d[0] + '" type="number" inputmode="numeric" min="0" step="1" value="0" aria-label="' + d[1] + '">' +
        '<button type="button" class="step" data-step="1" data-for="' + d[0] + '" aria-label="More ' + d[1] + '">+</button></div></div>';
    }).join('');
    var signals = SIGNALS.map(function (s) {
      return '<label class="check"><input type="checkbox" name="sig_' + s[0] + '"><span>' + s[1] + '</span></label>';
    }).join('');
    return '' +
      '<form class="calc-form" autocomplete="off" novalidate>' +
      '<section class="card"><h2 class="sec-title"><span class="n">01</span>Client</h2>' +
      '<label class="field"><span>Company name</span><input name="company" type="text" placeholder="Brand or company"></label>' +
      '<div class="two"><label class="field"><span>Category</span><select name="category"></select></label>' +
      '<label class="field"><span>Handled by</span><input name="handledBy" type="text" list="kz-team" placeholder="Your name"><datalist id="kz-team"></datalist></label></div>' +
      '</section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">02</span>Every month</h2>' +
      '<div class="steppers">' + steppers + '</div><p class="hint">Static and motion are priced the same for the client.</p><p class="hint" data-out="photoHint"></p></section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">03</span>Term</h2>' +
      '<div class="seg" data-terms role="radiogroup" aria-label="Term"></div>' +
      '<label class="switch"><input type="checkbox" name="upfront"><span class="track"></span><span>Paid upfront</span></label>' +
      '<label class="switch"><input type="checkbox" name="commissionOn" checked><span class="track"></span><span>Sales commission on this quote</span></label>' +
      '</section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">04</span>Brand signals</h2>' +
      '<p class="hint">Each one moves the recommended price up towards the maximum.</p><div class="checks">' + signals + '</div></section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">05</span>Your quote</h2>' +
      '<label class="field big"><span>Monthly price you are quoting (₹)</span>' +
      '<input name="quoted" type="number" inputmode="numeric" min="0" step="500" placeholder="Blank = use recommended"></label>' +
      '<button type="button" class="link" data-act="useRec">Use recommended price</button>' +
      '</section>' +
      '</form>';
  }

  function resultsHTML(owner) {
    return '' +
      '<div class="results" id="kz-results">' +
      '<div class="floor"><span class="eyebrow">Do not go below</span><div class="big" data-out="floor">—</div><span class="sub">per month</span></div>' +
      '<div class="price-grid">' +
      '<div class="price"><span>Suggested</span><b data-out="suggested">—</b></div>' +
      '<div class="price rec"><span>Recommended</span><b data-out="recommended">—</b><em data-out="signals"></em></div>' +
      '<div class="price"><span>Suggested max</span><b data-out="max">—</b></div>' +
      '</div>' +
      '<div class="row-line"><span>Commission at <i data-out="basis"></i></span><b data-out="commission">—</b></div>' +
      '<div class="warnings" data-out="warnings" aria-live="polite"></div>' +
      '<h3 class="res-title">Term totals <span class="serif">in rupees</span></h3>' +
      '<div class="terms" data-out="terms"></div>' +
      (owner ? '<div class="breakdown" data-out="breakdown"></div>' : '') +
      '<div class="actions">' +
      '<button type="button" class="btn primary" data-act="save">Save quote</button>' +
      '<button type="button" class="btn" data-act="copy">Copy summary</button>' +
      '<button type="button" class="btn ghost" data-act="reset">New quote</button>' +
      '</div>' +
      '<p class="status" data-out="status" aria-live="polite"></p>' +
      '<p class="source" data-out="source"></p>' +
      '</div>';
  }

  function mountCalculator(root, opts) {
    opts = opts || {};
    var owner = !!opts.owner;
    var getRates = opts.getRates;
    var storeKey = owner ? 'kz-form-owner' : 'kz-form';

    root.innerHTML = '<div class="layout"><div class="form-col">' + formHTML() + '</div>' +
      '<div class="results-col">' + resultsHTML(owner) + '</div></div>' +
      '<div class="sticky-bar" data-bar><div><span>Floor</span><b data-out="barFloor">—</b></div>' +
      '<div><span>Recommended</span><b data-out="barRec">—</b></div>' +
      '<button type="button" class="btn primary small" data-act="jump">Results</button></div>';

    var form = root.querySelector('form');
    var F = form.elements;
    var out = function (n) { return root.querySelector('[data-out="' + n + '"]'); };
    var last = null;

    function currentTerm() {
      var c = form.querySelector('input[name="term"]:checked');
      return c ? c.value : '';
    }

    function fillOptions() {
      var r = getRates();
      var cat = F.category, cur = cat.value;
      var cats = (r.categories || []).slice();
      if (cur && cats.indexOf(cur) === -1) cats.push(cur);
      cat.innerHTML = '<option value="">Select…</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
      cat.value = cur;
      root.querySelector('#kz-team').innerHTML = (r.salesTeam || []).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
      var seg = root.querySelector('[data-terms]');
      var curT = currentTerm();
      var ts = termList(r);
      seg.innerHTML = ts.map(function (t) {
        return '<label><input type="radio" name="term" value="' + t + '"><span>' + t + ' months</span></label>';
      }).join('');
      var pick = form.querySelector('input[name="term"][value="' + curT + '"]') || form.querySelector('input[name="term"]');
      if (pick) pick.checked = true;
      var ph = r.photography || {};
      out('photoHint').textContent = ph.mode === 'session'
        ? 'Photography is booked by session: up to ' + (toCount(ph.piecesPerSession) || 1) + ' pieces per session.'
        : '';
    }

    function readInputs() {
      var signals = {};
      SIGNALS.forEach(function (s) { signals[s[0]] = F['sig_' + s[0]].checked; });
      var d = {
        company: F.company.value.trim(), category: F.category.value, handledBy: F.handledBy.value.trim(),
        term: currentTerm(), upfront: F.upfront.checked, commissionOn: F.commissionOn.checked,
        signals: signals, quoted: F.quoted.value
      };
      DELIVERABLES.forEach(function (x) { d[x[0]] = F[x[0]].value; });
      return d;
    }

    function writeInputs(d) {
      if (!d) return;
      ['company', 'category', 'handledBy', 'quoted'].forEach(function (k) { if (d[k] != null) F[k].value = d[k]; });
      DELIVERABLES.forEach(function (x) { if (d[x[0]] != null) F[x[0]].value = d[x[0]]; });
      F.upfront.checked = !!d.upfront;
      F.commissionOn.checked = d.commissionOn !== false;
      SIGNALS.forEach(function (s) { F['sig_' + s[0]].checked = !!(d.signals && d.signals[s[0]]); });
      var t = form.querySelector('input[name="term"][value="' + d.term + '"]');
      if (t) t.checked = true;
    }

    function renderTerms(res) {
      var t = res.term;
      return res.terms.map(function (x) {
        var selected = t && t.months === x.months;
        var deal = '';
        if (x.discountAmt > 0) deal = 'Save ' + inr(x.discountAmt);
        else if (x.bonusPieces > 0) deal = '+' + x.bonusPieces + ' bonus piece' + (x.bonusPieces === 1 ? '' : 's') + (x.bonusValue > 0 ? ' (worth ' + inr(x.bonusValue) + ')' : '');
        return '<div class="term' + (selected ? ' on' : '') + '">' +
          '<div class="term-h"><b>' + x.months + ' months</b>' + (selected ? '<span class="tag">selected</span>' : '') + '</div>' +
          '<div class="term-row' + (selected && !t.upfront ? ' pick' : '') + '"><span>Monthly billing</span><b>' + inr(x.listTotal) + '</b></div>' +
          '<div class="term-row' + (selected && t.upfront ? ' pick' : '') + '"><span>Paid upfront</span><b>' + (x.hasDeal ? inr(x.upfrontTotal) : inr(x.listTotal)) + '</b></div>' +
          (deal ? '<div class="term-deal">' + deal + '</div>' : '<div class="term-deal muted">No upfront offer</div>') +
          '</div>';
      }).join('');
    }

    function renderBreakdown(res) {
      var rows = res.lines.filter(function (l) { return l.qty > 0; }).map(function (l) {
        return '<tr><td>' + l.label + '</td><td>' + l.qty + ' × ' + inr(l.rate) + (l.note ? ' (' + l.note + ')' : '') + '</td><td>' + inr(l.amount) + '</td></tr>';
      }).join('') || '<tr><td colspan="3" class="muted">No deliverables yet</td></tr>';
      var t = res.term;
      var marginLow = res.margin < res.minMargin;
      var html = '<h3 class="res-title">Breakdown <span class="serif">per month</span></h3>' +
        '<table class="bd"><tbody>' + rows +
        '<tr class="sub"><td>Team cost</td><td></td><td>' + inr(res.teamCost) + '</td></tr>' +
        '<tr><td>Photography</td><td>' + (res.photoQty ? esc(res.photoDetail) : '—') + '</td><td>' + inr(res.photoCost) + '</td></tr>' +
        '<tr><td>Tools share</td><td>' + inr(res.toolsTotal) + ' ÷ ' + res.planned + ' × ' + res.pieces + '</td><td>' + inr(res.toolsShare) + '</td></tr>' +
        '<tr><td>Creative direction</td><td>owner time</td><td>' + inr(res.direction) + '</td></tr>' +
        '<tr class="total"><td>Total cost</td><td></td><td>' + inr(res.costs) + '</td></tr>' +
        '<tr><td>Price</td><td>' + (res.priceIsQuoted ? 'quoted' : 'recommended') + '</td><td>' + inr(res.price) + '</td></tr>' +
        '<tr><td>Commission</td><td>' + (res.commissionOn ? pct(res.commissionRate) : 'off') + '</td><td>−' + inr(res.commission) + '</td></tr>' +
        '<tr class="total"><td>Profit</td><td></td><td>' + inr(res.profit) + '</td></tr>' +
        '<tr class="' + (marginLow ? 'bad' : '') + '"><td>Margin</td><td>min ' + pct(res.minMargin) + '</td><td>' + pct(res.margin) + '</td></tr>' +
        '</tbody></table>';
      if (t) {
        html += '<h3 class="res-title">Term profit <span class="serif">' + t.months + ' months, ' + (t.upfront ? 'upfront' : 'monthly') + '</span></h3>' +
          '<table class="bd"><tbody>' +
          '<tr><td>Client pays</td><td></td><td>' + inr(t.paid) + '</td></tr>' +
          '<tr><td>Costs</td><td>' + t.months + ' × ' + inr(res.costs) + (t.bonusCost ? ' + bonus' : '') + '</td><td>−' + inr(t.termCosts) + '</td></tr>' +
          (t.bonusCost ? '<tr><td>Bonus pieces</td><td>' + t.bonusPieces + ' × post + tools</td><td>' + inr(t.bonusCost) + '</td></tr>' : '') +
          '<tr><td>Commission</td><td></td><td>−' + inr(t.termCommission) + '</td></tr>' +
          '<tr class="total"><td>Term profit</td><td></td><td>' + inr(t.termProfit) + '</td></tr>' +
          '<tr class="' + (t.termMargin < res.minMargin ? 'bad' : '') + '"><td>Term margin</td><td></td><td>' + pct(t.termMargin) + '</td></tr>' +
          '</tbody></table>';
      }
      html += '<p class="cap">Capacity: ' + res.load + ' of ' + res.capacity + ' pieces this month (incl. ' + res.committed + ' committed).</p>';
      return html;
    }

    function render(res) {
      out('floor').textContent = inr(res.floor);
      out('suggested').textContent = inr(res.suggested);
      out('recommended').textContent = inr(res.recommended);
      out('max').textContent = inr(res.max);
      out('signals').textContent = res.signalCount + ' of ' + SIGNALS.length + ' signals';
      out('basis').textContent = res.priceIsQuoted ? 'quoted price' : 'recommended price';
      out('commission').textContent = res.commissionOn ? inr(res.commission) + ' / month' : 'Off';
      out('warnings').innerHTML = res.warnings.map(function (w) {
        return '<div class="warn lvl-' + w.level + '">' + esc(w.text) + '</div>';
      }).join('');
      out('terms').innerHTML = renderTerms(res);
      if (owner) out('breakdown').innerHTML = renderBreakdown(res);
      out('barFloor').textContent = inr(res.floor);
      out('barRec').textContent = inr(res.recommended);
      var below = res.priceIsQuoted && res.quoted < res.floor;
      F.quoted.classList.toggle('bad', below);
    }

    function recalc() {
      var inp = readInputs();
      var res = calculate(getRates(), inp);
      last = { inp: inp, res: res };
      render(res);
      try { localStorage.setItem(storeKey, JSON.stringify(inp)); } catch (e) { /* private mode */ }
    }

    function setStatus(msg, kind) {
      var s = out('status');
      s.textContent = msg; s.className = 'status ' + (kind || '');
    }

    form.addEventListener('input', recalc);
    form.addEventListener('change', recalc);
    form.addEventListener('submit', function (e) { e.preventDefault(); });

    root.addEventListener('click', async function (e) {
      var b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      if (b.dataset.step) {
        var inp = F[b.dataset.for];
        inp.value = Math.max(0, toCount(inp.value) + Number(b.dataset.step));
        recalc(); return;
      }
      var act = b.dataset.act;
      if (act === 'useRec' && last) { F.quoted.value = last.res.recommended; recalc(); }
      if (act === 'jump') root.querySelector('#kz-results').scrollIntoView({ behavior: 'smooth' });
      if (act === 'reset') {
        if (!confirm('Clear this quote and start a new one?')) return;
        form.reset(); fillOptions(); recalc(); setStatus('');
      }
      if (act === 'copy' && last) {
        var ok = await copyText(buildSummary(last.inp, last.res));
        setStatus(ok ? 'Summary copied. Paste it into WhatsApp or email.' : 'Could not copy on this device.', ok ? 'ok' : 'err');
      }
      if (act === 'save' && last) {
        var r = getRates(), i = last.inp, x = last.res;
        if (!r.sheetUrl) { setStatus('The quotes sheet is not connected yet. Ask the owner to add the sheet link.', 'err'); return; }
        if (!i.company) { setStatus('Add the company name before saving.', 'err'); F.company.focus(); return; }
        if (!x.priceIsQuoted) { setStatus('Enter the price you actually quoted before saving.', 'err'); F.quoted.focus(); return; }
        if (x.quoted < x.floor && !confirm('This price is below the floor. Save it anyway?')) return;
        var payload = {
          timestamp: new Date().toISOString(), company: i.company, category: i.category, handledBy: i.handledBy,
          posts: toCount(i.post), bulkPosts: '', carousels: toCount(i.carousel), reels: toCount(i.reel),
          photoPieces: toCount(i.photo), prep: toCount(i.prep),
          term: x.term ? x.term.months : '', upfront: i.upfront ? 'Yes' : 'No',
          floor: x.floor, suggested: x.suggested, quoted: x.quoted, commission: Math.round(x.commission), status: 'sent'
        };
        b.disabled = true; setStatus('Saving…');
        try { await saveQuote(r.sheetUrl, payload); setStatus('Saved to the quotes sheet.', 'ok'); }
        catch (err) { setStatus('Could not reach the sheet. Check your connection and try again.', 'err'); }
        finally { b.disabled = false; }
      }
    });

    // Show the sticky bar only while the results panel is off screen (mobile).
    var bar = root.querySelector('[data-bar]');
    if ('IntersectionObserver' in global) {
      new IntersectionObserver(function (entries) {
        bar.classList.toggle('hide', entries[0].isIntersecting);
      }, { threshold: 0.05 }).observe(root.querySelector('#kz-results'));
    }

    fillOptions();
    try { writeInputs(JSON.parse(localStorage.getItem(storeKey) || 'null')); } catch (e) { /* ignore */ }
    if (opts.source) {
      out('source').textContent = opts.source === 'file' ? 'Rates: live' : 'Rates: built-in defaults (live rates could not be loaded)';
    }
    recalc();

    return {
      refresh: function () { fillOptions(); recalc(); },
      recalc: recalc,
      setSource: function (txt) { out('source').textContent = txt; }
    };
  }

  global.Kreato = {
    DEFAULT_RATES: DEFAULT_RATES, SIGNALS: SIGNALS, DELIVERABLES: DELIVERABLES,
    clone: clone, mergeRates: mergeRates, loadRates: loadRates, calculate: calculate,
    buildSummary: buildSummary, inr: inr, pct: pct, esc: esc, sha256: sha256,
    termList: termList, mountCalculator: mountCalculator, copyText: copyText
  };
})(typeof window !== 'undefined' ? window : globalThis);
