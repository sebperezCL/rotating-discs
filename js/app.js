// Interface: image loading, parameters, previews and downloads.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { gray: null, W: 0, H: 0, name: '', sample: false, noteKey: null, vec: null, result: null };
  var D2R = Math.PI / 180;
  var t = DDI18n.t;

  // ---------- Parameters ----------
  function num(id) { return parseFloat($(id).value); }
  function chk(id) { return $(id).checked; }
  function params() {
    var p = {
      diameter: num('diameter'), thickness: num('thickness'), numH: num('numH'),
      slotW: num('slotW'), gap: num('gap'), maxLen: num('maxLen'), maxPerPos: Math.max(0, Math.round(num('maxPerPos'))),
      labelH: num('labelH'), rimNumH: num('rimNumH'), labelStroke: num('labelStroke'), labelClear: num('labelClear'),
      tickLen: num('tickLen'), tickW: num('tickW'), frame: chk('frame'),
      angleStep: num('angleStep'), tries: Math.max(1, Math.round(num('tries'))),
      labelMargin: 0.5, frameW: 0.6, frameDepth: 0.16, reuseBonus: 1.5,
      sizeMm: num('sizeMm'), autoSize: chk('autoSize'), rMin: num('rMin'), dirDeg: num('dirDeg'), autoDir: chk('autoDir'),
      offsetMm: chk('autoOffset') ? null : num('offsetMm'),
      threshold: num('threshold'), fillToOutline: chk('fillToOutline'),
      firstLayer: num('firstLayer'), layerH: num('layerH'), bed: num('bed'),
      discColor: $('discColor').value, numColor: $('numColor').value
    };
    var R = p.diameter / 2;
    p.rimZone = p.tickLen + 1.4 + p.rimNumH + 0.8;              // outer band for notches and numbers
    p.rMax = R - p.rimZone - 0.5;                                 // maximum radius for slots
    var rnInner = R - p.tickLen - 1.4 - p.rimNumH;
    var autoSep = (DDGeometry.textWidth('88', p.rimNumH, p.labelStroke) + 1.0) / rnInner / D2R;
    p.minSepDeg = num('minSepDeg') > 0 ? num('minSepDeg') : Math.ceil(autoSep * 2) / 2;
    p.labelBox = [DDGeometry.textWidth('88', p.labelH, p.labelStroke) + 0.3, p.labelH + 0.3];
    return p;
  }

  // ---------- Image ----------
  function ingest(source, w, h, name, thumbUrl, noteKey) {
    var max = 1000, s = Math.min(1, max / Math.max(w, h));
    var W = Math.round(w * s), H = Math.round(h * s);
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(source, 0, 0, W, H);
    var d = ctx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
    for (var i = 0; i < W * H; i++) g[i] = Math.round(0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]);
    state.gray = g; state.W = W; state.H = H; state.img = source; state.name = name; state.sample = !!noteKey; state.noteKey = noteKey;
    $('thumb').src = thumbUrl; $('thumb').hidden = false;
    renderNote();
    $('go').disabled = false;
    generate();
  }
  function loadFile(f) {
    if (!f || !/^image\//.test(f.type)) return;
    var name = f.name.replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_');
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () { ingest(img, img.width, img.height, name, url, null); };
    img.src = url;
  }
  // Sample drawing (a cat) so the page opens showing a disc
  function loadSample() {
    var c = document.createElement('canvas'); c.width = 800; c.height = 640;
    var x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 800, 640);
    x.strokeStyle = '#000'; x.fillStyle = '#000'; x.lineWidth = 9; x.lineCap = x.lineJoin = 'round';
    function P(f) { x.beginPath(); f(); x.stroke(); }
    P(function () { x.ellipse(400, 250, 170, 140, 0, 0, Math.PI * 2); });                       // head
    P(function () { x.moveTo(265, 170); x.lineTo(250, 50); x.lineTo(345, 120); });              // left ear
    P(function () { x.moveTo(535, 170); x.lineTo(550, 50); x.lineTo(455, 120); });              // right ear
    P(function () { x.ellipse(335, 235, 26, 34, 0, 0, Math.PI * 2); });                         // eyes
    P(function () { x.ellipse(465, 235, 26, 34, 0, 0, Math.PI * 2); });
    x.beginPath(); x.arc(340, 242, 10, 0, 7); x.fill(); x.beginPath(); x.arc(470, 242, 10, 0, 7); x.fill();
    P(function () { x.moveTo(385, 290); x.lineTo(415, 290); x.lineTo(400, 308); x.closePath(); }); // nose
    P(function () { x.moveTo(400, 308); x.quadraticCurveTo(395, 335, 370, 335); });             // mouth
    P(function () { x.moveTo(400, 308); x.quadraticCurveTo(405, 335, 430, 335); });
    P(function () { x.moveTo(300, 300); x.lineTo(180, 285); x.moveTo(300, 315); x.lineTo(185, 330); });   // whiskers
    P(function () { x.moveTo(500, 300); x.lineTo(620, 285); x.moveTo(500, 315); x.lineTo(615, 330); });
    P(function () { x.moveTo(300, 370); x.quadraticCurveTo(250, 520, 290, 600); x.lineTo(510, 600); x.quadraticCurveTo(550, 520, 500, 370); }); // body
    P(function () { x.moveTo(370, 600); x.lineTo(370, 540); x.moveTo(430, 600); x.lineTo(430, 540); });   // legs
    P(function () { x.moveTo(510, 590); x.bezierCurveTo(650, 600, 700, 480, 640, 420); });      // tail
    ingest(c, 800, 640, 'sample', c.toDataURL(), 'sample.note');
  }
  var drop = $('drop');
  drop.addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function (e) { loadFile(e.target.files[0]); });
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { loadFile(e.dataTransfer.files[0]); });

  // ---------- Generation ----------
  var vecKey = null;
  function generate() {
    if (!state.gray) return;
    $('busy').hidden = false; $('go').disabled = true;
    setTimeout(function () {
      try { run(); } catch (err) { console.error(err); showMessages([{ cls: 'bad', key: 'msg.error', vars: { msg: err.message } }]); }
      $('busy').hidden = true; $('go').disabled = false;
    }, 30);
  }

  function run() {
    var p = params(), msgs = [];
    var key = p.threshold + '|' + p.fillToOutline + '|' + state.W + 'x' + state.H + '|' + state.name;
    if (vecKey !== key) {
      state.vec = DDVectorize.vectorize(state.gray, state.W, state.H, { threshold: p.threshold, fillToOutline: p.fillToOutline });
      vecKey = key;
    }
    if (!state.vec.polylines.length) { showMessages([{ cls: 'bad', key: 'msg.noLines' }]); return; }
    // placement (size, direction, offset) and slot layout; see DDLayout.solve
    var sol = DDLayout.solve(state.vec.polylines, p), pd = sol.pd, lay = sol.lay;
    if (p.autoDir) $('dirDeg').value = sol.dir;
    if (p.autoSize) $('sizeMm').value = pd.sizeMm;
    if (p.offsetMm == null) $('offsetMm').value = pd.offset.toFixed(1);
    pd.warn.forEach(function (w) { msgs.push({ cls: 'warn', key: w.key, vars: w.vars }); });
    if (!p.autoSize && pd.rMinActual < p.rMin) msgs.push({ cls: 'warn', key: 'msg.near', vars: { r: Math.max(0, pd.rMinActual).toFixed(1) } });

    var g = DDGeometry.build2D(lay, pd.bbox, p);
    var meshes = DDGeometry.build3D(g, p);
    state.result = { p: p, pd: pd, lay: lay, g: g, meshes: meshes };

    if (lay.failed.length) msgs.push({ cls: 'bad', key: 'msg.failed', vars: { n: lay.failed.length, maxHint: p.maxPerPos > 0 ? { key: 'msg.failedMaxHint' } : '' } });
    if (lay.shared) msgs.push({ cls: 'warn', key: 'msg.shared', vars: { n: lay.shared } });
    if (g.missingLabels.length) msgs.push({ cls: 'warn', key: 'msg.missing', vars: { n: g.missingLabels.length, list: uniq(g.missingLabels).join(', ') } });
    if (!lay.failed.length && !g.missingLabels.length) msgs.push({ cls: 'ok', key: 'msg.ok' });
    showMessages(msgs);
    renderStats();
    drawDisc(); drawVec(); setupSim();
    ['dl3mf', 'dl3mfLayer', 'dlStlBody', 'dlStlNum', 'dlSvg', 'dlZip'].forEach(function (id) { $(id).disabled = false; });
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }).sort(function (x, y) { return x - y; }); }
  // Messages and dynamic texts are kept as keys so the language can change without recomputing
  var lastMsgs = [];
  function msgText(x) {
    var v = {};
    Object.keys(x.vars || {}).forEach(function (k) { var a = x.vars[k]; v[k] = a && a.key ? t(a.key) : a; });
    return t(x.key, v);
  }
  function showMessages(m) {
    lastMsgs = m;
    $('messages').innerHTML = m.map(function (x) { return '<div class="msg ' + x.cls + '">' + msgText(x) + '</div>'; }).join('');
  }
  function renderStats() {
    var r = state.result; if (!r) return;
    var p = r.p, pd = r.pd, lay = r.lay;
    $('stats').innerHTML = [
      [t('stat.positions'), lay.positions.length], [t('stat.slots'), lay.pieces.length],
      [t('stat.drawing'), pd.sizeMm.toFixed(1) + ' mm'], [t('stat.offset'), pd.offset.toFixed(1) + ' mm'],
      [t('stat.disc'), p.diameter + ' mm × ' + (p.thickness + p.numH).toFixed(2) + ' mm']
    ].map(function (a) { return '<span>' + a[0] + ': <b>' + a[1] + '</b></span>'; }).join('');
  }
  function renderNote() {
    $('thumbNote').textContent = state.noteKey ? t(state.noteKey) : '';
    $('thumbNote').hidden = !state.noteKey;
  }

  // ---------- Views ----------
  function drawDisc() {
    var r = state.result, R = r.g.R, m = 4;
    var svg = DDExport.svg(r.g, { disc: r.p.discColor, num: r.p.numColor });
    svg = svg.replace(/width="[^"]+" height="[^"]+" viewBox="[^"]+"/, 'viewBox="' + (-R - m) + ' ' + (-R - m) + ' ' + (2 * R + 2 * m) + ' ' + (2 * R + 2 * m) + '"');
    // holder's "top" mark
    svg = svg.replace('</svg>', '<path d="M0 ' + (-R - 0.6) + ' l-2 -3 h4 z" fill="currentColor" opacity=".6"/></svg>');
    $('discStage').innerHTML = svg;
  }

  function drawVec() {
    var c = $('vecCanvas'), v = state.vec, ctx = c.getContext('2d');
    var s = Math.min(c.width / state.W, c.height / state.H);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.globalAlpha = 0.35; ctx.drawImage(state.img, 0, 0, state.W * s, state.H * s); ctx.globalAlpha = 1;
    v.polylines.forEach(function (pl, i) {
      ctx.strokeStyle = ctx.fillStyle = 'hsl(' + ((i * 47) % 360) + ',80%,45%)';
      ctx.lineWidth = 2.5;
      if (pl.length === 1) { ctx.beginPath(); ctx.arc(pl[0][0] * s, pl[0][1] * s, 3, 0, 7); ctx.fill(); return; }
      ctx.beginPath(); pl.forEach(function (q, k) { k ? ctx.lineTo(q[0] * s, q[1] * s) : ctx.moveTo(q[0] * s, q[1] * s); }); ctx.stroke();
    });
  }

  // Simulation: the paper stays fixed; the disc turns to each position
  var simTimer = null;
  function setupSim() {
    var n = state.result.lay.positions.length;
    $('simStep').max = n + 1; $('simStep').value = n + 1;
    drawSim(n + 1);
  }
  function drawSim(k) {
    var r = state.result, c = $('simCanvas'), ctx = c.getContext('2d'), R = r.g.R, p = r.p;
    var sc = c.width / (2 * R + 10), cx = c.width / 2, cy = c.height / 2;
    function X(q) { return cx + q[0] * sc; } function Y(q) { return cy - q[1] * sc; }
    var cs = getComputedStyle(document.documentElement), tok = function (n) { return cs.getPropertyValue(n).trim(); };
    var dark = cs.colorScheme === 'dark' || (tok('--trace').toLowerCase() === '#f2f2f2');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = tok('--paper'); ctx.fillRect(0, 0, c.width, c.height);
    var recon = DDLayout.reconstruct(r.lay.pieces, r.lay.positions);
    ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = p.slotW * sc;
    recon.forEach(function (pc) {
      if (pc.pos > k) return;
      ctx.strokeStyle = ctx.fillStyle = pc.pos === k && k <= r.lay.positions.length ? '#e4572e' : tok('--trace');
      path(pc.pts);
    });
    // pieces that didn't fit
    ctx.strokeStyle = ctx.fillStyle = 'rgba(220,38,38,.9)';
    r.lay.failed.forEach(function (f) { path(f.pts); });
    function path(pts) {
      if (pts.length === 1) { ctx.beginPath(); ctx.arc(X(pts[0]), Y(pts[0]), p.slotW * sc / 2, 0, 7); ctx.fill(); return; }
      ctx.beginPath(); pts.forEach(function (q, i) { i ? ctx.lineTo(X(q), Y(q)) : ctx.moveTo(X(q), Y(q)); }); ctx.stroke();
    }
    if (k >= 1 && k <= r.lay.positions.length) {
      // disc rotated by θ_k: a disc point q shows up at R(θ)·q
      var th = r.lay.positions[k - 1].theta * D2R;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-th);
      ctx.globalAlpha = 0.18; ctx.fillStyle = p.discColor;
      ctx.beginPath(); ctx.arc(0, 0, R * sc, 0, 7);
      ctx.fill(); ctx.globalAlpha = 0.55; ctx.strokeStyle = p.discColor; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 0.9; ctx.lineWidth = 1;
      r.lay.pieces.forEach(function (pc) {
        ctx.strokeStyle = pc.pos === k ? '#e4572e' : (dark ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.25)');
        ctx.lineWidth = pc.pos === k ? 2 : 1;
        ctx.beginPath(); pc.disc.forEach(function (q, i) { var x = q[0] * sc, y = -q[1] * sc; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      });
      ctx.restore();
    }
    // holder's top mark
    ctx.fillStyle = tok('--ink');
    ctx.beginPath(); ctx.moveTo(cx, cy - R * sc - 2); ctx.lineTo(cx - 9, cy - R * sc - 16); ctx.lineTo(cx + 9, cy - R * sc - 16); ctx.fill();
    var n = r.lay.positions.length;
    $('simLabel').textContent = k === 0 ? t('sim.blank') : (k > n ? t('sim.done', { n: n }) : t('sim.pos', { k: k, n: n }));
  }
  $('simStep').addEventListener('input', function () { stopPlay(); drawSim(+this.value); });
  function stopPlay() { if (simTimer) { clearInterval(simTimer); simTimer = null; $('play').textContent = t('play'); } }
  $('play').addEventListener('click', function () {
    if (!state.result) return;
    if (simTimer) { stopPlay(); return; }
    var k = 0, n = state.result.lay.positions.length;
    $('play').textContent = t('stop');
    simTimer = setInterval(function () { $('simStep').value = k; drawSim(k); k++; if (k > n + 1) stopPlay(); }, 700);
  });

  // ---------- Tabs ----------
  $('tabs').addEventListener('click', function (e) {
    var tab = e.target.getAttribute('data-tab'); if (!tab) return;
    [].forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('on', b === e.target); });
    [].forEach.call(document.querySelectorAll('[data-pane]'), function (pn) { pn.hidden = pn.getAttribute('data-pane') !== tab; });
  });

  // ---------- Downloads ----------
  // On claude.ai downloads go through the "downloads" capability, which doesn't accept .3mf/.stl:
  // those files are delivered inside a .zip. Opened as a local file, it downloads directly.
  var dlCap = null, ALLOWED = /\.(svg|zip|png|json|txt)$/i;
  if (window.claude && window.claude.use) window.claude.use('downloads').then(function (d) { dlCap = d; }).catch(function () {});
  function save(data, name, type) {
    if (dlCap) {
      if (!ALLOWED.test(name)) { data = DDExport.zip([{ name: name, data: data }]); name = name + '.zip'; }
      dlCap.save({ filename: name, data: data }).catch(function (e) {
        if (e && e.code !== 'declined') showMessages([{ cls: 'warn', key: 'msg.saveFail', vars: { code: e.code || 'error' } }]);
      });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function fileBase() { return (state.sample ? t('sample.name') : state.name || t('file.disc')) + '_' + t('file.disc') + '_' + state.result.p.diameter + 'mm'; }
  function opts3MF(mode) {
    var p = state.result.p, o = { mode: mode, name: fileBase(), bedCenter: p.bed / 2, partNames: [t('part.disc'), t('part.numbers')], designer: t('title') };
    if (mode === 'layer') { o.changeZ = changeZ(p); o.numColor = p.numColor; }
    return o;
  }
  function changeZ(p) {
    // first layer that is numbers only (its midpoint is above the disc)
    var z = p.firstLayer;
    while (z - p.layerH / 2 < p.thickness - 1e-9) z += p.layerH;
    return Math.round(z * 1000) / 1000;
  }
  $('dl3mf').addEventListener('click', function () {
    save(DDExport.build3MF(state.result.meshes, opts3MF('parts')), fileBase() + '_AMS.3mf', 'model/3mf');
  });
  $('dl3mfLayer').addEventListener('click', function () {
    save(DDExport.build3MF(state.result.meshes, opts3MF('layer')), fileBase() + '_' + t('file.layer') + '.3mf', 'model/3mf');
  });
  $('dlStlBody').addEventListener('click', function () { save(DDExport.stl(state.result.meshes.body, t('file.disc')), fileBase() + '_' + t('file.disc') + '.stl', 'model/stl'); });
  $('dlStlNum').addEventListener('click', function () { save(DDExport.stl(state.result.meshes.numbers, t('file.numbers')), fileBase() + '_' + t('file.numbers') + '.stl', 'model/stl'); });
  $('dlSvg').addEventListener('click', function () {
    var r = state.result;
    save(DDExport.svg(r.g, { disc: r.p.discColor, num: r.p.numColor }), fileBase() + '.svg', 'image/svg+xml');
  });

  $('dlZip').addEventListener('click', function () {
    var r = state.result, b = fileBase();
    save(DDExport.zip([
      { name: b + '_AMS.3mf', data: DDExport.build3MF(r.meshes, opts3MF('parts')) },
      { name: b + '_' + t('file.layer') + '.3mf', data: DDExport.build3MF(r.meshes, opts3MF('layer')) },
      { name: b + '_' + t('file.disc') + '.stl', data: DDExport.stl(r.meshes.body, t('file.disc')) },
      { name: b + '_' + t('file.numbers') + '.stl', data: DDExport.stl(r.meshes.numbers, t('file.numbers')) },
      { name: b + '.svg', data: DDExport.svg(r.g, { disc: r.p.discColor, num: r.p.numColor }) }
    ]), b + '.zip', 'application/zip');
  });
  $('go').addEventListener('click', generate);
  // colors only change the preview
  ['discColor', 'numColor'].forEach(function (id) { $(id).addEventListener('input', function () { if (state.result) { state.result.p.discColor = $('discColor').value; state.result.p.numColor = $('numColor').value; drawDisc(); drawSim(+$('simStep').value); } }); });
  $('autoSize').addEventListener('change', function () { $('sizeMm').disabled = this.checked; });
  $('autoOffset').addEventListener('change', function () { $('offsetMm').disabled = this.checked; });
  $('autoDir').addEventListener('change', function () { $('dirDeg').disabled = this.checked; });
  $('sizeMm').disabled = true; $('offsetMm').disabled = true; $('dirDeg').disabled = true;
  // ---------- Language ----------
  $('lang').value = DDI18n.lang();
  $('lang').addEventListener('change', function () { DDI18n.setLang(this.value); });
  DDI18n.onChange(function () {
    if (simTimer) $('play').textContent = t('stop');
    renderNote(); showMessages(lastMsgs); renderStats();
    if (state.result) drawSim(+$('simStep').value);
  });
  DDI18n.apply();
  window.DDApp = { state: state, loadFile: loadFile, generate: generate };
  loadSample();
})();
