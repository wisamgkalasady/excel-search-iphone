/* باحث ملفات الإكسل — نسخة الآيفون (PWA)
   الملفات تُحفظ في IndexedDB على الجهاز، والبحث بخيط خلفي،
   ولا تُرسل أي بيانات إلى الإنترنت. */
(function () {
  'use strict';
  var E = window.ExcelSearchEngine;
  var $ = function (id) { return document.getElementById(id); };
  var BATCH = 60;
  var FILE_COLORS = ['#4da3ff', '#2e9e5b', '#e08a3c', '#b07fe8', '#e05b7a', '#3cc8c0'];

  var QUOTES = [
    'أيها الناس، إنما الدنيا دارُ مجازٍ والآخرةُ دارُ قرار، فخذوا من ممرّكم لمقرّكم، ولا تهتكوا أستاركم عند من يعلم أسراركم، وأخرجوا من الدنيا قلوبكم من قبل أن تخرج منها أبدانكم',
    'الدهر يومان: يومٌ لك ويومٌ عليك، فإذا كان لك فلا تبطر، وإذا كان عليك فاصبر، فبكلاهما ستُختبر',
    'من أصلح سريرته أصلح الله علانيته، ومن عمل لدينه كفاه الله أمر دنياه، ومن أحسن فيما بينه وبين الله أحسن الله فيما بينه وبين الناس',
    'قيمة كل امرئٍ ما يُحسنه، والمرء مخبوءٌ تحت لسانه، فتكلموا تُعرفوا، فإن المرء مخبوءٌ تحت لسانه',
    'العلم خيرٌ من المال: العلم يحرسك وأنت تحرس المال، والمال تنقصه النفقة والعلم يزكو على الإنفاق، وصنيع المال يزول بزواله',
    'إن الله فرض في أموال الأغنياء أقوات الفقراء، فما جاع فقيرٌ إلا بما مُتّع به غنيٌّ، والله تعالى سائلهم عن ذلك',
    'لا تكن عبدَ غيرك وقد جعلك الله حرًّا، وما خيرُ خيرٍ لا يُنال إلا بشرٍّ، ويُسرٍ لا يُنال إلا بعُسر',
    'الفرصة تمرّ مرّ السحاب فانتهزوا فرص الخير، وإضاعة الفرصة غصّة، ومن أبطأ به عمله لم يسرع به نسبه',
    'العدل أساس الملك',
    'لا غنى كالعقل ولا فقر كالجهل',
    'الصبر صبران: صبرٌ على ما تكره وصبرٌ عمّا تحب',
    'القناعة مال لا ينفد'
  ];

  /* ---------- الحالة والإعدادات ---------- */
  var state = {
    files: [],        // [{id,label,color,sheets:[...]}]
    sheets: [],       // كل الأوراق مسطّحة
    onlyFile: null,
    results: [], badges: {}, hlRx: null, shown: 0,
    seq: 0, worker: null, workerOk: false
  };
  var settings = {};
  try { settings = JSON.parse(localStorage.getItem('es-settings') || '{}'); } catch (e) {}
  function saveSettings() {
    try { localStorage.setItem('es-settings', JSON.stringify(settings)); } catch (e) {}
  }
  var history = [];
  try { history = JSON.parse(localStorage.getItem('es-history') || '[]'); } catch (e) {}
  function addHistory(q) {
    q = q.trim(); if (!q) return;
    history = [q].concat(history.filter(function (h) { return h !== q; })).slice(0, 30);
    try { localStorage.setItem('es-history', JSON.stringify(history)); } catch (e) {}
  }

  /* ---------- IndexedDB ---------- */
  function idb() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('excel-search-iphone', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files', { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbAll(db) {
    return new Promise(function (res, rej) {
      var rq = db.transaction('files').objectStore('files').getAll();
      rq.onsuccess = function () { res(rq.result || []); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function idbPut(db, rec) {
    return new Promise(function (res, rej) {
      var tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(rec);
      tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
    });
  }
  function idbDel(db, id) {
    return new Promise(function (res, rej) {
      var tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(id);
      tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
    });
  }

  /* ---------- الواجهة الأساسية ---------- */
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 1800);
  }
  function applyTheme() {
    document.body.classList.toggle('light', settings.theme === 'light');
    $('themeBtn').textContent = settings.theme === 'light' ? '☀️' : '🌙';
  }
  $('themeBtn').addEventListener('click', function () {
    settings.theme = settings.theme === 'light' ? 'dark' : 'light';
    saveSettings(); applyTheme();
  });
  function applyToggles() {
    $('smartBtn').classList.toggle('on', !!settings.smart);
    $('instantBtn').classList.toggle('on', !!settings.instant);
  }
  $('smartBtn').addEventListener('click', function () {
    settings.smart = !settings.smart; saveSettings(); applyToggles();
    if ($('q').value.trim()) runSearch(false);
  });
  $('instantBtn').addEventListener('click', function () {
    settings.instant = !settings.instant; saveSettings(); applyToggles();
    if (settings.instant && $('q').value.trim()) runSearch(true);
  });
  $('clearBtn').addEventListener('click', function () {
    $('q').value = ''; hideHistory(); $('q').focus();
  });

  var track = $('tickerTrack');
  var tickHtml = '<span class="lbl">❖ من أقوال الإمام علي (ع) ❖</span>' +
    QUOTES.map(function (q) { return '﴿' + q + '﴾'; }).join(' ۞ ') + ' ۞ ';
  track.innerHTML = tickHtml + tickHtml;

  /* ---------- الملفات ---------- */
  function rebuildSheets() {
    state.sheets = [];
    state.files.forEach(function (f) {
      f.sheets.forEach(function (sh) { state.sheets.push(sh); });
    });
    if (state.workerOk) state.worker.postMessage({ type: 'sheets', sheets: state.sheets });
    renderChips(); renderEmpty();
  }
  function renderChips() {
    var box = $('fileChips'); box.innerHTML = '';
    function chip(label, value, color, deletable) {
      var b = document.createElement('button');
      b.className = 'chip' + (state.onlyFile === value ? ' sel' : '');
      if (color) {
        var d = document.createElement('span');
        d.className = 'dot'; d.style.background = color; b.appendChild(d);
      }
      var s = document.createElement('span'); s.textContent = label; b.appendChild(s);
      b.addEventListener('click', function () {
        state.onlyFile = value; renderChips();
        if ($('q').value.trim()) runSearch(false);
      });
      if (deletable) {
        var x = document.createElement('span');
        x.className = 'del'; x.textContent = '✖'; x.title = 'حذف الملف من الجهاز';
        x.addEventListener('click', function (ev) {
          ev.stopPropagation(); deleteFile(deletable);
        });
        b.appendChild(x);
      }
      box.appendChild(b);
    }
    chip('كل الملفات', null, null, null);
    state.files.forEach(function (f) { chip(f.label, f.label, f.color, f.id); });
  }
  function renderEmpty() {
    var e = $('empty');
    if (!state.files.length) {
      e.textContent = 'أضف ملفات الإكسل من الآيفون أولًا، وستُحفظ داخل جهازك وتُفتح وحدها كل مرة.';
    } else if (!state.results.length && !$('q').value.trim()) {
      var rows = state.sheets.reduce(function (a, s) { return a + s.rows.length; }, 0);
      e.textContent = 'جاهز: ' + state.files.length + ' ملف، ' +
        state.sheets.length + ' ورقة، ' + rows.toLocaleString('ar') + ' صف. ابحث بالاسم أو رقم العقار.';
    } else e.textContent = '';
  }
  function deleteFile(id) {
    var f = state.files.filter(function (x) { return x.id === id; })[0];
    if (!f || !confirm('حذف «' + f.label + '» من الجهاز؟')) return;
    idb().then(function (db) { return idbDel(db, id); }).then(function () {
      state.files = state.files.filter(function (x) { return x.id !== id; });
      if (state.onlyFile === f.label) state.onlyFile = null;
      rebuildSheets(); toast('حُذف الملف');
    }).catch(function () { toast('تعذر الحذف'); });
  }

  $('addBtn').addEventListener('click', function () { $('fileInput').click(); });
  $('fileInput').addEventListener('change', function (ev) {
    var files = Array.prototype.slice.call(ev.target.files || []);
    ev.target.value = '';
    if (!files.length) return;
    $('count').textContent = 'جارٍ قراءة الملفات…';
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () { return importFile(file); });
    });
    chain.then(function () {
      $('count').textContent = '';
      rebuildSheets();
      toast('حُفظت الملفات داخل الجهاز');
      if ($('q').value.trim()) runSearch(false);
    }).catch(function (err) {
      $('count').textContent = '';
      toast('تعذرت قراءة ملف: ' + (err && err.message ? err.message : err));
    });
  });

  function importFile(file) {
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSX.read(new Uint8Array(buf), {
        type: 'array', cellDates: true,
        cellStyles: false, cellNF: false, cellHTML: false, sheetStubs: false
      });
      buf = null;
      var label = file.name.replace(/\.(xlsx|xlsm|xls|csv)$/i, '');
      /* ورقة ورقة مع إخلاء كل ورقة بعد تحويلها وتنفّس بينها:
         الملفات الكبيرة (عشرات آلاف الصفوف) لا تُبنى كلها دفعة
         واحدة في الذاكرة حتى لا يقتل سفاري الصفحة. */
      var sheets = [], names = wb.SheetNames.slice();
      function step(i) {
        if (i >= names.length) return Promise.resolve(sheets);
        var name = names[i];
        $('count').textContent = 'جارٍ قراءة «' + label + '»… ورقة ' +
          (i + 1) + ' من ' + names.length;
        var raw = [{ name: name,
                     rows: E.sheetToRows(wb.Sheets[name], XLSX.utils.decode_cell) }];
        delete wb.Sheets[name];
        sheets = sheets.concat(E.parseSheets(label, raw));
        return new Promise(function (res) { setTimeout(res, 0); })
          .then(function () { return step(i + 1); });
      }
      return step(0).then(function (sheets) {
      if (!sheets.length) throw new Error(label + ' فارغ');
      var existing = state.files.filter(function (f) { return f.label === label; })[0];
      var rec = {
        id: existing ? existing.id : 'f' + Date.now() + Math.random().toString(36).slice(2, 7),
        label: label,
        color: existing ? existing.color
          : FILE_COLORS[state.files.length % FILE_COLORS.length],
        sheets: sheets
      };
      if (existing) state.files[state.files.indexOf(existing)] = rec;
      else state.files.push(rec);
      return idb().then(function (db) { return idbPut(db, rec); });
      });
    });
  }

  /* ---------- البحث ---------- */
  try {
    state.worker = new Worker('worker.js');
    state.workerOk = true;
    state.worker.onmessage = function (e) { onResults(e.data); };
    state.worker.onerror = function () { state.workerOk = false; };
  } catch (e) { state.workerOk = false; }

  var instantTimer = null, historyTimer = null;
  $('q').addEventListener('input', function () {
    if (!settings.instant) return;
    clearTimeout(instantTimer);
    instantTimer = setTimeout(function () {
      if ($('q').value.trim()) runSearch(false);
    }, 220);
    /* الفوري يدخل سجل البحث وحده بعد توقف الكتابة */
    clearTimeout(historyTimer);
    historyTimer = setTimeout(function () {
      if ($('q').value.trim()) addHistory($('q').value);
    }, 1200);
  });
  $('q').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { hideHistory(); runSearch(true); }
  });
  $('searchBtn').addEventListener('click', function () { hideHistory(); runSearch(true); });

  function runSearch(record) {
    var q = $('q').value.trim();
    if (!q) { toast('اكتب كلمة أو رقمًا للبحث'); return; }
    if (!state.sheets.length) { toast('أضف ملفات الإكسل أولًا'); return; }
    if (record) addHistory(q);
    var seq = ++state.seq;
    $('count').textContent = 'جارٍ البحث…';
    var msg = { type: 'search', seq: seq, query: q,
                smart: !!settings.smart, onlyFile: state.onlyFile };
    if (state.workerOk) state.worker.postMessage(msg);
    else setTimeout(function () { /* بديل بلا خيط: دفعات حتى لا تتجمد الشاشة */
      var t0 = Date.now();
      var out = E.search(state.sheets, q, msg.smart, msg.onlyFile);
      out.seq = seq; out.ms = Date.now() - t0;
      onResults(out);
    }, 10);
  }

  function onResults(out) {
    if (out.seq !== state.seq) return;
    state.results = out.results;
    state.badges = out.badges || {};
    state.hlRx = out.hlSource ? new RegExp(out.hlSource, 'giu') : null;
    state.shown = 0;
    var n = out.results.length;
    var html = n ? 'عدد النتائج: <b>' + n.toLocaleString('ar') + '</b> صف'
                 : 'لا توجد نتائج';
    html += ' | الزمن: ' + (out.ms / 1000).toFixed(2) + ' ث';
    if (settings.smart && (out.kind === 'prop' || out.kind === 'propname' || out.kind === 'case'))
      html += ' | 🧠 بحث ذكي';
    if (out.hidden) html += ' | أُخفي ' + out.hidden + ' نتيجة تبدو تاريخًا أو رقم كتاب';
    if (state.onlyFile) html += ' | في: ' + escapeHtml(state.onlyFile);
    $('count').innerHTML = html;
    $('results').innerHTML = '';
    renderBatch();
    renderEmpty();
    if (!n) $('empty').textContent = 'لا توجد نتائج مطابقة.';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* تمييز المطابقة مع إبقاء رقم العقار كما في الأصل تمامًا:
     سلاسل الأرقام/الشرطات تُعزل باتجاهها الأصلي فلا تنعكس. */
  function highlighted(text) {
    var frag = document.createDocumentFragment();
    var spans = [];
    if (state.hlRx) {
      var rx = new RegExp(state.hlRx.source, 'giu'), m;
      while ((m = rx.exec(text)) !== null) {
        if (m[0].length === 0) { rx.lastIndex++; continue; }
        spans.push([m.index, m.index + m[0].length]);
      }
    }
    function appendPlain(seg) {
      var parts = seg.split(/(\d+(?:[/\\.\-]\d+)+)/g);
      parts.forEach(function (p) {
        if (!p) return;
        if (/^\d+(?:[/\\.\-]\d+)+$/.test(p)) {
          var s = document.createElement('span');
          s.className = 'numchain'; s.textContent = p; frag.appendChild(s);
        } else frag.appendChild(document.createTextNode(p));
      });
    }
    var pos = 0;
    spans.forEach(function (sp) {
      if (sp[0] > pos) appendPlain(text.slice(pos, sp[0]));
      var mk = document.createElement('mark');
      var seg = text.slice(sp[0], sp[1]);
      if (/^[\d/\\.\-\s]+$/.test(seg)) mk.className = 'numchain';
      mk.textContent = seg;
      frag.appendChild(mk);
      pos = sp[1];
    });
    if (pos < text.length) appendPlain(text.slice(pos));
    return frag;
  }

  function fileColor(label) {
    var f = state.files.filter(function (x) { return x.label === label; })[0];
    return f ? f.color : '#c9a227';
  }
  function renderBatch() {
    var box = $('results');
    var end = Math.min(state.shown + BATCH, state.results.length);
    for (var i = state.shown; i < end; i++) {
      (function (r) {
        var sh = state.sheets[r[0]], row = sh.rows[r[1]];
        var card = document.createElement('div');
        card.className = 'card';
        card.style.borderRightColor = fileColor(sh.file);
        var meta = document.createElement('div'); meta.className = 'meta';
        var fn = document.createElement('span');
        fn.className = 'fname'; fn.textContent = sh.file;
        fn.style.color = fileColor(sh.file);
        meta.appendChild(fn);
        var info = document.createElement('span');
        info.textContent = sh.sheet + ' — صف ' + sh.rownums[r[1]];
        meta.appendChild(info);
        var badge = state.badges[r[0] + ':' + r[1]];
        if (badge) {
          var b = document.createElement('span');
          b.className = 'badge ' + badge;
          b.textContent = badge === 'ok' ? 'عقار' : badge === 'case' ? '⚖ دعوى' : 'محتمل';
          meta.appendChild(b);
        }
        card.appendChild(meta);
        var cells = document.createElement('div'); cells.className = 'cells';
        var first = true, shownCells = 0;
        row.forEach(function (c) {
          if (!c || shownCells >= 24) return;
          shownCells++;
          if (!first) {
            var sep = document.createElement('span');
            sep.className = 'sep'; sep.textContent = '•'; cells.appendChild(sep);
          }
          first = false;
          cells.appendChild(highlighted(c));
        });
        card.appendChild(cells);
        card.addEventListener('click', function () { openSheet(sh, r[1]); });
        box.appendChild(card);
      })(state.results[i]);
    }
    state.shown = end;
    $('moreBtn').hidden = state.shown >= state.results.length;
    if (!$('moreBtn').hidden)
      $('moreBtn').textContent = 'عرض المزيد (' +
        (state.results.length - state.shown).toLocaleString('ar') + ' باقية)';
  }
  $('moreBtn').addEventListener('click', renderBatch);

  /* ---------- تفاصيل النتيجة والنسخ ---------- */
  var sheetRowText = '';
  function openSheet(sh, ri) {
    var row = sh.rows[ri];
    $('sheetTitle').textContent = 'تفاصيل النتيجة';
    $('sheetSub').textContent = sh.file + ' — ' + sh.sheet + ' — صف ' + sh.rownums[ri];
    var body = $('sheetBody'); body.innerHTML = '';
    var lines = [], shownKv = 0;
    row.forEach(function (c, ci) {
      if (!c || shownKv >= 60) return;
      shownKv++;
      lines.push((sh.names[ci] || sh.letters[ci]) + ': ' + c);
      var kv = document.createElement('div'); kv.className = 'kv';
      var k = document.createElement('div'); k.className = 'k';
      k.textContent = sh.names[ci] || sh.letters[ci];
      var v = document.createElement('div'); v.className = 'v';
      v.appendChild(highlighted(c));
      var cp = document.createElement('button');
      cp.className = 'cp'; cp.textContent = '📋'; cp.title = 'نسخ';
      cp.addEventListener('click', function () { copyText(c); });
      kv.appendChild(k); kv.appendChild(v); kv.appendChild(cp);
      body.appendChild(kv);
    });
    sheetRowText = lines.join('\n');
    $('sheet').classList.add('open');
  }
  $('closeSheetBtn').addEventListener('click', function () {
    $('sheet').classList.remove('open');
  });
  $('sheet').addEventListener('click', function (e) {
    if (e.target === $('sheet')) $('sheet').classList.remove('open');
  });
  $('copyRowBtn').addEventListener('click', function () { copyText(sheetRowText); });
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(
        function () { toast('اننسخ ✓'); },
        function () { fallbackCopy(t); });
    } else fallbackCopy(t);
  }
  function fallbackCopy(t) {
    var ta = document.createElement('textarea');
    ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('اننسخ ✓'); }
    catch (e) { toast('تعذر النسخ'); }
    ta.remove();
  }

  /* ---------- سجل البحث ---------- */
  function hideHistory() { $('histList').hidden = true; }
  $('q').addEventListener('focus', function () {
    if (!history.length || $('q').value) return;
    var box = $('histList'); box.innerHTML = '';
    history.slice(0, 10).forEach(function (h) {
      var b = document.createElement('button');
      b.textContent = '🕘 ' + h;
      b.addEventListener('mousedown', function (e) {
        e.preventDefault();
        $('q').value = h; hideHistory(); runSearch(true);
      });
      box.appendChild(b);
    });
    box.hidden = false;
  });
  $('q').addEventListener('blur', function () { setTimeout(hideHistory, 150); });

  /* ---------- الإقلاع ---------- */
  applyTheme(); applyToggles();
  idb().then(idbAll).then(function (recs) {
    state.files = recs.sort(function (a, b) { return a.label.localeCompare(b.label, 'ar'); });
    rebuildSheets();
  }).catch(function () { renderChips(); renderEmpty(); });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
