/* خيط البحث الخلفي — حتى لا تتجمد الواجهة أثناء البحث */
importScripts('search-engine.js');
var sheets = [];
self.onmessage = function (e) {
  var d = e.data;
  if (d.type === 'sheets') { sheets = d.sheets; return; }
  if (d.type === 'search') {
    var t0 = Date.now();
    var out = ExcelSearchEngine.search(sheets, d.query, d.smart, d.onlyFile || null);
    out.seq = d.seq;
    out.ms = Date.now() - t0;
    self.postMessage(out);
  }
};
