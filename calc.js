/*
  Krëato quote calculator: shared logic for the sales view (index.html)
  and the owner view (owner.html). Plain JS, no build step.
  Exposes window.Kreato.
*/
(function (global) {
  'use strict';

  /* ---------- Defaults (used if rates.json can't be loaded) ---------- */
  var DEFAULT_RATES = {
    version: 2,
    currency: 'INR',
    // What the client pays (same price for static and motion)
    clientRates: { post: 1500, carousel: 2500, reel: 3000, script: 750, prep: 200, shoot: 4000, planning: 8000, planningFounding: 5000 },
    // What the team is paid
    teamPay: {
      post: { static: 500, motion: 500 },
      carousel: { static: 800, motion: 1200 },
      reel: 550,
      prep: 100
    },
    // 'worst' = cost each format at the higher of its static/motion pay
    costBasis: 'worst',
    photography: { perHour: 1100, hoursPerSession: 2 },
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

  var DELIVERABLES = [
    ['post', 'Posts', 'static or motion'],
    ['carousel', 'Carousels', 'static or motion'],
    ['reel', 'Reels', ''],
    ['script', 'Scripts / copy', 'usually one per reel']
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
    var cr = r.clientRates || {};
    var tp = r.teamPay || {};
    var q = function (k) { return toCount(inp[k]); };

    var nPost = q('post'), nCar = q('carousel'), nReel = q('reel'), nScript = q('script');
    var pieces = nPost + nCar + nReel;
    var prepOn = !!inp.prepOn;
    var nPrep = prepOn ? Math.min(q('prepCount'), pieces || q('prepCount')) : 0;
    var nShoot = q('shoots');
    var founding = !!inp.founding;
    var planningRate = founding ? toNum(cr.planningFounding) : toNum(cr.planning);

    // What the client pays
    var client = [
      { key: 'post', label: 'Posts', note: 'static or motion', qty: nPost, rate: toNum(cr.post) },
      { key: 'carousel', label: 'Carousels', note: 'static or motion', qty: nCar, rate: toNum(cr.carousel) },
      { key: 'reel', label: 'Reels', note: '', qty: nReel, rate: toNum(cr.reel) },
      { key: 'script', label: 'Scripts / copy', note: '', qty: nScript, rate: toNum(cr.script) },
      { key: 'prep', label: 'Photo prep', note: 'fixing client photos', qty: nPrep, rate: toNum(cr.prep) },
      { key: 'shoot', label: 'Photo shoot', note: 'one shoot covers the month', qty: nShoot, rate: toNum(cr.shoot) },
      { key: 'planning', label: 'Strategy & planning', note: founding ? 'founding client rate' : 'research, monthly plan, reviews', qty: 1, rate: planningRate }
    ].map(function (l) { l.amount = l.qty * l.rate; return l; });
    var price = client.reduce(function (s, l) { return s + l.amount; }, 0);
    var planningFull = toNum(cr.planning);
    var foundingSaving = founding ? Math.max(0, planningFull - planningRate) : 0;

    // What it costs Krëato
    var basis = r.costBasis === 'static' ? 'static' : 'worst';
    var payOf = function (v) {
      if (!isObj(v)) return { rate: toNum(v), note: '' };
      var st = toNum(v.static), mo = toNum(v.motion);
      if (basis === 'static') return { rate: st, note: 'static rate' };
      return { rate: Math.max(st, mo), note: mo > st ? 'motion rate' : '' };
    };
    var lines = [
      ['post', 'Posts', tp.post, nPost],
      ['carousel', 'Carousels', tp.carousel, nCar],
      ['reel', 'Reels', tp.reel, nReel],
      ['prep', 'Photo prep', tp.prep, nPrep]
    ].map(function (x) {
      var pay = payOf(x[2]);
      return { key: x[0], label: x[1], qty: x[3], rate: pay.rate, note: pay.note, amount: x[3] * pay.rate };
    });
    var teamCost = lines.reduce(function (s, l) { return s + l.amount; }, 0);
    var ph = r.photography || {};
    var shootCostEach = toNum(ph.hoursPerSession) * toNum(ph.perHour);
    var photoCost = nShoot * shootCostEach;
    var toolsTotal = (r.tools || []).reduce(function (s, t) { return s + toNum(t.cost); }, 0);
    var planned = Math.max(1, toNum(r.plannedPiecesPerMonth) || 1);
    var toolPerPiece = toolsTotal / planned;
    var toolsShare = toolPerPiece * pieces;
    var direction = toNum(r.directionMonthly);
    var costs = teamCost + photoCost + toolsShare + direction;

    var commissionOn = !!inp.commissionOn;
    var cRate = commissionOn ? toNum(r.commissionRate) : 0;
    var mRate = toNum(r.minMargin);
    var commission = price * cRate;
    var profit = price - costs - commission;
    var margin = price > 0 ? profit / price : 0;
    var takeHome = profit + direction;
    var denom = 1 - cRate - mRate;
    var priceForMargin = denom > 0.01 ? roundUp(costs / denom, 500) : 0;

    // Terms
    var perPieceValue = pieces > 0 ? (price - planningRate) / pieces : 0;
    var bonusCostPerPiece = payOf(tp.post).rate + toolPerPiece;
    var terms = termList(r).map(function (t) {
      var deal = (r.upfront || {})[String(t)] || {};
      var d = toNum(deal.discount);
      var bonus = toCount(deal.bonusPieces);
      var listTotal = price * t;
      var discountAmt = Math.round(listTotal * d);
      return {
        months: t, listTotal: listTotal, discount: d, discountAmt: discountAmt,
        upfrontTotal: listTotal - discountAmt, bonusPieces: bonus, bonusValue: bonus * perPieceValue,
        hasDeal: d > 0 || bonus > 0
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
        termTakeHome: termProfit + direction * sel.months,
        termMargin: paid > 0 ? termProfit / paid : 0,
        foundingSaving: foundingSaving * sel.months
      };
    }

    // Capacity
    var cap = r.capacity || {};
    var ppp = Math.max(1, toNum(cap.piecesPerPerson) || 1);
    var capacity = toNum(cap.people) * ppp;
    var committed = toCount(cap.committedPieces);
    var load = pieces + committed;
    var extraPeople = load > capacity ? Math.ceil((load - capacity) / ppp) : 0;

    // Warnings shown to sales
    var warnings = [];
    var minMonthly = toNum(r.minMonthly);
    if (pieces === 0) warnings.push({ level: 'info', text: 'Add at least one post, carousel or reel.' });
    else if (price < minMonthly) warnings.push({ level: 'danger', text: 'This plan is ' + inr(price) + ' a month, below the ' + inr(minMonthly) + ' minimum. Add pieces before quoting.' });
    if (term && upfront && term.discount > 0 && term.effectiveMonthly < minMonthly && pieces > 0) {
      warnings.push({ level: 'danger', text: 'With the upfront discount the client pays ' + inr(term.effectiveMonthly) + ' a month, below the ' + inr(minMonthly) + ' minimum.' });
    }
    if (prepOn && q('prepCount') === 0) warnings.push({ level: 'info', text: 'Photo prep is on. Enter how many pieces need it.' });
    if (prepOn && pieces > 0 && q('prepCount') > pieces) warnings.push({ level: 'info', text: 'Photo prep is capped at ' + pieces + ' pieces (the number of pieces in the plan).' });
    if (extraPeople > 0) {
      warnings.push({ level: 'warn', text: load + ' pieces a month (' + pieces + ' in this plan + ' + committed + ' already committed) is more than the team can make (' +
        capacity + '). This needs ' + extraPeople + ' more ' + (extraPeople === 1 ? 'person' : 'people') + '.' });
    }
    // Owner-only
    var ownerWarnings = [];
    if (pieces > 0 && margin < mRate) {
      ownerWarnings.push({ level: 'danger', text: 'Krëato margin is ' + pct(margin) + ' (target ' + pct(mRate) + '). Price needed for the target: ' + inr(priceForMargin) + ' a month. You still take home ' + inr(takeHome) + ' including your direction pay.' });
    }

    return {
      client: client, price: price, founding: founding, foundingSaving: foundingSaving, planningFull: planningFull,
      lines: lines, teamCost: teamCost, pieces: pieces,
      shoots: nShoot, shootCostEach: shootCostEach, photoCost: photoCost,
      toolsTotal: toolsTotal, planned: planned, toolPerPiece: toolPerPiece, toolsShare: toolsShare,
      direction: direction, costs: costs,
      commissionOn: commissionOn, commissionRate: cRate, minMargin: mRate,
      commission: commission, profit: profit, margin: margin, takeHome: takeHome, priceForMargin: priceForMargin,
      terms: terms, term: term,
      capacity: capacity, committed: committed, load: load, extraPeople: extraPeople,
      warnings: warnings, ownerWarnings: ownerWarnings
    };
  }

  /* ---------- Client-facing summary ---------- */
  function buildSummary(inp, res) {
    var out = [];
    out.push('Krëato × ' + (inp.company || 'Proposal'));
    out.push('');
    out.push('Every month:');
    res.client.forEach(function (l) {
      if (l.qty > 0 && l.amount > 0) {
        out.push('• ' + (l.key === 'planning' ? l.label : l.qty + ' × ' + l.label.toLowerCase()) +
          (l.key === 'planning' ? '' : ' at ' + inr(l.rate)) + ': ' + inr(l.amount));
      }
    });
    out.push('Monthly total: ' + inr(res.price));
    if (res.founding && res.foundingSaving > 0) out.push('Founding client rate: you save ' + inr(res.foundingSaving) + ' a month on strategy & planning');
    if (res.term) {
      var t = res.term;
      out.push('');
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
    // no-cors + text/plain keeps this a "simple" request that Apps Script accepts without preflight.
    await fetch(url, {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
  }

  /* ---------- UI ---------- */
  function stepper(name, label, hint) {
    return '<div class="stepper"><span class="stepper-label">' + label + (hint ? '<small>' + hint + '</small>' : '') + '</span>' +
      '<div class="stepper-ctl"><button type="button" class="step" data-step="-1" data-for="' + name + '" aria-label="Less ' + label + '">−</button>' +
      '<input name="' + name + '" type="number" inputmode="numeric" min="0" step="1" value="0" aria-label="' + label + '">' +
      '<button type="button" class="step" data-step="1" data-for="' + name + '" aria-label="More ' + label + '">+</button></div></div>';
  }

  function formHTML() {
    var steppers = DELIVERABLES.map(function (d) { return stepper(d[0], d[1], d[2]); }).join('');
    return '' +
      '<form class="calc-form" autocomplete="off" novalidate>' +
      '<section class="card"><h2 class="sec-title"><span class="n">01</span>Client</h2>' +
      '<label class="field"><span>Company name</span><input name="company" type="text" placeholder="Brand or company"></label>' +
      '<div class="two"><label class="field"><span>Category</span><select name="category"></select></label>' +
      '<label class="field"><span>Handled by</span><input name="handledBy" type="text" list="kz-team" placeholder="Your name"><datalist id="kz-team"></datalist></label></div>' +
      '</section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">02</span>Every month</h2>' +
      '<div class="steppers">' + steppers + '</div>' +
      '<p class="hint">Static and motion cost the client the same.</p></section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">03</span>Photos</h2>' +
      '<label class="switch"><input type="checkbox" name="prepOn"><span class="track"></span><span>Client photos need prep</span></label>' +
      '<div class="steppers" data-prep hidden>' + stepper('prepCount', 'Pieces needing prep', '') + '</div>' +
      '<div class="steppers" style="margin-top:8px">' + stepper('shoots', 'Photo shoots', 'one shoot can cover the month') + '</div>' +
      '</section>' +
      '<section class="card"><h2 class="sec-title"><span class="n">04</span>Plan</h2>' +
      '<div class="seg" data-terms role="radiogroup" aria-label="Term"></div>' +
      '<label class="switch"><input type="checkbox" name="upfront"><span class="track"></span><span>Paid upfront</span></label>' +
      '<label class="switch"><input type="checkbox" name="founding"><span class="track"></span><span>Founding client rate</span></label>' +
      '<label class="switch"><input type="checkbox" name="commissionOn" checked><span class="track"></span><span>Sales commission on this quote</span></label>' +
      '</section>' +
      '</form>';
  }

  function resultsHTML(owner) {
    return '' +
      '<div class="results" id="kz-results">' +
      '<div class="floor"><span class="eyebrow">Monthly price</span><div class="big" data-out="price">—</div><span class="sub" data-out="priceSub">per month</span></div>' +
      '<h3 class="res-title">What the client pays for <span class="serif">every month</span></h3>' +
      '<table class="bd summary" data-out="summary"></table>' +
      '<div class="row-line"><span>Your commission</span><b data-out="commission">—</b></div>' +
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
    var storeKey = owner ? 'kz-form-owner-v2' : 'kz-form-v2';

    root.innerHTML = '<div class="layout"><div class="form-col">' + formHTML() + '</div>' +
      '<div class="results-col">' + resultsHTML(owner) + '</div></div>' +
      '<div class="sticky-bar" data-bar><div><span>Monthly price</span><b data-out="barPrice">—</b></div>' +
      '<button type="button" class="btn primary small" data-act="jump">Summary</button></div>';

    var form = root.querySelector('form');
    var F = form.elements;
    var out = function (n) { return root.querySelector('[data-out="' + n + '"]'); };
    var last = null;
    var NUMS = ['post', 'carousel', 'reel', 'script', 'prepCount', 'shoots'];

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
      seg.innerHTML = termList(r).map(function (t) {
        return '<label><input type="radio" name="term" value="' + t + '"><span>' + t + ' months</span></label>';
      }).join('');
      var pick = form.querySelector('input[name="term"][value="' + curT + '"]') || form.querySelector('input[name="term"]');
      if (pick) pick.checked = true;
    }

    function readInputs() {
      var d = {
        company: F.company.value.trim(), category: F.category.value, handledBy: F.handledBy.value.trim(),
        term: currentTerm(), upfront: F.upfront.checked, commissionOn: F.commissionOn.checked,
        prepOn: F.prepOn.checked, founding: F.founding.checked
      };
      NUMS.forEach(function (k) { d[k] = F[k].value; });
      return d;
    }

    function writeInputs(d) {
      if (!d) return;
      ['company', 'category', 'handledBy'].forEach(function (k) { if (d[k] != null) F[k].value = d[k]; });
      NUMS.forEach(function (k) { if (d[k] != null) F[k].value = d[k]; });
      F.upfront.checked = !!d.upfront; F.prepOn.checked = !!d.prepOn; F.founding.checked = !!d.founding;
      F.commissionOn.checked = d.commissionOn !== false;
      var t = form.querySelector('input[name="term"][value="' + d.term + '"]');
      if (t) t.checked = true;
    }

    function renderSummary(res) {
      var rows = res.client.filter(function (l) { return l.qty > 0 && (l.amount > 0 || l.key === 'planning'); }).map(function (l) {
        var detail = l.key === 'planning' ? (l.note || '') : l.qty + ' × ' + inr(l.rate) + (l.note ? ', ' + l.note : '');
        return '<tr><td>' + esc(l.label) + '</td><td>' + esc(detail) + '</td><td>' + inr(l.amount) + '</td></tr>';
      }).join('');
      if (res.founding && res.foundingSaving > 0) {
        rows += '<tr><td colspan="2" class="muted">Founding rate saves the client ' + inr(res.foundingSaving) + ' a month (usually ' + inr(res.planningFull) + ')</td><td></td></tr>';
      }
      rows += '<tr class="total"><td>Monthly total</td><td></td><td>' + inr(res.price) + '</td></tr>';
      return '<tbody>' + rows + '</tbody>';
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
      }).join('') || '<tr><td colspan="3" class="muted">No pieces yet</td></tr>';
      var t = res.term;
      var html = res.ownerWarnings.map(function (w) { return '<div class="warn lvl-' + w.level + '">' + esc(w.text) + '</div>'; }).join('') +
        '<h3 class="res-title">What it costs Krëato <span class="serif">per month</span></h3>' +
        '<table class="bd"><tbody>' + rows +
        '<tr class="sub"><td>Team pay</td><td></td><td>' + inr(res.teamCost) + '</td></tr>' +
        '<tr><td>Photo shoots</td><td>' + (res.shoots ? res.shoots + ' × ' + inr(res.shootCostEach) : '—') + '</td><td>' + inr(res.photoCost) + '</td></tr>' +
        '<tr><td>Tools share</td><td>' + inr(res.toolsTotal) + ' ÷ ' + res.planned + ' × ' + res.pieces + '</td><td>' + inr(res.toolsShare) + '</td></tr>' +
        '<tr><td>Your direction time</td><td>counted as a cost</td><td>' + inr(res.direction) + '</td></tr>' +
        '<tr class="total"><td>Total cost</td><td></td><td>' + inr(res.costs) + '</td></tr>' +
        '<tr><td>Client pays</td><td></td><td>' + inr(res.price) + '</td></tr>' +
        '<tr><td>Commission</td><td>' + (res.commissionOn ? pct(res.commissionRate) : 'off') + '</td><td>−' + inr(res.commission) + '</td></tr>' +
        '<tr class="total"><td>Krëato profit</td><td></td><td>' + inr(res.profit) + '</td></tr>' +
        '<tr class="' + (res.margin < res.minMargin ? 'bad' : '') + '"><td>Margin</td><td>target ' + pct(res.minMargin) + '</td><td>' + pct(res.margin) + '</td></tr>' +
        '<tr class="total"><td>You take home</td><td>profit + direction pay</td><td>' + inr(res.takeHome) + '</td></tr>' +
        '</tbody></table>';
      if (t) {
        html += '<h3 class="res-title">Over the term <span class="serif">' + t.months + ' months, ' + (t.upfront ? 'upfront' : 'monthly') + '</span></h3>' +
          '<table class="bd"><tbody>' +
          '<tr><td>Client pays</td><td></td><td>' + inr(t.paid) + '</td></tr>' +
          '<tr><td>Costs</td><td>' + t.months + ' × ' + inr(res.costs) + (t.bonusCost ? ' + bonus' : '') + '</td><td>−' + inr(t.termCosts) + '</td></tr>' +
          '<tr><td>Commission</td><td></td><td>−' + inr(t.termCommission) + '</td></tr>' +
          '<tr class="total"><td>Krëato profit</td><td></td><td>' + inr(t.termProfit) + '</td></tr>' +
          '<tr class="total"><td>You take home</td><td></td><td>' + inr(t.termTakeHome) + '</td></tr>' +
          '</tbody></table>';
      }
      html += '<p class="cap">Capacity: ' + res.load + ' of ' + res.capacity + ' pieces this month (incl. ' + res.committed + ' committed).</p>';
      return html;
    }

    function render(res) {
      out('price').textContent = inr(res.price);
      out('priceSub').textContent = res.founding ? 'per month, founding rate' : 'per month';
      out('summary').innerHTML = renderSummary(res);
      out('commission').textContent = res.commissionOn ? inr(res.commission) + ' / month' : 'Off';
      out('warnings').innerHTML = res.warnings.map(function (w) {
        return '<div class="warn lvl-' + w.level + '">' + esc(w.text) + '</div>';
      }).join('');
      out('terms').innerHTML = renderTerms(res);
      if (owner) out('breakdown').innerHTML = renderBreakdown(res);
      out('barPrice').textContent = inr(res.price);
      root.querySelector('[data-prep]').hidden = !F.prepOn.checked;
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
        if (x.pieces === 0) { setStatus('Add at least one piece before saving.', 'err'); return; }
        var payload = {
          timestamp: new Date().toISOString(), company: i.company, category: i.category, handledBy: i.handledBy,
          posts: toCount(i.post), bulkPosts: toCount(i.script), carousels: toCount(i.carousel), reels: toCount(i.reel),
          photoPieces: toCount(i.shoots), prep: x.client.filter(function (l) { return l.key === 'prep'; })[0].qty,
          term: x.term ? x.term.months : '', upfront: i.upfront ? 'Yes' : 'No',
          floor: '', suggested: x.price, quoted: x.term ? Math.round(x.term.effectiveMonthly) : x.price,
          commission: Math.round(x.commission), status: i.founding ? 'sent (founding)' : 'sent'
        };
        b.disabled = true; setStatus('Saving…');
        try { await saveQuote(r.sheetUrl, payload); setStatus('Saved to the quotes sheet.', 'ok'); }
        catch (err) { setStatus('Could not reach the sheet. Check your connection and try again.', 'err'); }
        finally { b.disabled = false; }
      }
    });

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
    DEFAULT_RATES: DEFAULT_RATES, DELIVERABLES: DELIVERABLES,
    clone: clone, mergeRates: mergeRates, loadRates: loadRates, calculate: calculate,
    buildSummary: buildSummary, inr: inr, pct: pct, esc: esc, sha256: sha256,
    termList: termList, mountCalculator: mountCalculator, copyText: copyText
  };
})(typeof window !== 'undefined' ? window : globalThis);
