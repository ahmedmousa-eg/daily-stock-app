/* app.js — phone page for the daily_stock_analysis reports.
   Reads reports straight from the public repo (raw.githubusercontent.com),
   parses them with parser.js and renders one mobile-first Arabic (RTL) page. */
(function () {
  'use strict';

  var D = window.DSA;

  var CFG = {
    owner: 'ahmedmousa-eg',
    repo: 'daily_stock_analysis',
    branch: 'main',
    rawBase: 'https://raw.githubusercontent.com',
    apiBase: 'https://api.github.com'
  };

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function inline(t) {
    var s = esc(t);
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  var INDEX_LABELS = {
    '标普500指数': 'S&P 500 (SPX)',
    '纳斯达克综合指数': 'Nasdaq (IXIC)',
    '道琼斯工业指数': 'Dow Jones (DJI)',
    'VIX恐慌指数': 'VIX',
    '罗素2000指数': 'Russell 2000 (RUT)',
    '费城半导体指数': 'PHLX Semiconductor (SOX)'
  };
  var UNIT_MAP = { '万美元': ' ×10k USD', '亿美元': ' ×100M USD', '万股': ' ×10k shares', '亿元': ' ×100M' };
  function mapUnits(v) {
    var s = String(v == null ? '' : v);
    Object.keys(UNIT_MAP).forEach(function (k) {
      if (s.indexOf(k) >= 0) s = s.split(k).join(UNIT_MAP[k]);
    });
    return s.trim();
  }
  var FIN_LABELS = {
    'Report Date': 'تاريخ التقرير',
    'Revenue': 'الإيرادات',
    'Net Profit (Parent)': 'صافي الربح',
    'Operating Cash Flow': 'التدفق النقدي التشغيلي',
    'ROE': 'ROE',
    'Revenue YoY': 'نمو الإيرادات YoY',
    'Net Profit YoY': 'نمو صافي الربح YoY',
    'Gross Margin': 'هامش الربح الإجمالي'
  };
  /* The report writes its own clock with no timezone. It is the runner's clock,
     which is UTC, so it is labelled as such and shown in Cairo and New York too. */
  function reportClocks(stamp) {
    var m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(stamp || ''));
    if (!m) return null;
    var utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    var d = new Date(utc);
    var hm = function (tz) {
      try {
        return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(d);
      } catch (e) { return ''; }
    };
    return { utc: m[4] + ':' + m[5], cairo: hm('Africa/Cairo'), ny: hm('America/New_York') };
  }
  function priceBasis(rep) {
    var st = String(rep.marketStatus || '');
    if (/pre-market/i.test(st)) return 'إغلاق الجلسة السابقة (قبل الافتتاح)';
    if (/post-market/i.test(st)) return 'إغلاق الجلسة';
    return 'آخر سعر متاح';
  }
  function newsUnavailable(s) {
    var hay = ((s.dataSources || '') + ' ' + (s.dataLimitations || []).join(' ') + ' ' + (s.news || '')).toLowerCase();
    return /news[^.]{0,20}(missing|unavailable)/.test(hay) || !String(s.news || '').trim();
  }
  function mapIndexLabel(t) {
    var k = String(t == null ? '' : t).trim();
    return INDEX_LABELS[k] || t;
  }
  function renderBlocks(blocks, opts) {
    var out = [];
    (blocks || []).forEach(function (b) {
      if (!b) return;
      if (b.type === 'heading') {
        var lv = Math.min(Math.max(b.level + 2, 3), 6);
        out.push('<h' + lv + '>' + inline(b.text) + '</h' + lv + '>');
      } else if (b.type === 'p') {
        out.push('<p>' + inline(b.text) + '</p>');
      } else if (b.type === 'quote') {
        out.push('<blockquote>' + inline(b.text) + '</blockquote>');
      } else if (b.type === 'ul' || b.type === 'ol') {
        out.push('<' + b.type + '>' + b.items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</' + b.type + '>');
      } else if (b.type === 'table') {
        var head = b.header ? '<thead><tr>' + b.header.map(function (h) { return '<th>' + inline(h) + '</th>'; }).join('') + '</tr></thead>' : '';
        var body = '<tbody>' + b.rows.map(function (r) {
          return '<tr>' + r.map(function (c, ci) {
            return '<td>' + inline(opts && opts.indexLabels && ci === 0 ? mapIndexLabel(c) : c) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';
        out.push('<div class="tablewrap"><table>' + head + body + '</table></div>');
      } else if (b.type === 'hr') {
        out.push('<hr>');
      }
    });
    return '<div class="prose">' + out.join('') + '</div>';
  }

  var AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  function partsOf(ds) {
    return { y: +ds.slice(0, 4), m: +ds.slice(4, 6), d: +ds.slice(6, 8) };
  }
  function fmtLong(ds) {
    var p = partsOf(ds);
    var dt = new Date(p.y, p.m - 1, p.d);
    return AR_DAYS[dt.getDay()] + ' ' + p.d + ' ' + AR_MONTHS[p.m - 1] + ' ' + p.y;
  }
  function fmtShort(ds) {
    var p = partsOf(ds);
    return p.d + ' ' + AR_MONTHS[p.m - 1];
  }
  function ymd(dt) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return dt.getFullYear() + p(dt.getMonth() + 1) + p(dt.getDate());
  }

  var AR_DECISION = {
    buy: 'شراء', watch: 'مراقبة', reduce: 'تقليل', sell: 'بيع',
    hold: 'احتفاظ', avoid: 'تجنّب', 'strong buy': 'شراء قوي', 'strong sell': 'بيع قوي',
    accumulate: 'تجميع', wait: 'انتظار'
  };
  function decClass(word) {
    var w = String(word || '').toLowerCase();
    if (/buy/.test(w)) return 'd-buy';
    if (/sell/.test(w)) return 'd-sell';
    if (/reduce/.test(w)) return 'd-reduce';
    return 'd-watch';
  }
  function pill(word) {
    if (!word) return '';
    var ar = AR_DECISION[String(word).toLowerCase().trim()];
    if (!ar) return '<span class="pill ' + decClass(word) + '"><span class="lat">' + esc(word) + '</span></span>';
    return '<span class="pill ' + decClass(word) + '"><span class="ar">' + esc(ar) + '</span>' +
      '<span class="lat">' + esc(word) + '</span></span>';
  }
  /* display only: long floats are shortened to 3 decimals for reading.
     The untouched value stays in the verbatim block at the bottom of the page. */
  function fmtNum(v) {
    var s = String(v == null ? '' : v).trim();
    var m = /^([-+]?)(\d+)\.(\d{4,})$/.exec(s);
    if (!m) return s;
    var n = parseFloat(s);
    if (!isFinite(n)) return s;
    return String(Math.round(n * 1000) / 1000);
  }
  function firstNumber(s) {
    var m = /[-+]?\$?\d[\d,]*(?:\.\d+)?/.exec(String(s || ''));
    return m ? m[0] : '';
  }
  function moneyShort(v) {
    if (typeof v !== 'number') return '';
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
    return String(Math.round(v));
  }
  function smallIfLong(v) {
    var n = String(v || '').length;
    return n > 14 ? ' xs' : (n > 9 ? ' sm' : '');
  }

  /* ---------- data layer ---------- */
  var mem = new Map();
  var LS = {
    get: function (k) {
      try {
        var raw = localStorage.getItem(k);
        if (!raw) return null;
        var o = JSON.parse(raw);
        if (o.exp && o.exp < Date.now()) return null;
        return o.v;
      } catch (e) { return null; }
    },
    set: function (k, v, ttl) {
      try { localStorage.setItem(k, JSON.stringify({ v: v, exp: Date.now() + ttl })); } catch (e) { /* private mode */ }
    }
  };
  function rawReportUrl(date) {
    return CFG.rawBase + '/' + CFG.owner + '/' + CFG.repo + '/' + CFG.branch + '/reports/report_' + date + '.md';
  }
  function rawReviewUrl(date) {
    return CFG.rawBase + '/' + CFG.owner + '/' + CFG.repo + '/' + CFG.branch + '/reports/market_review_' + date + '.md';
  }
  function ghBlobUrl(date) {
    return 'https://github.com/' + CFG.owner + '/' + CFG.repo + '/blob/' + CFG.branch + '/reports/report_' + date + '.md';
  }
  async function getReport(date) {
    if (mem.has('r:' + date)) return mem.get('r:' + date);
    var res = await fetch(rawReportUrl(date), { cache: 'default' });
    if (res.status === 404) { var e = new Error('missing'); e.code = 'missing'; throw e; }
    if (!res.ok) { var e2 = new Error('HTTP ' + res.status); e2.code = 'http'; throw e2; }
    var md = await res.text();
    var rep = D.structureReport(md);
    if (!rep.date) rep.date = date;
    mem.set('r:' + date, rep);
    return rep;
  }
  async function getFundamentals(date) {
    if (mem.has('f:' + date)) return mem.get('f:' + date);
    try {
      var res = await fetch(CFG.rawBase + '/' + CFG.owner + '/' + CFG.repo + '/' + CFG.branch +
        '/reports/fundamentals_' + date + '.json', { cache: 'default' });
      if (!res.ok) return null;
      var data = await res.json();
      mem.set('f:' + date, data);
      return data;
    } catch (e) { return null; }
  }
  async function getReview(date) {
    if (mem.has('v:' + date)) return mem.get('v:' + date);
    var res = await fetch(rawReviewUrl(date), { cache: 'default' });
    if (!res.ok) { var e = new Error('HTTP ' + res.status); e.code = res.status === 404 ? 'missing' : 'http'; throw e; }
    var md = await res.text();
    var rv = D.structureReview(md);
    mem.set('v:' + date, rv);
    return rv;
  }
  async function listDates() {
    var cached = LS.get('dsa:dates');
    if (cached && cached.length) return cached;
    try {
      var url = CFG.apiBase + '/repos/' + CFG.owner + '/' + CFG.repo + '/contents/reports?ref=' + CFG.branch;
      var r = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error('GitHub API ' + r.status);
      var items = await r.json();
      if (!Array.isArray(items)) throw new Error('unexpected API answer');
      var dates = items.map(function (x) { return /^report_(\d{8})\.md$/.exec(x.name); })
        .filter(Boolean).map(function (m) { return m[1]; })
        .sort().reverse();
      if (!dates.length) throw new Error('no reports in the folder');
      LS.set('dsa:dates', dates, 30 * 60 * 1000);
      return dates;
    } catch (err) {
      /* fallback: probe the last 21 days directly on raw (no API, no rate limit) */
      var probe = [], today = new Date();
      for (var i = 0; i < 21; i++) { var d = new Date(today); d.setDate(d.getDate() - i); probe.push(ymd(d)); }
      var hits = await Promise.all(probe.map(function (ds) {
        return fetch(rawReportUrl(ds), { method: 'HEAD' })
          .then(function (r) { return r.ok ? ds : null; })
          .catch(function () { return null; });
      }));
      var found = hits.filter(Boolean).sort().reverse();
      if (found.length) { LS.set('dsa:dates', found, 10 * 60 * 1000); return found; }
      throw err;
    }
  }
  async function mapLimit(items, limit, fn) {
    var out = new Array(items.length), i = 0;
    var workers = [];
    for (var w = 0; w < Math.min(limit, items.length); w++) {
      workers.push((async function () {
        while (i < items.length) {
          var k = i++;
          try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { error: e }; }
        }
      })());
    }
    await Promise.all(workers);
    return out;
  }

  /* ---------- shared pieces ---------- */
  var app = document.getElementById('app');

  function skeleton(n) {
    var s = '';
    for (var i = 0; i < (n || 3); i++) s += '<div class="skel"></div>';
    return s;
  }
  function setTitle(t) { document.title = t ? t + ' · تقرير الأسهم' : 'تقرير الأسهم اليومي'; }

  function stateBox(icon, title, body, actions) {
    return '<div class="state"><div class="big">' + icon + '</div><h3>' + esc(title) + '</h3><p>' + body + '</p>' +
      (actions ? '<div class="acts">' + actions + '</div>' : '') + '</div>';
  }

  function dateBar(date, newer, older) {
    var h = '<div class="datebar">';
    h += older
      ? '<a class="nav" href="#/d/' + older + '" aria-label="اليوم السابق"><span class="arw">›</span></a>'
      : '<span class="nav" aria-disabled="true"><span class="arw">›</span></span>';
    h += '<div class="datebox"><div class="d1">' + fmtLong(date) + '</div><div class="d2 lat">' +
      date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6, 8) + '</div></div>';
    h += newer
      ? '<a class="nav" href="#/d/' + newer + '" aria-label="اليوم التالي"><span class="arw">‹</span></a>'
      : '<span class="nav" aria-disabled="true"><span class="arw">‹</span></span>';
    h += '</div>';
    return h;
  }

  function toolRow(date) {
    var iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6, 8);
    return '<div class="toolrow">' +
      '<input type="date" id="jump" value="' + iso + '" aria-label="اختر يوماً">' +
      '<a class="btn" href="#/archive">الأرشيف</a>' +
      '</div>';
  }
  function wireJump() {
    var el = document.getElementById('jump');
    if (!el) return;
    el.addEventListener('change', function () {
      var v = el.value.replace(/-/g, '');
      if (/^\d{8}$/.test(v)) location.hash = '#/d/' + v;
    });
  }

  function countsRow(rep) {
    var h = '<div class="chips">';
    if (rep.analyzed) h += '<span class="chip">تحليل <b class="lat">' + esc(rep.analyzed) + '</b> أسهم</span>';
    (rep.counts || []).forEach(function (c) {
      h += '<span class="chip">' + (c.emoji ? esc(c.emoji) + ' ' : '') + '<span class="lat">' + esc(c.label) +
        '</span> <b class="lat">' + esc(c.value) + '</b></span>';
    });
    if (rep.marketStatus) h += '<span class="chip"><span class="lat">' + esc(rep.marketStatus) + '</span></span>';
    return h + '</div>';
  }

  function stockCard(rep, s) {
    return '<a class="card stock ' + decClass(s.decision) + '" href="#/d/' + rep.date + '/s/' + encodeURIComponent(s.ticker) + '">' +
      '<div class="row"><span class="tick">' + (s.emoji ? '<span class="emo">' + esc(s.emoji) + '</span>' : '') +
      '<span class="lat">' + esc(s.ticker || '—') + '</span></span>' + (pill(s.decision) || '<span class="pill" style="opacity:.7">بدون قرار</span>') + '</div>' +
      (s.name ? '<div class="sname">' + esc(s.name) + '</div>' : '') +
      '<div class="smetrics">' +
      '<div class="m"><span class="k">السعر</span><span class="v lat">' + esc(fmtNum(s.price) || '—') + '</span></div>' +
      (s.score ? '<div class="m"><span class="k">النقاط</span><span class="v lat">' + esc(s.score) + '</span></div>' : '') +
      (s.trend ? '<div class="m"><span class="k">الاتجاه</span><span class="v sm lat">' + esc(s.trend) + '</span></div>' : '') +
      '<div class="m" style="margin-inline-start:auto"><span class="chev arw">‹</span></div>' +
      '</div>' +
      (s.oneLine ? '<p class="oneline">' + esc(s.oneLine) + '</p>' : '') +
      '</a>';
  }

  /* ---------- his gate (new format) ---------- */
  var GATE_REASON = {
    price: 'خارج نطاق السعر $1–5',
    move: 'تحرك أكثر من 50% في الجلسة',
    rvol: 'RVOL خارج النطاق 3–20',
    liquidity: 'سيولة أقل من الحد',
    not_up: 'ليس صاعداً اليوم',
    float: 'الفلوت خارج 1–20 مليون'
  };
  var GATE_BADGE = { 'suitable': 'مطابق للفلتر اليومي', 'not suitable': 'غير مطابق للفلتر اليومي' };
  var GATE_NOTE = 'للمتابعة فقط - المحفز والتخفيف والتأكيدات مش مفحوصة';
  var GATE_CANNOT = {
    'a real catalyst (needs news or event classification, not price data)': {
      ar: 'المحفّز الحقيقي: يحتاج تصنيف أخبار وأحداث، وليس بيانات أسعار', lat: '' },
    'dilution or secondary offering risk (needs filings and share-count growth)': {
      ar: 'خطر التخفيف أو الطرح الثانوي: يحتاج إفصاحات ونمو عدد الأسهم', lat: '' },
    'repeated scanner alerts (needs several intraday runs, not one daily snapshot)': {
      ar: 'تكرار ظهور السهم: يحتاج عدة تشغيلات داخل اليوم، لا لقطة يومية واحدة', lat: '' },
    'short interest / zero-to-borrow (borrow availability is broker-side)': {
      ar: 'المكشوف وتوفر الاقتراض: بياناته عند الوسيط', lat: '' },
    'entry confirmations: VWAP, 9 EMA, Level 2, Time & Sales, spread, 5s pullback': {
      ar: 'تأكيدات الدخول: تُقرأ يدوياً وقت التداول', lat: 'VWAP · 9 EMA · Level 2 · Time & Sales · spread · 5s pullback' }
  };

  async function getGate(date) {
    if (mem.has('g:' + date)) return mem.get('g:' + date);
    try {
      var res = await fetch(CFG.rawBase + '/' + CFG.owner + '/' + CFG.repo + '/' + CFG.branch +
        '/reports/his_gate_' + date + '.json', { cache: 'default' });
      if (!res.ok) return null;
      var data = await res.json();
      mem.set('g:' + date, data);
      return data;
    } catch (e) { return null; }
  }

  function gateClocks(utc) {
    if (!utc) return null;
    var d = new Date(String(utc).replace(' ', 'T') + 'Z');
    if (isNaN(d.getTime())) return null;
    var hm = function (tz) {
      try {
        return d.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
      } catch (e) { return null; }
    };
    return { utc: hm('UTC'), cairo: hm('Africa/Cairo'), ny: hm('America/New_York') };
  }

  function gateRow(r, showReason) {
    var price = r.close == null ? '' : String(r.close);
    var chg = r.chg1_pct == null ? '' : (r.chg1_pct > 0 ? '+' : '') + r.chg1_pct + '%';
    var chgCls = r.chg1_pct == null ? '' : (r.chg1_pct > 0 ? 'up' : 'down');
    return '<div class="grow">' +
      '<div class="gtop"><span class="lat tk">' + esc(r.ticker) + '</span>' +
      '<span class="lat gnum">$' + esc(price) + '</span>' +
      (chg ? '<span class="lat gnum ' + chgCls + '">' + esc(chg) + '</span>' : '') +
      (r.relvol ? '<span class="lat gnum dim">RVOL ' + esc(r.relvol) + '</span>' : '') +
      '</div>' +
      (showReason ? '<div class="gwhy">' + esc(GATE_REASON[r.reason_code] || r.reason || '') + '</div>' : '') +
      '</div>';
  }

  function gateSection(title, note, rowsHtml, emptyText) {
    return '<div class="sectitle">' + esc(title) + '</div>' +
      (note ? '<p class="note">' + esc(note) + '</p>' : '') +
      (rowsHtml ? '<div class="glist">' + rowsHtml + '</div>'
        : '<div class="gempty">' + esc(emptyText) + '</div>');
  }

  function renderGate(date, gate, dates, rep) {
    setTitle(fmtShort(date));
    var newer = dates.filter(function (d) { return d > date; }).pop() || null;
    var older = dates.filter(function (d) { return d < date; })[0] || null;
    var band = gate.band || [1, 5];
    var m = gate.matches || [], un = gate.unverified || [], so = gate.study_only || [], rj = gate.rejected || [];

    var h = dateBar(date, newer, older);

    if (gate.market_closed) {
      var lastSess = gate.session ? fmtShort(gate.session) : '';
      h += stateBox('', 'السوق مغلق اليوم',
        'لا يوجد تقرير جديد اليوم' +
        (gate.market_closed.name ? ' (' + esc(gate.market_closed.name) + ')' : '') +
        (lastSess ? '. آخر جلسة كانت <b class="lat">' + esc(lastSess) + '</b>' +
          (gate.session_label && String(gate.session_label).indexOf('early close') === 0
            ? ' — <b>إغلاق مبكر 13:00 بتوقيت نيويورك</b>'
            : (gate.session_label ? ' — ' + esc(gate.session_label) : '')) : '') + '.',
        older ? '<a class="btn" href="#/d/' + older + '">تقرير آخر جلسة</a>' : '');
      app.innerHTML = h;
      wireJump();
      return;
    }

    var clk = gateClocks(gate.generated_at_utc);
    if (clk) {
      h += '<div class="stamp">أُعدّ الفحص <b class="lat">' + esc(clk.utc) + '</b> UTC · ' +
        '<b class="lat">' + esc(clk.cairo) + '</b> القاهرة · <b class="lat">' + esc(clk.ny) + '</b> نيويورك' +
        '<br>الأرقام من إغلاق الجلسة السابقة (قبل الافتتاح)</div>';
    }
    h += '<div class="band">النطاق السعري <b class="lat">$' + esc(band[0].toFixed(2)) + ' – $' + esc(band[1].toFixed(2)) +
      '</b> · الأسهم التي دخلت الفحص <b class="lat">' + esc(gate.screened) + '</b></div>';

    if (gate.session) {
      var srcName = gate.session_source === 'cnbc' ? 'CNBC (احتياطي)' : 'ياهو';
      h += '<div class="band">جلسة الأرقام <b class="lat">' + esc(fmtShort(gate.session)) +
        '</b> · المصدر <b>' + esc(srcName) + '</b>' +
        (gate.session_label && String(gate.session_label).indexOf('early close') === 0
          ? ' · <b>إغلاق مبكر 13:00 بتوقيت نيويورك</b>' : '') + '</div>';
      /* نصف يوم: الحجم وRVOL أقل من المعتاد، فعدد أقل يجتاز الشرطين. الجملة
         تأتي من السجل نفسه، وتظهر فقط عندما تكون جلسة الأرقام إغلاقاً مبكراً. */
      if (gate.early_close_note_ar) {
        h += '<div class="band">' + esc(gate.early_close_note_ar) + '</div>';
      }
      if (gate.session_stale) {
        h += '<div class="gempty" style="margin-bottom:12px">تحذير: الأرقام من جلسة <b class="lat">' +
          esc(fmtShort(gate.session)) + '</b>، وليست جلسة اليوم، لأن المصدر لم يُرجع إغلاق جلسة <b class="lat">' +
          esc(fmtShort(gate.feed_newest || '')) + '</b>.</div>';
      }
    }

    /* سجل الفلتر: قياس الفلتر عبر كل الجلسات المسجلة، لا أرباحه. السطر يأتي
       جاهزاً من journal.py كي لا تختلف الأرقام بين الصفحة والتقرير. */
    if (gate.journal_line_ar) {
      h += '<div class="band">' + esc(gate.journal_line_ar) + '</div>';
    }

    if (m.length) {
      h += '<div class="sectitle">مطابقات الفلتر</div>';
      h += '<div class="glist">' + m.map(function (r) {
        return gateRow(r, false) +
          (r.suitability ? '<div class="gwhy">' + esc(r.screen_label || GATE_BADGE[r.suitability] || r.suitability) + '</div>' +
            '<div class="gwhy" style="opacity:.75">' + esc(r.screen_note || GATE_NOTE) + '</div>' : '');
      }).join('') + '</div>';
    } else {
      h += '<div class="gempty big"><div class="geicon">🔍</div>' +
        '<div class="getitle">لا يوجد سهم يطابق شروطك اليوم</div>' +
        '<div class="getext">هذا ليس خطأ في الصفحة. الفلتر لم يجد اسماً يجتاز كل الشروط في هذه الجلسة، ' +
        'ولن يُعرض أي اسم بديل مكانه. الأسماء التي فشلت في شرط واحد على الأقل في القائمة أدناه.</div></div>';
    }

    if (un.length) {
      h += gateSection('فحص غير مكتمل: الفلوت غير متاح',
        'اجتازت السعر والحجم والاتجاه، لكن مصدر البيانات لم يُرجع الفلوت. لا تُعدّ مطابقة.',
        un.map(function (r) { return gateRow(r, false); }).join(''), '');
    }
    if (so.length) {
      h += gateSection('دراسة فقط: تحرك أكثر من 50%',
        'لا تُعدّ مرشحة أبداً، تُعرض للدراسة فقط.',
        so.map(function (r) { return gateRow(r, false); }).join(''), '');
    }
    h += gateSection('المستبعدون، ولماذا',
      'كل اسم دخل الفحص وفشل في شرط، مع سبب واحد واضح.',
      rj.slice(0, 40).map(function (r) { return gateRow(r, true); }).join(''),
      'لا يوجد اسم مستبعد.');

    if (gate.cannot_evaluate && gate.cannot_evaluate.length) {
      h += '<div class="sectitle">ما لا يستطيع هذا الفلتر تقييمه</div>' +
        '<div class="glist">' + gate.cannot_evaluate.map(function (c) {
          var m = GATE_CANNOT[c];
          if (!m) return '<div class="gwhy">· ' + esc(c) + '</div>';
          return '<div class="grow"><div class="gwhy" style="margin-top:0">· ' + esc(m.ar) + '</div>' +
            (m.lat ? '<div class="gnum dim" style="margin-top:3px">' + esc(m.lat) + '</div>' : '') + '</div>';
        }).join('') + '</div>';
    }

    if (rep) {
      h += '<a class="card" href="#/d/' + date + '/legacy" style="display:flex;align-items:center;justify-content:space-between">' +
        '<span><span style="font-weight:700">التقرير القديم (الطريقة السابقة)</span><br>' +
        '<span class="note" style="margin:0">للمقارنة فقط، ليس مطابقة لقواعدك</span></span>' +
        '<span class="chev arw">‹</span></a>';
    }
    h += '<div class="foot">الفلتر لا يوصي بالشراء ولا يعد إشارة دخول · الدخول يدوي بقرارك</div>';
    app.innerHTML = h;
    wireJump();
  }

  /* ---------- views ---------- */
  async function viewDay(date, forceLegacy) {
    app.innerHTML = skeleton(4);
    var res = await Promise.allSettled([getReport(date), listDates(), getGate(date)]);
    var dates = res[1].status === 'fulfilled' ? res[1].value : [];
    var gate = res[2] && res[2].status === 'fulfilled' ? res[2].value : null;
    var legacyRep = res[0].status === 'fulfilled' ? res[0].value : null;
    if (gate && !forceLegacy) return renderGate(date, gate, dates, legacyRep);
    if (res[0].status === 'rejected') return reportError(res[0].reason, date, dates);
    var rep = res[0].value;
    setTitle(fmtShort(rep.date));

    var newer = dates.filter(function (d) { return d > rep.date; }).pop() || null;
    var older = dates.filter(function (d) { return d < rep.date; })[0] || null;

    var h = dateBar(rep.date, newer, older);
    if (forceLegacy && gate) {
      h += '<div class="gempty" style="margin-bottom:12px">الطريقة القديمة: الأرقام في هذه الصفحة من الطريقة السابقة، ' +
        'ولن تطابق صفحة الفلتر، وقد تختلف أسعارها لنفس السهم.</div>';
    }
    h += toolRow(rep.date) + countsRow(rep);
    var clk = reportClocks(rep.generatedAt);
    if (clk) {
      h += '<div class="stamp">أُعدّ التقرير <b class="lat">' + esc(clk.utc) + '</b> UTC · ' +
        '<b class="lat">' + esc(clk.cairo) + '</b> القاهرة · <b class="lat">' + esc(clk.ny) + '</b> نيويورك' +
        '<br>الأرقام من ' + esc(priceBasis(rep)) + '</div>';
    }

    h += '<a class="card" href="#/d/' + rep.date + '/review" style="display:flex;align-items:center;justify-content:space-between">' +
      '<span style="display:flex;align-items:center;gap:9px"><span style="font-size:17px">📉</span>' +
      '<span><span style="font-weight:700">نظرة على السوق</span><br><span class="note" style="margin:0">ملخص الجلسة الأمريكية</span></span></span>' +
      '<span class="chev arw">‹</span></a>';

    if (!rep.stocks.length) {
      h += stateBox('🗒️', 'التقرير موجود لكن بدون أسهم',
        'لم يجد المحلل أسهماً في هذا اليوم. افتح التقرير الكامل من الأسفل.',
        '<a class="btn" href="' + ghBlobUrl(rep.date) + '" target="_blank" rel="noopener">التقرير على GitHub</a>');
    } else {
      h += '<div class="sectitle">قرارات اليوم</div>';
      rep.stocks.forEach(function (s) { h += stockCard(rep, s); });
    }

    h += '<div class="foot">القرارات والأرقام كما وردت في تقرير المشروع دون تغيير · ' +
      '<a href="' + ghBlobUrl(rep.date) + '" target="_blank" rel="noopener" style="color:var(--acc)">الملف الأصلي</a>' +
      (rep.generatedAt ? '<br><span class="lat">' + esc(rep.generatedAt) + '</span>' : '') + '</div>';

    app.innerHTML = h;
    wireJump();
  }

  function reportError(err, date, dates) {
    setTitle('');
    if (err && err.code === 'missing') {
      var newer = dates.filter(function (d) { return d > date; }).pop();
      var older = dates.filter(function (d) { return d < date; })[0];
      var acts = '';
      if (older) acts += '<a class="btn" href="#/d/' + older + '">آخر تقرير: ' + fmtShort(older) + '</a>';
      if (newer) acts += '<a class="btn" href="#/d/' + newer + '">التالي: ' + fmtShort(newer) + '</a>';
      acts += '<a class="btn ghost" href="#/archive">الأرشيف</a>';
      app.innerHTML = dateBar(date, newer || null, older || null) + toolRow(date) +
        stateBox('🗓️', 'لا يوجد تقرير لهذا اليوم',
          'ملف هذا اليوم غير موجود في المستودع.<br><span class="lat" style="display:inline-block;margin:8px 0;padding:3px 9px;border:1px solid var(--line);border-radius:8px">reports/report_' + esc(date) + '.md</span><br>' +
          'أيام العطلة أو الأيام التي لم يعمل فيها السكانر تظهر هكذا.', acts);
      wireJump();
      return;
    }
    var detail = err && err.message ? err.message : String(err);
    app.innerHTML = dateBar(date, null, null) + toolRow(date) +
      stateBox('⚠️', 'تعذر قراءة التقارير',
        'لم تُقرأ ملفات التقرير من المستودع.<br><span class="lat" style="display:inline-block;margin:8px 0;padding:3px 9px;border:1px solid var(--line);border-radius:8px">' + esc(detail) + '</span><br>' +
        '<span class="note">لو المستودع خاص أو الشبكة تحجب الاتصال، تظهر هذه الرسالة.</span>',
        '<button class="btn" onclick="location.reload()">إعادة المحاولة</button><a class="btn ghost" href="#/archive">الأرشيف</a>');
    wireJump();
  }

  async function viewStock(date, ticker) {
    app.innerHTML = skeleton(3);
    var rep;
    try { rep = await getReport(date); }
    catch (err) {
      var dates = [];
      try { dates = await listDates(); } catch (e) {}
      return reportError(err, date, dates);
    }
    var s = rep.stocks.filter(function (x) { return String(x.ticker).toUpperCase() === ticker; })[0];
    setTitle(ticker);
    if (!s) {
      var others = rep.stocks.map(function (x) {
        return '<a class="btn" href="#/d/' + date + '/s/' + encodeURIComponent(x.ticker) + '"><span class="lat">' + esc(x.ticker) + '</span></a>';
      }).join('');
      app.innerHTML = '<a class="back" href="#/d/' + date + '"><span class="arw">›</span> رجوع إلى ' + fmtShort(date) + '</a>' +
        stateBox('🔍', 'السهم غير موجود في تقرير هذا اليوم',
          'هذا الرمز ليس ضمن أسهم ' + fmtShort(date) + ':<br><span class="lat" style="display:inline-block;margin-top:6px;padding:3px 9px;border:1px solid var(--line);border-radius:8px">' + esc(ticker) + '</span>', others);
      return;
    }

    var fund = null;
    try { fund = await getFundamentals(date); } catch (e) {}
    var fundRow = fund && fund.stocks ? fund.stocks.filter(function (x) {
      return String(x.ticker).toUpperCase() === ticker;
    })[0] : null;

    var h = '<a class="back" href="#/d/' + date + '">' + '<span class="arw">›</span> رجوع إلى ' + fmtShort(date) + '</a>';

    h += '<div class="shead">' +
      '<div class="row"><span class="tick">' + (s.emoji ? '<span class="emo">' + esc(s.emoji) + '</span>' : '') +
      '<span class="lat" style="font-size:19px">' + esc(s.ticker) + '</span></span>' + (pill(s.decision) || '<span class="pill" style="opacity:.7">بدون قرار</span>') + '</div>' +
      '<h1>' + esc(s.name) + '</h1>' +
      (s.boards ? '<div class="sector">' + esc(s.boards) + '</div>' : '') +
      '<div class="price lat">' + esc(fmtNum(s.price) || '—') + '</div>' +
      '<div class="pbasis">' + esc(priceBasis(rep)) + '</div>' +
      '<div class="pmeta">' +
      (s.score ? '<span class="pi"><span class="k">النقاط</span><span class="v lat">' + esc(s.score) + '</span></span>' : '') +
      (s.trend ? '<span class="pi"><span class="k">الاتجاه</span><span class="v lat">' + esc(s.trend) + '</span></span>' : '') +
      (s.timeSensitivity ? '<span class="pi"><span class="k">التوقيت</span><span class="v lat">' + esc(s.timeSensitivity) + '</span></span>' : '') +
      '</div></div>';

    if (s.oneLine) {
      h += '<div class="card"><h2>القرار في سطر</h2><div class="prose"><p>' + esc(s.oneLine) + '</p></div></div>';
    }

    var lv = [];
    if (s.price) lv.push({ k: 'السعر', v: fmtNum(s.price) });
    if (s.support) lv.push({ k: 'الدعم', v: fmtNum(s.support), cls: 'up' });
    if (s.resistance) lv.push({ k: 'المقاومة', v: fmtNum(s.resistance), cls: 'dn' });
    if (s.levels.stopLoss) lv.push({ k: 'وقف الخسارة', v: firstNumber(s.levels.stopLoss) || s.levels.stopLoss, title: s.levels.stopLoss, cls: 'dn' });
    if (s.levels.target) lv.push({ k: 'الهدف', v: firstNumber(s.levels.target) || s.levels.target, title: s.levels.target, cls: 'up' });
    if (s.bias) lv.push({ k: 'Bias', v: fmtNum(s.bias) });
    if (lv.length) {
      h += '<div class="card"><h2>المستويات</h2><div class="levels">' + lv.map(function (x) {
        return '<div class="lv ' + (x.cls || '') + '"' + (x.title ? ' title="' + esc(x.title) + '"' : '') +
          '><span class="k">' + esc(x.k) + '</span><span class="v lat' + smallIfLong(x.v) + '">' + esc(x.v) + '</span></div>';
      }).join('') + '</div>';
      var mas = [];
      if (s.ma5) mas.push('<div class="marow"><span class="k">MA5</span><span class="v lat">' + esc(fmtNum(s.ma5)) + '</span></div>');
      if (s.ma10) mas.push('<div class="marow"><span class="k">MA10</span><span class="v lat">' + esc(fmtNum(s.ma10)) + '</span></div>');
      if (s.ma20) mas.push('<div class="marow"><span class="k">MA20</span><span class="v lat">' + esc(fmtNum(s.ma20)) + '</span></div>');
      if (mas.length) h += '<div class="malist">' + mas.join('') + '</div>';
      h += '<div class="levelsnote">الأرقام مقرّبة إلى 3 خانات عشرية للقراءة. القيم الكاملة كما وردت في التقرير داخل «كل ما في هذا السهم» أسفل الصفحة.</div>';
      if (s.levels.idealEntry || s.levels.secondaryEntry) {
        var extra = [];
        if (s.levels.idealEntry) extra.push('<dt>الدخول المثالي</dt><dd class="prose" style="margin:0">' + inline(s.levels.idealEntry) + '</dd>');
        if (s.levels.secondaryEntry) extra.push('<dt>الدخول الثاني</dt><dd class="prose" style="margin:0">' + inline(s.levels.secondaryEntry) + '</dd>');
        h += '<dl class="kv" style="margin-top:10px">' + extra.join('') + '</dl>';
      }
      h += '</div>';
    }

    if (s.positionSize || s.entryPlan || s.riskControl || s.checklist.length) {
      h += '<div class="card"><h2>الخطة</h2>';
      if (s.positionSize) h += '<dl class="kv"><dt>حجم المركز</dt><dd class="prose" style="margin:0">' + inline(s.positionSize) + '</dd></dl>';
      if (s.entryPlan) h += '<dl class="kv"><dt>خطة الدخول</dt><dd class="prose" style="margin:0">' + inline(s.entryPlan) + '</dd></dl>';
      if (s.riskControl) h += '<dl class="kv"><dt>ضبط المخاطر</dt><dd class="prose" style="margin:0">' + inline(s.riskControl) + '</dd></dl>';
      if (s.checklist.length) {
        h += '<div class="note">قائمة التحقق</div><div class="prose"><ul>' +
          s.checklist.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      }
      h += '</div>';
    }

    if (s.positionRows && s.positionRows.length) {
      h += '<div class="card"><h2>حسب مركزك</h2>';
      s.positionRows.forEach(function (r) {
        h += '<dl class="kv"><dt>' + inline(r.label) + '</dt><dd class="prose" style="margin:0">' + inline(r.action) + '</dd></dl>';
      });
      h += '</div>';
    }

    if (s.risks.length || s.watchConditions.length || s.dataLimitations.length || s.confidenceReason) {
      h += '<div class="card"><h2>المخاطر</h2>';
      if (s.risks.length) h += '<div class="prose"><ul>' + s.risks.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      if (s.watchConditions.length) {
        h += '<div class="note">شروط المتابعة</div><div class="prose"><ul>' +
          s.watchConditions.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      }
      if (s.confidenceReason) h += '<div class="note">سبب الثقة</div><div class="prose"><p>' + inline(s.confidenceReason) + '</p></div>';
      if (s.dataLimitations.length) {
        h += '<div class="note">حدود البيانات</div><div class="prose"><ul>' +
          s.dataLimitations.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      }
      h += '</div>';
    }

    if (s.sentiment || s.earnings || s.catalysts.length || s.news) {
      h += '<div class="card"><h2>آخر التحديثات</h2>';
      if (s.sentiment) h += '<dl class="kv"><dt>المعنويات</dt><dd class="prose" style="margin:0">' + inline(s.sentiment) + '</dd></dl>';
      if (s.earnings) h += '<dl class="kv"><dt>توقعات الأرباح</dt><dd class="prose" style="margin:0">' + inline(s.earnings) + '</dd></dl>';
      if (s.catalysts.length) {
        h += '<div class="note">محفزات إيجابية</div><div class="prose"><ul>' +
          s.catalysts.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      }
      if (s.news) {
        h += newsUnavailable(s)
          ? '<dl class="kv"><dt>الأخبار</dt><dd style="margin:0">المصدر لم يُرجع أخباراً لهذا السهم، فالغياب هنا غياب بيانات لا نتيجة بحث.</dd></dl>'
          : '<dl class="kv"><dt>الأخبار</dt><dd class="prose" style="margin:0">' + inline(s.news) + '</dd></dl>';
      }
      h += '</div>';
    }

    /* market cap: only when a source produced it */
    h += '<div class="card"><h2>القيمة السوقية</h2>';
    if (fundRow && typeof fundRow.market_cap === 'number') {
      h += '<dl class="kv"><dt>Market cap</dt><dd class="lat" style="margin:0">' + esc(moneyShort(fundRow.market_cap)) + '</dd>';
      if (fundRow.market_cap_source) h += '<dt>المصدر</dt><dd style="margin:0;font-size:12px;color:var(--mut)">' + esc(fundRow.market_cap_source) + '</dd>';
      h += '</dl>';
    } else {
      h += '<div class="note">غير متاح: التقرير لا يحمل القيمة السوقية، ولم يُكتب ملف البيانات المالية لهذا اليوم بعد. لا تُقدَّر.</div>';
    }
    h += '</div>';

    /* trading data */
    if (s.volume || s.volumeRatio || s.turnoverRate || s.volumeNote) {
      h += '<div class="card"><h2>بيانات التداول</h2><dl class="kv">';
      if (s.volume) h += '<dt>الحجم</dt><dd class="lat" style="margin:0">' + esc(mapUnits(s.volume)) + '</dd>';
      if (s.volumeRatio) h += '<dt>Volume Ratio</dt><dd class="lat" style="margin:0">' + esc(s.volumeRatio) + '</dd>';
      if (s.turnoverRate) h += '<dt>Turnover Rate</dt><dd class="lat" style="margin:0">' + esc(s.turnoverRate) + '%</dd>';
      h += '</dl>';
      if (s.volumeNote) h += '<div class="note">' + esc(s.volumeNote) + '</div>';
      h += '</div>';
    }

    if (s.maAlignment || s.metrics || s.snapshot) {
      h += '<div class="card"><h2>المؤشرات الفنية</h2>';
      if (s.maAlignment) h += '<dl class="kv"><dt>ترتيب المتوسطات</dt><dd class="prose" style="margin:0">' + esc(s.maAlignment) + '</dd></dl>';
      if (s.bullAlignment) h += '<dl class="kv"><dt>ترتيب صعودي</dt><dd class="prose" style="margin:0">' + esc(s.bullAlignment) + '</dd></dl>';
      if (s.trendStrength) h += '<dl class="kv"><dt>قوة الاتجاه</dt><dd class="prose" style="margin:0">' + esc(s.trendStrength) + '</dd></dl>';
      if (s.metrics) {
        var rows = Object.keys(s.metrics).map(function (k) {
          return '<tr><td>' + esc(k) + '</td><td>' + esc(fmtNum(s.metrics[k])) + '</td></tr>';
        }).join('');
        h += '<div class="tablewrap"><table><thead><tr><th>Price Metrics</th><th>Price</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      }
      if (s.snapshot) {
        h += '<div class="tablewrap"><table><thead><tr>' +
          s.snapshot.header.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
          '</tr></thead><tbody><tr>' + s.snapshot.row.map(function (c) { return '<td>' + esc(fmtNum(c)) + '</td>'; }).join('') +
          '</tr></tbody></table></div>';
      }
      h += '</div>';
    }

    if (s.financials || s.dividend) {
      h += '<div class="card"><h2>المالية</h2>';
      if (s.financials && s.financials.header && s.financials.rows[0]) {
        var fh = s.financials.header, fr = s.financials.rows[0];
        h += '<dl class="kv">';
        for (var fi = 0; fi < fh.length; fi++) {
          var flabel = FIN_LABELS[String(fh[fi]).trim()] || String(fh[fi]).trim();
          var fval = fr[fi] == null ? '' : fr[fi];
          if (!fval || fval === 'N/A') continue;
          h += '<dt>' + esc(flabel) + '</dt><dd class="lat" style="margin:0">' + esc(mapUnits(fval)) + '</dd>';
        }
        h += '</dl>';
      }
      if (s.dividend) { h += '<div class="note">توزيعات الأرباح</div>' + renderBlocks([s.dividend]); }
      h += '</div>';
    }

    if (s.weights.length || s.bullSignal || s.bearSignal || s.boards) {
      h += '<div class="card"><h2>مصادر الإشارة</h2>';
      if (s.weights.length) h += '<div class="prose"><ul>' + s.weights.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</ul></div>';
      if (s.bullSignal) h += '<dl class="kv"><dt>أقوى إشارة صعودية</dt><dd class="prose" style="margin:0">' + inline(s.bullSignal) + '</dd></dl>';
      if (s.bearSignal) h += '<dl class="kv"><dt>أقوى إشارة هبوطية</dt><dd class="prose" style="margin:0">' + inline(s.bearSignal) + '</dd></dl>';
      if (s.boards) h += '<dl class="kv"><dt>القطاع</dt><dd class="prose" style="margin:0">' + inline(s.boards) + '</dd></dl>';
      h += '</div>';
    }

    if (s.extra && s.extra.length) {
      h += '<div class="card"><h2>أقسام أخرى في التقرير</h2>' + s.extra.map(function (e) {
        return '<div class="sectitle" style="margin-top:10px">' + esc(e.label) + '</div>' + renderBlocks(e.blocks);
      }).join('') + '</div>';
    }

    if (s.blocks && s.blocks.length) {
      h += '<div class="card"><details class="more"><summary>كل ما في هذا السهم في التقرير (كما هو)</summary>' +
        renderBlocks(s.blocks) + '</details></div>';
    }
    if (s.dataSources) h += '<div class="note" style="margin:6px 4px">' + esc(s.dataSources) + '</div>';
    h += '<div class="foot">القيم والقرارات منقولة من التقرير دون تغيير · ' +
      '<a href="' + ghBlobUrl(date) + '" target="_blank" rel="noopener" style="color:var(--acc)">الملف الأصلي</a></div>';

    app.innerHTML = h;
    window.scrollTo(0, 0);
  }

  async function viewReview(date) {
    app.innerHTML = skeleton(3);
    setTitle('نظرة على السوق');
    var rv;
    try { rv = await getReview(date); }
    catch (err) {
      app.innerHTML = '<a class="back" href="#/d/' + date + '"><span class="arw">›</span> رجوع إلى ' + fmtShort(date) + '</a>' +
        stateBox('🗓️', 'لا توجد نظرة على السوق لهذا اليوم',
          'الملف <span class="lat">reports/market_review_' + esc(date) + '.md</span> غير موجود.' +
          (err.code === 'missing' ? '' : ' التفصيل: <span class="lat">' + esc(err.message) + '</span>'),
          '<a class="btn" href="#/d/' + date + '">تقرير اليوم</a>');
      return;
    }
    var h = '<a class="back" href="#/d/' + date + '"><span class="arw">›</span> رجوع إلى ' + fmtShort(date) + '</a>';
    h += '<div class="datebox" style="text-align:start;margin-bottom:12px"><div class="d1">نظرة على السوق</div>' +
      '<div class="d2">' + fmtLong(date) + '</div></div>';
    rv.sections.forEach(function (sec) {
      var blocks = (sec.blocks || []).filter(function (b) { return !(b.type === 'heading' && b.level <= 1); });
      if (!sec.label) {
        if (blocks.length) h += '<div class="card">' + renderBlocks(blocks) + '</div>';
        return;
      }
      if (!blocks.length) return;
      h += '<div class="card"><h2 class="ltr">' + esc(sec.plain) + '</h2>' + renderBlocks(blocks, { indexLabels: true }) + '</div>';
    });
    h += '<div class="foot">النص كما ورد في تقرير المشروع دون تغيير</div>';
    app.innerHTML = h;
    window.scrollTo(0, 0);
  }

  async function viewArchive() {
    app.innerHTML = skeleton(4);
    setTitle('الأرشيف');
    var dates;
    try { dates = await listDates(); }
    catch (err) {
      app.innerHTML = stateBox('⚠️', 'تعذر تحميل قائمة التقارير',
        'التفصيل: <span class="lat">' + esc(err.message) + '</span>',
        '<button class="btn" onclick="location.reload()">إعادة المحاولة</button>');
      return;
    }
    var h = '<div class="datebox" style="text-align:start;margin-bottom:14px"><div class="d1">الأرشيف</div>' +
      '<div class="d2"><span class="lat">' + dates.length + '</span> تقرير · من الأحدث للأقدم</div></div>';

    dates.forEach(function (d) {
      h += '<a class="arow" href="#/d/' + d + '" data-date="' + d + '">' +
        '<div class="top"><span class="d1">' + fmtLong(d) + '</span><span class="d2 lat">' +
        d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + '</span></div>' +
        '<div class="acounts" data-slot="counts"><span class="lat" style="opacity:.5">…</span></div>' +
        '<div class="astocks" data-slot="stocks"></div>' +
        '</a>';
    });
    h += '<div class="foot">التقارير تُقرأ مباشرة من المستودع</div>';
    app.innerHTML = h;

    await mapLimit(dates, 4, async function (d) {
      var rep;
      try { rep = await getReport(d); } catch (e) { return; }
      var row = app.querySelector('.arow[data-date="' + d + '"]');
      if (!row) return;
      var c = row.querySelector('[data-slot="counts"]');
      if (c) {
        c.innerHTML = (rep.analyzed ? '<span><b class="lat">' + esc(rep.analyzed) + '</b> أسهم</span>' : '') +
          (rep.counts || []).map(function (x) {
            return '<span>' + (x.emoji ? esc(x.emoji) + ' ' : '') + '<span class="lat">' + esc(x.label) +
              '</span> <b class="lat">' + esc(x.value) + '</b></span>';
          }).join('');
      }
      var st = row.querySelector('[data-slot="stocks"]');
      if (st) {
        st.innerHTML = rep.stocks.map(function (s) {
          var arw = AR_DECISION[String(s.decision).toLowerCase()];
          return '<span class="mini ' + decClass(s.decision) + '">' + (s.emoji ? esc(s.emoji) + ' ' : '') +
            '<span class="lat">' + esc(s.ticker) + '</span>' + (arw ? ' ' + esc(arw) : ' ' + esc(s.decision)) + '</span>';
        }).join('');
      }
    });
  }

  /* ---------- router ---------- */
  function route() {
    var hash = location.hash.replace(/^#/, '');
    var parts = hash.split('/').filter(Boolean);
    window.scrollTo(0, 0);
    if (!parts.length) {
      app.innerHTML = skeleton(3);
      listDates().then(function (dates) {
        location.replace('#/d/' + (dates[0] || ymd(new Date())));
      }).catch(function () {
        location.replace('#/d/' + ymd(new Date()));
      });
      return;
    }
    if (parts[0] === 'archive') return viewArchive();
    if (parts[0] === 'd' && /^\d{8}$/.test(parts[1] || '')) {
      if (parts[2] === 's' && parts[3]) return viewStock(parts[1], decodeURIComponent(parts[3]).toUpperCase());
      if (parts[2] === 'review') return viewReview(parts[1]);
      if (parts[2] === 'legacy') return viewDay(parts[1], true);
      return viewDay(parts[1]);
    }
    location.replace('#/');
  }

  window.addEventListener('hashchange', route);
  route();
})();
