/* parser.js — reads the daily_stock_analysis markdown reports.
   No dependencies. Works in the browser (window.DSA) and in node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DSA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;

  function stripEmoji(s) {
    return String(s == null ? '' : s).replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
  }

  function splitRow(line) {
    var s = line.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    return s.split('|').map(function (c) { return c.trim(); });
  }

  var TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  function parseMarkdown(md) {
    var lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
    var blocks = [];
    var i = 0;
    function isBullet(s) { return /^\s*([-*+]|\d+[.)])\s+/.test(s); }
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }
      var h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) { blocks.push({ type: 'heading', level: h[1].length, text: h[2] }); i++; continue; }
      if (/^\s*\|/.test(line)) {
        var raw = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) { raw.push(lines[i]); i++; }
        var cells = raw.map(splitRow);
        var header = null, rows = [];
        if (raw.length >= 2 && TABLE_SEP.test(raw[1])) { header = cells[0]; rows = cells.slice(2); }
        else rows = cells;
        blocks.push({ type: 'table', header: header, rows: rows });
        continue;
      }
      if (/^\s*>/.test(line)) {
        var q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        blocks.push({ type: 'quote', text: q.join(' ').trim() });
        continue;
      }
      if (isBullet(line)) {
        var ordered = /^\s*\d+[.)]\s+/.test(line);
        var items = [];
        while (i < lines.length && isBullet(lines[i])) {
          var item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '');
          i++;
          while (i < lines.length && lines[i].trim() && !isBullet(lines[i]) &&
                 !/^\s*\|/.test(lines[i]) && !/^\s{0,3}#/.test(lines[i]) && !/^\s*>/.test(lines[i])) {
            item += ' ' + lines[i].trim(); i++;
          }
          items.push(item.trim());
        }
        blocks.push({ type: ordered ? 'ol' : 'ul', items: items });
        continue;
      }
      var buf = [line.trim()];
      i++;
      while (i < lines.length && lines[i].trim() && !/^\s*\|/.test(lines[i]) &&
             !/^\s{0,3}#/.test(lines[i]) && !/^\s*>/.test(lines[i]) && !isBullet(lines[i]) &&
             !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[i]) &&
             !/^\*\*[^*]{1,60}\*\*\s*:/.test(lines[i].trim())) {
        buf.push(lines[i].trim()); i++;
      }
      blocks.push({ type: 'p', text: buf.join(' ') });
    }
    return blocks;
  }

  function splitSections(blocks, level) {
    var out = [], cur = { label: '', blocks: [] };
    for (var k = 0; k < blocks.length; k++) {
      var b = blocks[k];
      if (b.type === 'heading' && b.level === level) { out.push(cur); cur = { label: b.text, blocks: [] }; }
      else cur.blocks.push(b);
    }
    out.push(cur);
    return out.filter(function (s) { return s.label || s.blocks.length; });
  }

  /* Turn a section's blocks into [{label, value, list, blocks}] so that
     "**🚨 Risk Alerts**:" + a following list stay together. */
  function labeledGroups(blocks) {
    var groups = [], pending = null;
    for (var k = 0; k < blocks.length; k++) {
      var b = blocks[k];
      if (b.type === 'p') {
        var m = /^\*\*(.+?)\*\*\s*:\s*(.*)$/.exec(b.text.trim());
        if (m) { pending = { label: m[1], value: m[2].trim(), list: [], blocks: [] }; groups.push(pending); continue; }
      }
      if (!pending) { pending = { label: '', value: '', list: [], blocks: [] }; groups.push(pending); }
      if ((b.type === 'ul' || b.type === 'ol') && pending.list.length === 0) pending.list = b.items;
      else pending.blocks.push(b);
    }
    return groups;
  }

  function firstLabeled(groups, re) {
    for (var k = 0; k < groups.length; k++) if (re.test(groups[k].label)) return groups[k];
    return null;
  }

  function tableToMap(block) {
    var map = {}, order = [];
    if (!block) return map;
    for (var r = 0; r < block.rows.length; r++) {
      var row = block.rows[r];
      if (!row || row.length < 2) continue;
      var key = stripEmoji(row[0]);
      map[key] = row.slice(1).join(' | ');
      order.push(key);
    }
    return map;
  }

  function findTable(blocks, headerRe) {
    for (var k = 0; k < blocks.length; k++) {
      var b = blocks[k];
      if (b.type !== 'table') continue;
      var first = b.header ? stripEmoji(b.header[0] || '') : '';
      if (!headerRe || headerRe.test(first) || headerRe.test((b.header || []).join(' '))) return b;
    }
    return null;
  }

  var SECTION_KEYS = [
    ['keyUpdates', /key update|update/i],
    ['core', /core conclusion|conclusion/i],
    ['snapshot', /market snapshot|snapshot/i],
    ['dataView', /data view|indicator/i],
    ['guardrail', /guardrail|phase/i],
    ['battle', /battle plan|plan/i],
    ['attribution', /attribution|signal/i],
    ['financials', /financial summary|financial/i],
    ['dividend', /shareholder return|dividend/i],
    ['boards', /related board|board/i]
  ];

  function buildStock(section, summaryItem) {
    var heading = section.label || '';
    var emoji = '', name = heading, ticker = '';
    var paren = /^(.*?)\s*\(([A-Za-z0-9.\-]{1,10})\)\s*$/.exec(stripEmoji(heading));
    if (paren) { name = paren[1]; ticker = paren[2]; }
    var em = new RegExp('^\\s*(' + EMOJI_RE.source + ')+', 'u').exec(heading);
    if (em) emoji = em[0].trim();

    var secs = splitSections(section.blocks, 3);
    var byKey = {}, extra = [];
    secs.forEach(function (s) {
      var plain = stripEmoji(s.label);
      var matched = null;
      for (var k = 0; k < SECTION_KEYS.length; k++) {
        if (SECTION_KEYS[k][1].test(plain)) { matched = SECTION_KEYS[k][0]; break; }
      }
      if (matched && !byKey[matched]) { byKey[matched] = s; byKey[matched].plain = plain; }
      else if (s.label) extra.push({ label: plain, blocks: s.blocks });
    });

    var stock = {
      emoji: emoji, name: name, ticker: ticker, heading: heading,
      decision: '', trend: '', score: '', oneLine: '', timeSensitivity: '',
      price: '', support: '', resistance: '', ma5: '', ma10: '', ma20: '', bias: '',
      volume: '', volumeRatio: '', turnoverRate: '', volumeNote: '',
      maAlignment: '', trendStrength: '', bullAlignment: '',
      sentiment: '', earnings: '', news: '', risks: [], catalysts: [],
      levels: {}, positionSize: '', entryPlan: '', riskControl: '', checklist: [],
      watchConditions: [], confidenceReason: '', dataLimitations: [], nextCheck: '', actionWindow: '', currentAction: '',
      weights: [], bullSignal: '', bearSignal: '',
      snapshot: null, metrics: null, financials: null, dividend: null,
      boards: '', dataSources: '', positionRows: [],
      extra: extra, sections: byKey
    };

    if (summaryItem) {
      stock.decision = summaryItem.decision || '';
      stock.score = summaryItem.score || '';
      stock.trend = summaryItem.trend || '';
      if (summaryItem.emoji) stock.emoji = summaryItem.emoji;
    }

    /* Key updates */
    if (byKey.keyUpdates) {
      var kg = labeledGroups(byKey.keyUpdates.blocks);
      var g;
      if ((g = firstLabeled(kg, /sentiment/i))) stock.sentiment = g.value || g.blocks.map(textOf).join(' ');
      if ((g = firstLabeled(kg, /earnings/i))) stock.earnings = g.value || g.blocks.map(textOf).join(' ');
      if ((g = firstLabeled(kg, /risk alert|risk/i))) stock.risks = g.list.length ? g.list : (g.value ? [g.value] : []);
      if ((g = firstLabeled(kg, /catalyst|positive/i))) stock.catalysts = g.list.length ? g.list : (g.value ? [g.value] : []);
      if ((g = firstLabeled(kg, /news/i))) stock.news = g.value || g.blocks.map(textOf).join(' ');
    }

    /* Core conclusion */
    if (byKey.core) {
      var cb = byKey.core.blocks;
      for (var k = 0; k < cb.length; k++) {
        var b = cb[k];
        if (b.type === 'p') {
          var dm = /^\*\*(.+?)\*\*\s*\|\s*(.+)$/.exec(b.text.trim());
          if (dm && !stock.decisionLine) {
            stock.decisionLine = stripEmoji(dm[1]).trim();
            if (!stock.decision) stock.decision = stock.decisionLine;
            stock.trend = stock.trend || dm[2].trim();
          }
          var ts = /^\s*.*?\*\*Time Sensitivity\*\*\s*:\s*(.*)$/i.exec(b.text.trim());
          if (ts) stock.timeSensitivity = ts[1].trim();
        }
        if (b.type === 'quote') {
          var om = /\*\*One-line Decision\*\*\s*:\s*(.*)$/i.exec(b.text.trim());
          stock.oneLine = om ? om[1].trim() : b.text.trim();
        }
        if (b.type === 'table' && b.header && /position/i.test(b.header[0] || '')) {
          stock.positionRows = b.rows.map(function (r) { return { label: r[0] || '', action: r[1] || '' }; });
        }
      }
    }

    /* Data view */
    if (byKey.dataView) {
      var dv = byKey.dataView.blocks;
      var mt = findTable(dv, /price metric|price/i);
      if (mt) {
        stock.metrics = tableToMap(mt);
        stock.price = stock.metrics['Price'] || '';
        stock.ma5 = stock.metrics['MA5'] || '';
        stock.ma10 = stock.metrics['MA10'] || '';
        stock.ma20 = stock.metrics['MA20'] || '';
        stock.bias = stock.metrics['Bias (MA5)'] || stock.metrics['Bias'] || '';
        stock.support = stock.metrics['Support'] || '';
        stock.resistance = stock.metrics['Resistance'] || '';
      }
      dv.forEach(function (b) {
        if (b.type !== 'p') return;
        if (/^\*[^*]/.test(b.text.trim()) && /volume/i.test(b.text)) stock.volumeNote = b.text.replace(/^\*|\*$/g, '').trim();
        var t = b.text.trim();
        if (/^\*\*Volume\*\*/i.test(t)) {
          var vrest = t.replace(/^\*\*Volume\*\*\s*:\s*/i, '').split('💡')[0];
          var vparts = vrest.split(/\s*\|\s*/);
          vparts.forEach(function (v) {
            var vr = /Volume Ratio\s*([^|]*)/i.exec(v);
            if (vr) stock.volumeRatio = vr[1].trim();
            var tr = /Turnover Rate\s*([^|]*)/i.exec(v);
            if (tr) stock.turnoverRate = tr[1].replace(/%\s*$/, '').trim();
          });
        }
        if (/\*\*MA Alignment\*\*/i.test(t)) {
          var m = /^\*\*MA Alignment\*\*\s*:\s*(.*)$/i.exec(t);
          var rest = m ? m[1] : t;
          var parts = rest.split(/\s*\|\s*/);
          stock.maAlignment = parts[0] || '';
          parts.slice(1).forEach(function (p) {
            if (/bullish alignment/i.test(p)) stock.bullAlignment = p.replace(/^\*\*|\*\*$/g, '').trim();
            if (/trend strength/i.test(p)) stock.trendStrength = p.split(':').slice(1).join(':').trim();
          });
        }
      });
    }

    /* Battle plan */
    if (byKey.battle) {
      var bp = byKey.battle.blocks;
      var lt = findTable(bp, /action level/i);
      if (lt) {
        lt.rows.forEach(function (r) {
          var key = stripEmoji(r[0] || '');
          if (/ideal|entry 1|entry point/i.test(key)) stock.levels.idealEntry = r[1] || '';
          else if (/secondary/i.test(key)) stock.levels.secondaryEntry = r[1] || '';
          else if (/stop/i.test(key)) stock.levels.stopLoss = r[1] || '';
          else if (/target/i.test(key)) stock.levels.target = r[1] || '';
          else if (key) stock.levels[key] = r[1] || '';
        });
      }
      var bg = labeledGroups(bp);
      var pg = firstLabeled(bg, /position size/i);
      if (pg) {
        stock.positionSize = pg.value || '';
        pg.list.forEach(function (item) {
          if (/^entry plan/i.test(item)) stock.entryPlan = item.replace(/^entry plan\s*:\s*/i, '');
          else if (/^risk control/i.test(item)) stock.riskControl = item.replace(/^risk control\s*:\s*/i, '');
        });
      }
      var cg = firstLabeled(bg, /checklist/i);
      if (cg) stock.checklist = cg.list;
      if (!stock.checklist.length) {
        for (var k2 = 0; k2 < bp.length; k2++) if (bp[k2].type === 'ul') stock.checklist = bp[k2].items;
      }
    }

    /* Guardrail */
    if (byKey.guardrail) {
      var gb = byKey.guardrail.blocks;
      var gt = findTable(gb, /action window/i);
      if (gt && gt.rows[0]) {
        stock.actionWindow = gt.rows[0][0] || '';
        stock.currentAction = gt.rows[0][1] || '';
        stock.nextCheck = gt.rows[0][2] || '';
      }
      var gg = labeledGroups(gb);
      var wg = firstLabeled(gg, /watch condition/i);
      if (wg) stock.watchConditions = wg.list;
      var cr = firstLabeled(gg, /confidence reason/i);
      if (cr) stock.confidenceReason = cr.value || cr.blocks.map(textOf).join(' ');
      var dl = firstLabeled(gg, /data limitation/i);
      if (dl) stock.dataLimitations = dl.list;
    }

    /* Attribution */
    if (byKey.attribution) {
      var ab = byKey.attribution.blocks;
      ab.forEach(function (b) {
        if (b.type === 'ul') stock.weights = stock.weights.concat(b.items);
        if (b.type === 'p') {
          var t = b.text.trim();
          var bm = /^\*\*(.+?)\*\*\s*:\s*(.*)$/.exec(t);
          if (bm) {
            if (/bullish signal/i.test(bm[1])) stock.bullSignal = bm[2].trim();
            else if (/bearish signal/i.test(bm[1])) stock.bearSignal = bm[2].trim();
          }
        }
      });
    }

    if (byKey.snapshot) {
      var st = findTable(byKey.snapshot.blocks, /close/i) || findTable(byKey.snapshot.blocks, null);
      if (st && st.header && st.rows[0]) {
        stock.snapshot = { header: st.header, row: st.rows[0] };
        if (!stock.price) {
          var ci = st.header.findIndex(function (h) { return /^close$/i.test(stripEmoji(h)); });
          if (ci >= 0) stock.price = st.rows[0][ci];
        }
        var vi = st.header.findIndex(function (h) { return /^volume$/i.test(stripEmoji(h)); });
        if (vi >= 0) stock.volume = st.rows[0][vi] || '';
      }
    }
    if (byKey.financials) stock.financials = findTable(byKey.financials.blocks, null);
    if (byKey.dividend) stock.dividend = findTable(byKey.dividend.blocks, null);
    if (byKey.boards) {
      stock.boards = byKey.boards.blocks.map(textOf).filter(Boolean).join(' ').split('📋')[0].split('Data Sources')[0].replace(/[\s*]+$/, '').trim();
    }
    /* Fallbacks: a renamed, reordered or missing section must not lose the decision,
       the one-line call or the price. */
    if (!stock.decision || !stock.oneLine || !stock.price || !stock.support) {
      for (var fb = 0; fb < section.blocks.length; fb++) {
        var b2 = section.blocks[fb];
        if (!stock.decision && b2.type === 'p') {
          var dm2 = /^\*\*([^*]{1,40})\*\*\s*\|\s*(.+)$/.exec(b2.text.trim());
          if (dm2) {
            stock.decision = stripEmoji(dm2[1]).trim();
            stock.trend = stock.trend || dm2[2].trim();
          }
        }
        if (!stock.oneLine && b2.type === 'quote' && /decision/i.test(b2.text)) {
          var om2 = /\*\*One-line Decision\*\*\s*:\s*(.*)$/i.exec(b2.text.trim());
          stock.oneLine = om2 ? om2[1].trim() : b2.text.replace(/^\*\*[^*]*\*\*\s*:\s*/, '').trim();
        }
        if (b2.type === 'table') {
          if (!stock.price && b2.header) {
            var ci2 = b2.header.findIndex(function (h) { return /^close$/i.test(stripEmoji(h)); });
            if (ci2 >= 0 && b2.rows[0]) stock.price = b2.rows[0][ci2];
          }
          b2.rows.forEach(function (r) {
            var k2 = stripEmoji(r[0] || '');
            if (!stock.support && /^support$/i.test(k2)) stock.support = r[1] || '';
            if (!stock.resistance && /^resistance$/i.test(k2)) stock.resistance = r[1] || '';
            if (!stock.price && /^price$/i.test(k2)) stock.price = r[1] || '';
          });
        }
      }
    }

    var allBlocks = section.blocks;
    for (var k3 = allBlocks.length - 1; k3 >= 0; k3--) {
      var bb = allBlocks[k3];
      if (bb.type === 'p' && /^\*📋|Data Sources/i.test(bb.text)) { stock.dataSources = bb.text.replace(/^\*|\*$/g, '').trim(); break; }
    }
    return stock;
  }

  function textOf(b) {
    if (!b) return '';
    if (b.type === 'p' || b.type === 'quote' || b.type === 'heading') return b.text;
    if (b.type === 'ul' || b.type === 'ol') return b.items.join(' · ');
    if (b.type === 'table') return (b.header || []).join(' · ');
    return '';
  }

  function structureReport(md) {
    var blocks = parseMarkdown(md);
    var out = {
      date: '', title: '', analyzed: '', counts: [], marketStatus: '',
      summary: [], stocks: [], blocks: blocks, extraTop: []
    };
    var k;
    for (k = 0; k < blocks.length; k++) {
      if (blocks[k].type === 'heading' && blocks[k].level === 1) { out.title = blocks[k].text; break; }
    }
    var dm = /(\d{4})-(\d{2})-(\d{2})/.exec(out.title);
    if (dm) out.date = dm[1] + dm[2] + dm[3];

    /* Preamble (between the H1 and the first H2): analyzed count, decision counts, market status */
    var firstH2 = -1, j0;
    for (j0 = 0; j0 < blocks.length; j0++) {
      if (blocks[j0].type === 'heading' && blocks[j0].level === 2) { firstH2 = j0; break; }
    }
    var pre = blocks.slice(0, firstH2 === -1 ? blocks.length : firstH2);
    pre.forEach(function (b) {
      var t = textOf(b) || '';
      var a = /Analyzed\s+\*{0,2}(\d+)/i.exec(t);
      if (a) out.analyzed = a[1];
      var ms = /Market status\s*:\s*([^\n]+)/i.exec(t);
      if (ms) out.marketStatus = ms[1].trim();
      var countRe = /(\p{Extended_Pictographic}+)?\s*(Buy|Watch|Sell|Reduce|Hold|Avoid)\s*:\s*(\d+)/gu, cm;
      while ((cm = countRe.exec(t))) out.counts.push({ emoji: cm[1] || '', label: cm[2], value: cm[3] });
    });

    var h2 = splitSections(blocks, 2);
    var stockSections = [];
    h2.forEach(function (s) {
      var plain = stripEmoji(s.label);
      if (/^summary$/i.test(plain)) {
        out.summaryBlocks = s.blocks;
        var text = s.blocks.map(function (b) { return textOf(b) || ''; }).join('\n');
        var itemRe = /(\p{Extended_Pictographic}+)?\s*\*\*(.+?)\(([A-Za-z0-9.\-]{1,10})\)\*\*\s*:\s*(.*?)(?=\s+(?:\p{Extended_Pictographic}\s*)?\*\*|$)/gsu, m;
        while ((m = itemRe.exec(text))) {
          var rest = m[4].split('|').map(function (x) { return x.trim(); });
          var decision = rest[0] || '';
          var score = '', trend = '';
          rest.slice(1).forEach(function (x) {
            var sm = /score\s*(\d+)/i.exec(x);
            if (sm) score = sm[1]; else if (x) trend = x;
          });
          out.summary.push({ emoji: (m[1] || '').trim(), name: m[2].trim(), ticker: m[3], decision: decision, score: score, trend: trend });
        }
      } else if (s.label) {
        stockSections.push(s);
      } else if (s.blocks.length) {
        out.extraTop = s.blocks;
      }
    });

    stockSections.forEach(function (s) {
      var tick = /\(([A-Za-z0-9.\-]{1,10})\)\s*$/.exec(stripEmoji(s.label));
      var code = tick ? tick[1] : '';
      var item = null;
      for (var j = 0; j < out.summary.length; j++) if (out.summary[j].ticker === code) { item = out.summary[j]; break; }
      var st = buildStock(s, item);
      st.blocks = s.blocks;
      out.stocks.push(st);
    });

    /* footer: generated at / model */
    var tail = blocks.slice(-6);
    tail.forEach(function (b) {
      if (b.type !== 'p') return;
      var g = /Generated At\s*[:：]\s*([^\n]*?)(?=\s*\*?\s*Model\s*[:：]|$)/i.exec(b.text);
      if (g) out.generatedAt = g[1].replace(/[\*]+$/, "").trim();
      var mo = /Model\s*[:：]\s*([\s\S]*?)\*?\s*$/i.exec(b.text);
      if (mo) out.model = mo[1].replace(/\*+$/g, '').trim();
    });
    return out;
  }

  function structureReview(md) {
    var blocks = parseMarkdown(md);
    var out = { date: '', recapTitle: '', sections: [], blocks: blocks };
    var h2 = splitSections(blocks, 2);
    var body = [];
    h2.forEach(function (s) {
      if (!s.label) { body = body.concat(s.blocks); return; }
      out.recapTitle = s.label;
      var dm = /(\d{4})-(\d{2})-(\d{2})/.exec(s.label);
      if (dm) out.date = dm[1] + dm[2] + dm[3];
      body = body.concat(s.blocks);
    });
    out.sections = splitSections(body, 3).filter(function (s) { return s.label || s.blocks.length; }).map(function (s) {
      var num = /^\s*(\d+)\.\s*(.*)$/.exec(s.label);
      return {
        label: s.label,
        plain: stripEmoji(s.label),
        number: num ? num[1] : '',
        blocks: s.blocks
      };
    });
    return out;
  }

  return {
    parseMarkdown: parseMarkdown,
    structureReport: structureReport,
    structureReview: structureReview,
    stripEmoji: stripEmoji,
    labeledGroups: labeledGroups,
    textOf: textOf
  };
});
