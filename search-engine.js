/* باحث ملفات الإكسل — محرك البحث (نسخة الآيفون PWA)
   نقل أمين لمنطق v2.35 في app.py: العادي يطلع كل النتائج المحتملة،
   الذكي يصفّي ويرتّب ويخفي رقم الكتاب/التاريخ (ذكي ≤ عادي).
   يعمل بالمتصفح (window.ExcelSearchEngine) وبـNode للاختبار. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExcelSearchEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- توحيد النصوص ---------- */
  var MAP = {
    'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا',
    'ة': 'ه', 'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و',
    'ک': 'ك', 'ی': 'ي'
  };
  for (var i = 0; i < 10; i++) {
    MAP[String.fromCharCode(0x0660 + i)] = String(i);
    MAP[String.fromCharCode(0x06F0 + i)] = String(i);
  }
  var STRIP = /[\u064B-\u065F\u0640\u0670\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;
  var SEP_RE = /(?<=\d)\s*[/\\\-–—م]\s*(?=\d)/g;

  function normalize(s) {
    s = String(s == null ? '' : s).toLowerCase();
    s = s.replace(/[أإآٱةىئؤکی٠-٩۰-۹]/g, function (ch) { return MAP[ch] || ch; });
    s = s.replace(STRIP, '');
    s = s.replace(SEP_RE, '/');
    s = s.replace(/\s+/g, ' ');
    return s.trim();
  }

  var CLASSES = { 'ا': '[اأإآٱ]', 'ه': '[هة]', 'ي': '[يىئ]', 'و': '[وؤ]', 'ك': '[كک]' };
  var DIA = '[\\u064B-\\u065F\\u0640\\u0670\\u200e\\u200f\\u061c\\u202a-\\u202e\\u2066-\\u2069]*';
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function digitClass(d) {
    var n = d.charCodeAt(0) - 48;
    return '[' + d + String.fromCharCode(0x0660 + n) + String.fromCharCode(0x06F0 + n) + ']';
  }
  function tolChar(ch) {
    var base;
    if (ch >= '0' && ch <= '9') base = digitClass(ch);
    else if (CLASSES[ch]) base = CLASSES[ch];
    else base = esc(ch);
    return base + DIA;
  }
  function tolPattern(s) {
    var parts = [];
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === ' ') parts.push('\\s+');
      else if (ch === '/' && i > 0 && i < s.length - 1 &&
               /\d/.test(s[i - 1]) && /\d/.test(s[i + 1]))
        parts.push('\\s*[/\\\\\\-–—م]\\s*' + DIA);
      else parts.push(tolChar(ch));
    }
    return parts.join('');
  }
  function buildHighlightRegex(qn, bound) {
    var pat = tolPattern(qn);
    if (bound) {
      if (/\d/.test(qn[0])) pat = '(?<!\\d)' + pat;
      if (/\d/.test(qn[qn.length - 1])) pat = pat + '(?!\\d)';
    }
    return new RegExp(pat, 'giu');
  }
  function colLetter(n) {
    n += 1; var s = '';
    while (n) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  /* ---------- خطة البحث ---------- */
  var SEPS0 = '[ \\t/\\\\\\-–—.،,:;_]*';
  var SEPCLS = '[ \\t/\\\\\\-–—.،,:;_()]';
  var WORD = '[^\\s\\x00/\\\\\\-–—.،,:;_()]+';
  var GAP = '(?:' + SEPCLS + '*' + WORD + '){0,2}' + SEPCLS + '*';
  var LETTER = '\\p{L}';
  var LETTER_BEFORE = '(?<!' + LETTER + ')';
  var LETTER_AFTER = '(?!' + LETTER + ')';

  function casePattern(groups, mode) {
    var segs = groups.map(function (g) {
      if (g[0] === 'D')
        return mode === 'norm' ? esc(g[1]) : g[1].split('').map(tolChar).join('');
      return g[1].split('').map(function (c) {
        return mode === 'norm' ? esc(c) : tolChar(c);
      }).join('[\\s./]*');
    });
    var pre = groups[0][0] === 'D' ? '(?<!\\d)' : LETTER_BEFORE;
    var post = groups[groups.length - 1][0] === 'D' ? '(?!\\d)' : LETTER_AFTER;
    return pre + segs.join(SEPS0) + post;
  }
  function casePlan(groups) {
    var bwd = groups.slice().reverse();
    var nAlt = '(?:' + casePattern(groups, 'norm') + ')|(?:' + casePattern(bwd, 'norm') + ')';
    var hAlt = '(?:' + casePattern(groups, 'orig') + ')|(?:' + casePattern(bwd, 'orig') + ')';
    var digits = groups.filter(function (g) { return g[0] === 'D'; })
      .map(function (g) { return g[1]; })
      .sort(function (a, b) { return b.length - a.length; });
    return { kind: 'case', normRx: new RegExp(nAlt, 'u'),
             hlRx: new RegExp(hAlt, 'giu'), must: [digits[0]] };
  }

  var PROP_SEP_N = '(?:[ \\t]*(?:[/.\\-][ \\t]*م?[ \\t]*|م[ \\t]*)|[ \\t]+)';
  var PROP_SEP_H = '(?:[ \\t]*(?:[/\\\\\\-–—.][ \\t]*م?[ \\t]*|م[ \\t]*)|[ \\t]+)';
  var N_DIGITS = '\\d+';
  var H_DIGITS = '[0-9\\u0660-\\u0669\\u06f0-\\u06f9]+';

  function compPattern(comp, mode) {
    var stripped = comp.replace(/^0+/, '') || '0';
    if (mode === 'norm') return stripped === '0' ? '0+' : '0*' + esc(stripped);
    var zero = tolChar('0');
    if (stripped === '0') return '(?:' + zero + ')+';
    return '(?:' + zero + ')*' + stripped.split('').map(tolChar).join('');
  }
  function propComponents(qn) {
    if (!/^[\d\s/م.\-\\]+$/.test(qn)) return null;
    if (qn.replace(/ /g, '').indexOf('مم') >= 0) return null;
    var comps = qn.match(/\d+/g) || [];
    return comps.length >= 2 ? comps : null;
  }
  function permutations(arr) {
    if (arr.length <= 1) return [arr];
    var out = [];
    arr.forEach(function (v, idx) {
      var rest = arr.slice(0, idx).concat(arr.slice(idx + 1));
      permutations(rest).forEach(function (p) { out.push([v].concat(p)); });
    });
    return out;
  }
  function propPattern(comps, mode) {
    var sep = mode === 'norm' ? PROP_SEP_N : PROP_SEP_H;
    var digits = mode === 'norm' ? N_DIGITS : H_DIGITS;
    var pats = comps.map(function (c) { return compPattern(c, mode); });
    var orders;
    if (comps.length <= 4) {
      orders = []; var seen = {};
      permutations(comps.map(function (_, i) { return i; })).forEach(function (perm) {
        var key = perm.map(function (i) { return comps[i].replace(/^0+/, '') || '0'; }).join(',');
        if (!seen[key]) { seen[key] = 1; orders.push(perm); }
      });
    } else {
      var idx = comps.map(function (_, i) { return i; });
      orders = [idx, idx.slice().reverse()];
    }
    var permAlts = orders.map(function (perm) {
      return perm.map(function (i) { return pats[i]; }).join(sep);
    }).join('|');
    var contiguous = '(?<!\\d)(?:' + permAlts + ')(?!\\d)';
    var counts = {};
    comps.forEach(function (c) {
      var k = c.replace(/^0+/, '') || '0'; counts[k] = (counts[k] || 0) + 1;
    });
    var lookaheads = '';
    Object.keys(counts).forEach(function (comp) {
      var cp = compPattern(comp, mode);
      var occ = '(?:' + digits + sep + ')*?' + cp + '(?!\\d)';
      for (var k = 0; k < counts[comp] - 1; k++)
        occ += '(?:' + sep + '(?:' + digits + sep + ')*?' + cp + '(?!\\d))';
      lookaheads += '(?=' + occ + ')';
    });
    var noContiguous = '(?!(?:' + digits + sep + ')*?(?:' + permAlts + ')(?!\\d))';
    var subset = '(?<!\\d)' + noContiguous + lookaheads + digits +
                 '(?:' + sep + digits + ')+(?!\\d)';
    return '(?:(?:' + contiguous + ')|(?:' + subset + '))';
  }
  function propMust(comps) {
    return [comps.map(function (c) { return c.replace(/^0+/, '') || '0'; })
      .sort(function (a, b) { return b.length - a.length; })[0]];
  }

  function propnamePlan(qn, toks, loose) {
    var cluster = qn.match(/\d+(?:[ \t]*(?:[/م.\-][ \t]*|[ \t]+)\d+)+/);
    var comps = cluster ? (cluster[0].match(/\d+/g) || [])
                        : [qn.match(/\d+/)[0]];
    var phrase = toks.filter(function (t) { return !/^\d+$/.test(t) && t !== 'م'; }).join(' ');

    function wordPat(w, mode) {
      if (w.length > 2 && w.endsWith('ه')) {
        if (mode === 'norm') return esc(w.slice(0, -1)) + 'ه?';
        return tolPattern(w.slice(0, -1)) + '[هة]?' + DIA;
      }
      return mode === 'norm' ? esc(w) : tolPattern(w);
    }
    function build(mode) {
      var ph = phrase.split(' ').map(function (w) { return wordPat(w, mode); }).join('\\s+');
      var numrx;
      if (comps.length >= 2) numrx = propPattern(comps, mode);
      else numrx = '(?<!\\d)' + compPattern(comps[0], mode) + '(?!\\d)';
      return '(?:' + numrx + GAP + ph + ')|(?:' + ph + GAP + numrx + ')';
    }
    if (loose) {
      var looks = comps.map(function (c) {
        return '(?=[\\s\\S]*(?<!\\d)' + compPattern(c, 'norm') + '(?!\\d))';
      }).join('');
      looks += phrase.split(' ').map(function (w) {
        return '(?=[\\s\\S]*' + wordPat(w, 'norm') + ')';
      }).join('');
      var hlParts = comps.map(function (c) {
        return '(?<!\\d)' + compPattern(c, 'orig') + '(?!\\d)';
      }).concat(phrase.split(' ').map(function (w) { return wordPat(w, 'orig'); }));
      return { kind: 'propname_loose',
               normRx: new RegExp('\\A'.replace('\\A', '^') + looks, 'u'),
               hlRx: new RegExp(hlParts.map(function (p) { return '(?:' + p + ')'; }).join('|'), 'giu'),
               must: propMust(comps) };
    }
    return { kind: 'propname',
             normRx: new RegExp(build('norm'), 'u'),
             hlRx: new RegExp(build('orig'), 'giu'),
             must: propMust(comps) };
  }

  function makePlan(qn, smart) {
    var comps = propComponents(qn);
    if (comps) {
      return { kind: smart ? 'prop' : 'num',
               normRx: new RegExp(propPattern(comps, 'norm'), 'u'),
               hlRx: new RegExp(propPattern(comps, 'orig'), 'giu'),
               must: propMust(comps) };
    }
    if (smart && /^\d+$/.test(qn)) {
      return { kind: 'prop',
               normRx: new RegExp('(?<!\\d)' + esc(qn) + '(?!\\d)', 'u'),
               hlRx: new RegExp('(?<!\\d)' + tolPattern(qn) + '(?!\\d)', 'giu'),
               must: [qn] };
    }
    var toks = qn.match(/\d+|\p{L}+/gu) || [];
    var hasDigitTok = toks.some(function (t) { return /^\d+$/.test(t); });
    var hasLetterTok = toks.some(function (t) { return !/^\d+$/.test(t); });
    if (hasDigitTok && hasLetterTok) {
      var groups = [];
      toks.forEach(function (t) {
        if (/^\d+$/.test(t)) groups.push(['D', t]);
        else if (groups.length && groups[groups.length - 1][0] === 'L')
          groups[groups.length - 1][1] += t;
        else groups.push(['L', t]);
      });
      var letterGroups = groups.filter(function (g) { return g[0] === 'L'; }).map(function (g) { return g[1]; });
      var digitGroups = groups.filter(function (g) { return g[0] === 'D'; }).map(function (g) { return g[1]; });
      var isCase = letterGroups.every(function (v) { return v.length <= 3; }) &&
        (digitGroups.length >= 2 || letterGroups.every(function (v) { return v.length === 1; }));
      if (groups.length >= 2 && isCase) return casePlan(groups);
      return propnamePlan(qn, toks, !smart);
    }
    var hasDigit = /\d/.test(qn);
    var hasText = /[^\d\s/]/.test(qn);
    var exact = /\d\/\d/.test(qn) || (hasDigit && hasText);
    var pre = /^\d/.test(qn) ? '(?<!\\d)' : '';
    var post = /\d$/.test(qn) ? '(?!\\d)' : '';
    var normRx = (exact && (pre || post)) ? new RegExp(pre + esc(qn) + post, 'u') : null;
    return { kind: 'text', normRx: normRx,
             hlRx: buildHighlightRegex(qn, exact), must: [qn] };
  }

  /* ---------- تقييم السياق: عقار أم تاريخ أم رقم كتاب؟ ---------- */
  var PROP_WORDS = ['عقار', 'قطعه', 'مقاطعه'];
  var BOOK_WORDS = ['كتاب', 'صادر', 'وارد'];
  var BAD_COLS = ['كتاب', 'صادر', 'وارد', 'تاريخ', 'هويه', 'سجل', 'صحيفه', 'هاتف', 'موبايل', 'مبلغ', 'دين'];
  var DATE_WORDS = ['بتاريخ', 'تاريخ', 'مؤرخ', 'ليوم', 'بيوم'];
  var DEFAULT_AREAS = ['باب الخان', 'باب الطاق', 'سلالمه', 'جزيره']
    .map(normalize);

  function chainSpan(cn, a, b) {
    while (a > 0 && (/[0-9]/.test(cn[a - 1]) || cn[a - 1] === '/')) a--;
    while (b < cn.length && (/[0-9]/.test(cn[b]) || cn[b] === '/')) b++;
    return [a, b];
  }
  function datePenalty(chain, before) {
    var parts = chain.split('/').filter(Boolean);
    if (!parts.length || !parts.every(function (p) { return /^\d+$/.test(p); })) return 0;
    var nums = parts.map(Number);
    var near = before.slice(-14);
    if (parts.length === 3) {
      var a = nums[0], b = nums[1], c = nums[2];
      if ((c >= 1900 && c <= 2100 && a <= 31 && b <= 12) ||
          (a >= 1900 && a <= 2100 && b <= 12 && c <= 31) ||
          (c >= 1900 && c <= 2100 && a <= 12 && b <= 31) ||
          (parts[2].length === 2 && a <= 31 && b <= 12)) return 4;
    } else if (parts.length === 2 && nums[0] <= 31 && nums[1] <= 12) {
      if (DATE_WORDS.some(function (w) { return near.indexOf(w) >= 0; })) return 4;
      if (near.replace(/\s+$/, '').endsWith('في')) return 2;
    }
    return 0;
  }
  var NOT_A_NAME = {};
  ['في', 'بلا', 'تحقيقات', 'وارد', 'صادر', 'كتاب', 'كتابنا', 'دعوي',
   'الدعوي', 'دعاوي', 'رقم', 'تاريخ', 'بتاريخ', 'موضوع', 'تسجيل',
   'مجدد', 'عقار', 'قيد', 'ابطال', 'تحريك', 'شكوي', 'جزائيه', 'ح',
   'ب', 'من', 'الي', 'علي', 'عن', 'مع', 'او', 'و', 'صف', 'سجل']
   .forEach(function (w) { NOT_A_NAME[w] = 1; });
  var CASE_RX = /(?<!\d)\d+\s*\/\s*\p{L}{1,3}\s*\/\s*\d{2,4}(?!\d)/gu;
  var BOOK_DATE_RX = /^[ \t]*(?:في|بتاريخ|تاريخ)[ \t]*\d{1,4}[ \t]*[/.\-][ \t]*\d{1,2}(?:[ \t]*[/.\-][ \t]*\d{1,4})?(?!\d)/u;
  var PROP_BEFORE_RX = /(?:ال)?(?:عقار(?:ين|ات)?|قطعه|مقاطعه)(?:[ \t]+(?:رقم|المرقم|تسلسل))?[ \t]*\(?[ \t]*$/u;

  function bookDateBeside(cn, e) { return BOOK_DATE_RX.test(cn.slice(e, e + 32)); }
  function nameAfterNumber(cn, e) {
    var m = cn.slice(e).match(/^[ \t]*(\p{L}+)/u);
    if (m && m[1].length >= 2 && !NOT_A_NAME[m[1]]) return true;
    m = cn.slice(e).match(/^[ \t]*و[ \t]+(?:\d+[ \t]*و?[ \t]*)*(\p{L}+)/u);
    return !!(m && m[1].length >= 2 && !NOT_A_NAME[m[1]]);
  }
  function propWordBefore(cn, s) {
    return PROP_BEFORE_RX.test(cn.slice(Math.max(0, s - 30), s));
  }

  function scoreRowDetail(sheet, ri, plan, areas) {
    var row = sheet.rows[ri];
    var best = null; // [score, badgeRank, badge]
    for (var ci = 0; ci < row.length; ci++) {
      var cell = row[ci];
      if (!cell) continue;
      var cn = normalize(cell);
      if (!plan.must.some(function (m) { return cn.indexOf(m) >= 0; })) continue;
      var col = normalize(sheet.names[ci] || '');
      var rx = new RegExp(plan.normRx.source, 'gu');
      var m;
      while ((m = rx.exec(cn)) !== null) {
        if (m[0].length === 0) { rx.lastIndex++; continue; }
        var s = m.index, e = s + m[0].length;
        var before = cn.slice(Math.max(0, s - 40), s);
        var after = cn.slice(e, e + 40);
        var chain = '', pen = 0, propChain = false;
        var ns = cn.slice(s, e).match(/\d+(?:\/\d+)*/);
        if (ns) {
          var span = chainSpan(cn, s + ns.index, s + ns.index + ns[0].length);
          chain = cn.slice(span[0], span[1]).replace(/^\/+|\/+$/g, '');
          pen = datePenalty(chain, cn.slice(Math.max(0, span[0] - 20), span[0]));
          propChain = pen === 0 && (chain.split('/').length - 1) >= 2;
        }
        var isCase = false, cm;
        var caseRx = new RegExp(CASE_RX.source, 'gu');
        while ((cm = caseRx.exec(cn)) !== null) {
          if (cm.index < e && s < cm.index + cm[0].length) { isCase = true; break; }
          if (cm[0].length === 0) caseRx.lastIndex++;
        }
        var nameAfter = nameAfterNumber(cn, e) && !isCase;
        var propBefore = propWordBefore(cn, s) && !isCase;
        var parts = chain ? chain.split('/') : [];
        var partsNums = parts.filter(function (p) { return /^\d+$/.test(p); }).map(Number);
        var propChain2 = pen === 0 && !isCase && parts.length === 2 &&
          parts.every(function (p) { return /^\d+$/.test(p); }) &&
          Math.max.apply(null, partsNums) >= 1000 &&
          Math.min.apply(null, partsNums) <= 99 &&
          !(Math.max.apply(null, partsNums) >= 1900 &&
            Math.max.apply(null, partsNums) <= 2100 &&
            Math.min.apply(null, partsNums) <= 31);
        var subjectCol = col.indexOf('عنوان') >= 0 || col.indexOf('موضوع') >= 0;
        var badCol = BAD_COLS.some(function (w) { return col.indexOf(w) >= 0; }) && !subjectCol;
        if (badCol || bookDateBeside(cn, e) ||
            BOOK_WORDS.some(function (w) { return before.slice(-20).indexOf(w) >= 0; }))
          propChain2 = false;
        var strong = propChain || propChain2 || nameAfter || propBefore ||
                     plan.kind === 'propname';
        var bookDate = bookDateBeside(cn, e) && !strong &&
          col.indexOf('عقار') < 0 &&
          !PROP_WORDS.some(function (w) { return before.slice(-25).indexOf(w) >= 0; });
        var sc = 0;
        if (col.indexOf('عقار') >= 0) sc += 3;
        else if (badCol && !strong) sc -= 6;
        if (PROP_WORDS.some(function (w) { return before.slice(-25).indexOf(w) >= 0; })) sc += 3;
        if (areas.some(function (a) { return before.indexOf(a) >= 0 || after.indexOf(a) >= 0; })) sc += 2;
        if (plan.kind === 'propname') sc += 6;
        if (nameAfter) sc += 5;
        if (cn.indexOf('عقار') >= 0) sc += 1;
        if (BOOK_WORDS.some(function (w) { return before.slice(-20).indexOf(w) >= 0; }) && !strong) sc -= 6;
        if (bookDate) sc -= 8;
        sc -= pen;
        if (parts.length === 2 && !strong &&
            parts.some(function (p) { return /^\d+$/.test(p) && +p >= 1900 && +p <= 2100; }))
          sc -= 4;
        if (propChain || propChain2) sc += 4;
        else if (pen === 0 && (chain.split('/').length - 1) === 1 && !isCase &&
                 !badCol &&
                 !parts.some(function (p) { return /^\d+$/.test(p) && +p >= 1900 && +p <= 2100; }))
          sc += 3;
        var badge;
        if (isCase && sc < 2) { sc = 0; badge = 'case'; }
        else if (sc >= 2) badge = 'ok';
        else if (sc >= 0) { sc = Math.max(sc, 1); badge = 'maybe'; }
        else badge = 'maybe';
        var rank = { ok: 2, maybe: 1, case: 0 }[badge];
        if (!best || sc > best[0] || (sc === best[0] && rank > best[1]))
          best = [sc, rank, badge];
      }
    }
    if (!best) return [0, 'maybe'];
    return [best[0], best[2]];
  }

  /* ---------- تحويل ورقة خام إلى بنية البحث (نفس parse_workbook) ---------- */
  function cleanCell(c) {
    if (c == null) return '';
    if (c instanceof Date) {
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return c.getUTCFullYear() + '-' + p(c.getUTCMonth() + 1) + '-' + p(c.getUTCDate());
    }
    var s = String(c);
    if (s.endsWith(' 00:00:00')) s = s.slice(0, -9);
    if (/^-?\d+\.0$/.test(s)) s = s.slice(0, -2);
    return s.trim();
  }
  /* rawSheets: [{name, rows: [[cell,...],...]}]
     الصفوف متفرقة: تُحفظ الخلايا الموجودة فعلًا فقط بمواضعها، ولا تُحشى
     بفراغات حتى آخر عمود. ورقة فيها خلايا شاردة حتى XFD (16384 عمودًا)
     كانت تجعل كل صف مصفوفة كاملة بهذا العرض فتنفد ذاكرة الآيفون ويموت
     التطبيق عند فتح الملف. */
  function parseSheets(fileLabel, rawSheets) {
    var out = [];
    rawSheets.forEach(function (rs) {
      var vals = rs.rows || [];
      if (!vals.length) return;
      var rows = [], rownums = [], norm = [], presentCols = {};
      vals.forEach(function (r, i) {
        if (!r) return;
        var cells = [], present = [];
        r.forEach(function (v, ci) {
          var c = cleanCell(v);
          if (!c) return;
          cells[ci] = c;
          present.push(c);
          presentCols[ci] = true;
        });
        if (!present.length) return;
        rows.push(cells);
        rownums.push(i + 1);
        norm.push(normalize(present.join('\x00')));
      });
      if (!rows.length) return;
      var hdr = rows.filter(function (r) {
        return r.filter(Boolean).length >= 2;
      })[0] || rows[0];
      var names = [], letters = [];
      Object.keys(presentCols).forEach(function (k) {
        var ci2 = +k, letter = colLetter(ci2);
        letters[ci2] = letter;
        names[ci2] = hdr[ci2] || letter;
      });
      out.push({ file: fileLabel, sheet: String(rs.name), names: names,
                 letters: letters, rows: rows, rownums: rownums, norm: norm });
    });
    return out;
  }

  /* استخراج الخلايا الموجودة فعلًا فقط: ورقة بمدى XFD (تنسيق فارغ)
     تجعل sheet_to_json يبني ملايين الخلايا الفارغة ويعلّق الآيفون. */
  function sheetToRows(ws, decodeCell) {
    var rows = [], maxR = -1;
    Object.keys(ws).forEach(function (addr) {
      if (addr[0] === '!') return;
      var cell = ws[addr];
      if (!cell || cell.v === undefined || cell.v === null || cell.v === '') return;
      var pos = decodeCell(addr);
      if (!rows[pos.r]) rows[pos.r] = [];
      rows[pos.r][pos.c] = cell.v;
      if (pos.r > maxR) maxR = pos.r;
    });
    rows.length = maxR + 1;
    return rows;
  }

  /* ---------- البحث نفسه (نفس _search_worker) ---------- */
  function search(sheets, query, smart, onlyFile, areas) {
    var qn = normalize(query);
    if (!qn) return { results: [], badges: {}, hidden: 0, kind: 'text', hlSource: null };
    var plan = makePlan(qn, !!smart);
    var results = [];
    sheets.forEach(function (sh, si) {
      if (onlyFile && sh.file !== onlyFile) return;
      var norm = sh.norm;
      for (var i = 0; i < norm.length; i++) {
        var s = norm[i];
        if (plan.normRx === null) {
          if (s.indexOf(plan.must[0]) >= 0) results.push([si, i]);
        } else if (plan.must.length === 1) {
          if (s.indexOf(plan.must[0]) >= 0 && plan.normRx.test(s)) results.push([si, i]);
        } else {
          if (plan.must.some(function (mm) { return s.indexOf(mm) >= 0; }) &&
              plan.normRx.test(s)) results.push([si, i]);
        }
      }
    });
    var hidden = 0, badges = {};
    if (smart && (plan.kind === 'prop' || plan.kind === 'propname')) {
      var scored = [];
      results.forEach(function (r) {
        var res = scoreRowDetail(sheets[r[0]], r[1], plan, areas || DEFAULT_AREAS);
        if (res[0] < 0) hidden++;
        else scored.push([res[0], r[0], r[1], res[1]]);
      });
      scored.sort(function (a, b) { return b[0] - a[0]; });
      results = scored.map(function (x) { return [x[1], x[2]]; });
      scored.forEach(function (x) { badges[x[1] + ':' + x[2]] = x[3]; });
    } else if (smart && plan.kind === 'case') {
      results.forEach(function (r) { badges[r[0] + ':' + r[1]] = 'case'; });
    }
    return { results: results, badges: badges, hidden: hidden,
             kind: plan.kind, hlSource: plan.hlRx.source };
  }

  return { normalize: normalize, makePlan: makePlan, search: search,
           parseSheets: parseSheets, sheetToRows: sheetToRows, cleanCell: cleanCell,
           scoreRowDetail: scoreRowDetail, DEFAULT_AREAS: DEFAULT_AREAS };
});
