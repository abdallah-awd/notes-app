/* =====================================================================
   مذكراتي — صور المحاضرات ← PDF
   الملف ده بيشتغل على المتصفح بس. مفيش سيرفر ومفيش رفع صور.
   الأقسام: 1) الإعدادات 2) الحالة 3) إضافة الملفات 4) معالجة الصور
            5) إنشاء الـPDF
   ===================================================================== */
'use strict';

/* ---------- 1) الإعدادات: غيّر القيم من هنا ---------- */
var CONFIG = {
  appName: 'مذكراتي',        // اسم التطبيق اللي فوق
  workMaxPx: 1900,           // أقصى طول للصورة بعد المعالجة (أكبر = أوضح وأبطأ)
  jpegQuality: 0.86,         // جودة ضغط الصور جوه الـPDF
  pdfMarginPt: 16,           // هامش الصفحة في الـPDF
  whiteBalance: true,        // إزالة ظل الإضاءة من الورق
  cleanContrast: 0.22        // حِدّة الأبيض والأسود (0.15 هادي / 0.3 حاد)
};

/* اختيارات حجم الملف: كل اختيار = أقصى طول للصورة + جودة الضغط.
   «عالي» هو نفسه الإعداد الأصلي، فلو المستخدم مالمسش الاختيار
   الملف بيطلع زي ما هو بالظبط. */
var QUALITY = {
  high:   { label: 'عالي',   maxPx: 1900, q: 0.86 },
  medium: { label: 'متوسط',  maxPx: 1400, q: 0.74 },
  small:  { label: 'صغير',   maxPx: 1000, q: 0.60 }
};

/* ---------- 2) الحالة ---------- */
var items = [];              // كل عنصر: صورة أو PDF
var mode = 'clean';          // 'clean' أو 'color'
var busy = false;
var seq = 1;
var quality = 'high';        // high | medium | small
var preview = null;          // آخر ملف اتبنى (بنعرض حجمه قبل التنزيل)
var previewTimer = null;
var pdfBusy = false;

var $ = function (id) { return document.getElementById(id); };
var listEl = $('list'), listWrap = $('listWrap'), statusEl = $('status');
var buildBtn = $('buildBtn'), overlay = $('overlay'), overlayText = $('overlayText');

/* ---------- أدوات مساعدة ---------- */
function setStatus(msg, kind) {
  statusEl.textContent = msg || '';
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}
function showOverlay(msg) { overlayText.textContent = msg; overlay.hidden = false; }
function hideOverlay() { overlay.hidden = true; }
function nextFrame() {
  return new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 0); }); });
}
function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' بايت';
  if (bytes < 1048576) return Math.round(bytes / 1024) + ' كيلوبايت';
  return (bytes / 1048576).toFixed(1) + ' ميجا';
}

/* تحميل صورة من ملف (متوافق مع سفاري) */
function loadImageFromFile(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () { resolve({ img: img, url: url }); };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('الصورة مش قابلة للقراءة')); };
    img.src = url;
  });
}
function canvasToJpegBlob(canvas, q) {
  return new Promise(function (resolve, reject) {
    if (canvas.toBlob) {
      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('فشل تحويل الصورة')); }, 'image/jpeg', q);
    } else {
      reject(new Error('المتصفح ده مش بيدعم تحويل الصور'));
    }
  });
}
function makeThumb(canvas, maxPx) {
  var s = Math.min(1, maxPx / Math.max(canvas.width, canvas.height));
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(canvas.width * s));
  c.height = Math.max(1, Math.round(canvas.height * s));
  var ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

/* ---------- 3) إضافة الملفات ---------- */
async function addFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length || busy) return;
  busy = true; updateBuildBtn();

  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    var isOffice = isPptx(f.name, f.type) || isDocx(f.name, f.type);
    var isSheet = isXlsx(f.name);
    try {
      if (isSheet) {
        showOverlay('بنفتح الملف: ' + f.name);
        await nextFrame();
        var madeS = await addSheetFile(f);
        setStatus('اتقرأ "' + f.name + '" — ' + madeS + ' صفحة.');
      } else if (isOffice) {
        if (typeof JSZip === 'undefined') {
          throw new Error('مكتبة فك الضغط مش محمّلة');
        }
        showOverlay('بنفتح الملف: ' + f.name);
        await nextFrame();
        var made = await addOfficeFile(f, function (i, n) {
          showOverlay('بنقرا الصفحة ' + i + ' من ' + n + '…');
        });
        setStatus('اتقرأ "' + f.name + '" — ' + made + ' صفحة.');
      } else if (isPdf) {
        showOverlay('بنقرا الملف: ' + f.name);
        await nextFrame();
        var buf = await f.arrayBuffer();
        var doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
        items.push({
          id: 'i' + (seq++), kind: 'pdf', name: f.name, pages: doc.getPageCount(),
          bytes: buf, thumb: null, sizeText: fmtSize(f.size)
        });
      } else {
        showOverlay('بنظبّط الصورة ' + (i + 1) + ' من ' + files.length + '…');
        await nextFrame();
        await addOneImage(f);
      }
    } catch (err) {
      console.error(err);
      setStatus('مشكلة في "' + f.name + '": ' + (err && err.message ? err.message : 'ملف غير مدعوم'), 'err');
    }
    render();
  }

  hideOverlay();
  busy = false; updateBuildBtn(); schedulePreview();
  if (items.length) setStatus('جاهز. رتّب الصفحات وبعدين اضغط "إنشاء ملف PDF".');
}

async function addOneImage(file) {
  var loaded = await loadImageFromFile(file);
  try {
    var res = await processPhoto(loaded.img);
    items.push({
      id: 'i' + (seq++), kind: 'image', name: file.name, srcFile: file,
      blob: res.blob, w: res.w, h: res.h, thumb: res.thumb,
      note: res.note, sizeText: fmtSize(res.blob.size),
      quad: null, autoQuad: res.autoQuad, startQuad: res.startQuad,
      autoBox: res.autoBox, q: null
    });
  } finally {
    URL.revokeObjectURL(loaded.url);
  }
}

/* ---------- عرض القائمة والترتيب ---------- */
function render() {
  listEl.innerHTML = '';
  listWrap.classList.toggle('is-empty', items.length === 0);

  items.forEach(function (it, idx) {
    var li = document.createElement('li');
    li.className = 'item';
    li.draggable = true;
    li.dataset.id = it.id;

    var order = document.createElement('div');
    order.className = 'order';
    order.textContent = String(idx + 1);
    li.appendChild(order);

    var thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (it.thumb) {
      var im = document.createElement('img');
      im.src = it.thumb; im.alt = '';
      thumb.appendChild(im);
    } else {
      var ic = document.createElement('span');
      ic.className = 'pdf-ico'; ic.textContent = '📄';
      thumb.appendChild(ic);
    }
    li.appendChild(thumb);

    var meta = document.createElement('div');
    meta.className = 'meta';
    var nm = document.createElement('div');
    nm.className = 'name';
    nm.textContent = it.kind === 'doc' ? (it.label || it.name)
      : (it.kind === 'image' ? ('صفحة ' + (idx + 1)) : it.name);
    meta.appendChild(nm);
    var note = document.createElement('div');
    note.className = 'note' + (it.note && it.note.indexOf('⚠') === 0 ? ' warn' : '');
    note.textContent = it.kind === 'pdf'
      ? (it.pages + ' صفحات · ' + it.sizeText)
      : (it.note || ('صورة — ' + it.sizeText));
    meta.appendChild(note);
    li.appendChild(meta);

    var acts = document.createElement('div');
    acts.className = 'acts';
    if (it.kind === 'image' && it.srcFile) {
      var cor = document.createElement('button');
      cor.type = 'button'; cor.className = 'icon-btn corner-btn' + (it.quad ? ' on' : '');
      cor.textContent = '✥';
      cor.title = 'عدّل الزوايا بنفسك';
      cor.setAttribute('aria-label', 'عدّل الزوايا بنفسك');
      cor.onclick = function () { openCornerEditor(it); };
      acts.appendChild(cor);
    }
    var up = document.createElement('button');
    up.type = 'button'; up.className = 'icon-btn'; up.textContent = '▲';
    up.title = 'طلع فوق'; up.disabled = idx === 0;
    up.onclick = function () { move(idx, -1); };
    var down = document.createElement('button');
    down.type = 'button'; down.className = 'icon-btn'; down.textContent = '▼';
    down.title = 'نزّل تحت'; down.disabled = idx === items.length - 1;
    down.onclick = function () { move(idx, 1); };
    var del = document.createElement('button');
    del.type = 'button'; del.className = 'icon-btn del'; del.textContent = '✕';
    del.title = 'احذف'; del.setAttribute('aria-label', 'احذف');
    del.onclick = function () { remove(idx); };
    acts.appendChild(up); acts.appendChild(down); acts.appendChild(del);
    li.appendChild(acts);

    /* سحب وإفلات (للكمبيوتر) */
    li.addEventListener('dragstart', function (e) {
      dragFrom = idx;
      li.classList.add('dragging');
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)); }
    });
    li.addEventListener('dragend', function () { li.classList.remove('dragging'); dragFrom = -1; });
    li.addEventListener('dragover', function (e) { e.preventDefault(); });
    li.addEventListener('drop', function (e) {
      e.preventDefault();
      if (dragFrom < 0 || dragFrom === idx) return;
      var moved = items.splice(dragFrom, 1)[0];
      items.splice(idx, 0, moved);
      dragFrom = -1; render();
    });

    listEl.appendChild(li);
  });

  updateBuildBtn();
  schedulePreview();
}
var dragFrom = -1;

function move(idx, dir) {
  var to = idx + dir;
  if (to < 0 || to >= items.length) return;
  var x = items.splice(idx, 1)[0];
  items.splice(to, 0, x);
  render();
}
function remove(idx) {
  items.splice(idx, 1);
  render();
  setStatus(items.length ? '' : '');
}
function updateBuildBtn() {
  var n = items.length;
  buildBtn.disabled = busy || n === 0;
  var pages = items.reduce(function (a, it) { return a + (it.kind === 'pdf' ? it.pages : 1); }, 0);
  buildBtn.textContent = n === 0 ? 'إنشاء ملف PDF' : ('إنشاء ملف PDF (' + pages + ' صفحة)');
}

/* ---------- اختيار الشكل ---------- */
document.querySelectorAll('.mode-btn').forEach(function (b) {
  b.addEventListener('click', function () {
    document.querySelectorAll('.mode-btn').forEach(function (x) { x.classList.remove('is-on'); });
    b.classList.add('is-on');
    mode = b.dataset.mode;
    reprocessAll();
  });
});

/* لو غيّر الشكل بعد إضافة صور، نعيد معالجة الصور بالشكل الجديد */
async function reprocessAll() {
  var imgs = items.filter(function (it) { return it.kind === 'image' && it.srcFile; });
  if (!imgs.length || busy) return;
  busy = true; updateBuildBtn();
  for (var i = 0; i < imgs.length; i++) {
    showOverlay('بنعيد المعالجة بالشكل الجديد…');
    await nextFrame();
    try {
      var loaded = await loadImageFromFile(imgs[i].srcFile);
      var res = await processPhoto(loaded.img, imgs[i].quad);
      URL.revokeObjectURL(loaded.url);
      imgs[i].blob = res.blob; imgs[i].w = res.w; imgs[i].h = res.h;
      imgs[i].thumb = res.thumb; imgs[i].note = res.note;
      imgs[i].sizeText = fmtSize(res.blob.size);
      imgs[i].autoQuad = res.autoQuad; imgs[i].startQuad = res.startQuad;
      imgs[i].autoBox = res.autoBox; imgs[i].q = null;
    } catch (e) { console.error(e); }
    render();
  }
  hideOverlay(); busy = false; updateBuildBtn(); schedulePreview();
}

/* ---------- 4) معالجة الصور ----------
   الخطوات: تصغير للتحليل ← لقاء حدود الورقة ← تعديل المنظور (تمديد)
   ← تصحيح الإضاءة والتباين.
   ملاحظة صريحة: ده مش ماسح ضوئي. لو الخلفية قريبة من لون الورق
   أو الورقة مقطوعة من حافة الصورة، بيرجع لقَص المستطيل بس. */

function analyzePage(srcCanvas) {
  var aw = 400;
  var ah = Math.max(1, Math.round(srcCanvas.height * aw / srcCanvas.width));
  var c = document.createElement('canvas');
  c.width = aw; c.height = ah;
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(srcCanvas, 0, 0, aw, ah);
  var d = ctx.getImageData(0, 0, aw, ah).data;
  var n = aw * ah;

  var lum = new Uint8Array(n);
  for (var i = 0, p = 0; i < n; i++, p += 4) {
    lum[i] = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
  }

  /* لون الخلفية = الوسيط على إطار الصورة */
  var rs = [], gs = [], bs = [];
  for (var y = 0; y < ah; y++) {
    for (var x = 0; x < aw; x++) {
      if (x > 4 && x < aw - 5 && y > 4 && y < ah - 5) continue;
      var q = (y * aw + x) * 4;
      rs.push(d[q]); gs.push(d[q + 1]); bs.push(d[q + 2]);
    }
  }
  var med = function (a) { a.sort(function (m, k) { return m - k; }); return a[a.length >> 1]; };
  var br = med(rs), bg = med(gs), bb = med(bs);

  /* مسافة كل بكسل عن لون الخلفية */
  var dist = new Uint8Array(n);
  var hist = new Uint32Array(256);
  for (var j = 0, q2 = 0; j < n; j++, q2 += 4) {
    var dr = d[q2] - br, dg = d[q2 + 1] - bg, db = d[q2 + 2] - bb;
    var v = Math.min(255, Math.round(Math.sqrt(dr * dr + dg * dg + db * db) / 1.732));
    dist[j] = v; hist[v]++;
  }

  /* عتبة أوتسو تلقائي */
  var total = n, sum = 0, k;
  for (k = 0; k < 256; k++) sum += k * hist[k];
  var sumB = 0, wB = 0, best = 0, thr = 0;
  for (k = 0; k < 256; k++) {
    wB += hist[k]; if (!wB) continue;
    var wF = total - wB; if (!wF) break;
    sumB += k * hist[k];
    var mB = sumB / wB, mF = (sum - sumB) / wF;
    var between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = k; }
  }
  thr = Math.max(thr, 22);

  var fg = new Uint8Array(n);
  for (k = 0; k < n; k++) fg[k] = dist[k] > thr ? 1 : 0;

  /* تنضيف الكتلة: نشيل الخطوط الرفيعة (سلك الكشكول، حرف الترابيزة) */
  var fg2 = morph(fg, aw, ah, 2, false);
  fg2 = morph(fg2, aw, ah, 2, true);

  /* أكبر كتلة متصلة = الورقة */
  var seen = new Uint8Array(n);
  var stack = new Int32Array(n);
  var bestPix = 0, bestMask = null, bestBox = null;
  for (k = 0; k < n; k++) {
    if (!fg2[k] || seen[k]) continue;
    var sp = 0, count = 0, minX = aw, maxX = 0, minY = ah, maxY = 0;
    stack[sp++] = k; seen[k] = 1;
    var pix = [];
    while (sp) {
      var idx = stack[--sp]; count++;
      var px = idx % aw, py = (idx - px) / aw;
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
      pix.push(idx);
      if (px > 0 && fg2[idx - 1] && !seen[idx - 1]) { seen[idx - 1] = 1; stack[sp++] = idx - 1; }
      if (px < aw - 1 && fg2[idx + 1] && !seen[idx + 1]) { seen[idx + 1] = 1; stack[sp++] = idx + 1; }
      if (py > 0 && fg2[idx - aw] && !seen[idx - aw]) { seen[idx - aw] = 1; stack[sp++] = idx - aw; }
      if (py < ah - 1 && fg2[idx + aw] && !seen[idx + aw]) { seen[idx + aw] = 1; stack[sp++] = idx + aw; }
    }
    if (count > bestPix) {
      bestPix = count;
      bestMask = pix;
      bestBox = { x0: minX, y0: minY, x1: maxX, y1: maxY };
    }
  }
  if (!bestMask) return { quad: null, box: null, aw: aw, ah: ah, ok: false };

  /* أربع زوايا من الكتلة: أبعد نقط في كل اتجاه */
  var tl = null, tr = null, brc = null, bl = null, sMin = 1e9, sMax = -1e9, dMin = 1e9, dMax = -1e9;
  for (var m = 0; m < bestMask.length; m++) {
    var ix = bestMask[m], iy = (ix - (ix % aw)) / aw, xx = ix % aw;
    var s = xx + iy, df = xx - iy;
    if (s < sMin) { sMin = s; tl = { x: xx, y: iy }; }
    if (s > sMax) { sMax = s; brc = { x: xx, y: iy }; }
    if (df > dMax) { dMax = df; tr = { x: xx, y: iy }; }
    if (df < dMin) { dMin = df; bl = { x: xx, y: iy }; }
  }
  var quad = [tl, tr, brc, bl];
  var area = Math.abs(
    (tl.x * tr.y - tr.x * tl.y) + (tr.x * brc.y - brc.x * tr.y) +
    (brc.x * bl.y - bl.x * brc.y) + (bl.x * tl.y - tl.x * bl.y)
  ) / 2;
  var ratio = area / (aw * ah);
  var inside = quad.every(function (p) { return p.x > 2 && p.y > 2 && p.x < aw - 3 && p.y < ah - 3; });
  var dev = maxAngleDev(quad);
  var ok = ratio > 0.22 && ratio < 0.985 && isConvex(quad) &&
           minSide(quad) > 0.18 * Math.max(aw, ah) && inside && dev < 30;
  /* التصحيح بالمنظور بيتم بس لو الزوايا الأربع باينة جوه الصورة،
     وإلا بنقص مستطيل ونسوّي الميل بس */
  /* هل الورقة لامسة حدود الصورة؟ لو لامسة، معناها مقطوعة من الفريم،
     ومفيش أي طريقة نعرف شكلها برة الصورة. */
  var touch = { l: false, r: false, t: false, b: false };
  for (var mt = 0; mt < bestMask.length; mt++) {
    var mxp = bestMask[mt] % aw, myp = (bestMask[mt] - mxp) / aw;
    if (mxp <= 1) touch.l = true;
    if (mxp >= aw - 2) touch.r = true;
    if (myp <= 1) touch.t = true;
    if (myp >= ah - 2) touch.b = true;
  }
  var anyTouch = touch.l || touch.r || touch.t || touch.b;

  /* لو الورقة كلها جوه الصورة بس الزوايا مش واضحة، بنلاقي أقل مستطيل
     بيلفّ حوالين الورقة ونقصّه ونعدّل ميله — أحسن بكتير من قص الصندوق */
  var rect = null;
  if (!anyTouch && !ok) rect = fitRotatedRect(bestMask, aw, ah);

  /* rawQuad = أحسن تقدير للزوايا حتى لو اترفض؛ محرّر الزوايا بيبدأ منه
     عشان المستخدم يلاقي المقابض قريبة من الورقة على طول */
  var rawOk = ratio > 0.2 && ratio < 0.995 && isConvex(quad) && minSide(quad) > 0.12 * Math.max(aw, ah);
  return { quad: ok ? quad : null, rawQuad: rawOk ? quad : null, rect: rect,
           touch: touch, anyTouch: anyTouch,
           box: bestBox, aw: aw, ah: ah, ok: ok, ratio: ratio, dev: dev, inside: inside };
}

function morph(mask, w, h, r, dilate) {
  var a = mask, b = new Uint8Array(mask.length), c = new Uint8Array(mask.length), i, x, y;
  var pick = dilate ? 1 : 0, other = dilate ? 0 : 1;
  for (i = 0; i < a.length; i++) b[i] = a[i] ? 0 : 1;   /* قلب القيمة */
  for (y = 0; y < h; y++) {
    for (x = 0; x < w; x++) {
      var m = 1;
      for (var dx = -r; dx <= r; dx++) {
        var xx = x + dx; if (xx < 0 || xx >= w) continue;
        if (b[y * w + xx] === 1) { m = 0; break; }
      }
      c[y * w + x] = m;
    }
  }
  var d = new Uint8Array(a.length);
  for (y = 0; y < h; y++) {
    for (x = 0; x < w; x++) {
      var mm = 0;
      for (var dy = -r; dy <= r; dy++) {
        var yy = y + dy; if (yy < 0 || yy >= h) continue;
        if (c[yy * w + x] === 1) { mm = 1; break; }
      }
      d[y * w + x] = mm;
    }
  }
  for (i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

function maxAngleDev(q) {
  var worst = 0;
  for (var i = 0; i < 4; i++) {
    var p = q[(i + 3) % 4], c = q[i], nx = q[(i + 1) % 4];
    var v1x = p.x - c.x, v1y = p.y - c.y, v2x = nx.x - c.x, v2y = nx.y - c.y;
    var ang = Math.abs(Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y)) * 180 / Math.PI;
    worst = Math.max(worst, Math.abs(ang - 90));
  }
  return worst;
}

function isConvex(q) {
  var sign = 0;
  for (var i = 0; i < 4; i++) {
    var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    var cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cr) < 1e-6) return false;
    var s = cr > 0 ? 1 : -1;
    if (!sign) sign = s; else if (s !== sign) return false;
  }
  return true;
}
function minSide(q) {
  var m = 1e9;
  for (var i = 0; i < 4; i++) {
    var a = q[i], b = q[(i + 1) % 4];
    m = Math.min(m, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return m;
}

/* أقل مستطيل بيلفّ حوالين كتلة الورق: بنجرّب زوايا صغيرة ونختار أصغر مساحة.
   بيرجّع الزوايا في نفس مقاس التحليل (aw×ah). */
function fitRotatedRect(mask, aw, ah) {
  var step = Math.max(1, Math.floor(mask.length / 2500));
  var pts = [];
  for (var i = 0; i < mask.length; i += step) {
    var x = mask[i] % aw, y = (mask[i] - x) / aw;
    pts.push([x, y]);
  }
  if (pts.length < 20) return null;
  var best = null, a, rad, c, sn, k, minX, maxX, minY, maxY, rx, ry;
  for (a = -20; a <= 20.001; a += 0.5) {
    rad = a * Math.PI / 180; c = Math.cos(rad); sn = Math.sin(rad);
    minX = 1e9; maxX = -1e9; minY = 1e9; maxY = -1e9;
    for (k = 0; k < pts.length; k++) {
      rx = pts[k][0] * c - pts[k][1] * sn;
      ry = pts[k][0] * sn + pts[k][1] * c;
      if (rx < minX) minX = rx; if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry; if (ry > maxY) maxY = ry;
    }
    var area = (maxX - minX) * (maxY - minY);
    if (!best || area < best.area) {
      best = { angle: a, area: area, minX: minX, maxX: maxX, minY: minY, maxY: maxY };
    }
  }
  var w = best.maxX - best.minX, h = best.maxY - best.minY;
  var frac = best.area / (aw * ah);
  var asp = w / Math.max(1, h);
  if (frac < 0.2 || frac > 0.995 || asp < 0.3 || asp > 3.2) return null;
  var r2 = -best.angle * Math.PI / 180, c2 = Math.cos(r2), s2 = Math.sin(r2);
  var corners = [[best.minX, best.minY], [best.maxX, best.minY],
                 [best.maxX, best.maxY], [best.minX, best.maxY]].map(function (q) {
    return { x: q[0] * c2 - q[1] * s2, y: q[0] * s2 + q[1] * c2 };
  });
  return { angle: best.angle, frac: frac, quad: corners, w: w, h: h };
}

/* حل معادلة 8 مجاهيل بطريقة جاوس */
function solve8(A, b) {
  var n = 8, i, j, kk;
  for (i = 0; i < n; i++) A[i].push(b[i]);
  for (i = 0; i < n; i++) {
    var piv = i;
    for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[piv][i])) piv = j;
    var t = A[i]; A[i] = A[piv]; A[piv] = t;
    var dv = A[i][i] || 1e-12;
    for (j = i; j <= n; j++) A[i][j] /= dv;
    for (j = 0; j < n; j++) {
      if (j === i) continue;
      var f = A[j][i];
      if (!f) continue;
      for (kk = i; kk <= n; kk++) A[j][kk] -= f * A[i][kk];
    }
  }
  var x = [];
  for (i = 0; i < n; i++) x.push(A[i][n]);
  return x;
}

/* تمديد الصفحة: نربط الزوايا الأربع بمستطيل (تصحيح المنظور) */
function warpToRect(srcCanvas, quad, scale, maxPx) {
  var wTop = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
  var wBot = Math.hypot(quad[2].x - quad[3].x, quad[2].y - quad[3].y);
  var hLft = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
  var hRgt = Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y);
  var outW = Math.max(wTop, wBot) * scale;
  var outH = Math.max(hLft, hRgt) * scale;
  var cap = maxPx / Math.max(outW, outH);
  if (cap < 1) { outW *= cap; outH *= cap; }
  outW = Math.max(40, Math.round(outW)); outH = Math.max(40, Math.round(outH));

  var dst = [[0, 0], [outW, 0], [outW, outH], [0, outH]];
  var A = [], b = [];
  for (var i = 0; i < 4; i++) {
    var X = dst[i][0], Y = dst[i][1];
    var u = quad[i].x * scale, v = quad[i].y * scale;
    A.push([X, Y, 1, 0, 0, 0, -X * u, -Y * u]); b.push(u);
    A.push([0, 0, 0, X, Y, 1, -X * v, -Y * v]); b.push(v);
  }
  var h = solve8(A, b);

  var sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  var sd = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;
  var sw = srcCanvas.width, sh = srcCanvas.height;

  var out = document.createElement('canvas');
  out.width = outW; out.height = outH;
  var octx = out.getContext('2d');
  var od = octx.createImageData(outW, outH);
  var odata = od.data;

  for (var y = 0; y < outH; y++) {
    for (var x = 0; x < outW; x++) {
      var den = h[6] * x + h[7] * y + 1;
      var sx = (h[0] * x + h[1] * y + h[2]) / den;
      var sy = (h[3] * x + h[4] * y + h[5]) / den;
      var oi = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) {
        odata[oi] = 255; odata[oi + 1] = 255; odata[oi + 2] = 255; odata[oi + 3] = 255;
        continue;
      }
      var x0 = sx | 0, y0 = sy | 0;
      var x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1);
      var fx = sx - x0, fy = sy - y0;
      var i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4;
      var i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      for (var ch = 0; ch < 3; ch++) {
        var top = sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx;
        var bot = sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx;
        odata[oi + ch] = top * (1 - fy) + bot * fy;
      }
      odata[oi + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

/* لو ملقيناش زوايا واضحة: نقص المستطيل ونعدّل الميل */
function cropBox(srcCanvas, box, aw, ah, maxPx, insetFrac) {
  var sx = srcCanvas.width / aw, sy = srcCanvas.height / ah;
  var iw = (box.x1 - box.x0) * (insetFrac || 0), ih = (box.y1 - box.y0) * (insetFrac || 0);
  var x0 = Math.max(0, Math.floor((box.x0 + iw) * sx)), y0 = Math.max(0, Math.floor((box.y0 + ih) * sy));
  var x1 = Math.min(srcCanvas.width, Math.ceil((box.x1 + 1 - iw) * sx));
  var y1 = Math.min(srcCanvas.height, Math.ceil((box.y1 + 1 - ih) * sy));
  var w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  var cap = maxPx / Math.max(w, h);
  var ow = Math.max(1, Math.round(w * Math.min(1, cap))), oh = Math.max(1, Math.round(h * Math.min(1, cap)));
  var c = document.createElement('canvas');
  c.width = ow; c.height = oh;
  c.getContext('2d').drawImage(srcCanvas, x0, y0, w, h, 0, 0, ow, oh);
  return c;
}

function estimateSkew(canvas) {
  var w = 300, h = Math.max(1, Math.round(canvas.height * w / canvas.width));
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  var d = ctx.getImageData(0, 0, w, h).data;
  var pts = [];
  for (var i = 0, p = 0; i < w * h; i++, p += 4) {
    var l = (d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000;
    if (l < 120) pts.push([i % w, (i - (i % w)) / w]);
  }
  if (pts.length < 200) return 0;
  var bestA = 0, bestS = -1;
  for (var a = -8; a <= 8.001; a += 0.5) {
    var rad = a * Math.PI / 180, sin = Math.sin(rad), cos = Math.cos(rad);
    var hist = new Float64Array(h + 2 * w);
    for (var k = 0; k < pts.length; k++) {
      var ry = Math.round(pts[k][1] * cos - pts[k][0] * sin) + w;
      if (ry >= 0 && ry < hist.length) hist[ry]++;
    }
    var s = 0;
    for (var q = 0; q < hist.length; q++) s += hist[q] * hist[q];
    if (s > bestS) { bestS = s; bestA = a; }
  }
  return bestA;
}

function rotateCanvas(canvas, deg) {
  if (Math.abs(deg) < 0.2) return canvas;
  var rad = deg * Math.PI / 180;
  var w = canvas.width, h = canvas.height;
  var nw = Math.round(Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad)));
  var nh = Math.round(Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad)));
  var c = document.createElement('canvas'); c.width = nw; c.height = nh;
  var ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, nw, nh);
  ctx.translate(nw / 2, nh / 2); ctx.rotate(-rad);
  ctx.drawImage(canvas, -w / 2, -h / 2);
  return c;
}

/* أي منطقة غامقة متصلة بحافة الصفحة = خلفية (ترابيزة/غلاف كشكول)،
   فبنسطّحها أبيض. الحد الأقصى 12% من الصفحة عشان مانمسحش محتوى حقيقي. */
function cleanBorderBackground(canvas, inset) {
  var w = canvas.width, h = canvas.height, n = w * h;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var img = ctx.getImageData(0, 0, w, h);
  var d = img.data;
  var DARK = 185;
  var isDark = new Uint8Array(n);
  for (var i = 0, p = 0; i < n; i++, p += 4) {
    isDark[i] = ((d[p] * 299 + d[p + 1] * 587 + d[p + 2] * 114) / 1000) < DARK ? 1 : 0;
  }
  var seen = new Uint8Array(n);
  var stack = new Int32Array(n);
  var maxArea = Math.round(n * 0.12);
  var changed = false;

  function flood(seed) {
    var sp = 0, cells = [];
    stack[sp++] = seed; seen[seed] = 1;
    while (sp) {
      var idx = stack[--sp];
      cells.push(idx);
      if (cells.length > maxArea) return null;
      var x = idx % w, y = (idx - x) / w;
      if (x > 0 && isDark[idx - 1] && !seen[idx - 1]) { seen[idx - 1] = 1; stack[sp++] = idx - 1; }
      if (x < w - 1 && isDark[idx + 1] && !seen[idx + 1]) { seen[idx + 1] = 1; stack[sp++] = idx + 1; }
      if (y > 0 && isDark[idx - w] && !seen[idx - w]) { seen[idx - w] = 1; stack[sp++] = idx - w; }
      if (y < h - 1 && isDark[idx + w] && !seen[idx + w]) { seen[idx + w] = 1; stack[sp++] = idx + w; }
    }
    return cells;
  }

  /* inset = نبدأ البحث من حلقة جوه الحافة بكام بكسل (بيستخدَم بعد الزوايا
     اليدوية، لما قطعة من الترابيزة تفضل لازقة في الحافة) */
  var ins = Math.max(0, Math.min(inset || 0, Math.floor(Math.min(w, h) / 20)));
  var seeds = [];
  for (var x2 = ins; x2 < w - ins; x2++) { seeds.push(ins * w + x2); seeds.push((h - 1 - ins) * w + x2); }
  for (var y2 = ins; y2 < h - ins; y2++) { seeds.push(y2 * w + ins); seeds.push(y2 * w + w - 1 - ins); }

  for (var s2 = 0; s2 < seeds.length; s2++) {
    var sd = seeds[s2];
    if (seen[sd] || !isDark[sd]) continue;
    var cells = flood(sd);
    if (!cells) continue;
    for (var c = 0; c < cells.length; c++) {
      var o = cells[c] * 4;
      d[o] = 255; d[o + 1] = 255; d[o + 2] = 255;
    }
    changed = true;
  }
  if (changed) ctx.putImageData(img, 0, 0);
  return canvas;
}

/* نشيل الشريط الغامق اللي على الحواف (غلاف الكشكول، الظل، حرف الترابيزة).
   بيعمل حاجة بس لو الحافة نفسها غامقة، وبيسيب حد أمان 5% من كل ناحية. */
function trimDarkEdges(canvas) {
  var w = canvas.width, h = canvas.height;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var d = ctx.getImageData(0, 0, w, h).data;

  function lineMean(isCol, i) {
    var n = isCol ? h : w, step = 2, sum = 0, cnt = 0;
    for (var t = 0; t < n; t += step) {
      var o = isCol ? (t * w + i) * 4 : (i * w + t) * 4;
      sum += (d[o] * 299 + d[o + 1] * 587 + d[o + 2] * 114) / 1000;
      cnt++;
    }
    return cnt ? sum / cnt : 255;
  }

  var EDGE_DARK = 205;   /* الحافة مش ورق أبيض (شريط/ظل/غلاف) */
  var PAPER = 205;       /* بنقف أول ما نوصل لورق فاتح */
  var GAP = 8;           /* بنعدّي الخطوط الفاتحة الرفيعة جوه الشريط */
  var maxC = Math.round(w * 0.06), maxR = Math.round(h * 0.06);

  function run(isCol, maxN, indexOf) {
    /* بنعدّي هامش أبيض رفيع في الأول (بحد أقصى 2.4% من الصفحة) */
    var lead = 0, leadMax = Math.round(maxN * 0.4);
    while (lead < leadMax && lineMean(isCol, indexOf(lead)) >= EDGE_DARK) lead++;
    if (lead >= leadMax) return 0;
    var n = lead, gap = 0;
    while (n < maxN) {
      if (lineMean(isCol, indexOf(n)) < PAPER) gap = 0;
      else { gap++; if (gap > GAP) break; }
      n++;
    }
    var cut = Math.min(maxN, n - gap + 1);
    return cut >= 3 ? cut : 0;
  }

  var l = run(true, maxC, function (i) { return i; });
  var r = run(true, maxC, function (i) { return w - 1 - i; });
  var tp = run(false, maxR, function (i) { return i; });
  var bt = run(false, maxR, function (i) { return h - 1 - i; });

  /* هامش أمان صغير بعد أي حافة اتقصّت، عشان أي شعرة سودة باقية تطلع برة */
  var ex = Math.round(w * 0.012), ey = Math.round(h * 0.012);
  if (l) l = Math.min(maxC, l + ex);
  if (r) r = Math.min(maxC, r + ex);
  if (tp) tp = Math.min(maxR, tp + ey);
  if (bt) bt = Math.min(maxR, bt + ey);

  if (!l && !r && !tp && !bt) return canvas;
  var nw = w - l - r, nh = h - tp - bt;
  if (nw < w * 0.8 || nh < h * 0.8) return canvas;
  var out = document.createElement('canvas');
  out.width = nw; out.height = nh;
  var octx = out.getContext('2d', { willReadFrequently: true });
  octx.drawImage(canvas, l, tp, nw, nh, 0, 0, nw, nh);

  /* تنضيف أخير: أي بكسل غامق فاضل في أول/آخر بكسلين بيتحوّل أبيض */
  var od = octx.getImageData(0, 0, nw, nh);
  var dd = od.data, ring = 2, i, x, y;
  var whiten = function (xx, yy) {
    var o = (yy * nw + xx) * 4;
    var lm = (dd[o] * 299 + dd[o + 1] * 587 + dd[o + 2] * 114) / 1000;
    if (lm < 120) { dd[o] = 255; dd[o + 1] = 255; dd[o + 2] = 255; }
  };
  for (i = 0; i < ring; i++) {
    for (x = 0; x < nw; x++) { whiten(x, i); whiten(x, nh - 1 - i); }
    for (y = 0; y < nh; y++) { whiten(i, y); whiten(nw - 1 - i, y); }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

/* تصحيح الإضاءة والتباين */
function enhance(canvas, mode) {
  var w = canvas.width, h = canvas.height;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });
  var img = ctx.getImageData(0, 0, w, h);
  var d = img.data;

  /* خريطة الإضاءة: نسخة صغيرة مموّهة */
  var sw = Math.max(8, Math.round(w / 16)), sh = Math.max(8, Math.round(h / 16));
  var sc = document.createElement('canvas'); sc.width = sw; sc.height = sh;
  var sctx = sc.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, sw, sh);
  var sdat = sctx.getImageData(0, 0, sw, sh).data;
  var il = new Float32Array(sw * sh);
  for (var i = 0, p = 0; i < sw * sh; i++, p += 4) {
    il[i] = (sdat[p] * 299 + sdat[p + 1] * 587 + sdat[p + 2] * 114) / 1000;
  }
  il = boxBlur(il, sw, sh, 4);

  /* توازن اللون الأبيض: بنقيس لون الورق نفسه ونرجّعه أبيض (وضع الألوان بس) */
  var gR = 1, gG = 1, gB = 1;
  if (mode === 'color' && CONFIG.whiteBalance) {
    var sorted = Array.prototype.slice.call(il).sort(function (a, b) { return a - b; });
    var p85 = sorted[Math.floor(sorted.length * 0.85)] || 200;
    var sr = 0, sg = 0, sb = 0, cnt = 0;
    for (var q2 = 0, pp = 0; q2 < sw * sh; q2++, pp += 4) {
      if (il[q2] >= p85) { sr += sdat[pp]; sg += sdat[pp + 1]; sb += sdat[pp + 2]; cnt++; }
    }
    if (cnt > 0) {
      gR = Math.min(1.7, Math.max(0.7, 246 / Math.max(20, sr / cnt)));
      gG = Math.min(1.7, Math.max(0.7, 246 / Math.max(20, sg / cnt)));
      gB = Math.min(1.7, Math.max(0.7, 246 / Math.max(20, sb / cnt)));
    }
  }

  var kk = CONFIG.cleanContrast;
  for (var y = 0; y < h; y++) {
    var gy = (y / h) * (sh - 1), y0 = gy | 0, y1 = Math.min(sh - 1, y0 + 1), fy = gy - y0;
    for (var x = 0; x < w; x++) {
      var gx = (x / w) * (sw - 1), x0 = gx | 0, x1 = Math.min(sw - 1, x0 + 1), fx = gx - x0;
      var bg = il[y0 * sw + x0] * (1 - fx) * (1 - fy) + il[y0 * sw + x1] * fx * (1 - fy) +
               il[y1 * sw + x0] * (1 - fx) * fy + il[y1 * sw + x1] * fx * fy;
      if (bg < 25) bg = 25;
      var o = (y * w + x) * 4;
      var r = d[o], g = d[o + 1], b = d[o + 2];
      var lum = (r * 299 + g * 587 + b * 114) / 1000;
      var ratio = lum / bg;

      if (mode === 'clean') {
        /* الورق بيبقى أبيض والحبر غامق، بس الخطوط الخفيفة بتفضل باينة رمادي */
        var t = (ratio - (1 - kk * 2.2)) / (kk * 2.2);
        if (t < 0) t = 0; else if (t > 1) t = 1;
        var v = Math.round(255 * Math.pow(t, 0.75));
        if (v > 232) v = 255; else if (v < 26) v = 0;
        d[o] = v; d[o + 1] = v; d[o + 2] = v;
      } else {
        var gain = CONFIG.whiteBalance ? Math.min(1.95, Math.max(0.8, 228 / bg)) : 1;
        r = r * gain * gR; g = g * gain * gG; b = b * gain * gB;
        /* تباين خفيف */
        r = 255 * (((r / 255) - 0.5) * 1.18 + 0.5);
        g = 255 * (((g / 255) - 0.5) * 1.18 + 0.5);
        b = 255 * (((b / 255) - 0.5) * 1.18 + 0.5);
        d[o] = r < 0 ? 0 : r > 255 ? 255 : r;
        d[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        d[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function boxBlur(arr, w, h, r) {
  var tmp = new Float32Array(arr.length), out = new Float32Array(arr.length), i, x, y, sum, cnt;
  for (y = 0; y < h; y++) {
    sum = 0; cnt = 0;
    for (x = -r; x <= r; x++) { var xx = Math.min(w - 1, Math.max(0, x)); sum += arr[y * w + xx]; cnt++; }
    for (x = 0; x < w; x++) {
      tmp[y * w + x] = sum / cnt;
      var add = Math.min(w - 1, x + r + 1), rem = Math.max(0, x - r);
      sum += arr[y * w + add] - arr[y * w + rem];
    }
  }
  for (x = 0; x < w; x++) {
    sum = 0; cnt = 0;
    for (y = -r; y <= r; y++) { var yy = Math.min(h - 1, Math.max(0, y)); sum += tmp[yy * w + x]; cnt++; }
    for (y = 0; y < h; y++) {
      out[y * w + x] = sum / cnt;
      var addy = Math.min(h - 1, y + r + 1), remy = Math.max(0, y - r);
      sum += tmp[addy * w + x] - tmp[remy * w + x];
    }
  }
  return out;
}

/* المعالجة الكاملة لصورة واحدة */
async function processPhoto(imgEl, manualQuad) {
  var maxPx = CONFIG.workMaxPx;
  var s = Math.min(1, maxPx / Math.max(imgEl.naturalWidth || imgEl.width, imgEl.naturalHeight || imgEl.height));
  var w = Math.max(1, Math.round((imgEl.naturalWidth || imgEl.width) * s));
  var h = Math.max(1, Math.round((imgEl.naturalHeight || imgEl.height) * s));
  var src = document.createElement('canvas');
  src.width = w; src.height = h;
  var sctx = src.getContext('2d');
  sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, w, h);
  sctx.drawImage(imgEl, 0, 0, w, h);

  await nextFrame();
  var an = analyzePage(src);
  var work, note;
  var norm = function (q) {
    return q.map(function (p) { return { x: p.x / an.aw, y: p.y / an.ah }; });
  };
  var autoQuad = (an.ok && an.quad) ? norm(an.quad) : null;
  var startQuad = autoQuad || (an.rawQuad ? norm(an.rawQuad) : null);

  if (manualQuad && manualQuad.length === 4) {
    /* زوايا سحبها المستخدم بنفسه: بنمدّدها لمستطيل على طول،
       وبعدها بنسوّي أي ميل بسيط باقي من دقة السحب بالصباع */
    var mq = manualQuad.map(function (p) { return { x: p.x * w, y: p.y * h }; });
    work = warpToRect(src, mq, 1, maxPx);
    var mang = estimateSkew(work);
    work = rotateCanvas(work, mang);
    note = 'زوايا يدوية — تصحيح منظور' + (Math.abs(mang) >= 0.5 ? ' (ميل ' + mang.toFixed(1) + '°)' : '');
  } else if (an.ok && an.quad) {
    var scale = w / an.aw;
    work = warpToRect(src, an.quad, scale, maxPx);
    note = 'مستقيمة ومقصوصة — تصحيح منظور';
  } else if (an.rect) {
    /* الورقة كلها جوه الصورة والزوايا مش واضحة: بنقص المستطيل المايل
       ونمدّده، فالنتيجة مستقيمة ونضيفة زي السكانر */
    var rs = w / an.aw;
    var rq = an.rect.quad.map(function (p) { return { x: p.x * rs, y: p.y * rs }; });
    work = warpToRect(src, rq, 1, maxPx);
    note = 'مستقيمة ومقصوصة — قص المنطقة المضيئة';
  } else {
    var box = an.box || { x0: 0, y0: 0, x1: an.aw - 1, y1: an.ah - 1 };
    var boxArea = (box.x1 - box.x0) * (box.y1 - box.y0) / (an.aw * an.ah);
    if (boxArea < 0.3) box = { x0: 0, y0: 0, x1: an.aw - 1, y1: an.ah - 1 };
    work = cropBox(src, box, an.aw, an.ah, maxPx, 0.008);
    var ang = estimateSkew(work);
    work = rotateCanvas(work, ang);
    note = 'مقصوصة ومسوّاة' + (Math.abs(ang) >= 0.5 ? ' (ميل ' + ang.toFixed(1) + '°)' : '');
  }

  await nextFrame();
  work = enhance(work, mode);
  work = trimDarkEdges(work);
  work = cleanBorderBackground(work);
  var blob = await canvasToJpegBlob(work, CONFIG.jpegQuality);
  return { blob: blob, w: work.width, h: work.height, thumb: makeThumb(work, 160),
           note: note, autoQuad: autoQuad, startQuad: startQuad,
           autoBox: an.box ? { x0: an.box.x0 / an.aw, y0: an.box.y0 / an.ah,
                               x1: an.box.x1 / an.aw, y1: an.box.y1 / an.ah } : null };
}

/* ---------- 5) إنشاء الـPDF ---------- */
/* بنبني الملف ونرجّعه من غير ما ننزّله، عشان نعرض حجمه الأول. */
async function composePdf(withProgress) {
  var A4 = [595.28, 841.89];
  var out = await PDFLib.PDFDocument.create();
  out.setTitle(CONFIG.appName + ' — ملاحظات');
  out.setCreator(CONFIG.appName);
  out.setProducer(CONFIG.appName);
  var m = CONFIG.pdfMarginPt;

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (withProgress) {
      showOverlay('بنجهّز الصفحة ' + (i + 1) + ' من ' + items.length + '…');
      await nextFrame();
    }

    if (it.kind === 'image' || it.kind === 'doc') {
      var bytes = new Uint8Array(await (await blobFor(it)).arrayBuffer());
      var jpg = await out.embedJpg(bytes);
      var portrait = jpg.height >= jpg.width;
      var pw = portrait ? A4[0] : A4[1], ph = portrait ? A4[1] : A4[0];
      var page = out.addPage([pw, ph]);
      var sc = Math.min((pw - 2 * m) / jpg.width, (ph - 2 * m) / jpg.height);
      var dw = jpg.width * sc, dh = jpg.height * sc;
      page.drawImage(jpg, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
    } else {
      var srcDoc = await PDFLib.PDFDocument.load(it.bytes.slice(0), { ignoreEncryption: true });
      var pages = await out.copyPages(srcDoc, srcDoc.getPageIndices());
      for (var k = 0; k < pages.length; k++) out.addPage(pages[k]);
    }
  }

  if (withProgress) { showOverlay('بنحفظ الملف…'); await nextFrame(); }
  var outBytes = await out.save();
  return { blob: new Blob([outBytes], { type: 'application/pdf' }), pages: out.getPageCount() };
}

/* صور بجودة الاختيار الحالي. «عالي» = نفس الصورة الأصلية بالظبط،
   فمفيش أي إعادة ضغط ولما الاختيار يفضل على «عالي» الناتج ما بيتغيرش. */
async function blobFor(it) {
  if (quality === 'high' || !it.blob) return it.blob;
  it.q = it.q || {};
  if (it.q[quality]) return it.q[quality];
  var pr = QUALITY[quality];
  var b = await reencode(it.blob, pr.maxPx, pr.q);
  it.q[quality] = b;
  return b;
}

function reencode(blob, maxPx, q) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(blob);
    var im = new Image();
    im.onload = function () {
      var s = Math.min(1, maxPx / Math.max(im.naturalWidth, im.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * s));
      c.height = Math.max(1, Math.round(im.naturalHeight * s));
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      canvasToJpegBlob(c, q).then(resolve, reject);
    };
    im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('مش قادر أضغط الصورة')); };
    im.src = url;
  });
}

function stateKey() {
  return quality + '|' + mode + '|' + items.map(function (it) {
    return it.id + (it.quad ? 'm' : '');
  }).join(',');
}

/* بنحسب الملف في الخلفية عشان نعرض حجمه قبل التنزيل */
function schedulePreview() {
  clearTimeout(previewTimer);
  var sizeLine = $('sizeLine');
  if (items.length && (!preview || preview.key !== stateKey())) {
    sizeLine.textContent = 'بيتحسب…';
    sizeLine.classList.add('is-calc');
  }
  previewTimer = setTimeout(buildPreview, 450);
}
async function buildPreview() {
  var sizeLine = $('sizeLine');
  if (!items.length) { preview = null; sizeLine.textContent = '—'; return; }
  if (busy || pdfBusy) { schedulePreview(); return; }
  var key = stateKey();
  if (preview && preview.key === key) return;
  pdfBusy = true;
  sizeLine.textContent = 'بيتحسب…';
  sizeLine.classList.add('is-calc');
  try {
    var res = await composePdf(false);
    preview = { blob: res.blob, pages: res.pages, key: key };
    sizeLine.textContent = fmtSize(res.blob.size) + ' · ' + res.pages + ' صفحة';
  } catch (err) {
    console.error(err);
    sizeLine.textContent = '—';
  }
  sizeLine.classList.remove('is-calc');
  pdfBusy = false;
}

async function buildPdf() {
  if (!items.length || busy) return;
  busy = true; updateBuildBtn();
  setStatus('');
  try {
    var res;
    if (preview && preview.key === stateKey()) res = preview;
    else res = await composePdf(true);
    preview = { blob: res.blob, pages: res.pages, key: stateKey() };
    $('sizeLine').textContent = fmtSize(res.blob.size) + ' · ' + res.pages + ' صفحة';
    var name = (CONFIG.appName || 'notes') + '-' + new Date().toISOString().slice(0, 10) + '.pdf';
    offerDownload(res.blob, name);
    if ($('buildAskBtn')) $('buildAskBtn').hidden = false;
    setStatus('تم ✓ ملف فيه ' + res.pages + ' صفحة (' + fmtSize(res.blob.size) + ').', 'ok');
  } catch (err) {
    console.error(err);
    setStatus('حصلت مشكلة: ' + (err && err.message ? err.message : 'مش قادر أطلع الملف'), 'err');
  }
  hideOverlay();
  busy = false; updateBuildBtn();
}

function offerDownload(blob, filename, container, noAuto) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename;
  a.rel = 'noopener';
  a.textContent = noAuto ? 'نزّل الملف على أي حال' : 'اضغط هنا لو التحميل مش بدأ';
  a.className = 'dl-link';
  a.style.cssText = 'display:block;margin:10px auto 0;text-align:center;color:#7ef2d8;font-size:14px;font-weight:600;';
  var host = container || statusEl.parentNode;
  var old = host.querySelector('.dl-link');
  if (old) old.remove();
  host.appendChild(a);
  if (!noAuto) a.click();
  setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
}


/* ---------- 6) محرّر الزوايا اليدوي ----------
   بيفتح الصورة الأصلية، وبنسحب 4 زوايا ونمدّدها لمستطيل.
   فيه عدسة مكبّرة تحت الصباع عشان التحديد يبقى دقيق بالإبهام.
   لو المستخدم ماسحبش أي زاوية، بيرجع للتلقائي زي الأول. */
var ce = null;   /* {item, img, url, quad, moved, drag, dw, dh, dpr} */

function openCornerEditor(it) {
  if (!it || it.kind !== 'image' || !it.srcFile || busy) return;
  showOverlay('بنفتح الصورة…');
  loadImageFromFile(it.srcFile).then(function (loaded) {
    hideOverlay();
    var quad;
    if (it.quad) {
      quad = it.quad.map(function (p) { return { x: p.x, y: p.y }; });
    } else if (it.autoQuad) {
      quad = it.autoQuad.map(function (p) { return { x: p.x, y: p.y }; });
    } else if (it.startQuad) {
      quad = it.startQuad.map(function (p) { return { x: p.x, y: p.y }; });
    } else if (it.autoBox && (it.autoBox.x1 - it.autoBox.x0) * (it.autoBox.y1 - it.autoBox.y0) > 0.25) {
      var bx = it.autoBox;
      quad = [{ x: bx.x0, y: bx.y0 }, { x: bx.x1, y: bx.y0 },
              { x: bx.x1, y: bx.y1 }, { x: bx.x0, y: bx.y1 }];
    } else {
      quad = [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.05 },
              { x: 0.95, y: 0.95 }, { x: 0.05, y: 0.95 }];
    }
    ce = { item: it, img: loaded.img, url: loaded.url, quad: quad,
           moved: !!it.quad, drag: -1, dw: 0, dh: 0, dpr: 1 };
    $('corner').hidden = false;
    document.body.classList.add('no-scroll');
    layoutCorner();
  }).catch(function (err) {
    hideOverlay();
    setStatus('مش قادر أفتح الصورة: ' + (err && err.message ? err.message : ''), 'err');
  });
}

function layoutCorner() {
  if (!ce) return;
  var stage = $('cornerStage');
  var r = stage.getBoundingClientRect();
  var iw = ce.img.naturalWidth, ih = ce.img.naturalHeight;
  var pad = 6;
  var sc = Math.min((r.width - pad * 2) / iw, (r.height - pad * 2) / ih);
  var dw = Math.max(60, Math.round(iw * sc)), dh = Math.max(60, Math.round(ih * sc));
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var cc = $('cornerCanvas');
  cc.style.width = dw + 'px'; cc.style.height = dh + 'px';
  cc.width = Math.round(dw * dpr); cc.height = Math.round(dh * dpr);
  ce.dw = dw; ce.dh = dh; ce.dpr = dpr;
  drawCorner();
}

function drawCorner() {
  if (!ce) return;
  var cc = $('cornerCanvas'), ctx = cc.getContext('2d');
  var W = cc.width, H = cc.height, d = ce.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(ce.img, 0, 0, W, H);

  var pts = ce.quad.map(function (p) { return { x: p.x * W, y: p.y * H }; });

  /* تعتيم اللي برة الزوايا */
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.moveTo(pts[0].x, pts[0].y);
  for (var i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8,16,15,0.42)';
  ctx.fill('evenodd');
  ctx.restore();

  /* حدود الورقة */
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (var j = 1; j < 4; j++) ctx.lineTo(pts[j].x, pts[j].y);
  ctx.closePath();
  ctx.lineWidth = 2.5 * d; ctx.strokeStyle = '#19c3b4'; ctx.stroke();

  /* المقابض */
  for (var k = 0; k < 4; k++) {
    var p = pts[k];
    ctx.beginPath();
    ctx.arc(p.x, p.y, 13 * d, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    ctx.lineWidth = 3 * d; ctx.strokeStyle = k === ce.drag ? '#ffd166' : '#0f766e'; ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5 * d, 0, Math.PI * 2);
    ctx.fillStyle = k === ce.drag ? '#ffd166' : '#0f766e'; ctx.fill();
  }
}

function eventPoint(e) {
  var cc = $('cornerCanvas');
  var r = cc.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (cc.width / r.width),
    y: (e.clientY - r.top) * (cc.height / r.height),
    cssX: e.clientX - r.left,
    cssY: e.clientY - r.top
  };
}

function nearestHandle(pt) {
  var cc = $('cornerCanvas');
  var best = -1, bestD = 1e9, limit = 34 * ce.dpr;
  for (var i = 0; i < 4; i++) {
    var x = ce.quad[i].x * cc.width, y = ce.quad[i].y * cc.height;
    var d = Math.hypot(x - pt.x, y - pt.y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return bestD <= limit ? best : -1;
}

function updateLoupe(pt) {
  if (!ce || ce.drag < 0) { $('loupe').hidden = true; return; }
  var loupe = $('loupe'), lc = $('loupeCanvas');
  var stage = $('cornerStage');
  var sr = stage.getBoundingClientRect(), cr = $('cornerCanvas').getBoundingClientRect();
  var dpr = ce.dpr, box = 150, zoom = 2.6;

  if (lc.width !== Math.round(box * dpr)) {
    lc.width = Math.round(box * dpr); lc.height = Math.round(box * dpr);
  }
  var lctx = lc.getContext('2d');
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.clearRect(0, 0, lc.width, lc.height);

  var iw = ce.img.naturalWidth, ih = ce.img.naturalHeight;
  var cx = ce.quad[ce.drag].x * iw, cy = ce.quad[ce.drag].y * ih;
  var sw = (box / zoom) * iw / ce.dw;
  var sh = (box / zoom) * ih / ce.dh;
  lctx.imageSmoothingEnabled = false;
  lctx.drawImage(ce.img, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, lc.width, lc.height);
  lctx.strokeStyle = 'rgba(25,195,180,0.9)'; lctx.lineWidth = 1 * dpr;
  lctx.beginPath();
  lctx.moveTo(lc.width / 2, 0); lctx.lineTo(lc.width / 2, lc.height);
  lctx.moveTo(0, lc.height / 2); lctx.lineTo(lc.width, lc.height / 2);
  lctx.stroke();

  /* مكان العدسة بالنسبة لمنطقة العرض */
  var fx = cr.left - sr.left + pt.cssX, fy = cr.top - sr.top + pt.cssY;
  var top = fy - 108;
  if (top < 80) top = fy + 108;
  var left = Math.min(sr.width - 80, Math.max(80, fx));
  loupe.style.left = left + 'px';
  loupe.style.top = top + 'px';
  loupe.hidden = false;
}

function bindCornerEvents() {
  var cc = $('cornerCanvas');
  cc.addEventListener('pointerdown', function (e) {
    if (!ce) return;
    var pt = eventPoint(e);
    var h = nearestHandle(pt);
    if (h < 0) return;
    e.preventDefault();
    ce.drag = h;
    try { cc.setPointerCapture(e.pointerId); } catch (err) {}
    drawCorner();
    updateLoupe(pt);
  });
  cc.addEventListener('pointermove', function (e) {
    if (!ce || ce.drag < 0) return;
    e.preventDefault();
    var pt = eventPoint(e);
    var nx = Math.min(1, Math.max(0, pt.x / cc.width));
    var ny = Math.min(1, Math.max(0, pt.y / cc.height));
    ce.quad[ce.drag] = { x: nx, y: ny };
    ce.moved = true;
    drawCorner();
    updateLoupe(pt);
  });
  function endDrag(e) {
    if (!ce || ce.drag < 0) return;
    ce.drag = -1;
    $('loupe').hidden = true;
    drawCorner();
  }
  cc.addEventListener('pointerup', endDrag);
  cc.addEventListener('pointercancel', endDrag);
  cc.addEventListener('pointerleave', function (e) { if (ce && ce.drag >= 0) endDrag(e); });

  $('cornerDone').addEventListener('click', function () { closeCornerEditor(true); });
  $('cornerCancel').addEventListener('click', function () { closeCornerEditor(false); });
  $('cornerAuto').addEventListener('click', function () {
    if (!ce) return;
    var auto = ce.item.autoQuad || ce.item.startQuad;
    if (auto) {
      ce.quad = auto.map(function (p) { return { x: p.x, y: p.y }; });
      ce.moved = true;   /* رجّعنا للتلقائي صراحةً، فبنحفظه كاختيار */
    } else {
      ce.quad = [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.05 },
                 { x: 0.95, y: 0.95 }, { x: 0.05, y: 0.95 }];
      ce.moved = false;
    }
    drawCorner();
  });
  window.addEventListener('resize', function () { if (ce) layoutCorner(); });
}

function closeCornerEditor(apply) {
  if (!ce) return;
  var it = ce.item, quad = ce.moved ? ce.quad : null;
  URL.revokeObjectURL(ce.url);
  $('corner').hidden = true;
  $('loupe').hidden = true;
  document.body.classList.remove('no-scroll');
  ce = null;
  if (apply) { it.quad = quad; reprocessItem(it); }
}

/* نعيد معالجة صورة واحدة بالزوايا اللي اختارها */
async function reprocessItem(it) {
  if (!it || !it.srcFile || busy) return;
  busy = true; updateBuildBtn();
  showOverlay('بنعيد معالجة الصفحة…');
  await nextFrame();
  try {
    var loaded = await loadImageFromFile(it.srcFile);
    var res = await processPhoto(loaded.img, it.quad);
    URL.revokeObjectURL(loaded.url);
    it.blob = res.blob; it.w = res.w; it.h = res.h;
    it.thumb = res.thumb; it.note = res.note; it.sizeText = fmtSize(res.blob.size);
    it.autoQuad = res.autoQuad; it.startQuad = res.startQuad;
    it.autoBox = res.autoBox; it.q = null;
  } catch (err) {
    console.error(err);
    setStatus('مش قادر أعالج الصورة: ' + (err && err.message ? err.message : ''), 'err');
  }
  hideOverlay();
  busy = false; updateBuildBtn(); render();
  setStatus('اتظبطت ✓ عدّل أي صفحة تانية أو اضغط "إنشاء ملف PDF".');
}


/* ---------- 7) الكاميرا جوه التطبيق ----------
   كاميرا مباشرة مع إطار على شكل صفحة A4. الإطار بيورّي المستخدم
   إن الورقة كلها جواه، وده اللي بيخلّي القص التلقائي يشتغل بعدها. */
var cam = null;   /* {stream, shots} */

function openCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $('camera').click();   /* مفيش دعم: كاميرا النظام */
    return;
  }
  setStatus('');
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 4096 }, height: { ideal: 3072 }
    }
  }).then(function (stream) {
    cam = { stream: stream, shots: 0 };
    var v = $('camVideo');
    v.srcObject = stream;
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
    /* بنطلب أعلى دقة المتصفح يقدر يدّيها */
    var track = stream.getVideoTracks()[0];
    if (track && track.applyConstraints) {
      track.applyConstraints({ width: { ideal: 4096 }, height: { ideal: 3072 } }).catch(function () {});
    }
    $('cam').hidden = false;
    $('camCount').textContent = '';
    document.body.classList.add('no-scroll');
    layoutCam();
  }).catch(function () {
    $('camera').click();   /* صلاحية مرفوضة أو مش مدعوم: كاميرا النظام */
  });
}

function layoutCam() {
  if (!cam) return;
  var f = $('camFrame');
  var maxW = Math.min(window.innerWidth * 0.78, 520);
  var maxH = window.innerHeight - 250;
  var w = maxW, h = w * 1.414;
  if (h > maxH) { h = maxH; w = h / 1.414; }
  f.style.width = Math.round(w) + 'px';
  f.style.height = Math.round(h) + 'px';
}

function shootPhoto() {
  if (!cam) return;
  var v = $('camVideo');
  if (!v.videoWidth) { setStatus('الكاميرا لسه بتفتح…'); return; }
  var c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  var flash = $('camFlash');
  flash.classList.add('on');
  setTimeout(function () { flash.classList.remove('on'); }, 150);
  c.toBlob(function (blob) {
    if (!blob) return;
    addFiles([new File([blob], 'صورة-' + Date.now() + '.jpg', { type: 'image/jpeg' })]);
    if (cam) { cam.shots++; $('camCount').textContent = cam.shots + ' صورة'; }
  }, 'image/jpeg', 0.95);
}

function closeCamera() {
  if (!cam) return;
  var st = cam.stream;
  cam = null;
  if (st && st.getTracks) st.getTracks().forEach(function (t) { t.stop(); });
  $('camVideo').srcObject = null;
  $('cam').hidden = true;
  document.body.classList.remove('no-scroll');
  if (items.length) setStatus('اتصورت ' + items.length + ' صفحة. كمّل أو ارجع للقائمة.');
}

/* ---------- 8) ملفات Word و PowerPoint ----------
   بنفتح الملف كـzip، بنقرا الـXML، وبنطلّع الكلام والصور من كل سلايد
   أو كل صفحة، وبنحطهم في صفحة نضيفة. الشكل والتصميم الأصلي مش بيتنقلوا:
   لا ألوان ولا خلفيات ولا ترتيب — كلام وصور بس، بترتيب مقروء. */

var OFFICE = {
  pageW: 1240,          // عرض صفحة A4 بالبكسل (150 نقطة/بوصة)
  pageH: 1754,
  margin: 92,
  sizes: [62, 52, 44, 37, 31, 26, 22, 19, 16],   // مقاسات الخط من الأكبر للأصغر
  lineGap: 1.55,
  imgMaxH: 760
};

function isPptx(name, type) {
  return /\.pptx$/i.test(name) || /presentationml\.presentation/i.test(type || '');
}
function isDocx(name, type) {
  return /\.docx$/i.test(name) || /wordprocessingml\.document/i.test(type || '');
}

/* فك الضغط */
async function unzipFile(file) {
  var buf = await file.arrayBuffer();
  return JSZip.loadAsync(buf);
}

function zipText(zip, path) {
  var f = zip.file(path);
  return f ? f.async('string') : Promise.resolve(null);
}

/* علاقات الجزء: Id ← المسار */
function parseRels(xmlText) {
  var map = {};
  if (!xmlText) return map;
  var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  var rels = doc.getElementsByTagName('Relationship');
  for (var i = 0; i < rels.length; i++) {
    var id = rels[i].getAttribute('Id');
    var target = rels[i].getAttribute('Target') || '';
    if (id) map[id] = target;
  }
  return map;
}

/* مسار الصورة جوه الـzip انطلاقًا من مجلد الجزء */
function resolvePath(baseDir, target) {
  if (!target) return '';
  if (target.charAt(0) === '/') return target.slice(1);
  var parts = (baseDir + '/' + target).split('/');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!p || p === '.') continue;
    if (p === '..') out.pop(); else out.push(p);
  }
  return out.join('/');
}

function textOf(el, tag) {
  var nodes = el.getElementsByTagName(tag);
  var s = '';
  for (var i = 0; i < nodes.length; i++) s += nodes[i].textContent || '';
  return s;
}

function hasArabic(s) {
  return /[\u0600-\u06FF\u0750-\u077F]/.test(s || '');
}

/* ---------- قراءة الـPPTX ---------- */
async function readPptx(zip, onStep) {
  var presXml = await zipText(zip, 'ppt/presentation.xml');
  var presRels = parseRels(await zipText(zip, 'ppt/_rels/presentation.xml.rels'));
  var order = [];
  if (presXml) {
    var pd = new DOMParser().parseFromString(presXml, 'application/xml');
    var ids = pd.getElementsByTagName('p:sldId');
    for (var i = 0; i < ids.length; i++) {
      var rid = ids[i].getAttribute('r:id');
      var t = presRels[rid];
      if (t) order.push(resolvePath('ppt', t));
    }
  }
  if (!order.length) {
    order = Object.keys(zip.files).filter(function (n) {
      return /^ppt\/slides\/slide\d+\.xml$/.test(n);
    }).sort(function (a, b) {
      return parseInt(a.match(/(\d+)/)[1], 10) - parseInt(b.match(/(\d+)/)[1], 10);
    });
  }

  var pages = [];
  for (var s = 0; s < order.length; s++) {
    var path = order[s];
    if (onStep) onStep(s + 1, order.length);
    var xml = await zipText(zip, path);
    if (!xml) continue;
    var relsPath = path.replace(/slides\/([^/]+)\.xml$/, 'slides/_rels/$1.xml.rels');
    var rels = parseRels(await zipText(zip, relsPath));
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    var blocks = [];
    collectPptx(doc.documentElement, blocks, rels);
    var imgs = await loadBlockImages(zip, blocks, 'ppt');
    pages.push({ blocks: blocks, images: imgs, label: 'سلايد ' + (s + 1) });
  }
  return pages;
}

function collectPptx(node, blocks, rels) {
  for (var i = 0; i < node.childNodes.length; i++) {
    var el = node.childNodes[i];
    if (el.nodeType !== 1) continue;
    var n = el.nodeName;
    if (n === 'p:sp') {
      var ph = el.getElementsByTagName('p:ph');
      var isTitle = ph.length && /title/i.test(ph[0].getAttribute('type') || '');
      var paras = el.getElementsByTagName('a:p');
      for (var p = 0; p < paras.length; p++) {
        var t = textOf(paras[p], 'a:t').replace(/\s+/g, ' ').trim();
        if (!t) continue;
        var bullet = paras[p].getElementsByTagName('a:buChar').length > 0 ||
                     paras[p].getElementsByTagName('a:buAutoNum').length > 0;
        blocks.push({ type: 'p', text: t, title: !!isTitle, bullet: bullet });
      }
      continue;
    }
    if (n === 'p:pic') {
      var blip = el.getElementsByTagName('a:blip');
      if (blip.length) {
        var rid = blip[0].getAttribute('r:embed');
        var target = rels[rid];
        if (target) blocks.push({ type: 'img', path: resolvePath('ppt/slides', target) });
      }
      continue;
    }
    collectPptx(el, blocks, rels);   /* p:cSld و p:spTree و p:grpSp وأي غلاف */
  }
}

/* ---------- قراءة الـDOCX ---------- */
async function readDocx(zip, onStep) {
  var xml = await zipText(zip, 'word/document.xml');
  if (!xml) return [];
  var rels = parseRels(await zipText(zip, 'word/_rels/document.xml.rels'));
  var doc = new DOMParser().parseFromString(xml, 'application/xml');
  var body = doc.getElementsByTagName('w:body')[0] || doc.documentElement;
  var blocks = [];
  collectDocx(body, blocks, rels);
  if (onStep) onStep(1, 1);
  var imgs = await loadBlockImages(zip, blocks, 'word');
  return [{ blocks: blocks, images: imgs, label: '' }];
}

function collectDocx(node, blocks, rels) {
  for (var i = 0; i < node.childNodes.length; i++) {
    var el = node.childNodes[i];
    if (el.nodeType !== 1) continue;
    var n = el.nodeName;
    if (n === 'w:p') {
      var style = el.getElementsByTagName('w:pStyle');
      var st = style.length ? (style[0].getAttribute('w:val') || '') : '';
      var heading = /heading|title/i.test(st);
      var numbered = el.getElementsByTagName('w:numPr').length > 0;
      var t = textOf(el, 'w:t').replace(/\s+/g, ' ').trim();
      if (t) blocks.push({ type: 'p', text: t, title: heading, bullet: numbered });
      var blips = el.getElementsByTagName('a:blip');
      for (var b = 0; b < blips.length; b++) {
        var rid = blips[b].getAttribute('r:embed');
        if (rid && rels[rid]) blocks.push({ type: 'img', path: resolvePath('word', rels[rid]) });
      }
      continue;
    }
    if (n === 'w:tbl') {
      var rows = el.getElementsByTagName('w:tr');
      for (var r = 0; r < rows.length; r++) {
        var cells = rows[r].getElementsByTagName('w:tc');
        var parts = [];
        for (var c = 0; c < cells.length; c++) {
          var ct = textOf(cells[c], 'w:t').replace(/\s+/g, ' ').trim();
          if (ct) parts.push(ct);
        }
        if (parts.length) blocks.push({ type: 'p', text: parts.join('  —  ') });
      }
      continue;
    }
    collectDocx(el, blocks, rels);
  }
}

/* ---------- تحميل صور البلوكات ---------- */
async function loadBlockImages(zip, blocks, base) {
  var cache = {};
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    if (b.type !== 'img' || !b.path) continue;
    if (cache[b.path] !== undefined) { b.img = cache[b.path]; continue; }
    var f = zip.file(b.path);
    if (!f) { cache[b.path] = null; b.img = null; continue; }
    try {
      var blob = await f.async('blob');
      var url = URL.createObjectURL(blob);
      var img = await new Promise(function (res, rej) {
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () { rej(new Error('image')); };
        im.src = url;
      });
      cache[b.path] = img; b.img = img;
    } catch (e) {
      cache[b.path] = null; b.img = null;
    }
  }
  return cache;
}

/* ---------- رسم صفحة نضيفة ---------- */
function pageFont(size, bold) {
  return (bold ? '700 ' : '400 ') + size + 'px -apple-system, "SF Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif';
}

function wrapText(ctx, text, maxW) {
  var words = text.split(' ');
  var lines = [], line = '';
  for (var i = 0; i < words.length; i++) {
    var test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width <= maxW || !line) line = test;
    else { lines.push(line); line = words[i]; }
  }
  if (line) lines.push(line);
  return lines;
}

function blockLines(ctx, b, size, maxW) {
  if (b.type !== 'p') return [];
  if (b.lines) return b.lines.slice();
  var bold = b.title;
  ctx.font = pageFont(b.title ? Math.round(size * 1.18) : size, bold);
  var prefix = b.bullet ? '•  ' : '';
  return wrapText(ctx, prefix + b.text, maxW);
}

/* ارتفاع البلوكات عند مقاس خط معيّن */
function measureBlocks(ctx, blocks, size, maxW) {
  var h = 0;
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    if (b.type === 'p') {
      var fs = b.title ? Math.round(size * 1.18) : size;
      var lines = blockLines(ctx, b, size, maxW);
      h += lines.length * fs * OFFICE.lineGap + (b.title ? size * 0.5 : size * 0.32);
    } else if (b.type === 'img' && b.img) {
      var m = Math.min(maxW / b.img.width, OFFICE.imgMaxH / b.img.height, 2);
      h += b.img.height * m + size * 0.8;
    }
  }
  return h;
}

function drawBlocks(ctx, blocks, size, maxW, W) {
  var y = OFFICE.margin;
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    if (b.type === 'p') {
      var fs = b.title ? Math.round(size * 1.18) : size;
      ctx.font = pageFont(fs, b.title);
      var rtl = hasArabic(b.text);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillStyle = '#111';
      var lines = blockLines(ctx, b, size, maxW);
      for (var l = 0; l < lines.length; l++) {
        y += fs;
        ctx.fillText(lines[l], rtl ? W - OFFICE.margin : OFFICE.margin, y);
        y += fs * (OFFICE.lineGap - 1);
      }
      y += b.title ? size * 0.5 : size * 0.32;
    } else if (b.type === 'img' && b.img) {
      var m = Math.min(maxW / b.img.width, OFFICE.imgMaxH / b.img.height, 2);
      var w = b.img.width * m, h = b.img.height * m;
      ctx.drawImage(b.img, (W - w) / 2, y, w, h);
      y += h + size * 0.8;
    }
  }
  return y;
}

/* بترجّع canvas لكل صفحة (السلايد اللي محتواه كبير بيتقسم على صفحتين) */
function renderOfficePages(pageData) {
  var W = OFFICE.pageW, H = OFFICE.pageH, M = OFFICE.margin;
  var maxW = W - M * 2;
  var probe = document.createElement('canvas').getContext('2d');
  var out = [];

  /* بنختار أكبر مقاس خط بيخلي المحتوى يدخل في صفحة واحدة */
  var size = OFFICE.sizes[OFFICE.sizes.length - 1];
  for (var i = 0; i < OFFICE.sizes.length; i++) {
    var s = OFFICE.sizes[i];
    if (measureBlocks(probe, pageData.blocks, s, maxW) <= H - M * 2) { size = s; break; }
  }

  /* فقرة أطول من صفحة كاملة بتتقسم سطور على صفحات، عشان مفيش كلام يضيع */
  var parts = [];
  for (var q = 0; q < pageData.blocks.length; q++) {
    var pb = pageData.blocks[q];
    if (pb.type !== 'p') { parts.push(pb); continue; }
    var pfs = pb.title ? Math.round(size * 1.18) : size;
    var pl = blockLines(probe, pb, size, maxW);
    var per = Math.max(1, Math.floor(((H - M * 2) - size * 0.32) / (pfs * OFFICE.lineGap)));
    if (pl.length <= per) { parts.push(pb); continue; }
    for (var st = 0; st < pl.length; st += per) {
      parts.push({
        type: 'p',
        text: pl.slice(st, st + per).join(' '),
        lines: pl.slice(st, st + per),
        title: st === 0 ? pb.title : false,
        bullet: st === 0 ? pb.bullet : false,
        cont: st > 0
      });
    }
  }

  var remaining = parts;
  var guard = 0;
  while (remaining.length && guard++ < 40) {
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);

    /* قد إيه بيدخل في الصفحة دي؟ */
    var used = [], h = 0;
    for (var b = 0; b < remaining.length; b++) {
      var blk = remaining[b];
      var bh = 0;
      if (blk.type === 'p') {
        var fs = blk.title ? Math.round(size * 1.18) : size;
        bh = blockLines(ctx, blk, size, maxW).length * fs * OFFICE.lineGap + size * 0.32;
      } else if (blk.type === 'img' && blk.img) {
        var m = Math.min(maxW / blk.img.width, OFFICE.imgMaxH / blk.img.height, 2);
        bh = blk.img.height * m + size * 0.8;
      }
      if (h + bh > H - M * 2 && used.length) break;
      used.push(blk); h += bh;
    }
    drawBlocks(ctx, used, size, maxW, W);
    out.push(canvas);
    remaining = remaining.slice(used.length);
  }
  if (!out.length) {
    var blank = document.createElement('canvas');
    blank.width = W; blank.height = H;
    var bc = blank.getContext('2d');
    bc.fillStyle = '#fff'; bc.fillRect(0, 0, W, H);
    out.push(blank);
  }
  return out;
}

/* ---------- تحويل ملف Office لصفحات جاهزة في القائمة ---------- */
async function addOfficeFile(file, onStep) {
  var zip = await unzipFile(file);
  var pages;
  if (isPptx(file.name, file.type)) {
    pages = await readPptx(zip, function (i, n) {
      showOverlay('بنقرا السلايد ' + i + ' من ' + n + '…');
    });
  } else {
    pages = await readDocx(zip, onStep);
  }

  var made = 0;
  for (var i = 0; i < pages.length; i++) {
    showOverlay('بنجهّز الصفحة ' + (i + 1) + ' من ' + pages.length + '…');
    await nextFrame();
    var canvases = renderOfficePages(pages[i]);
    for (var c = 0; c < canvases.length; c++) {
      var cv = canvases[c];
      var blob = await canvasToJpegBlob(cv, CONFIG.jpegQuality);
      var label = pages[i].label || ('صفحة ' + (i + 1));
      if (canvases.length > 1) label += ' (' + (c + 1) + ' من ' + canvases.length + ')';
      items.push({
        id: 'i' + (seq++), kind: 'doc', name: file.name, label: label,
        blob: blob, w: cv.width, h: cv.height, thumb: makeThumb(cv, 160),
        note: file.name.replace(/\.(pptx|docx)$/i, '') + ' · ' + fmtSize(blob.size),
        sizeText: fmtSize(blob.size), q: null
      });
      made++;
    }
    render();
  }
  return made;
}

/* =====================================================================
   9) ملفات Excel (xlsx / xls) — صفحة لكل شيت، والجدول بيتقسم بأمانة
   ===================================================================== */
var SHEET = {
  pageW: 1240,          // عرض صفحة A4 بالبكسل
  pageH: 1754,
  margin: 92,
  sizes: [34, 30, 26, 23, 20, 18],  // مقاسات خط الجدول من الأكبر للأصغر
  pad: 9,               // حشو جوه الخلية
  minCh: 3,             // أقل عرض عمود (حروف)
  maxCh: 34,            // أقصى عرض عمود (حروف)
  lineGap: 1.45,
  maxLines: 4,          // أقصى عدد سطور جوه الخلية
  maxColBlocks: 3,      // أقصى عدد مجموعات أعمدة للشيت الواحد
  minRows: 10           // أقل عدد صفوف مقبول في الصفحة
};

function isXlsx(name) {
  return /\.(xlsx|xls|xlsm|xlsb)$/i.test(name || '');
}

function colName(n) {           // 0 -> A ، 25 -> Z ، 26 -> AA
  var s = '';
  n = n + 1;
  while (n > 0) {
    var r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/* بنقرا الملف ونرجّع شيت لكل ورقة: الاسم + جدول نصّي */
async function readSheets(file) {
  if (typeof XLSX === 'undefined') throw new Error('مكتبة Excel مش محمّلة');
  var buf = new Uint8Array(await file.arrayBuffer());
  var wb = XLSX.read(buf, { type: 'array', cellDates: true, cellText: true, cellFormula: false, cellStyles: false });
  var out = [];
  for (var i = 0; i < wb.SheetNames.length; i++) {
    var nm = wb.SheetNames[i];
    var meta = wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i];
    if (meta && meta.Hidden) continue;      // الورق المخفي مش بنطلّعه
    var ws = wb.Sheets[nm];
    if (!ws) continue;
    var raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: false });
    var nCols = 0, rows = [];
    for (var r = 0; r < raw.length; r++) {
      var row = raw[r] || [], last = -1;
      for (var c = 0; c < row.length; c++) {
        if (String(row[c] == null ? '' : row[c]).trim() !== '') last = c;
      }
      if (last < 0) continue;                       // صف فاضي
      var keep = row.slice(0, last + 1);
      rows.push(keep);
      if (last + 1 > nCols) nCols = last + 1;
    }
    if (!rows.length) continue;                     // ورقة فاضية
    for (var k = 0; k < rows.length; k++) {
      while (rows[k].length < nCols) rows[k].push('');
    }
    out.push({ name: nm, grid: rows });
  }
  return out;
}

function sheetColPx(grid, size) {
  var nCols = grid[0].length, px = [];
  for (var c = 0; c < nCols; c++) {
    var mx = SHEET.minCh;
    for (var r = 0; r < grid.length && r < 500; r++) {
      var t = String(grid[r][c] == null ? '' : grid[r][c]);
      if (t.length > mx) mx = t.length;
    }
    mx = Math.min(mx, SHEET.maxCh);
    px.push(Math.max(size * 2.2, mx * size * 0.56 + SHEET.pad * 2));
  }
  return px;
}

/* بنقسّم الأعمدة لمجموعات، كل مجموعة تدخل في عرض الصفحة — عشان مفيش عمود يضيع.
   ولو الزيادة بسيطة بنضغط الأعمدة شوية بدل ما نعمل صفحة زيادة لعمود واحد. */
function sheetBlocks(px, maxW) {
  var total = 0, i;
  for (i = 0; i < px.length; i++) total += Math.min(px[i], maxW);
  if (total <= maxW) {
    var all = [];
    for (i = 0; i < px.length; i++) all.push(i);
    return [all];
  }
  if (total <= maxW * 1.15) {          // زيادة صغيرة: نضغط بدل ما نقسم
    var f = maxW / total;
    for (i = 0; i < px.length; i++) px[i] = px[i] * f;
    var one = [];
    for (i = 0; i < px.length; i++) one.push(i);
    return [one];
  }
  var n = Math.ceil(total / maxW);
  var target = total / n;              // بنوزّع بالتساوي عشان مفيش مجموعة صغيرة في الآخر
  var blocks = [], cur = [], sum = 0;
  for (i = 0; i < px.length; i++) {
    var w = Math.min(px[i], maxW);
    if (cur.length && (sum + w > maxW || sum >= target)) { blocks.push(cur); cur = []; sum = 0; }
    cur.push(i); sum += w;
  }
  if (cur.length) blocks.push(cur);
  return blocks;
}

function sheetRowHeight(ctx, row, cols, px, size, bold) {
  var lines = 1;
  ctx.font = pageFont(size, !!bold);
  for (var i = 0; i < cols.length; i++) {
    var txt = String(row[cols[i]] == null ? '' : row[cols[i]]);
    if (!txt) continue;
    var n = wrapText(ctx, txt, Math.max(size * 1.6, px[cols[i]] - SHEET.pad * 2)).length;
    if (n > lines) lines = n;
  }
  if (lines > SHEET.maxLines) lines = SHEET.maxLines;
  return lines * size * SHEET.lineGap + SHEET.pad * 2;
}

function drawSheetRow(ctx, row, cols, px, size, x, y, head) {
  var h = sheetRowHeight(ctx, row, cols, px, size, head);
  var cx = x;
  for (var i = 0; i < cols.length; i++) {
    var c = cols[i], w = px[c];
    if (head) { ctx.fillStyle = '#eef2f1'; ctx.fillRect(cx, y, w, h); }
    ctx.strokeStyle = '#c3cdca';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 0.5, y + 0.5, w - 1, h - 1);
    var txt = String(row[c] == null ? '' : row[c]);
    if (txt) {
      var rtl = hasArabic(txt);
      ctx.font = pageFont(size, !!head);
      ctx.fillStyle = '#111';
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      var lines = wrapText(ctx, txt, Math.max(size * 1.6, w - SHEET.pad * 2));
      if (lines.length > SHEET.maxLines) {
        lines = lines.slice(0, SHEET.maxLines);
        lines[SHEET.maxLines - 1] = lines[SHEET.maxLines - 1] + '…';
      }
      var ty = y + SHEET.pad + size;
      for (var l = 0; l < lines.length; l++) {
        ctx.fillText(lines[l], rtl ? cx + w - SHEET.pad : cx + SHEET.pad, ty);
        ty += size * SHEET.lineGap;
      }
    }
    cx += w;
  }
  return h;
}

function drawSheetPage(ctx, sheet, ch, cols, from, to, pageNo, total) {
  var size = ch.size, M = SHEET.margin, W = SHEET.pageW;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, SHEET.pageH);

  /* اسم الشيت */
  var rtlTitle = hasArabic(sheet.name);
  ctx.direction = rtlTitle ? 'rtl' : 'ltr';
  ctx.textAlign = rtlTitle ? 'right' : 'left';
  var x0 = rtlTitle ? W - M : M;
  var y = M;
  ctx.font = pageFont(Math.round(size * 1.35), true);
  ctx.fillStyle = '#111';
  ctx.fillText(sheet.name, x0, y + size * 1.35);
  y += size * 1.35 + size * 0.5;

  /* سطر الأعمدة ورقم الصفحة */
  var first = colName(cols[0]), last = colName(cols[cols.length - 1]);
  var sub = 'الأعمدة ' + first + '–' + last;
  if (total > 1) sub += ' · صفحة ' + pageNo + ' من ' + total;
  ctx.font = pageFont(Math.round(size * 0.82), false);
  ctx.fillStyle = '#5b6663';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillText(sub, W - M, y + size * 0.82);
  y += size * 0.82 + size * 0.75;

  /* رأس الجدول بيتكرر في كل صفحة */
  var tw = 0;
  for (var i = 0; i < cols.length; i++) tw += Math.min(ch.px[cols[i]], W - 2 * M);
  /* لو الجدول أضيق من الصفحة بكتير، بنفرد الأعمدة على العرض — أسهل في القراءة */
  if (ch.blocks.length === 1 && tw < W - 2 * M) {
    var f = Math.min(2.4, (W - 2 * M - 1) / tw);
    var stretched = [], tot = 0;
    for (var j = 0; j < ch.px.length; j++) { stretched.push(ch.px[j] * f); tot += ch.px[j] * f; }
    if (tot <= W - 2 * M + 1) { ch = { size: ch.size, px: stretched, blocks: ch.blocks, per: ch.per, rowBlocks: ch.rowBlocks, pages: ch.pages }; tw = tot; }
  }
  var x = rtlTitle ? W - M - tw : M;
  if (x < M) x = M;
  y += drawSheetRow(ctx, sheet.grid[0], cols, ch.px, size, x, y, true);
  for (var r = from; r < to; r++) {
    y += drawSheetRow(ctx, sheet.grid[r], cols, ch.px, size, x, y, false);
  }
}

function renderSheetPages(sheet) {
  var grid = sheet.grid, nRows = grid.length;
  var maxW = SHEET.pageW - SHEET.margin * 2;
  var probe = document.createElement('canvas').getContext('2d');
  var ch = null;

  for (var si = 0; si < SHEET.sizes.length; si++) {
    var size = SHEET.sizes[si];
    var px = sheetColPx(grid, size);
    var blocks = sheetBlocks(px, maxW);
    var titleH = size * 1.35 + size * 0.5 + size * 0.82 + size * 0.75;
    var headH = sheetRowHeight(probe, grid[0], blocks[0], px, size, true);
    var avail = SHEET.pageH - SHEET.margin * 2 - titleH - headH;
    var h = 0, per = 0;
    for (var r = 1; r < nRows; r++) {
      var rh = sheetRowHeight(probe, grid[r], blocks[0], px, size, false);
      if (h + rh > avail) break;
      h += rh; per++;
    }
    if (per < 1) per = 1;
    var rowBlocks = Math.max(1, Math.ceil((nRows - 1) / per));
    ch = { size: size, px: px, blocks: blocks, per: per, rowBlocks: rowBlocks, pages: blocks.length * rowBlocks };
    if (blocks.length <= SHEET.maxColBlocks && per >= SHEET.minRows) break;
  }

  var out = [];
  var total = ch.pages;
  for (var bi = 0; bi < ch.blocks.length; bi++) {
    var cols = ch.blocks[bi];
    for (var rb = 0; rb < ch.rowBlocks; rb++) {
      var from = 1 + rb * ch.per;
      var to = Math.min(nRows, from + ch.per);
      if (from >= nRows && rb > 0) continue;
      var cv = document.createElement('canvas');
      cv.width = SHEET.pageW;
      cv.height = SHEET.pageH;
      drawSheetPage(cv.getContext('2d'), sheet, ch, cols, from, to, out.length + 1, total);
      out.push(cv);
    }
  }
  return out;
}

async function addSheetFile(file) {
  var sheets = await readSheets(file);
  if (!sheets.length) throw new Error('الملف مفيهوش بيانات');
  var made = 0;
  for (var i = 0; i < sheets.length; i++) {
    showOverlay('بنجهّز "' + sheets[i].name + '" (' + (i + 1) + ' من ' + sheets.length + ')…');
    await nextFrame();
    var canvases = renderSheetPages(sheets[i]);
    for (var c = 0; c < canvases.length; c++) {
      var cv = canvases[c];
      var blob = await canvasToJpegBlob(cv, CONFIG.jpegQuality);
      var label = sheets[i].name + (canvases.length > 1 ? ' · ' + (c + 1) + '/' + canvases.length : '');
      items.push({
        id: 'i' + (seq++), kind: 'doc', name: file.name, label: label,
        blob: blob, w: cv.width, h: cv.height, thumb: makeThumb(cv, 160),
        note: file.name.replace(/\.(xlsx|xls|xlsm|xlsb)$/i, '') + ' · ' + fmtSize(blob.size),
        sizeText: fmtSize(blob.size), q: null
      });
      made++;
    }
    render();
  }
  return made;
}

/* =====================================================================
   ضغط ملف PDF
   بنفتح الملف بـpdf.js، بنرسم كل صفحة على كانفس، بنحوّلها صورة JPEG
   بجودة أقل، وبعدين بنبني PDF جديد من الصور دي بنفس مقاس كل صفحة
   الأصلية — فالشكل والترتيب بيفضلوا زي ما هما، الحجم بس بيصغر.

   الصفحات بتتحوّل صور، وده معناه إن النص بعد كده مش بيتحدد ولا بيتدوّر
   عليه، ومفيش OCR. بينفع للملفات المصوّرة (سكان / صور موبايل) أكتر بكتير
   من الملفات اللي كلها كلام مطبوع — دي ممكن الضغط يكبّرها.
   ===================================================================== */
var ZIPQ = {
  /* maxPx: أقصى طول للصفحة بالبكسل بعد الرسم — q: جودة الـJPEG.
     بنرسم بحد أقصى دقة الصورة الأصلية جوه الصفحة، فالصفحة مش بتتكبّر
     عن اللي هي عليه — لو كبّرناها الملف بيطلع أكبر بدل ما يصغر. */
  light:    { label: 'خفيف',  maxPx: 1350, q: 0.80, note: 'أوضح، ملف أكبر' },
  balanced: { label: 'متوسط', maxPx: 1100, q: 0.70, note: 'متوازن' },
  strong:   { label: 'قوي',   maxPx: 900,  q: 0.55, note: 'أصغر ملف، أوضح أقل' }
};
var zipPick = null;          /* {file, name, size, pages} */
var zipLevel = 'balanced';   /* light | balanced | strong */
var zipBusy = false;

if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
}

function setZipStatus(msg, kind) {
  var el = $('zipStatus');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function renderZipPick() {
  var line = $('zipFile');
  if (!zipPick) {
    line.hidden = true;
    line.textContent = '';
  } else {
    line.hidden = false;
    line.textContent = zipPick.name + ' — ' + fmtSize(zipPick.size) +
      (zipPick.pages ? ' — ' + arDigits(zipPick.pages) + ' صفحة' : '');
  }
  var btn = $('zipBtn');
  btn.disabled = !zipPick || zipBusy;
  btn.textContent = zipBusy ? 'بنضغط…' : 'اضغط الملف';
}

/* صور من الكاميرا → PDF مؤقت → نفس مسار الضغط */
async function zipFromImages(files) {
  var list = Array.prototype.slice.call(files || []);
  if (!list.length) return;
  if (typeof PDFLib === 'undefined') {
    setZipStatus('مكتبة الـPDF مش محمّلة. اتأكد إن فولدر vendor موجود.', 'err');
    return;
  }
  setZipStatus('بنجهّز الصور في PDF…');
  try {
    var out = await PDFLib.PDFDocument.create();
    for (var i = 0; i < list.length; i++) {
      var jpeg = await reencode(list[i], 1600, 0.8);
      var bytes = new Uint8Array(await jpeg.arrayBuffer());
      var img = await out.embedJpg(bytes);
      var w = img.width, h = img.height;
      var sc = Math.min(595 / w, 842 / h, 1);
      var page = out.addPage([w * sc, h * sc]);
      page.drawImage(img, { x: 0, y: 0, width: w * sc, height: h * sc });
    }
    var pdfBytes = await out.save();
    var name = 'صور-مضغوطة-' + new Date().toISOString().slice(0, 10) + '.pdf';
    var f = new File([new Blob([pdfBytes], { type: 'application/pdf' })], name, { type: 'application/pdf' });
    await chooseZipFile(f);
    setZipStatus('جهّزت ' + arDigits(list.length) + ' صورة في PDF. دوس «اضغط الملف».');
  } catch (e) {
    console.error(e);
    setZipStatus('مش قادر أجهّز الصور. جرّب تاني.', 'err');
  }
}

/* اختيار الملف: بنعدّ الصفحات على طول عشان تظهر قبل ما يبدأ أي شغل */
async function chooseZipFile(file) {
  $('zipResult').hidden = true;
  $('zipResult').innerHTML = '';
  setZipStatus('');
  var oldDl = document.querySelector('#zipSection .dl-link');
  if (oldDl) oldDl.remove();

  if (!file) { zipPick = null; renderZipPick(); return; }
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    zipPick = null; renderZipPick();
    setZipStatus('الملف ده مش PDF.', 'err');
    return;
  }

  zipPick = { file: file, name: file.name, size: file.size, pages: 0 };
  renderZipPick();
  try {
    var doc = await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    zipPick.pages = doc.getPageCount();
    renderZipPick();
    if (!zipPick.pages) {
      zipPick = null; renderZipPick();
      setZipStatus('الملف مفيهوش صفحات.', 'err');
    }
  } catch (e) {
    /* لو مقدرناش نعدّ الصفحات، الضغط نفسه هيقول المشكلة بالتفصيل */
    console.error(e);
  }
}

/* أكبر دقة صورة محطوطة جوه الصفحة (بالبكسل). لو الصفحة كلها فيكتور
   (كلام مطبوع مثلًا) بيرجع 0، وساعتها بنرسم بالـmaxPx بتاع الاختيار. */
async function pageNativeLongest(page) {
  try {
    var ops = await page.getOperatorList();
    var OPS = pdfjsLib.OPS;
    var best = 0;
    for (var i = 0; i < ops.fnArray.length; i++) {
      var fn = ops.fnArray[i];
      var a = ops.argsArray[i];
      var w = 0, h = 0;
      if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
        w = a[1]; h = a[2];
      } else if (fn === OPS.paintInlineImageXObject || fn === OPS.paintInlineImageXObjectGroup) {
        var d = a[0];
        if (d && d.width) { w = d.width; h = d.height; }
      }
      if (typeof w === 'number' && typeof h === 'number') {
        if (w > best) best = w;
        if (h > best) best = h;
      }
    }
    return best;
  } catch (e) {
    return 0;
  }
}

/* بنرسم صفحة واحدة على كانفس وبنحوّلها JPEG */
async function renderPageJpeg(page, pr) {
  var vp1 = page.getViewport({ scale: 1 });
  var native = await pageNativeLongest(page);
  var target = native > 0 ? Math.min(pr.maxPx, native) : pr.maxPx;
  var scale = Math.min(target / Math.max(vp1.width, vp1.height), 3);
  var vp = page.getViewport({ scale: scale });
  var w = Math.max(1, Math.round(vp.width));
  var h = Math.max(1, Math.round(vp.height));
  var canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  var ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  try {
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    var blob = await canvasToJpegBlob(canvas, pr.q);
    return blob;
  } finally {
    /* بنفك الكانفس على طول — ١٣٠ صفحة بتحتاج الذاكرة تتحرر */
    canvas.width = 0; canvas.height = 0;
    try { page.cleanup(); } catch (e) { /* مش مشكلة لو فشلت */ }
  }
}

async function zipNow() {
  if (!zipPick || zipBusy) return;
  if (typeof pdfjsLib === 'undefined') {
    setZipStatus('مكتبة قراءة الـPDF مش محمّلة. اتأكد إن فولدر vendor فيه pdf.min.js و pdf.worker.min.js.', 'err');
    return;
  }

  var pr = ZIPQ[zipLevel];
  zipBusy = true;
  renderZipPick();
  setZipStatus('');
  $('zipResult').hidden = true;
  $('zipResult').innerHTML = '';
  var oldDl = document.querySelector('#zipSection .dl-link');
  if (oldDl) oldDl.remove();

  var task = null;
  var pdf = null;
  try {
    showOverlay('بنفتح الملف…');
    await nextFrame();

    var buf = await zipPick.file.arrayBuffer();

    /* مقاسات الصفحات من الأصل — عشان الـPDF الجديد يبقى بنفس مقاس الورق */
    var src = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
    var total = src.getPageCount();
    if (!total) throw new Error('الملف مفيهوش صفحات.');
    var boxes = [];
    for (var i = 0; i < total; i++) {
      var p = src.getPage(i);
      var sz = p.getSize();
      var rot = ((p.getRotation().angle % 360) + 360) % 360;
      if (rot === 90 || rot === 270) boxes.push([sz.height, sz.width]);
      else boxes.push([sz.width, sz.height]);
    }

    /* pdf.js بياخد نسخة من البيانات — الأصل بيفضل لـpdf-lib */
    task = pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false });
    pdf = await task.promise;

    var out = await PDFLib.PDFDocument.create();
    out.setTitle(CONFIG.appName + ' — نسخة مضغوطة');
    out.setCreator(CONFIG.appName);
    out.setProducer(CONFIG.appName);

    for (var n = 0; n < total; n++) {
      showOverlay('بنضغط الصفحة ' + arDigits(n + 1) + ' من ' + arDigits(total) + '…');
      await nextFrame();
      var page = await pdf.getPage(n + 1);
      var jpeg = await renderPageJpeg(page, pr);
      var img = await out.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
      var bp = boxes[n];
      var outPage = out.addPage([bp[0], bp[1]]);
      outPage.drawImage(img, { x: 0, y: 0, width: bp[0], height: bp[1] });
    }

    showOverlay('بنحفظ الملف…');
    await nextFrame();
    var outBytes = await out.save();
    var blob = new Blob([outBytes], { type: 'application/pdf' });

    var base = zipPick.name.replace(/\.pdf$/i, '');
    showZipResult({
      blob: blob,
      name: base + '-مضغوط.pdf',
      before: zipPick.size,
      after: blob.size,
      pages: total
    });
  } catch (err) {
    console.error(err);
    var m = (err && err.message) ? err.message : 'حصلت مشكلة في الضغط. جرّب تاني.';
    if (err && (err.name === 'PasswordException' || /password/i.test(m))) {
      m = 'الملف محمي بكلمة سر. شيل الحماية الأول وبعدين جرّب تضغطه.';
    } else if (/InvalidPDF|Invalid PDF structure/i.test(m)) {
      m = 'مش قادر أفتح الملف — يمكن يكون تالف أو مش PDF سليم.';
    }
    setZipStatus(m, 'err');
  } finally {
    try { if (pdf) await pdf.destroy(); } catch (e) { /* خلاص */ }
    try { if (task) await task.destroy(); } catch (e) { /* خلاص */ }
    hideOverlay();
    zipBusy = false;
    renderZipPick();
  }
}

/* بنقول الأرقام زي ما هي: قبل، بعد، والفرق — ولو الملف ما صغرش بنقولها صريح */
function showZipResult(res) {
  var box = $('zipResult');
  var saved = res.before - res.after;
  var pct = Math.round(saved / res.before * 100);
  var smaller = res.after < res.before;
  var barely = smaller && pct < 10;

  box.innerHTML = '';

  var rows = document.createElement('div');
  rows.className = 'zr-rows';
  function row(label, value, cls) {
    var r = document.createElement('div');
    r.className = 'zr-row';
    var s = document.createElement('span');
    s.textContent = label;
    var b = document.createElement('b');
    b.textContent = value;
    if (cls) b.className = cls;
    r.appendChild(s); r.appendChild(b);
    rows.appendChild(r);
  }
  row('قبل الضغط', fmtSize(res.before));
  row('بعد الضغط', fmtSize(res.after), smaller ? 'less' : 'more');
  row('الفرق', (smaller ? '−' : '+') + arDigits(Math.abs(pct)) + '%', smaller ? 'less' : 'more');
  box.appendChild(rows);

  var msg = document.createElement('p');
  msg.className = 'zr-msg';
  if (!smaller) {
    msg.className += ' err';
    msg.textContent = 'الملف بعد الضغط ' + fmtSize(res.after) + '، يعني أكبر من الأصلي (' +
      fmtSize(res.before) + '). الضغط مش بيفيد الملف ده — سيبه زي ما هو. الأفضل لو تحوّله PDF من الأول بحجم أقل، أو تسيبه أصلي وتشيل منه صفحات مش محتاجها.';
  } else if (barely) {
    msg.className += ' warn';
    msg.textContent = 'الملف صغر ' + arDigits(Math.max(pct, 1)) + '% بس — يعني الفرق بسيط. غالبًا الملف كان مضغوط قبل كده، أو صفحاته قليلة التفاصيل. جرّب «قوي» لو محتاج أصغر، بس الوضوح هيقل.';
  } else {
    msg.className += ' ok';
    msg.textContent = 'تم ✓ الملف صغر من ' + fmtSize(res.before) + ' لـ' + fmtSize(res.after) +
      ' — وفّرت ' + arDigits(pct) + '% (' + arDigits(res.pages) + ' صفحة).';
  }
  box.appendChild(msg);

  box.hidden = false;
  if ($('zipAskBtn')) $('zipAskBtn').hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  if (smaller) {
    offerDownload(res.blob, res.name, box);
    setZipStatus('تم ✓ ' + fmtSize(res.before) + ' ← ' + fmtSize(res.after), 'ok');
  } else {
    /* مش بننزّل ملف أكبر من الأصل تلقائيًا — بس بنسيب اللينك لو هو عايزه */
    offerDownload(res.blob, res.name, box, true);
    setZipStatus('الملف ما صغرش — سيبه أصلي.', 'err');
  }
}

/* =====================================================================
   9) تلخيص المنهج
   المستخدم بيرفع PDF أو صور، الصفحة بتبعتهم للـWorker (Cloudflare)،
   والـWorker بيرجع نص الملخص. بعدين بنرسم الملخص على صفحات A4
   ونطلّعه PDF بنفس مكتبة الـPDF اللي التطبيق بيستخدمها.
   مفتاح چيميناي مش هنا — هو متخزّن سر على الـWorker.
   ===================================================================== */
var SUM = {
  /* لينك سيرفر التلخيص (Cloudflare Worker). */
  endpoint: 'https://notes-summary.abdallahawd4.workers.dev/summarize',
  maxMB: 60,
  requestMB: 12,
  chunkMB: 11,
  maxFiles: 20
};
var SUM_MIB = 1048576;
var SUM_REQUEST_BYTES = SUM.requestMB * SUM_MIB;
var SUM_CHUNK_BYTES = Math.min(SUM.chunkMB * SUM_MIB, SUM_REQUEST_BYTES - SUM_MIB);
var SUM_MAX_INPUT_BYTES = SUM.maxMB * SUM_MIB;

var sumFiles = [];      /* {file, kind:'pdf'|'image'} */
var sumLen = 'medium';  /* short | medium | long */
var sumBusy = false;

function setSumStatus(msg, kind) {
  var el = $('sumStatus');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function renderSum() {
  var ul = $('sumList');
  ul.innerHTML = '';
  ul.hidden = sumFiles.length === 0;
  sumFiles.forEach(function (f, i) {
    var li = document.createElement('li');
    var ic = document.createElement('span');
    ic.className = 's-ico';
    ic.textContent = f.kind === 'pdf' ? '📄' : '🖼️';
    var nm = document.createElement('span');
    nm.className = 's-name';
    nm.textContent = f.file.name;
    var sz = document.createElement('span');
    sz.className = 's-size';
    sz.textContent = fmtSize(f.file.size);
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 's-x';
    x.textContent = '✕';
    x.setAttribute('aria-label', 'شيل ' + f.file.name);
    x.addEventListener('click', function () {
      sumFiles.splice(i, 1);
      renderSum();
      if (sumFiles.reduce(function (n, f) { return n + f.file.size; }, 0) > SUM_CHUNK_BYTES) {
        setSumStatus('الملفات هتتوزع على أكتر من طلب. كل جزء بيستهلك طلبًا من الحد اليومي.', '');
      } else setSumStatus('', '');
    });
    li.appendChild(ic); li.appendChild(nm); li.appendChild(sz); li.appendChild(x);
    ul.appendChild(li);
  });
  var btn = $('sumBtn');
  btn.disabled = !sumFiles.length || sumBusy;
  btn.textContent = sumBusy ? 'بنلخّص…' : 'لخّص دلوقتي';
}

function addSumFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length || sumBusy) return;
  var total = sumFiles.reduce(function (n, f) { return n + f.file.size; }, 0);
  var msg = '';
  files.forEach(function (f) {
    var isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    var isImg = /^image\//i.test(f.type);
    if (!isPdf && !isImg) { msg = '"' + f.name + '" مش PDF ولا صورة.'; return; }
    if (sumFiles.length >= SUM.maxFiles) { msg = 'عدد الملفات وصل الحد (' + SUM.maxFiles + ').'; return; }
    if (total + f.size > SUM_MAX_INPUT_BYTES) { msg = 'الحجم الإجمالي أكبر من ' + SUM.maxMB + ' ميجا. شيل ملف أو قلّل حجم الملفات.'; return; }
    total += f.size;
    sumFiles.push({ file: f, kind: isPdf ? 'pdf' : 'image' });
  });
  renderSum();
  if (msg) setSumStatus(msg, 'err');
  else if (sumFiles.reduce(function (n, f) { return n + f.file.size; }, 0) > SUM_CHUNK_BYTES) {
    setSumStatus('الملفات هتتوزع على أكتر من طلب. كل جزء بيستهلك طلبًا من الحد اليومي.', '');
  } else setSumStatus('', '');
}

function fileToBase64(blob) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () {
      var s = String(r.result || '');
      resolve(s.slice(s.indexOf(',') + 1));
    };
    r.onerror = function () { reject(new Error('مش قادر أقرا الملف')); };
    r.readAsDataURL(blob);
  });
}

async function makePdfPageChunk(sourceDoc, startPage, endPage) {
  var out = await PDFLib.PDFDocument.create();
  var indices = [];
  for (var i = startPage; i < endPage; i++) indices.push(i);
  var copied = await out.copyPages(sourceDoc, indices);
  copied.forEach(function (page) { out.addPage(page); });
  return await out.save();
}

async function forEachPdfChunk(file, onChunk) {
  var sourceDoc;
  try {
    sourceDoc = await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  } catch (e) {
    throw new Error('مش قادر أفتح PDF «' + file.name + '» عشان أقسمه. اتأكد إنه مش محمي بكلمة سر.');
  }

  var pageCount = sourceDoc.getPageCount();
  if (!pageCount) throw new Error('ملف PDF «' + file.name + '» مفيهوش صفحات.');

  var start = 0;
  var estimatedPages = Math.max(1, Math.floor(pageCount * SUM_CHUNK_BYTES / file.size * 0.9));
  while (start < pageCount) {
    var take = Math.min(pageCount - start, estimatedPages);
    var end = start + take;
    showOverlay('بنجهّز صفحات ' + (start + 1) + '–' + end + ' من ' + pageCount + ' في «' + file.name + '»…');
    await nextFrame();
    var bytes = await makePdfPageChunk(sourceDoc, start, end);

    while (bytes.byteLength > SUM_CHUNK_BYTES && end - start > 1) {
      var previousTake = end - start;
      take = Math.max(1, Math.floor(previousTake * SUM_CHUNK_BYTES / bytes.byteLength * 0.9));
      if (take >= previousTake) take = previousTake - 1;
      end = start + take;
      showOverlay('بنظبط حجم جزء PDF (صفحات ' + (start + 1) + '–' + end + ')…');
      await nextFrame();
      bytes = await makePdfPageChunk(sourceDoc, start, end);
    }

    if (bytes.byteLength > SUM_CHUNK_BYTES) {
      throw new Error('صفحة كبيرة جدًا في «' + file.name + '» ومش هتدخل في جزء آمن للإرسال.');
    }

    var partBlob = new Blob([bytes], { type: 'application/pdf' });
    await onChunk(partBlob, start + 1, end, pageCount);
    var usedPages = end - start;
    estimatedPages = Math.max(1, Math.floor(usedPages * SUM_CHUNK_BYTES / Math.max(1, bytes.byteLength) * 0.9));
    start = end;
    partBlob = null;
    bytes = null;
  }
}

function summaryRequestError(response, data) {
  var code = (data && data.code) || '';
  if (code === 'limit' || response.status === 429) {
    return 'الحد المجاني للملخصات خلص النهاردة. الملخصات بترجع تاني بكرة — الملفات اللي رفعتها لسه موجودة هنا.';
  }
  if (code === 'too_big' || response.status === 413) {
    return 'جزء من الملفات أكبر من حد الإرسال. قلّل حجم الملفات أو قسّم الـPDF يدويًا.';
  }
  if (code === 'not_configured') return 'خدمة التلخيص مش متظبّطة على السيرفر لسه.';
  return (data && data.message) || 'حصلت مشكلة في التلخيص. جرّب تاني.';
}

async function requestSummary(items, focus, progressText) {
  var payload = [];
  for (var i = 0; i < items.length; i++) {
    showOverlay('بنجهّز ' + progressText + '…');
    await nextFrame();
    payload.push({ mime: items[i].mime, data: await fileToBase64(items[i].blob) });
  }

  showOverlay('بنلخّص ' + progressText + '…');
  await nextFrame();
  var res;
  try {
    res = await fetch(SUM.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload, length: sumLen, focus: focus })
    });
  } catch (e) {
    throw new Error('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
  }

  var data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok || !data || data.ok !== true) throw new Error(summaryRequestError(res, data));
  return data.summary;
}

async function summarizeNow() {
  if (sumBusy || !sumFiles.length) return;
  if (!SUM.endpoint) {
    setSumStatus('خدمة التلخيص لسه مش متوصّلة (لينك السيرفر مش متحطوط).', 'err');
    return;
  }

  sumBusy = true;
  renderSum();
  setSumStatus('');
  var dl = document.querySelector('#sumSection .dl-link');
  if (dl) dl.remove();

  try {
    var focus = $('sumFocus').value.trim();
    var summaries = [];
    var requestCount = 0;
    var pending = [];
    var pendingBytes = 0;

    async function flushPending() {
      if (!pending.length) return;
      requestCount++;
      summaries.push(await requestSummary(pending, focus, 'الملفات المختارة'));
      pending = [];
      pendingBytes = 0;
    }

    async function addToPending(item) {
      if (item.blob.size > SUM_CHUNK_BYTES) throw new Error('الملف بعد التجهيز أكبر من حد الجزء الآمن (' + SUM.chunkMB + ' ميجا).');
      if (pendingBytes + item.blob.size > SUM_CHUNK_BYTES) await flushPending();
      pending.push(item);
      pendingBytes += item.blob.size;
    }

    for (var i = 0; i < sumFiles.length; i++) {
      var selected = sumFiles[i];
      if (selected.kind === 'pdf' && selected.file.size > SUM_CHUNK_BYTES) {
        await flushPending();
        var partIndex = 0;
        await forEachPdfChunk(selected.file, async function (blob, firstPage, lastPage, totalPages) {
          partIndex++;
          requestCount++;
          var label = 'الجزء ' + arDigits(partIndex) + ' من «' + selected.file.name + '» (الصفحات ' + arDigits(firstPage) + '–' + arDigits(lastPage) + ' من ' + arDigits(totalPages) + ')';
          summaries.push(await requestSummary([{ blob: blob, mime: 'application/pdf' }], focus, label));
        });
        continue;
      }

      var blob = selected.file;
      var mime = '';
      if (selected.kind === 'image') {
        blob = await reencode(selected.file, 1600, 0.8);
        mime = 'image/jpeg';
      } else {
        mime = 'application/pdf';
      }
      await addToPending({ blob: blob, mime: mime, name: selected.file.name });
    }
    await flushPending();

    showOverlay('بنعمل ملف الملخص النهائي…');
    await nextFrame();
    var summaryText = summaries.join('\n\n');
    var out = await buildSummaryPdf(summaryText);
    var name = 'ملخص-' + new Date().toISOString().slice(0, 10) + '.pdf';
    offerDownload(out.blob, name, $('sumStatus').parentNode);
    voiceLoad(summaryText);
    var partsNote = requestCount > 1 ? ' اتلخّص على ' + arDigits(requestCount) + ' أجزاء.' : '';
    setSumStatus('تم ✓ الملخص جاهز: ' + out.pages + ' صفحة (' + fmtSize(out.blob.size) + ').' + partsNote, 'ok');
  } catch (err) {
    console.error(err);
    setSumStatus((err && err.message) ? err.message : 'حصلت مشكلة. جرّب تاني.', 'err');
  }
  hideOverlay();
  sumBusy = false;
  renderSum();
}

/* ---------- رسم الملخص على صفحات A4 ---------- */
var SUMPDF = {
  pageW: 1240,      /* A4 بـ150 نقطة/بوصة */
  pageH: 1754,
  margin: 96,
  h1: 40,
  h2: 31,
  body: 26,
  gap: 1.75,
  foot: 17
};

function sumFont(size, bold) {
  return (bold ? '700 ' : '400 ') + size + 'px -apple-system, "SF Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif';
}

/* أرقام عربية-هندية عشان ترقيم القوائم يمشي صح مع اتجاه النص */
function arDigits(s) {
  var map = { '0': '٠', '1': '١', '2': '٢', '3': '٣', '4': '٤', '5': '٥', '6': '٦', '7': '٧', '8': '٨', '9': '٩' };
  return String(s).replace(/[0-9]/g, function (d) { return map[d]; });
}

/* بنحوّل نص الملخص لبلوكات: عنوان كبير، عنوان فرعي، سطر، أو نقطة */
function parseSummary(text) {
  var raw = String(text || '').replace(/\r/g, '').split('\n');
  var blocks = [];
  var firstDone = false;   /* أول سطر في الملخص = عنوان كبير */

  function pushText(t) {
    if (/^[-*•]\s+/.test(t)) {
      blocks.push({ t: 'li', text: t.replace(/^[-*•]\s+/, '') });
      return;
    }
    if (/^\d+[.)]\s+/.test(t)) {
      blocks.push({ t: 'li', text: t.replace(/^(\d+)[.)]\s+/, function (m, n) { return arDigits(n) + '. '; }) });
      return;
    }
    /* «عنوان قصير: باقي الكلام» → عنوان وبعده فقرة */
    var m = t.match(/^([^:：]{1,70}):\s+(.+)$/);
    if (m && m[1].split(/\s+/).length <= 6) {
      blocks.push({ t: 'h2', text: m[1] });
      t = m[2];
    }
    var words = t.split(/\s+/).length;
    if (words <= 8 && t.length <= 70 && !/[.،؛]$/.test(t)) {
      blocks.push({ t: 'h2', text: t.replace(/:$/, '') });
    } else {
      blocks.push({ t: 'p', text: t });
    }
  }

  for (var i = 0; i < raw.length; i++) {
    var line = raw[i].replace(/^\s+|\s+$/g, '');
    if (!line) { blocks.push({ t: 'gap' }); continue; }

    line = line.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').replace(/\s+$/, '');
    if (!line) continue;

    var isBullet = /^[-*•]\s+/.test(line);
    var isNumbered = /^\d+[.)]\s+/.test(line);

    if (!firstDone && !isBullet && !isNumbered) {
      blocks.push({ t: 'h1', text: line.replace(/:$/, '') });
      firstDone = true;
      continue;
    }

    /* قائمة مرقّمة اتكتبت في سطر واحد: «1. … 2. …» → كل واحدة لوحدها */
    var parts = line.split(/\s+(?=\d+[.)]\s)/);
    for (var k = 0; k < parts.length; k++) pushText(parts[k].replace(/^\s+|\s+$/g, ''));
  }
  return blocks;
}

function renderSummaryPages(text) {
  var P = SUMPDF, W = P.pageW, H = P.pageH, M = P.margin;
  var maxW = W - M * 2;
  var probe = document.createElement('canvas').getContext('2d');
  var blocks = parseSummary(text);

  /* نقيس كل بلوك الأول */
  blocks.forEach(function (b) {
    if (b.t === 'gap') { b.h = P.body * 0.55; return; }
    var size = b.t === 'h1' ? P.h1 : b.t === 'h2' ? P.h2 : P.body;
    var bold = b.t === 'h1' || b.t === 'h2';
    probe.font = sumFont(size, bold);
    var prefix = b.t === 'li' ? '•  ' : '';
    var indent = b.t === 'li' ? 26 : 0;
    b.size = size;
    b.bold = bold;
    b.indent = indent;
    b.lines = wrapText(probe, prefix + b.text, maxW - indent);
    b.after = b.t === 'h1' ? size * 0.5 : b.t === 'h2' ? size * 0.55 : size * 0.22;
    b.h = b.lines.length * size * P.gap + b.after;
  });

  var pages = [];
  var canvas = null, ctx = null, y = 0;

  function newPage() {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    y = M;
    pages.push(canvas);
  }
  newPage();

  var limitY = H - M - P.foot * 2.2;

  blocks.forEach(function (b) {
    var need = b.h;
    /* مانسيبش عنوان في آخر صفحة لوحده */
    if (b.t === 'h1' || b.t === 'h2') need += P.body * P.gap * 2;
    if (y + need > limitY && y > M) newPage();
    if (b.t === 'gap') { y += b.h; return; }

    ctx.font = sumFont(b.size, b.bold);
    ctx.fillStyle = b.t === 'h1' ? '#0b3d38' : b.t === 'h2' ? '#0f766e' : '#111';
    for (var l = 0; l < b.lines.length; l++) {
      y += b.size;
      ctx.fillText(b.lines[l], W - M - b.indent, y);
      y += b.size * (P.gap - 1);
    }
    y += b.after;
  });

  /* ترقيم الصفحات */
  pages.forEach(function (cv, i) {
    var c = cv.getContext('2d');
    c.direction = 'ltr';
    c.textAlign = 'center';
    c.fillStyle = '#8a938f';
    c.font = sumFont(P.foot, false);
    c.fillText((i + 1) + ' / ' + pages.length, W / 2, H - M * 0.6);
  });

  return pages;
}

async function buildSummaryPdf(text) {
  var canvases = renderSummaryPages(text);
  var A4 = [595.28, 841.89];
  var out = await PDFLib.PDFDocument.create();
  out.setTitle(CONFIG.appName + ' — ملخص');
  out.setCreator(CONFIG.appName);
  out.setProducer(CONFIG.appName);

  for (var i = 0; i < canvases.length; i++) {
    var blob = await canvasToJpegBlob(canvases[i], 0.84);
    var bytes = new Uint8Array(await blob.arrayBuffer());
    var img = await out.embedJpg(bytes);
    var page = out.addPage(A4);
    var sc = Math.min(A4[0] / img.width, A4[1] / img.height);
    page.drawImage(img, {
      x: (A4[0] - img.width * sc) / 2,
      y: (A4[1] - img.height * sc) / 2,
      width: img.width * sc,
      height: img.height * sc
    });
  }

  var outBytes = await out.save();
  return { blob: new Blob([outBytes], { type: 'application/pdf' }), pages: out.getPageCount() };
}

/* =====================================================================
   9-ب) امتحان على المنهج
   المستخدم بيرفع PDF المنهج أو صور، بيختار نوع الامتحان (اختيار من متعدد /
   مقالي / ميكس) وعدد الأسئلة، والصفحة بتبعت الملفات للـWorker اللي بيسأل
   چيميناي ويرجّع الأسئلة. التصحيح والإجابات بيظهروا بعد ما الطالب يحل.
   ===================================================================== */
var EXAM = {
  endpoint: 'https://notes-summary.abdallahawd4.workers.dev/exam',
  maxMB: 60,
  maxFiles: 20
};
var EXAM_MAX_INPUT_BYTES = EXAM.maxMB * SUM_MIB;
var OPT_KEYS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

var examFiles = [];      /* {file, kind:'pdf'|'image'} */
var examKind = 'mcq';    /* mcq | essay | mixed */
var examCount = 10;
var examBusy = false;
var examQs = [];         /* الأسئلة اللي رجعت من السيرفر */
var examPicks = [];      /* إجابة الطالب لكل سؤال */
var examGraded = false;
var examTitle = '';

function setExamStatus(msg, kind) {
  var el = $('examStatus');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function updateExamBtn() {
  var btn = $('examBtn');
  if (!btn) return;
  btn.disabled = !examFiles.length || examBusy;
  btn.textContent = examBusy ? 'بنكتب الأسئلة…' : 'اعمل الامتحان';
}

function renderExamFiles() {
  var ul = $('examList');
  ul.innerHTML = '';
  ul.hidden = examFiles.length === 0;
  examFiles.forEach(function (f, i) {
    var li = document.createElement('li');
    var ic = document.createElement('span');
    ic.className = 's-ico';
    ic.textContent = f.kind === 'pdf' ? '📄' : '🖼️';
    var nm = document.createElement('span');
    nm.className = 's-name';
    nm.textContent = f.file.name;
    var sz = document.createElement('span');
    sz.className = 's-size';
    sz.textContent = fmtSize(f.file.size);
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 's-x';
    x.textContent = '✕';
    x.setAttribute('aria-label', 'شيل ' + f.file.name);
    x.addEventListener('click', function () {
      examFiles.splice(i, 1);
      renderExamFiles();
    });
    li.appendChild(ic); li.appendChild(nm); li.appendChild(sz); li.appendChild(x);
    ul.appendChild(li);
  });
  updateExamBtn();
}

function addExamFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length || examBusy) return;
  var total = examFiles.reduce(function (n, f) { return n + f.file.size; }, 0);
  var msg = '';
  files.forEach(function (f) {
    var isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    var isImg = /^image\//i.test(f.type);
    if (!isPdf && !isImg) { msg = '"' + f.name + '" مش PDF ولا صورة.'; return; }
    if (examFiles.length >= EXAM.maxFiles) { msg = 'عدد الملفات وصل الحد (' + EXAM.maxFiles + ').'; return; }
    if (total + f.size > EXAM_MAX_INPUT_BYTES) { msg = 'الحجم الإجمالي أكبر من ' + EXAM.maxMB + ' ميجا. شيل ملف أو قلّل حجم الملفات.'; return; }
    total += f.size;
    examFiles.push({ file: f, kind: isPdf ? 'pdf' : 'image' });
  });
  renderExamFiles();
  setExamStatus(msg, msg ? 'err' : '');
}

function examRequestError(response, data) {
  var code = (data && data.code) || '';
  if (code === 'limit' || response.status === 429) {
    return 'الحد المجاني اليومي للامتحانات خلص النهاردة. بترجع تاني بكرة — الملفات اللي رفعتها لسه هنا.';
  }
  if (code === 'too_big' || response.status === 413) {
    return 'جزء من الملفات أكبر من حد الإرسال. قلّل عدد الصور أو قسّم الـPDF.';
  }
  if (code === 'not_configured') return 'خدمة الامتحان مش متظبّطة على السيرفر لسه.';
  return (data && data.message) || 'حصلت مشكلة وانت بتعمل الامتحان. جرّب تاني.';
}

async function requestExam(items, count) {
  var payload = [];
  for (var i = 0; i < items.length; i++) {
    payload.push({ mime: items[i].mime, data: await fileToBase64(items[i].blob) });
  }
  var res;
  try {
    res = await fetch(EXAM.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: payload, count: count, kind: examKind, focus: noteGet('exam') })
    });
  } catch (e) {
    throw new Error('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
  }
  var data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok || !data || data.ok !== true) throw new Error(examRequestError(res, data));
  return data.exam || { title: '', questions: [] };
}

/* بنجهّز الملفات في دفعات صغيرة (نفس حد الإرسال الآمن بتاع التلخيص) */
async function examBatches() {
  var batches = [];
  var cur = [];
  var curBytes = 0;
  function flush() {
    if (cur.length) { batches.push(cur); cur = []; curBytes = 0; }
  }
  for (var i = 0; i < examFiles.length; i++) {
    var sel = examFiles[i];
    if (sel.kind === 'pdf' && sel.file.size > SUM_CHUNK_BYTES) {
      await flush();
      await forEachPdfChunk(sel.file, async function (blob) {
        batches.push([{ blob: blob, mime: 'application/pdf' }]);
      });
      continue;
    }
    var blob = sel.file;
    var mime = 'application/pdf';
    if (sel.kind === 'image') {
      blob = await reencode(sel.file, 1600, 0.8);
      mime = 'image/jpeg';
    }
    if (blob.size > SUM_CHUNK_BYTES) throw new Error('صورة أو صفحة كبيرة قوي على الإرسال. جرّب ملف أصغر.');
    if (curBytes + blob.size > SUM_CHUNK_BYTES) flush();
    cur.push({ blob: blob, mime: mime });
    curBytes += blob.size;
  }
  flush();
  return batches;
}

/* الأسئلة بتتجمع من كل الأجزاء، وبنشيل المتكرر، وفي الميكس بنضمن
   إن الأسئلة المقالية تفضل موجودة بدل ما القص يشيلها. */
function pickExamQuestions(all, kind, count) {
  var seen = {};
  var uniq = [];
  all.forEach(function (q) {
    if (!q || !q.q) return;
    var key = String(q.q).replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!key || seen[key]) return;
    seen[key] = 1;
    uniq.push(q);
  });
  if (kind !== 'mixed') return uniq.slice(0, count);
  var essayWanted = Math.max(1, Math.round(count / 2));
  var essays = uniq.filter(function (q) { return q.type === 'essay'; }).slice(0, essayWanted);
  var mcqs = uniq.filter(function (q) { return q.type !== 'essay'; });
  var out = mcqs.slice(0, Math.max(0, count - essays.length)).concat(essays);
  return out.slice(0, count);
}

async function makeExam() {
  if (examBusy || !examFiles.length) return;

  examBusy = true;
  examGraded = false;
  examQs = [];
  examPicks = [];
  examTitle = '';
  $('examPaper').hidden = true;
  $('examPaper').innerHTML = '';
  $('examResult').hidden = true;
  $('examResult').innerHTML = '';
  $('examActions').hidden = true;
  renderExamFiles();
  setExamStatus('');

  try {
    var batches = await examBatches();
    if (!batches.length) throw new Error('مفيش ملفات جاهزة للإرسال.');
    var totalBytes = batches.reduce(function (n, b) {
      return n + b.reduce(function (m, x) { return m + x.blob.size; }, 0);
    }, 0);

    var all = [];
    var title = '';
    for (var i = 0; i < batches.length; i++) {
      var bytes = batches[i].reduce(function (m, x) { return m + x.blob.size; }, 0);
      var share = batches.length === 1 ? examCount : Math.max(2, Math.round(examCount * bytes / totalBytes));
      showOverlay(batches.length > 1
        ? 'بنكتب الأسئلة (الجزء ' + arDigits(i + 1) + ' من ' + arDigits(batches.length) + ')…'
        : 'بنكتب الأسئلة…');
      await nextFrame();
      var got = await requestExam(batches[i], share);
      if (!title && got.title) title = got.title;
      all = all.concat(got.questions || []);
      await nextFrame();
    }

    examQs = pickExamQuestions(all, examKind, examCount);
    if (!examQs.length) throw new Error('مفيش أسئلة رجعت من الملف. جرّب ملف تاني.');
    examTitle = title || 'امتحان على المنهج';
    examPicks = examQs.map(function () { return null; });
    renderExamPaper();
    setExamStatus('الامتحان جاهز — عدد الأسئلة: ' + arDigits(examQs.length) + '. حل الأول وبعدين اضغط «صحّح الامتحان».', 'ok');
    $('examPaper').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    console.error(err);
    setExamStatus((err && err.message) ? err.message : 'حصلت مشكلة. جرّب تاني.', 'err');
  }

  hideOverlay();
  examBusy = false;
  renderExamFiles();
}

function renderExamPaper() {
  var wrap = $('examPaper');
  wrap.innerHTML = '';
  wrap.classList.remove('is-graded');

  $('examAskBtn').hidden = !examQs.length;

  if (!examQs.length) {
    wrap.hidden = true;
    $('examActions').hidden = true;
    return;
  }

  var h = document.createElement('h3');
  h.className = 'exam-title';
  h.textContent = examTitle;
  wrap.appendChild(h);

  examQs.forEach(function (q, i) {
    var art = document.createElement('article');
    art.className = 'ex-q';
    art.id = 'exq-' + i;

    var text = document.createElement('p');
    text.className = 'ex-qtext';
    var num = document.createElement('span');
    num.className = 'ex-num';
    num.textContent = arDigits(i + 1);
    var label = document.createElement('span');
    label.className = 'ex-qlabel';
    label.textContent = q.q;
    text.appendChild(num);
    text.appendChild(label);
    art.appendChild(text);

    if (q.type === 'mcq') {
      var opts = document.createElement('div');
      opts.className = 'ex-opts';
      (q.options || []).forEach(function (o, oi) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ex-opt';
        b.dataset.opt = String(oi);
        var k = document.createElement('span');
        k.className = 'ex-key';
        k.textContent = OPT_KEYS[oi] || String(oi + 1);
        var t = document.createElement('span');
        t.className = 'ex-otext';
        t.textContent = o;
        b.appendChild(k);
        b.appendChild(t);
        b.addEventListener('click', function () { chooseExamOption(i, oi); });
        opts.appendChild(b);
      });
      art.appendChild(opts);
    } else {
      var ta = document.createElement('textarea');
      ta.className = 'ex-essay';
      ta.dir = 'auto';
      ta.rows = 4;
      ta.placeholder = 'اكتب إجابتك هنا…';
      ta.addEventListener('input', function () { if (!examGraded) examPicks[i] = ta.value; });
      art.appendChild(ta);
    }

    var why = document.createElement('div');
    why.className = 'ex-why';
    why.hidden = true;
    art.appendChild(why);

    wrap.appendChild(art);
  });

  wrap.hidden = false;
  $('examActions').hidden = false;
  $('examGradeBtn').hidden = false;
}

function chooseExamOption(i, oi) {
  if (examGraded) return;
  examPicks[i] = oi;
  var art = $('exq-' + i);
  if (!art) return;
  art.querySelectorAll('.ex-opt').forEach(function (b) {
    b.classList.toggle('is-on', Number(b.dataset.opt) === oi);
  });
}

function gradeExam() {
  if (!examQs.length || examGraded) return;

  var missing = 0;
  var firstMissing = -1;
  examQs.forEach(function (q, i) {
    var p = examPicks[i];
    var empty = q.type === 'mcq' ? (p === null || p === undefined) : !String(p || '').trim();
    if (empty) { missing++; if (firstMissing < 0) firstMissing = i; }
  });
  if (missing) {
    setExamStatus('لسه فيه ' + arDigits(missing) + ' أسئلة من غير إجابة. جاوبهم الأول عشان التصحيح يظهر.', 'err');
    var el = $('exq-' + firstMissing);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  examGraded = true;
  $('examPaper').classList.add('is-graded');

  var mcqTotal = 0;
  var mcqRight = 0;
  var essayTotal = 0;

  examQs.forEach(function (q, i) {
    var art = $('exq-' + i);
    if (!art) return;
    var why = art.querySelector('.ex-why');

    if (q.type === 'mcq') {
      mcqTotal++;
      var pick = examPicks[i];
      if (pick === q.answer) mcqRight++;
      art.querySelectorAll('.ex-opt').forEach(function (b) {
        var oi = Number(b.dataset.opt);
        b.classList.remove('is-on');
        if (oi === q.answer) b.classList.add('is-right');
        else if (oi === pick) b.classList.add('is-wrong');
      });
      if (why) {
        why.hidden = false;
        why.textContent = (pick === q.answer ? 'صح ✓ ' : 'الإجابة الصح: ' + (OPT_KEYS[q.answer] || (q.answer + 1)) + '. ') + (q.why || '');
      }
    } else {
      essayTotal++;
      var ta = art.querySelector('.ex-essay');
      if (ta) ta.readOnly = true;
      if (why) {
        why.hidden = false;
        why.innerHTML = '';
        var t1 = document.createElement('b');
        t1.textContent = 'نموذج الإجابة: ';
        var t2 = document.createElement('span');
        t2.textContent = q.model || 'مفيش نموذج إجابة متاح للسؤال ده.';
        why.appendChild(t1);
        why.appendChild(t2);
      }
    }
  });

  var res = $('examResult');
  res.innerHTML = '';
  var score = document.createElement('p');
  score.className = 'exam-score';
  if (mcqTotal) {
    var pct = Math.round(mcqRight / mcqTotal * 100);
    score.textContent = 'نتيجتك: ' + arDigits(mcqRight) + ' من ' + arDigits(mcqTotal) + ' (' + arDigits(pct) + '%)';
  } else {
    score.textContent = 'الامتحان كله مقالي — قارن إجابتك بنموذج الإجابة تحت كل سؤال.';
  }
  res.appendChild(score);
  if (essayTotal && mcqTotal) {
    var note = document.createElement('p');
    note.className = 'exam-note';
    note.textContent = 'فيه ' + arDigits(essayTotal) + ' سؤال مقالي — نموذج الإجابة ظاهر تحت كل سؤال منهم.';
    res.appendChild(note);
  }
  res.hidden = false;
  $('examGradeBtn').hidden = true;
  setExamStatus('تم التصحيح ✓', 'ok');
  res.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* =====================================================================
   9-ج) شات مع المساعد
   الطالب بيكتب سؤاله، والصفحة بتبعت آخر الرسايل للـWorker اللي بيرد
   من چيميناي. الشات بيتحفظ في المتصفح (localStorage) عشان ميطيرش لو
   الصفحة اتقفلت، والشير بيبقى لينك شايل الشات نفسه مضغوط جواه — مفيش
   سيرفر ومفيش تخزين ومفيش خدمة بفلوس.
   ===================================================================== */
var CHAT = {
  endpoint: 'https://notes-summary.abdallahawd4.workers.dev/chat',
  storageKey: 'notes-app.chat.v1',
  maxSend: 24,           /* آخر كام رسالة بتتبعت للسيرفر */
  maxInput: 2000,        /* أقصى طول للرسالة الواحدة */
  shareMaxMsgs: 40,      /* أقصى عدد رسايل في لينك الشير */
  shareMaxChars: 3600    /* أقصى طول للينك (بعض البرامج بتقطع اللينكات الطويلة) */
};

var chatBusy = false;
var chatShared = null;   /* {m:[{r,t}]} لو الشاشة فاتحة شات مشترك (قراءة بس) */
var chatNewArmed = false;
var chatRetryable = false;

/* ---------- تخزين محلي ---------- */
function chatSave() {
  try {
    localStorage.setItem(CHAT.storageKey, JSON.stringify({ v: 1, m: chatMsgs.slice(-120) }));
  } catch (e) { /* التخزين مقفول (تصفح خاص) — الشات بيفضل في الذاكرة بس */ }
}

/* =====================================================================
   تخزين الشات: أكتر من محادثة + مرفقات بتفضل معاها
   - قايمة المحادثات في localStorage (نص بس، خفيف).
   - مرفقات المحادثة (PDF/صور) في IndexedDB لأن حجمها أكبر من حد
     localStorage؛ ولو المتصفح قافل التخزين بترجع للذاكرة بس.
   ===================================================================== */
var CHATS = { key: 'notes-app.chats.v2', list: [], curId: null, legacyKey: 'notes-app.chat.v1' };
var chatMsgs = [];       /* رسايل المحادثة الحالية (نفس مصفوفة المحادثة) */

function chatUid() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function chatCurrent() {
  for (var i = 0; i < CHATS.list.length; i++) {
    if (CHATS.list[i].id === CHATS.curId) return CHATS.list[i];
  }
  return null;
}

function chatTitleOf(c) {
  if (!c) return 'محادثة';
  var first = null;
  for (var i = 0; i < c.msgs.length; i++) {
    if (c.msgs[i].r === 'u' && c.msgs[i].t) { first = c.msgs[i].t; break; }
  }
  var t = first || (c.msgs[0] && c.msgs[0].t) || '';
  t = String(t).replace(/\s+/g, ' ').trim();
  if (!t) return (c.ctx && c.ctx.label) ? c.ctx.label : (c.mode === 'general' ? 'شات عام جديد' : 'محادثة جديدة');
  return t.length > 42 ? t.slice(0, 42) + '…' : t;
}

function chatDateOf(c) {
  var iso = c.at || (c.msgs[0] && c.msgs[0].at) || '';
  var d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  } catch (e) {
    return d.toISOString().slice(0, 10);
  }
}

function chatSave() {
  var c = chatCurrent();
  if (c) {
    c.msgs = chatMsgs;
    c.updatedAt = new Date().toISOString();
  }
  /* المحادثات الفاضية مش بتتحفظ في القايمة */
  var keep = CHATS.list.filter(function (x) { return (x.msgs && x.msgs.length) || x.id === CHATS.curId; });
  CHATS.list = keep;
  try {
    localStorage.setItem(CHATS.key, JSON.stringify({
      v: 2,
      cur: CHATS.curId,
      chats: CHATS.list.map(function (x) {
        return {
          id: x.id,
          at: x.at,
          updatedAt: x.updatedAt || x.at,
          ctx: x.ctx || null,
          mode: x.mode === 'general' ? 'general' : 'site',
          msgs: (x.msgs || []).slice(-160).map(function (m) {
            var o = { r: m.r, t: m.t, at: m.at };
            if (m.att) o.att = m.att;
            if (m.voice) o.voice = 1;
            return o;
          })
        };
      })
    }));
  } catch (e) { /* التخزين مقفول — الشات بيفضل في الذاكرة بس */ }
}

function chatLoad() {
  var raw = null;
  try { raw = localStorage.getItem(CHATS.key); } catch (e) { raw = null; }

  if (raw) {
    try {
      var data = JSON.parse(raw);
      CHATS.list = (data && Array.isArray(data.chats) ? data.chats : []).map(function (c) {
        return {
          id: String(c.id || chatUid()),
          at: String(c.at || ''),
          updatedAt: String(c.updatedAt || c.at || ''),
          ctx: (c.ctx && c.ctx.text) ? { label: String(c.ctx.label || ''), text: String(c.ctx.text) } : null,
          mode: c.mode === 'general' ? 'general' : 'site',
          msgs: (Array.isArray(c.msgs) ? c.msgs : []).map(function (m) {
            return {
              r: m && m.r === 'a' ? 'a' : 'u',
              t: String(m && m.t || ''),
              at: String(m && m.at || ''),
              att: Array.isArray(m && m.att) ? m.att : null,
              voice: m && m.voice ? 1 : 0
            };
          }).filter(function (m) { return m.t; })
        };
      });
      CHATS.curId = data && data.cur ? String(data.cur) : null;
    } catch (e) { CHATS.list = []; CHATS.curId = null; }
  }

  /* ترقية من النسخة القديمة (شات واحد) */
  if (!CHATS.list.length) {
    var legacy = null;
    try { legacy = localStorage.getItem(CHATS.legacyKey); } catch (e) { legacy = null; }
    if (legacy) {
      try {
        var old = JSON.parse(legacy);
        var msgs = (old && Array.isArray(old.m) ? old.m : []).map(function (m) {
          return {
            r: m && m.r === 'a' ? 'a' : 'u',
            t: String(m && m.t || ''),
            at: String(m && m.at || '')
          };
        }).filter(function (m) { return m.t; });
        if (msgs.length) {
          CHATS.list.push({ id: chatUid(), at: msgs[0].at || new Date().toISOString(), updatedAt: new Date().toISOString(), msgs: msgs });
        }
      } catch (e) { }
    }
  }

  if (!CHATS.list.length) {
    CHATS.list.push({ id: chatUid(), at: new Date().toISOString(), updatedAt: new Date().toISOString(), msgs: [] });
  }
  var cur = chatCurrent() || CHATS.list[0];
  CHATS.curId = cur.id;
  chatMsgs = cur.msgs;
  chatRestoreAtts();
}

/* ---------- مرفقات المحادثة في IndexedDB ---------- */
var ATTDB = { name: 'notes-app-atts', store: 'atts', db: null };

function attOpen() {
  return new Promise(function (resolve, reject) {
    if (ATTDB.db) return resolve(ATTDB.db);
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
    var req;
    try { req = indexedDB.open(ATTDB.name, 1); } catch (e) { return reject(e); }
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(ATTDB.store)) db.createObjectStore(ATTDB.store);
    };
    req.onsuccess = function () { ATTDB.db = req.result; resolve(ATTDB.db); };
    req.onerror = function () { reject(req.error || new Error('idb error')); };
  });
}

function attTx(mode, fn) {
  return attOpen().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(ATTDB.store, mode);
      var store = tx.objectStore(ATTDB.store);
      var out = fn(store);
      tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
      tx.onerror = function () { reject(tx.error || new Error('idb tx')); };
      tx.onabort = function () { reject(tx.error || new Error('idb abort')); };
    });
  });
}

function attKey(chatId, msgIndex) { return chatId + '|' + msgIndex; }

async function attSave(chatId, msgIndex, files) {
  if (!files || !files.length) return;
  try {
    await attTx('readwrite', function (store) { store.put(files, attKey(chatId, msgIndex)); });
  } catch (e) { console.error(e); }
}

async function attLoadLast(chatId) {
  try {
    var keys = await attTx('readonly', function (store) { return store.getAllKeys(); });
    if (!keys || !keys.length) return null;
    var mine = keys.filter(function (k) { return String(k).indexOf(chatId + '|') === 0; })
      .sort(function (a, b) { return parseInt(String(a).split('|')[1], 10) - parseInt(String(b).split('|')[1], 10); });
    if (!mine.length) return null;
    var last = mine[mine.length - 1];
    var val = await attTx('readonly', function (store) { return store.get(last); });
    return Array.isArray(val) ? val : null;
  } catch (e) { return null; }
}

async function attDeleteChat(chatId) {
  try {
    var keys = await attTx('readonly', function (store) { return store.getAllKeys(); });
    var mine = (keys || []).filter(function (k) { return String(k).indexOf(chatId + '|') === 0; });
    for (var i = 0; i < mine.length; i++) {
      await attTx('readwrite', function (store) { store.delete(mine[i]); });
    }
  } catch (e) { }
}

/* بنرجّع مرفقات آخر رسالة فيها مرفقات، عشان الأسئلة الجديدة تلاقيها */
async function chatRestoreAtts() {
  var c = chatCurrent();
  if (!c) return;
  var idx = -1;
  for (var i = c.msgs.length - 1; i >= 0; i--) {
    if (c.msgs[i].att && c.msgs[i].att.length) { idx = i; break; }
  }
  if (idx < 0) { chatLastFiles = null; return; }
  var files = await attLoadLast(c.id);
  chatLastFiles = files && files.length ? files : null;
  if (!chatLastFiles) {
    /* المرفق مش موجود (مساحة المتصفح اتمسحت أو المحادثة قديمة) */
    setChatStatus('مرفقات المحادثة دي مش محفوظة على الجهاز — لو محتاج تسأل عنها تاني ارفعها من جديد.', 'err');
  }
}

/* ---------- قايمة المحادثات ---------- */
function chatListToggle(open) {
  var wrap = $('chatListWrap');
  if (!wrap) return;
  wrap.hidden = !open;
  $('chatPanel').classList.toggle('is-list', !!open);
  if (open) chatRenderList();
}

function chatRenderList() {
  var box = $('chatListRows');
  if (!box) return;
  box.innerHTML = '';
  var rows = CHATS.list.filter(function (c) { return c.msgs.length; });
  rows.sort(function (a, b) {
    return String(b.updatedAt || b.at).localeCompare(String(a.updatedAt || a.at));
  });
  if (!rows.length) {
    var empty = document.createElement('p');
    empty.className = 'chat-list-empty';
    empty.textContent = 'مفيش محادثات محفوظة لسه. ابدأ محادثة جديدة وابعت أول سؤال.';
    box.appendChild(empty);
    return;
  }
  rows.forEach(function (c) {
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'chat-list-row' + (c.id === CHATS.curId ? ' is-on' : '');
    var main = document.createElement('span');
    main.className = 'chat-list-main';
    var t = document.createElement('b');
    t.className = 'chat-list-title';
    t.textContent = chatTitleOf(c);
    var meta = document.createElement('span');
    meta.className = 'chat-list-meta';
    meta.textContent = (c.mode === 'general' ? '🌐 ' : '') + chatDateOf(c) + ' · ' + arDigits(c.msgs.length) + ' رسالة' +
      (c.msgs.some(function (m) { return m.att && m.att.length; }) ? ' · 📎' : '');
    main.appendChild(t);
    main.appendChild(meta);
    row.appendChild(main);
    row.addEventListener('click', function () { chatOpenChat(c.id); });

    var del = document.createElement('span');
    del.className = 'chat-list-del';
    del.setAttribute('role', 'button');
    del.setAttribute('aria-label', 'امسح المحادثة');
    del.textContent = '✕';
    del.addEventListener('click', function (ev) {
      ev.stopPropagation();
      chatDeleteChat(c.id);
    });
    row.appendChild(del);
    box.appendChild(row);
  });
}

function chatOpenChat(id) {
  var c = null;
  for (var i = 0; i < CHATS.list.length; i++) if (CHATS.list[i].id === id) c = { chat: CHATS.list[i] };
  if (!c) return;
  CHATS.curId = id;
  chatMsgs = c.chat.msgs;
  chatLastFiles = null;
  chatShared = null;
  chatNewArmed = false;
  $('chatShareBox').hidden = true;
  setChatStatus('');
  $('chatRetryWrap').hidden = true;
  if (typeof chatVoiceStop === 'function') chatVoiceStop();
  chatListToggle(false);
  chatSave();
  chatListToggle(false);
  chatRender();
  chatRestoreAtts();
}

function chatDeleteChat(id) {
  CHATS.list = CHATS.list.filter(function (c) { return c.id !== id; });
  attDeleteChat(id);
  if (!CHATS.list.length) {
    CHATS.list.push({ id: chatUid(), at: new Date().toISOString(), updatedAt: new Date().toISOString(), msgs: [] });
  }
  if (CHATS.curId === id) {
    var first = CHATS.list[0];
    CHATS.curId = first.id;
    chatMsgs = first.msgs;
    chatLastFiles = null;
  }
  chatSave();
  chatRenderList();
  chatRender();
}

function b64urlFromBytes(bytes) {
  var bin = '';
  var chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64url(s) {
  var b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  var bin = atob(b);
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function chatEncode(obj) {
  var bytes = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream !== 'undefined') {
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      var packed = new Uint8Array(await new Response(stream).arrayBuffer());
      return '1' + b64urlFromBytes(packed);
    } catch (e) { /* من غير ضغط */ }
  }
  return '0' + b64urlFromBytes(bytes);
}

async function chatDecode(code) {
  var flag = String(code || '').charAt(0);
  var body = String(code || '').slice(1);
  if (!body) throw new Error('لينك الشات فاضي.');
  var bytes = bytesFromB64url(body);
  if (flag === '1') {
    if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح ده مش بيفك لينك الشات.');
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    var buf = await new Response(stream).arrayBuffer();
    return JSON.parse(new TextDecoder().decode(new Uint8Array(buf)));
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function chatShareParam() {
  var h = location.hash || '';
  var i = h.indexOf('?');
  if (i < 0) return '';
  var m = /(?:^|&)s=([^&]*)/.exec(h.slice(i + 1));
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
}

function chatShareUrl(code) {
  return location.origin + location.pathname + '#/chat?s=' + code;
}

/* ---------- فتح وقفل الشات كـ bottom sheet ---------- */
function chatSheetIsOpen() {
  var sheet = $('chatSheet');
  return !!sheet && !sheet.hidden;
}

function openChatSheet() {
  var sheet = $('chatSheet');
  if (!sheet || !sheet.hidden) return;
  sheet.hidden = false;
  document.body.classList.add('chat-open');
  chatRender();
  setTimeout(function () {
    var input = $('chatInput');
    if (input && !chatShared) { try { input.focus({ preventScroll: true }); } catch (e) { } }
  }, 260);
}

function closeChatSheet() {
  var sheet = $('chatSheet');
  if (!sheet || sheet.hidden) return;
  if (typeof chatVoiceStop === 'function') chatVoiceStop();
  chatListToggle(false);
  sheet.hidden = true;
  document.body.classList.remove('chat-open');
  $('chatShareBox').hidden = true;
  var input = $('chatInput');
  if (input) input.blur();
}

/* القفل بالزر أو بالضغط بره */
function requestCloseChatSheet() {
  var fromRoute = NAV.cur === 'chat';
  closeChatSheet();
  if (fromRoute) {
    if (history.state && history.state.inApp && history.length > 1) history.back();
    else navGo('home');
    return;
  }
  if (history.state && history.state.sheet === 'chat') history.back();
}


/* ---------- الشات يرد بصوت (نفس محرّك الصوت بتاع الملخص) ---------- */
var CHATVOICE = { auto: false, key: null, rate: 1 };

function chatVoiceSave() {
  try { localStorage.setItem('notes-app.chat.voice', CHATVOICE.auto ? '1' : '0'); } catch (e) { }
}

function chatVoiceLoad() {
  var v = null;
  try { v = localStorage.getItem('notes-app.chat.voice'); } catch (e) { v = null; }
  CHATVOICE.auto = v === '1';
}

function chatVoiceStop() {
  if (CHATVOICE.key === null) return;
  CHATVOICE.key = null;
  try { window.speechSynthesis.cancel(); } catch (e) { }
}

function chatVoiceToggleUi() {
  var b = $('chatVoiceToggle');
  if (!b) return;
  b.textContent = CHATVOICE.auto ? '🔊 ردود صوتية: مفتوحة' : '🔈 ردود صوتية: مقفولة';
  b.classList.toggle('is-on', CHATVOICE.auto);
}

function chatVoiceSpeak(text, key) {
  if (!voiceSupported) {
    setChatStatus('الصوت مش متاح على المتصفح ده.', 'err');
    return;
  }
  if (CHATVOICE.key === key) { chatVoiceStop(); chatRender(); return; }
  chatVoiceStop();
  var chunks = voiceSplit(text);
  if (!chunks.length) return;
  CHATVOICE.key = key;
  var i = 0;
  function next() {
    if (CHATVOICE.key !== key) return;
    if (i >= chunks.length) { CHATVOICE.key = null; chatRender(); return; }
    var u = new SpeechSynthesisUtterance(chunks[i++]);
    var v = voicePickVoice();
    if (v) u.voice = v;
    u.lang = v ? v.lang : 'ar-EG';
    u.rate = CHATVOICE.rate;
    u.onend = function () { if (CHATVOICE.key === key) next(); };
    u.onerror = function () { if (CHATVOICE.key === key) { CHATVOICE.key = null; chatRender(); } };
    try { window.speechSynthesis.speak(u); } catch (e) { CHATVOICE.key = null; }
  }
  next();
  chatRender();
}

function chatVoiceToggle() {
  CHATVOICE.auto = !CHATVOICE.auto;
  chatVoiceSave();
  chatVoiceToggleUi();
  if (!CHATVOICE.auto) chatVoiceStop();
  chatRender();
}


/* =====================================================================
   9-ز) «كمّل الشات» — شات جديد مربوط بنتيجة الأداة
   لما الأداة تخلص (امتحان، حل، ملخص، ضغط، PDF) بيظهر زرار «كمّل الشات»
   بيفتح محادثة جديدة ومعاها سياق النتيجة دي، والمساعد يبقى فاهم هو
   بيكمل من إيه. المحادثة بتتحفظ في «محادثاتي» زي أي محادثة تانية.
   ===================================================================== */
function chatStartFrom(label, text) {
  var ctxText = String(text || '').trim().slice(0, 7000);
  var chat = {
    id: chatUid(),
    at: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    msgs: [],
    mode: 'site',
    ctx: { label: label, text: ctxText }
  };
  CHATS.list.push(chat);
  CHATS.curId = chat.id;
  chatMsgs = chat.msgs;
  chatLastFiles = null;
  chatAtts = [];
  renderChatAtts();
  chatShared = null;
  chatNewArmed = false;
  $('chatShareBox').hidden = true;
  $('chatRetryWrap').hidden = true;
  chatSave();
  chatListToggle(false);
  if (!chatSheetIsOpen()) {
    history.pushState({ inApp: true, screen: NAV.cur, sheet: 'chat' }, '', navHash(NAV.cur));
    openChatSheet();
  } else {
    chatRender();
  }
  setChatStatus('');
  var log = $('chatLog');
  if (log) log.scrollTop = 0;
  setTimeout(function () {
    var input = $('chatInput');
    if (input) { try { input.focus({ preventScroll: true }); } catch (e) { } }
  }, 300);
}

/* نصوص السياق لكل أداة */
function examContextText() {
  if (!examQs.length) return '';
  var lines = ['ده امتحان عملته في التطبيق (' + (examTitle || 'امتحان على المنهج') + ') وعدد أسئلته ' + examQs.length + ':'];
  examQs.forEach(function (q, i) {
    var n = arDigits(i + 1);
    if (q.options && q.options.length) {
      lines.push(n + ') ' + q.q);
      q.options.forEach(function (o, k) { lines.push('   ' + ['أ', 'ب', 'ج', 'د', 'هـ'][k] + '. ' + o); });
      if (examGraded) {
        if (q.correct) lines.push('   الإجابة الصح: ' + q.correct);
        if (examPicks[i] != null && examPicks[i] !== '') lines.push('   إجابتي: ' + examPicks[i]);
      }
    } else {
      lines.push(n + ') ' + q.q);
      if (examGraded) {
        if (q.answer) lines.push('   الإجابة النموذجية: ' + q.answer);
        if (examPicks[i]) lines.push('   إجابتي: ' + examPicks[i]);
      }
    }
  });
  return lines.join('\n');
}

function solveContextText() {
  if (!solveAnswers.length) return '';
  var lines = ['ده حل امتحان عملته في التطبيق، وفيه ' + solveAnswers.length + ' سؤال:'];
  solveAnswers.forEach(function (a, i) {
    lines.push(arDigits(i + 1) + ') ' + a.q);
    lines.push('   الإجابة: ' + a.a);
    if (a.why) lines.push('   السبب: ' + a.why);
  });
  return lines.join('\n');
}

function sumContextText() {
  return voiceText ? ('ده ملخص المنهج اللي التطبيق عمله:\n' + voiceText) : '';
}

function zipContextText() {
  var box = $('zipResult');
  if (!zipPick || !box || box.hidden) return '';
  return 'ده ملف PDF ضغطته في التطبيق.\nاسم الملف: ' + zipPick.name +
    '\nالحجم الأصلي: ' + fmtSize(zipPick.size) +
    '\nعدد الصفحات: ' + arDigits(zipPick.pages || 0) +
    '\nنتيجة الضغط: ' + String(box.innerText || '').replace(/\n+/g, ' — ').slice(0, 400);
}

function buildContextText() {
  if (!items || !items.length) return '';
  return 'ده ملف PDF عملته من ' + arDigits(items.length) + ' صفحة/صورة في التطبيق (' +
    (mode === 'color' ? 'ألوان أصلية' : 'أبيض وأسود نضيف') + ').';
}

/* ---------- رسم الشات ---------- */
function setChatStatus(msg, kind) {
  var el = $('chatStatus');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function chatBubble(role, text, key, att) {
  var row = document.createElement('div');
  row.className = 'chat-row ' + (role === 'u' ? 'is-me' : 'is-bot');
  var b = document.createElement('div');
  b.className = 'chat-bubble';
  b.textContent = text;
  if (att && att.length) {
    var box = document.createElement('div');
    box.className = 'chat-bubble-att';
    att.forEach(function (a) {
      var chip = document.createElement('span');
      chip.className = 'chat-att-chip';
      chip.textContent = (a.k === 'pdf' ? '📄 ' : '🖼️ ') + a.n;
      box.appendChild(chip);
    });
    b.appendChild(box);
  }
  row.appendChild(b);

  /* كل رد من المساعد جنبه زرار يسمعه */
  if (role === 'a' && voiceSupported) {
    var sp = document.createElement('button');
    sp.type = 'button';
    sp.className = 'chat-say' + (CHATVOICE.key === key ? ' is-on' : '');
    sp.setAttribute('aria-label', 'اسمع الرد');
    sp.textContent = CHATVOICE.key === key ? '⏸' : '🔊';
    sp.addEventListener('click', function () { chatVoiceSpeak(text, key); });
    row.appendChild(sp);
  }
  return row;
}

function chatRender() {
  var log = $('chatLog');
  log.innerHTML = '';

  var curChat = (!chatShared && chatCurrent()) ? chatCurrent() : null;
  var curCtx = curChat ? curChat.ctx : null;
  var badge = $('chatModeBadge');
  if (badge) {
    var gm = curChat && curChat.mode === 'general';
    badge.textContent = gm ? '🌐 شات عام' : '🎓 مساعد الموقع';
    badge.classList.toggle('is-general', !!gm);
  }
  var toolsRow = $('chatTools');
  if (toolsRow) toolsRow.hidden = !!(curChat && curChat.mode === 'general') || !!chatShared;
  var inp = $('chatInput');
  if (inp) {
    inp.placeholder = (curChat && curChat.mode === 'general')
      ? 'اسأل في أي حاجة…'
      : 'اكتب سؤالك… (الموقع والمنهج)';
  }
  if (curCtx && curCtx.label) {
    var banner = document.createElement('div');
    banner.className = 'chat-ctx';
    var bt = document.createElement('b');
    bt.textContent = '💬 مكمّل من: ' + curCtx.label;
    var bs = document.createElement('span');
    bs.textContent = 'المساعد شايف نتيجة الأداة دي، فتقدر تسأله فيها على طول.';
    banner.appendChild(bt); banner.appendChild(bs);
    log.appendChild(banner);
  }

  var list = chatShared ? chatShared.m : chatMsgs;
  list.forEach(function (m, i) {
    var key = (chatShared ? 's' : 'm') + i;
    log.appendChild(chatBubble(m.r, m.t, key, m.att));
  });

  if (chatBusy) {
    var typing = document.createElement('div');
    typing.className = 'chat-row is-bot';
    var t = document.createElement('div');
    t.className = 'chat-bubble chat-typing';
    t.textContent = 'بيكتب…';
    typing.appendChild(t);
    log.appendChild(typing);
  }

  var empty = !list.length && !chatBusy;
  $('chatSuggest').hidden = !empty || !!chatShared;
  $('chatCompose').hidden = !!chatShared;
  $('chatShared').hidden = !chatShared;
  $('chatShareBtn').hidden = !!chatShared;
  $('chatShareBtn').disabled = !chatMsgs.length;
  $('chatNewBtn').disabled = false;
  if ($('chatListBtn')) $('chatListBtn').textContent = 'محادثاتي (' + arDigits(CHATS.list.filter(function (c) { return c.msgs.length; }).length) + ')';

  log.scrollTop = log.scrollHeight;
}

/* ---------- إرسال ---------- */
function chatErrorText(response, data) {
  var code = (data && data.code) || '';
  if (code === 'limit' || response.status === 429) {
    return 'الحد المجاني اليومي للمساعد خلص. بترجع تاني بكرة — الشات بتاعك محفوظ هنا.';
  }
  if (code === 'not_configured') return 'خدمة المساعد مش متظبّطة على السيرفر لسه.';
  return (data && data.message) || 'حصلت مشكلة وانا بجيب الرد. جرّب تاني.';
}

async function chatAsk() {
  if (chatBusy || !chatMsgs.length) return;
  chatBusy = true;
  chatRetryable = false;
  $('chatRetryWrap').hidden = true;
  setChatStatus('');
  chatRender();

  var history = chatMsgs.slice(-CHAT.maxSend).map(function (m) {
    return { role: m.r === 'u' ? 'user' : 'model', text: m.t };
  });

  try {
    var res;
    try {
      res = await fetch(CHAT.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify((function () {
          var cur = chatCurrent();
          var payload = { messages: history };
          if (chatLastFiles && chatLastFiles.length) {
            payload.files = chatLastFiles.map(function (f) { return { mime: f.mime, data: f.data, name: f.name }; });
          }
          if (cur && cur.ctx && cur.ctx.text) payload.context = cur.ctx.text;
          payload.mode = (cur && cur.mode === 'general') ? 'general' : 'site';
          return payload;
        })())
      });
    } catch (e) {
      throw new Error('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
    }
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok !== true) throw new Error(chatErrorText(res, data));
    var reply = String(data.reply || '').trim();
    if (!reply) throw new Error('وصل رد فاضي. جرّب تاني.');
    chatMsgs.push({ r: 'a', t: reply, at: new Date().toISOString() });
    chatSave();
    if (CHATVOICE.auto) chatVoiceSpeak(reply, 'm' + (chatMsgs.length - 1));
  } catch (err) {
    console.error(err);
    setChatStatus((err && err.message) ? err.message : 'حصلت مشكلة. جرّب تاني.', 'err');
    chatRetryable = true;
    $('chatRetryWrap').hidden = false;
  }

  chatBusy = false;
  chatRender();
}

async function chatSendNow() {
  if (chatBusy) return;
  if (chatShared) {
    setChatStatus('ده شات مشترك للقراءة. ابدأ شات جديد عندك عشان تسأل.', 'err');
    return;
  }
  var input = $('chatInput');
  var text = String(input.value || '').trim();
  if (!text && chatAtts.length) {
    text = chatAtts.length === 1
      ? 'اقرا الملف المرفق ده ولخّصلي أهم اللي فيه، وبعدين اسألني لو محتاج توضيح.'
      : 'اقرا الملفات المرفقة دي (' + arDigits(chatAtts.length) + ' ملفات) وجاوب على كل ملف لوحده بالترتيب، ومتسيبش أي ملف من غير إجابة.';
  }
  if (!text) return;
  if (text.length > CHAT.maxInput) {
    setChatStatus('الرسالة طويلة قوي — ' + arDigits(CHAT.maxInput) + ' حرف كحد أقصى.', 'err');
    return;
  }
  var files = [];
  if (chatAtts.length) {
    try {
      files = await chatAttsPayload();
    } catch (e) {
      setChatStatus('مش قادر أقرا المرفق. جرّب ملف تاني.', 'err');
      return;
    }
  }
  input.value = '';
  input.style.height = 'auto';
  var msg = { r: 'u', t: text, at: new Date().toISOString() };
  if (chatAtts.length) {
    msg.att = chatAtts.map(function (a) { return { n: a.file.name, k: a.kind }; });
    chatLastFiles = files;
  }
  chatMsgs.push(msg);
  if (chatAtts.length) attSave(CHATS.curId, chatMsgs.length - 1, files);
  chatAtts = [];
  renderChatAtts();
  chatSave();
  await chatAsk();
}

/* ---------- الشير ---------- */
async function chatBuildShare() {
  if (!chatMsgs.length) return null;
  var payload = {
    v: 1,
    m: chatMsgs.slice(-CHAT.shareMaxMsgs).map(function (m) { return [m.r, m.t]; })
  };
  var code = '';
  var link = '';
  for (var guard = 0; guard < 8; guard++) {
    code = await chatEncode(payload);
    link = chatShareUrl(code);
    if (link.length <= CHAT.shareMaxChars || payload.m.length <= 2) break;
    payload.m = payload.m.slice(-Math.max(2, Math.floor(payload.m.length * 0.65)));
  }
  return { link: link, count: payload.m.length, total: chatMsgs.length };
}

async function chatShareNow() {
  if (!chatMsgs.length) { setChatStatus('مفيش رسايل تتشير لسه.', 'err'); return; }
  var box = $('chatShareBox');
  try {
    var out = await chatBuildShare();
    if (!out) return;
    $('chatShareLink').value = out.link;
    var info = 'اللينك فيه ' + arDigits(out.count) + ' رسالة';
    if (out.count < out.total) info += ' من أصل ' + arDigits(out.total) + ' (آخر الرسايل) عشان اللينك ميطلعش طويل قوي';
    info += '. لو الشات طويل جدًا، ابدأ شات جديد وانتقل للموضوع اللي عايز تشيره.';
    $('chatShareInfo').textContent = info;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (navigator.share) $('chatNativeShareBtn').hidden = false;
    setChatStatus('');
  } catch (err) {
    console.error(err);
    setChatStatus('مش قادر أعمل لينك للشات. جرّب تاني.', 'err');
  }
}

async function chatCopyLink() {
  var ta = $('chatShareLink');
  var link = ta.value;
  if (!link) return;
  var ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(link);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (!ok) {
    try {
      ta.removeAttribute('readonly');
      ta.select();
      ta.setSelectionRange(0, link.length);
      ok = document.execCommand('copy');
      ta.setAttribute('readonly', 'readonly');
    } catch (e) { ok = false; }
  }
  setChatStatus(ok ? 'اتنسخ ✓ ابعت اللينك لأي حد.' : 'مش قادر أنسخ تلقائيًا — اضغط على اللينك وانسخه بإيدك.', ok ? 'ok' : 'err');
}

async function chatNativeShare() {
  var link = $('chatShareLink').value;
  if (!link || !navigator.share) return;
  try {
    await navigator.share({ title: 'شات مذاكرة', text: 'شات مذاكرة من تطبيق مذكراتي', url: link });
  } catch (e) { /* المستخدم قفل نافذة الشير */ }
}

function chatStartNew(mode) {
  mode = mode === 'general' ? 'general' : 'site';
  /* شات جديد = محادثة جديدة في القايمة، والقديمة بتفضل محفوظة */
  var cur = chatCurrent();
  var curMode = cur && cur.mode === 'general' ? 'general' : 'site';
  if (cur && !cur.msgs.length && !cur.ctx && curMode === mode) {
    chatListToggle(false);
    chatRender();
    return;
  }
  var chat = { id: chatUid(), at: new Date().toISOString(), updatedAt: new Date().toISOString(), msgs: [], mode: mode };
  CHATS.list.push(chat);
  CHATS.curId = chat.id;
  chatMsgs = chat.msgs;
  chatLastFiles = null;
  chatAtts = [];
  renderChatAtts();
  chatShared = null;
  chatNewArmed = false;
  $('chatShareBox').hidden = true;
  setChatStatus('');
  $('chatRetryWrap').hidden = true;
  if (typeof chatVoiceStop === 'function') chatVoiceStop();
  chatSave();
  chatListToggle(false);
  if (NAV.cur === 'chat') history.replaceState({ inApp: true, screen: 'chat' }, '', '#/chat');
  if (!chatSheetIsOpen()) {
    history.pushState({ inApp: true, screen: NAV.cur, sheet: 'chat' }, '', navHash(NAV.cur));
    openChatSheet();
  } else {
    chatRender();
  }
}

/* ---------- فتح شات مشترك من لينك ---------- */
async function chatOpenSharedFromHash() {
  var code = chatShareParam();
  if (!code) {
    if (chatShared) { chatShared = null; chatRender(); }
    return;
  }
  try {
    var data = await chatDecode(code);
    var list = data && Array.isArray(data.m) ? data.m : [];
    var msgs = list.map(function (m) {
      return { r: (m && m[0]) === 'a' ? 'a' : 'u', t: String((m && m[1]) || '') };
    }).filter(function (m) { return m.t; });
    if (!msgs.length) throw new Error('الشات المشترك فاضي.');
    chatShared = { m: msgs };
    chatListToggle(false);
    setChatStatus('');
  } catch (err) {
    console.error(err);
    chatShared = null;
    setChatStatus('لينك الشات مش مقروء. اتأكد إن اللينك اتنسخ كامل وجرّب تاني.', 'err');
  }
  chatRender();
}

/* =====================================================================
   9-د) حل امتحان جاهز
   المستخدم بيرفع ورقة الامتحان (PDF أو صور) واختياري معاها المنهج،
   والصفحة بتبعتهم للـWorker اللي بيخلي چيميناي يحل الأسئلة ويرجّعها
   مرتّبة. مفيش توليد امتحان جديد هنا — إجابات على اللي في الملف بس.
   ===================================================================== */
var SOLVE = {
  endpoint: 'https://notes-summary.abdallahawd4.workers.dev/solve',
  maxMB: 60,
  maxFiles: 20
};
var SOLVE_MAX_INPUT_BYTES = SOLVE.maxMB * SUM_MIB;

var solveExamFiles = [];   /* {file, kind:'pdf'|'image'} */
var solveCtxFiles = [];    /* ملفات المنهج (اختياري) */
var solveBusy = false;
var solveAnswers = [];

function setSolveStatus(msg, kind) {
  var el = $('solveStatus');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function solveTotalBytes(list) {
  return list.reduce(function (n, f) { return n + f.file.size; }, 0);
}

function renderSolveFiles() {
  [['solveList', solveExamFiles], ['solveCtxList', solveCtxFiles]].forEach(function (pair) {
    var ul = $(pair[0]);
    var list = pair[1];
    ul.innerHTML = '';
    ul.hidden = list.length === 0;
    list.forEach(function (f, i) {
      var li = document.createElement('li');
      var ic = document.createElement('span');
      ic.className = 's-ico';
      ic.textContent = f.kind === 'pdf' ? '📄' : '🖼️';
      var nm = document.createElement('span');
      nm.className = 's-name';
      nm.textContent = f.file.name;
      var sz = document.createElement('span');
      sz.className = 's-size';
      sz.textContent = fmtSize(f.file.size);
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 's-x';
      x.textContent = '✕';
      x.setAttribute('aria-label', 'شيل ' + f.file.name);
      x.addEventListener('click', function () {
        list.splice(i, 1);
        renderSolveFiles();
      });
      li.appendChild(ic); li.appendChild(nm); li.appendChild(sz); li.appendChild(x);
      ul.appendChild(li);
    });
  });
  var btn = $('solveBtn');
  btn.disabled = !solveExamFiles.length || solveBusy;
  btn.textContent = solveBusy ? 'بنحل…' : 'حلّ الامتحان';
}

function addSolveFiles(fileList, target) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length || solveBusy) return;
  var list = target === 'ctx' ? solveCtxFiles : solveExamFiles;
  var other = target === 'ctx' ? solveExamFiles : solveCtxFiles;
  var total = solveTotalBytes(list) + solveTotalBytes(other);
  var msg = '';
  files.forEach(function (f) {
    var isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    var isImg = /^image\//i.test(f.type);
    if (!isPdf && !isImg) { msg = '"' + f.name + '" مش PDF ولا صورة.'; return; }
    if (list.length + other.length >= SOLVE.maxFiles) { msg = 'عدد الملفات وصل الحد (' + SOLVE.maxFiles + ').'; return; }
    if (total + f.size > SOLVE_MAX_INPUT_BYTES) { msg = 'الحجم الإجمالي أكبر من ' + SOLVE.maxMB + ' ميجا.'; return; }
    total += f.size;
    list.push({ file: f, kind: isPdf ? 'pdf' : 'image' });
  });
  renderSolveFiles();
  setSolveStatus(msg, msg ? 'err' : '');
}

function solveErrorText(response, data) {
  var code = (data && data.code) || '';
  if (code === 'limit' || response.status === 429) {
    return 'الحد المجاني اليومي خلص النهاردة. بترجع تاني بكرة — الملفات لسه هنا.';
  }
  if (code === 'too_big' || response.status === 413) {
    return 'الملفات كبيرة على الإرسال. قلّل عدد الصور أو قسّم الـPDF.';
  }
  if (code === 'not_configured') return 'خدمة الحل مش متظبّطة على السيرفر لسه.';
  return (data && data.message) || 'حصلت مشكلة وانا بحل الامتحان. جرّب تاني.';
}

async function requestSolve(items, contextItems) {
  var payload = { files: [], context: [], focus: noteGet('solve') };
  for (var i = 0; i < items.length; i++) {
    payload.files.push({ mime: items[i].mime, data: await fileToBase64(items[i].blob) });
  }
  for (var j = 0; j < (contextItems || []).length; j++) {
    payload.context.push({ mime: contextItems[j].mime, data: await fileToBase64(contextItems[j].blob) });
  }
  var res;
  try {
    res = await fetch(SOLVE.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    throw new Error('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
  }
  var data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok || !data || data.ok !== true) throw new Error(solveErrorText(res, data));
  return data.solved || { title: '', answers: [], note: '' };
}

/* بنجهّز الملفات في دفعات (نفس حد الإرسال الآمن بتاع التلخيص) */
async function solveBatches(list) {
  var batches = [];
  var cur = [];
  var curBytes = 0;
  function flush() {
    if (cur.length) { batches.push(cur); cur = []; curBytes = 0; }
  }
  for (var i = 0; i < list.length; i++) {
    var sel = list[i];
    if (sel.kind === 'pdf' && sel.file.size > SUM_CHUNK_BYTES) {
      await flush();
      await forEachPdfChunk(sel.file, async function (blob) {
        batches.push([{ blob: blob, mime: 'application/pdf' }]);
      });
      continue;
    }
    var blob = sel.file;
    var mime = 'application/pdf';
    if (sel.kind === 'image') {
      blob = await reencode(sel.file, 1600, 0.8);
      mime = 'image/jpeg';
    }
    if (blob.size > SUM_CHUNK_BYTES) throw new Error('صورة أو صفحة كبيرة قوي على الإرسال. جرّب ملف أصغر.');
    if (curBytes + blob.size > SUM_CHUNK_BYTES) flush();
    cur.push({ blob: blob, mime: mime });
    curBytes += blob.size;
  }
  flush();
  return batches;
}

function renderSolveAnswers(title, answers, note) {
  if ($('solveAskBtn')) $('solveAskBtn').hidden = !(answers && answers.length);
  var wrap = $('solveResult');
  wrap.innerHTML = '';
  if (!answers.length) { wrap.hidden = true; return; }

  var h = document.createElement('h3');
  h.className = 'exam-title';
  h.textContent = title || 'حل الامتحان';
  wrap.appendChild(h);

  answers.forEach(function (a, i) {
    var art = document.createElement('article');
    art.className = 'ex-q';

    var q = document.createElement('p');
    q.className = 'ex-qtext';
    var num = document.createElement('span');
    num.className = 'ex-num';
    num.textContent = arDigits(i + 1);
    var ql = document.createElement('span');
    ql.className = 'ex-qlabel';
    ql.textContent = a.q;
    q.appendChild(num); q.appendChild(ql);
    art.appendChild(q);

    var ans = document.createElement('div');
    ans.className = 'ex-answer';
    ans.textContent = a.a;
    art.appendChild(ans);

    if (a.why) {
      var why = document.createElement('div');
      why.className = 'ex-why';
      why.textContent = a.why;
      art.appendChild(why);
    }
    wrap.appendChild(art);
  });

  if (note) {
    var n = document.createElement('p');
    n.className = 'sum-focus-hint';
    n.textContent = 'ملاحظة: ' + note;
    wrap.appendChild(n);
  }
  wrap.hidden = false;
}

async function solveNow() {
  if (solveBusy || !solveExamFiles.length) return;
  solveBusy = true;
  solveAnswers = [];
  $('solveResult').hidden = true;
  $('solveResult').innerHTML = '';
  renderSolveFiles();
  setSolveStatus('');

  try {
    var batches = await solveBatches(solveExamFiles);
    if (!batches.length) throw new Error('مفيش ملفات جاهزة للإرسال.');

    var ctxItems = [];
    if (solveCtxFiles.length) {
      var ctxBatches = await solveBatches(solveCtxFiles);
      ctxBatches.forEach(function (b) { ctxItems = ctxItems.concat(b); });
    }

    var all = [];
    var title = '';
    var note = '';
    for (var i = 0; i < batches.length; i++) {
      showOverlay(batches.length > 1
        ? 'بنحل الامتحان (الجزء ' + arDigits(i + 1) + ' من ' + arDigits(batches.length) + ')…'
        : 'بنحل الامتحان…');
      await nextFrame();
      var got = await requestSolve(batches[i], i === 0 ? ctxItems : []);
      if (!title && got.title) title = got.title;
      if (!note && got.note) note = got.note;
      all = all.concat(got.answers || []);
      await nextFrame();
    }

    if (!all.length) throw new Error('مفيش إجابات رجعت. جرّب ملف تاني.');
    solveAnswers = all;
    renderSolveAnswers(title, all, note);
    setSolveStatus('تم ✓ ' + arDigits(all.length) + ' سؤال اتجاوبوا.' + (ctxItems.length ? '' : ' (الإجابات من غير المنهج — ضيفه لو عايزها مطابقة للمادة)'), 'ok');
    $('solveResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    console.error(err);
    setSolveStatus((err && err.message) ? err.message : 'حصلت مشكلة. جرّب تاني.', 'err');
  }

  hideOverlay();
  solveBusy = false;
  renderSolveFiles();
}

/* =====================================================================
   9-هـ) اسمع الملخص بالصوت
   بنستخدم Web Speech API اللي جوه المتصفح (speechSynthesis) — مفيش
   سيرفر ومفيش مفتاح ومفيش تكلفة. النص بيتقسم لجمل قصيرة لأن سفاري
   وأندرويد بيقطعوا النطق الطويل، وبنقراها ورا بعض.
   ===================================================================== */
var VOICE = {
  rate: 1,
  maxChunk: 180      /* أقصى طول للجملة الواحدة قبل التقسيم */
};

var voiceText = '';        /* نص الملخص الجاهز للقراءة */
var voiceChunks = [];      /* جمل مقسومة */
var voiceIndex = 0;
var voiceState = 'idle';   /* idle | playing | paused */
var voiceSpeed = 1;
var voiceSupported = (typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window);
var voiceWarned = false;

function voicePickVoice() {
  if (!voiceSupported) return null;
  var voices = window.speechSynthesis.getVoices() || [];
  var ar = voices.filter(function (v) { return /^ar/i.test(v.lang || ''); });
  if (!ar.length) return null;
  /* مصري الأول، وبعده أي عربي */
  var eg = ar.filter(function (v) { return /^ar[-_]EG/i.test(v.lang || '') || /egypt|مصر/i.test(v.name || ''); });
  return (eg[0] || ar[0]);
}

/* بنقسّم النص لجمل قصيرة على النقط والفقرات */
function voiceSplit(text) {
  var clean = String(text || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!clean) return [];
  var rough = clean.split(/(?<=[.!؟?؟])\s+|\n+/);
  var out = [];
  rough.forEach(function (part) {
    var p = part.trim();
    if (!p) return;
    while (p.length > VOICE.maxChunk) {
      var cut = p.lastIndexOf(' ', VOICE.maxChunk);
      if (cut < 40) cut = VOICE.maxChunk;
      out.push(p.slice(0, cut).trim());
      p = p.slice(cut).trim();
    }
    if (p) out.push(p);
  });
  return out;
}

function voiceInfo(msg) {
  var el = $('voiceInfo');
  if (el) el.textContent = msg || '';
}

function voiceSetButtons() {
  var play = $('voicePlay'), stop = $('voiceStop'), label = $('voicePlayLabel'), ico = play ? play.querySelector('.v-ico') : null;
  if (!play) return;
  if (voiceState === 'playing') {
    label.textContent = 'وقّف مؤقتًا';
    if (ico) ico.textContent = '⏸';
    stop.disabled = false;
  } else if (voiceState === 'paused') {
    label.textContent = 'كمّل';
    if (ico) ico.textContent = '▶';
    stop.disabled = false;
  } else {
    label.textContent = 'شغّل الصوت';
    if (ico) ico.textContent = '▶';
    stop.disabled = !voiceChunks.length;
  }
}

function voiceSpeakFrom(index) {
  if (!voiceSupported || index >= voiceChunks.length) {
    voiceFinish();
    return;
  }
  voiceIndex = index;
  var u = new SpeechSynthesisUtterance(voiceChunks[index]);
  var v = voicePickVoice();
  if (v) u.voice = v;
  u.lang = v ? v.lang : 'ar-EG';
  u.rate = voiceSpeed;
  u.pitch = 1;
  u.onend = function () {
    if (voiceState === 'playing') voiceSpeakFrom(voiceIndex + 1);
  };
  u.onerror = function (e) {
    if (e && (e.error === 'interrupted' || e.error === 'canceled')) return;
    voiceState = 'idle';
    voiceInfo('حصلت مشكلة في الصوت. جرّب تاني.');
    voiceSetButtons();
  };
  voiceInfo('بيقرا ' + arDigits(voiceIndex + 1) + ' من ' + arDigits(voiceChunks.length));
  try {
    window.speechSynthesis.speak(u);
  } catch (e) {
    /* بعض المتصفحات بترفض النطق لو مفيش صوت متسطّب */
    voiceState = 'idle';
    voiceInfo('الصوت مش متاح على المتصفح ده. نزّل صوت عربي من إعدادات الجهاز.');
    voiceSetButtons();
  }
}

function voicePlay() {
  if (!voiceSupported) return;
  if (!voiceChunks.length) return;
  if (voiceState === 'playing') {
    window.speechSynthesis.pause();
    voiceState = 'paused';
    voiceInfo('متوقف مؤقتًا');
    voiceSetButtons();
    return;
  }
  if (voiceState === 'paused') {
    window.speechSynthesis.resume();
    voiceState = 'playing';
    voiceInfo('بيقرا ' + arDigits(voiceIndex + 1) + ' من ' + arDigits(voiceChunks.length));
    voiceSetButtons();
    return;
  }
  voiceState = 'playing';
  voiceSetButtons();
  voiceSpeakFrom(0);
}

function voiceFinish() {
  voiceState = 'idle';
  voiceInfo('خلص ✓');
  voiceSetButtons();
}

function voiceStop() {
  if (!voiceSupported) return;
  try { window.speechSynthesis.cancel(); } catch (e) { }
  voiceState = 'idle';
  voiceIndex = 0;
  voiceInfo('');
  voiceSetButtons();
}

/* بنجهّز النص الجديد بعد ما الملخص يخلص */
function voiceLoad(text) {
  voiceStop();
  voiceText = String(text || '');
  if ($('sumAskBtn')) $('sumAskBtn').hidden = !voiceText.trim();
  voiceChunks = voiceSplit(voiceText);
  var box = $('sumVoice');
  if (!box) return;
  box.hidden = !voiceChunks.length;
  var note = $('voiceNote');
  if (!voiceSupported) {
    box.hidden = true;
    return;
  }
  var v = voicePickVoice();
  if (note) {
    note.textContent = v
      ? 'الصوت من المتصفح نفسه (' + (v.name || v.lang) + ') — مفيش رفع ولا سيرفر.'
      : 'متصفحك مفيهوش صوت عربي متسطّب. لو الصوت مش طالع، نزّل صوت عربي من إعدادات الجهاز أو جرّب كروم.';
  }
  voiceInfo('');
  voiceSetButtons();
}

/* =====================================================================
   9-و) رسالة صوتية في الشات
   بنسجّل من المايك بـ MediaRecorder، بنحوّل الصوت لـWAV (16 كيلو، مونو)
   عشان چيميناي يقراه، بنبعته للـWorker يفرّغه نص، وبعدين النص بيدخل
   الشات عادي ويتبعت للمساعد.
   ===================================================================== */
var REC = {
  endpoint: 'https://notes-summary.abdallahawd4.workers.dev/transcribe',
  maxSeconds: 60,
  targetRate: 16000
};

var recSupported = (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined');
var recState = 'idle';
var recStream = null;
var recRecorder = null;
var recChunks = [];
var recTimer = null;
var recStartedAt = 0;
var recMime = '';

function recSetStatus(msg, kind) {
  setChatStatus(msg || '', kind || '');
}

function recShowBar(show) {
  $('chatRec').hidden = !show;
  $('chatCompose').hidden = show || !!chatShared;
}

function recTick() {
  var secs = Math.min(REC.maxSeconds, Math.floor((Date.now() - recStartedAt) / 1000));
  $('chatRecTime').textContent = '٠:' + (secs < 10 ? '٠' : '') + arDigits(secs);
  if (secs >= REC.maxSeconds) recStopAndSend();
}

function recPickMime() {
  var options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/wav'];
  for (var i = 0; i < options.length; i++) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(options[i])) return options[i];
  }
  return '';
}

async function recStart() {
  if (recState !== 'idle' || chatBusy) return;
  if (chatShared) { recSetStatus('ده شات مشترك للقراءة بس.', 'err'); return; }
  if (!recSupported) {
    recSetStatus('المتصفح ده مش بيدعم تسجيل الصوت. اكتب سؤالك بدل كده.', 'err');
    return;
  }
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    recSetStatus(denied
      ? 'محتاج إذن المايك. من إعدادات المتصفح اسمح للموقع بالمايك وجرّب تاني.'
      : 'مش قادر أفتح المايك. اتأكد إنه مش مستخدم في تطبيق تاني.', 'err');
    return;
  }
  recMime = recPickMime();
  recChunks = [];
  try {
    recRecorder = recMime ? new MediaRecorder(recStream, { mimeType: recMime }) : new MediaRecorder(recStream);
  } catch (e) {
    recCleanup();
    recSetStatus('مش قادر أبدأ التسجيل على المتصفح ده.', 'err');
    return;
  }
  recRecorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) recChunks.push(ev.data); };
  recRecorder.onstop = function () { recHandleStop(); };
  recState = 'recording';
  recStartedAt = Date.now();
  recRecorder.start();
  recShowBar(true);
  recSetStatus('');
  $('chatRecTime').textContent = '٠:٠٠';
  recTimer = setInterval(recTick, 250);
}

function recCleanup() {
  if (recTimer) { clearInterval(recTimer); recTimer = null; }
  if (recStream) {
    recStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { } });
    recStream = null;
  }
}

function recCancel() {
  if (recState === 'recording' && recRecorder && recRecorder.state !== 'inactive') {
    recRecorder.onstop = function () { recCleanup(); recShowBar(false); recState = 'idle'; };
    try { recRecorder.stop(); } catch (e) { recCleanup(); recShowBar(false); recState = 'idle'; }
  } else {
    recCleanup();
    recShowBar(false);
    recState = 'idle';
  }
  recChunks = [];
}

function recStopAndSend() {
  if (recState !== 'recording' || !recRecorder) return;
  recState = 'sending';
  if (recTimer) { clearInterval(recTimer); recTimer = null; }
  try { recRecorder.stop(); } catch (e) { recHandleStop(); }
}

/* ---------- تحويل الصوت لـWAV ---------- */
function recEncodeWav(buffer, targetRate) {
  var src = buffer;
  var rate = src.sampleRate;
  var ch = src.numberOfChannels;
  var len = src.length;
  var outRate = targetRate || REC.targetRate;
  var ratio = rate / outRate;
  var outLen = Math.max(1, Math.floor(len / ratio));
  var mono = new Float32Array(outLen);
  var chans = [];
  for (var c = 0; c < ch; c++) chans.push(src.getChannelData(c));
  for (var i = 0; i < outLen; i++) {
    var pos = i * ratio;
    var idx = Math.floor(pos);
    var frac = pos - idx;
    var v = 0;
    for (var k = 0; k < ch; k++) {
      var a = chans[k][idx] || 0;
      var b = chans[k][idx + 1] || a;
      v += a + (b - a) * frac;
    }
    mono[i] = v / ch;
  }
  var bytes = outLen * 2;
  var ab = new ArrayBuffer(44 + bytes);
  var view = new DataView(ab);
  function str(off, s) { for (var j = 0; j < s.length; j++) view.setUint8(off + j, s.charCodeAt(j)); }
  str(0, 'RIFF'); view.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, outRate, true); view.setUint32(28, outRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, bytes, true);
  var off = 44;
  for (var s2 = 0; s2 < outLen; s2++) {
    var sample = Math.max(-1, Math.min(1, mono[s2]));
    view.setInt16(off, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
    off += 2;
  }
  return new Blob([ab], { type: 'audio/wav' });
}

function blobToBase64(blob) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () {
      var s = String(r.result || '');
      resolve(s.slice(s.indexOf(',') + 1));
    };
    r.onerror = function () { reject(new Error('مش قادر أقرا التسجيل')); };
    r.readAsDataURL(blob);
  });
}

async function recHandleStop() {
  var chunks = recChunks.slice();
  recChunks = [];
  recCleanup();
  recShowBar(false);
  if (!chunks.length) { recState = 'idle'; recSetStatus('التسجيل طلع فاضي. جرّب تاني.', 'err'); return; }

  recState = 'sending';
  setChatStatus('بنفرّغ الرسالة الصوتية…');
  chatRender();
  try {
    var blob = new Blob(chunks, { type: recMime || 'audio/webm' });
    var arr = await blob.arrayBuffer();
    var ctx = new (window.AudioContext || window.webkitAudioContext)();
    var decoded = await ctx.decodeAudioData(arr);
    var wav = recEncodeWav(decoded, REC.targetRate);
    try { ctx.close(); } catch (e) { }
    if (wav.size > 7.5 * 1024 * 1024) throw new Error('التسجيل طويل قوي. جرّب رسالة أقصر.');

    var b64 = await blobToBase64(wav);
    var res;
    try {
      res = await fetch(REC.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio: b64, mime: 'audio/wav' })
      });
    } catch (e) {
      throw new Error('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
    }
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok !== true) {
      var code = (data && data.code) || '';
      if (code === 'limit' || res.status === 429) throw new Error('الحد المجاني اليومي خلص. بترجع تاني بكرة.');
      throw new Error((data && data.message) || 'مش قادر أفرّغ التسجيل. جرّب تاني.');
    }

    var said = String(data.text || '').trim();
    if (!said) throw new Error('مفيش كلام اتفرّغ. جرّب تسجّل تاني.');
    recState = 'idle';
    setChatStatus('');
    chatMsgs.push({ r: 'u', t: said, at: new Date().toISOString(), voice: true });
    chatSave();
    chatRender();
    await chatAsk();
    return;
  } catch (err) {
    console.error(err);
    recSetStatus((err && err.message) ? err.message : 'حصلت مشكلة في الرسالة الصوتية.', 'err');
  }
  recState = 'idle';
  chatRender();
}


/* =====================================================================
   9-و) رسالة حرة مع كل أداة (اختياري)
   كل شاشة فيها خانة «رسالة» المستخدم يكتب فيها طلبه: «عايز الأسئلة
   بالعربي»، «ركّز على الفصل التاني»، «خلّيه صعب». النص بيتحفظ في
   المتصفح (localStorage) فبيرجع زي ما هو لو رجع للشاشة، وبيتبعت مع
   الملفات للـWorker اللي بيوجّه النتيجة بيه.
   في الضغط والصور الأداة محلية (مفيش موديل)، فبنفهم منها طلبين بس:
   أصغر/أوضح للضغط، وأبيض وأسود/ألوان للصور.
   ===================================================================== */
var NOTES = { prefix: 'notes-app.note.' };

function noteEl(name) {
  return document.querySelector('[data-note="' + name + '"]');
}

function noteGet(name) {
  var el = noteEl(name);
  return el ? String(el.value || '').trim() : '';
}

function noteSave(name, val) {
  try {
    if (val) localStorage.setItem(NOTES.prefix + name, val);
    else localStorage.removeItem(NOTES.prefix + name);
  } catch (e) { }
}

function noteLoadAll() {
  document.querySelectorAll('[data-note]').forEach(function (el) {
    var v = null;
    try { v = localStorage.getItem(NOTES.prefix + el.dataset.note); } catch (e) { v = null; }
    if (v) el.value = v;
  });
}

function noteBindAll() {
  document.querySelectorAll('[data-note]').forEach(function (el) {
    el.addEventListener('input', function () {
      noteSave(el.dataset.note, el.value.trim());
      if (el.dataset.note === 'zip') zipApplyNote();
      if (el.dataset.note === 'photo') photoApplyNote();
    });
    el.addEventListener('change', function () {
      if (el.dataset.note === 'zip') zipApplyNote();
      if (el.dataset.note === 'photo') photoApplyNote();
    });
  });
}

/* طلب الضغط: بنفهم «أصغر» و«أوضح» بس، وأي حاجة تانية بنسيبها على اختيار المستخدم */
function zipApplyNote() {
  var t = noteGet('zip');
  if (!t) return false;
  var small = /(اصغر|أصغر|صغير|صغّر|صغر|مساحة|وفر|اقل|أقل|اقوى|أقوى|قوي)/.test(t);
  var clear = /(اوضح|أوضح|وضوح|جودة|جودته|واضح|خفيف|مش مهم الحجم)/.test(t);
  var next = null;
  if (small && !clear) next = 'strong';
  else if (clear && !small) next = 'light';
  if (!next || next === zipLevel) return false;
  zipLevel = next;
  document.querySelectorAll('#s-zip [data-z]').forEach(function (b) {
    b.classList.toggle('is-on', b.dataset.z === zipLevel);
  });
  var hint = $('zipLevelHint');
  if (hint) hint.textContent = ZIPQ[zipLevel].note + ' (من رسالتك)';
  return true;
}

/* طلب الصور: بنفهم «أبيض وأسود» و«ألوان» بس */
function photoApplyNote() {
  var t = noteGet('photo');
  if (!t) return false;
  var color = /(الوان|ألوان|ملون|الوانه|كولور)/.test(t);
  var bw = /(ابيض|أبيض|اسود|أسود|رمادي|باهت)/.test(t);
  var next = null;
  if (color && !bw) next = 'color';
  else if (bw && !color) next = 'clean';
  if (!next || next === mode) return false;
  mode = next;
  document.querySelectorAll('#s-photo .mode-btn').forEach(function (b) {
    b.classList.toggle('is-on', b.dataset.mode === mode);
  });
  try { render(); } catch (e) { }
  return true;
}

/* ---------- مرفقات الشات (PDF وصور) ---------- */
var chatAtts = [];        /* المرفقات المختارة قبل الإرسال */
var chatLastFiles = null; /* مرفقات آخر رسالة، عشان أسئلة المتابعة */
var CHAT_ATT = { maxFiles: 6, maxEachBytes: 6 * 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 };

function chatAttSizeText(n) {
  return fmtSize(n);
}

function renderChatAtts() {
  var ul = $('chatAttList');
  if (!ul) return;
  ul.innerHTML = '';
  ul.hidden = chatAtts.length === 0;
  chatAtts.forEach(function (a, i) {
    var li = document.createElement('li');
    li.className = 'chat-att';
    var ic = document.createElement('span');
    ic.className = 'chat-att-ico';
    ic.textContent = a.kind === 'pdf' ? '📄' : '🖼️';
    var nm = document.createElement('span');
    nm.className = 'chat-att-name';
    nm.textContent = a.file.name;
    var sz = document.createElement('span');
    sz.className = 'chat-att-size';
    sz.textContent = chatAttSizeText(a.file.size);
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'chat-att-x';
    x.setAttribute('aria-label', 'شيل ' + a.file.name);
    x.textContent = '✕';
    x.addEventListener('click', function () {
      chatAtts.splice(i, 1);
      renderChatAtts();
    });
    li.appendChild(ic); li.appendChild(nm); li.appendChild(sz); li.appendChild(x);
    ul.appendChild(li);
  });
}

function addChatAtts(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return;
  var msg = '';
  var total = chatAtts.reduce(function (n, a) { return n + a.file.size; }, 0);
  files.forEach(function (f) {
    var isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    var isImg = /^image\//i.test(f.type);
    if (!isPdf && !isImg) { msg = '"' + f.name + '" مش PDF ولا صورة.'; return; }
    if (chatAtts.length >= CHAT_ATT.maxFiles) { msg = 'الحد ' + arDigits(CHAT_ATT.maxFiles) + ' ملفات مع الرسالة الواحدة.'; return; }
    if (isPdf && f.size > CHAT_ATT.maxEachBytes) { msg = 'الـPDF ده كبير (' + fmtSize(f.size) + '). خليه أقل من ٦ ميجا.'; return; }
    if (total + f.size > CHAT_ATT.maxTotalBytes) { msg = 'حجم المرفقات أكبر من ١٠ ميجا. شيل ملف أو صغّره.'; return; }
    total += f.size;
    chatAtts.push({ file: f, kind: isPdf ? 'pdf' : 'img' });
  });
  renderChatAtts();
  setChatStatus(msg, msg ? 'err' : '');
}

async function chatAttsPayload() {
  var out = [];
  for (var i = 0; i < chatAtts.length; i++) {
    var a = chatAtts[i];
    var blob = a.file;
    var mime = 'application/pdf';
    if (a.kind === 'img') {
      blob = await reencode(a.file, 1600, 0.8);
      mime = 'image/jpeg';
    }
    out.push({ mime: mime, data: await fileToBase64(blob), name: a.file.name, kind: a.kind });
  }
  return out;
}

/* =====================================================================
   10) الشاشات والتنقل
   الشاشة الأولى فيها زرار لكل خاصية، وكل خاصية ليها شاشتها.
   التنقل بالـhash (#/photo، #/files، #/sum، #/zip) عشان زرار الرجوع
   بتاع الموبايل يرجع للشاشة الأولى، ومش يخرج من التطبيق وهو جوه خاصية.
   ===================================================================== */
var NAV = {
  names: ['home', 'photo', 'files', 'sum', 'exam', 'solve', 'chat', 'zip'],
  titles: {
    home: 'مذكراتي',
    photo: 'صور ← PDF واحد',
    files: 'ملفات جوه نفس الـPDF',
    sum: 'لخّص المنهج',
    exam: 'امتحنّي على المنهج',
    solve: 'حلّ لي امتحان',
    chat: 'اسأل المساعد',
    zip: 'اضغط PDF'
  },
  cur: 'home'
};

function navHash(name) { return name === 'home' ? '#/' : '#/' + name; }

/* لينك الشاشة، مع الحفاظ على كود الشات المشترك لو موجود */
function navHashFor(name, share) {
  if (name === 'chat' && share) return '#/chat?s=' + encodeURIComponent(share);
  return navHash(name);
}

function navScreenFromHash() {
  var h = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  return NAV.names.indexOf(h) > -1 ? h : 'home';
}

/* نافذة أو شغل شغّال دلوقتي؟ الرجوع لازم يقفلها بدل ما يسيبه معلّقة */
function navBlockedByWork() {
  return !overlay.hidden;
}

/* الملفات والحجم وزرار الإنشاء بيتنقلوا بين شاشة الصور وشاشة الملفات،
   فالحالة واحدة ومفيش نسختين من القائمة. */
function navPlaceShared(name) {
  var block = $('builderShared');
  if (!block) return;
  var slot = document.querySelector('.shared-slot[data-slot="' + name + '"]');
  if (name !== 'photo' && name !== 'files') return;  /* سايبه مكانه */
  if (!slot) return;
  if (block.parentNode !== slot) slot.appendChild(block);
  block.hidden = false;

  var empty = $('emptyMsg');
  if (empty) {
    empty.innerHTML = name === 'files'
      ? 'مفيش ملفات لسه.<br>اختار PDF أو PowerPoint أو Word أو Excel من فوق.'
      : 'مفيش حاجة لسه.<br>صوّر الورقة أو ضيف صور من المعرض.';
  }
}

function navApply(name) {
  if (name !== 'sum' && voiceState !== 'idle') voiceStop();
  if (name === 'chat') {
    NAV.cur = 'chat';
    openChatSheet();
    return;
  }
  closeChatSheet();
  NAV.cur = name;
  NAV.names.forEach(function (n) {
    var el = document.getElementById('s-' + n);
    if (el) el.hidden = (n !== name);
  });
  document.body.setAttribute('data-screen', name);
  if (name === 'photo' || name === 'files') navPlaceShared(name);
  if (name === 'chat') chatOpenSharedFromHash();
  document.title = name === 'home'
    ? CONFIG.appName + ' — صور المحاضرات إلى PDF'
    : NAV.titles[name] + ' — ' + CONFIG.appName;
  /* أول الشاشة من فوق */
  window.scrollTo(0, 0);
}

function navGo(name) {
  if (NAV.names.indexOf(name) < 0) name = 'home';
  if (name === NAV.cur) { navApply(name); return; }
  history.pushState({ inApp: true, screen: name }, '', navHash(name));
  navApply(name);
}

/* الرجوع: نقفل أي حاجة مفتوحة الأول، وبعدين نرجع خطوة في تاريخ التطبيق */
function navBack() {
  if (chatSheetIsOpen()) { requestCloseChatSheet(); return; }
  if (cam) { closeCamera(); return; }
  if (ce) { closeCornerEditor(false); return; }
  if (navBlockedByWork()) return;   /* فيه شغل شغّال — منسيبش الشاشة في نصه */
  if (NAV.cur === 'home') { navApply('home'); return; }
  if (history.state && history.state.inApp && history.length > 1) history.back();
  else navGo('home');
}

function initNav() {
  var first = navScreenFromHash();
  var firstShare = first === 'chat' ? chatShareParam() : '';
  /* بنضمن إن تحت أي شاشة خاصية فيه دايمًا الشاشة الأولى،
     حتى لو التطبيق اتفتح على لينك لشاشة جوه. */
  history.replaceState({ inApp: true, screen: 'home' }, '', '#/');
  if (first !== 'home') history.pushState({ inApp: true, screen: first, share: firstShare }, '', navHashFor(first, firstShare));

  document.querySelectorAll('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.go === 'general') { chatStartNew('general'); return; }
      navGo(b.dataset.go);
    });
  });
  document.querySelectorAll('[data-back]').forEach(function (b) {
    b.addEventListener('click', navBack);
  });

  /* لو حد غيّر اللينك بإيده (#/zip مثلاً) أو رابط جوه الصفحة */
  window.addEventListener('hashchange', function () {
    var name = navScreenFromHash();
    var share = name === 'chat' ? chatShareParam() : '';
    if (name === NAV.cur && !share) return;
    history.replaceState({ inApp: true, screen: name, share: share }, '', navHashFor(name, share));
    navApply(name);
  });

  /* نفضل على نفس الشاشة (بنسجّل الشاشة من جديد فوق التاريخ) */
  function navHold() {
    history.pushState({ inApp: true, screen: NAV.cur }, '', navHash(NAV.cur));
  }

  window.addEventListener('popstate', function (e) {
    if (chatSheetIsOpen() && !(e.state && e.state.screen === 'chat')) { closeChatSheet(); return; }
    if (cam) { closeCamera(); navHold(); return; }
    if (ce) { closeCornerEditor(false); navHold(); return; }
    if (navBlockedByWork()) { navHold(); return; }

    var st = e.state;
    var known = st && st.inApp && NAV.names.indexOf(st.screen) > -1;
    var name = known ? st.screen : navScreenFromHash();
    var share = known ? (st.share || '') : (name === 'chat' ? chatShareParam() : '');
    if (!known) history.replaceState({ inApp: true, screen: name, share: share }, '', navHashFor(name, share));
    navApply(name);
  });

  navApply(first);
}

/* ---------- التشغيل ---------- */
function init() {
  initNav();
  $('appName').textContent = CONFIG.appName;
  var t = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (t) t.setAttribute('content', CONFIG.appName);

  $('pickImages').addEventListener('change', function (e) {
    addFiles(e.target.files); e.target.value = '';
  });
  $('pickPdf').addEventListener('change', function (e) {
    addFiles(e.target.files); e.target.value = '';
  });
  $('camera').addEventListener('change', function (e) {
    addFiles(e.target.files); e.target.value = '';
  });
  $('pickDoc').addEventListener('change', function (e) {
    addFiles(e.target.files); e.target.value = '';
  });
  $('camBtn').addEventListener('click', openCamera);
  $('camClose').addEventListener('click', closeCamera);
  $('camShoot').addEventListener('click', shootPhoto);
  $('camNative').addEventListener('click', function () { $('camera').click(); });
  window.addEventListener('resize', function () { if (cam) layoutCam(); });

  /* اختيار حجم الملف */
  document.querySelectorAll('.q-btn[data-q]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.q-btn[data-q]').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      quality = b.dataset.q;
      schedulePreview();
    });
  });

  bindCornerEvents();
  buildBtn.addEventListener('click', buildPdf);

  /* ضغط ملف PDF */
  $('pickZipPdf').addEventListener('change', function (e) {
    chooseZipFile(e.target.files && e.target.files[0]);
    e.target.value = '';
  });
  $('pickZipCam').addEventListener('change', function (e) {
    zipFromImages(e.target.files);
    e.target.value = '';
  });
  document.querySelectorAll('.q-btn[data-z]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.q-btn[data-z]').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      zipLevel = b.dataset.z;
      $('zipLevelHint').textContent = ZIPQ[zipLevel].note;
    });
  });
  $('zipBtn').addEventListener('click', zipNow);

  /* تلخيص المنهج */
  $('pickSumPdf').addEventListener('change', function (e) {
    addSumFiles(e.target.files);
    e.target.value = '';
  });
  $('pickSumImg').addEventListener('change', function (e) {
    addSumFiles(e.target.files);
    e.target.value = '';
  });
  $('pickSumCam').addEventListener('change', function (e) {
    addSumFiles(e.target.files);
    e.target.value = '';
  });
  document.querySelectorAll('.q-btn[data-len]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.q-btn[data-len]').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      sumLen = b.dataset.len;
      $('sumLenHint').textContent = { short: 'صفحة واحدة', medium: 'صفحتين', long: '٣ صفحات' }[sumLen];
    });
  });
  $('sumBtn').addEventListener('click', summarizeNow);
  renderSum();

  /* اسمع الملخص بالصوت */
  if (voiceSupported) {
    window.speechSynthesis.onvoiceschanged = function () { voiceSetButtons(); };
    $('voicePlay').addEventListener('click', voicePlay);
    $('voiceStop').addEventListener('click', voiceStop);
    document.querySelectorAll('.q-btn[data-vs]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.q-btn[data-vs]').forEach(function (x) { x.classList.remove('is-on'); });
        b.classList.add('is-on');
        voiceSpeed = parseFloat(b.dataset.vs) || 1;
        $('voiceSpeedHint').textContent = { '0.85': 'هادية', '1': 'عادية', '1.3': 'سريعة' }[String(voiceSpeed)] || 'عادية';
        if (voiceState === 'playing' || voiceState === 'paused') {
          var resumeAt = voiceIndex;
          try { window.speechSynthesis.cancel(); } catch (e) { }
          voiceState = 'playing';
          voiceSpeakFrom(resumeAt);
        }
      });
    });
    voiceSetButtons();
  }

  /* امتحان على المنهج */
  $('pickExamPdf').addEventListener('change', function (e) {
    addExamFiles(e.target.files);
    e.target.value = '';
  });
  $('pickExamImg').addEventListener('change', function (e) {
    addExamFiles(e.target.files);
    e.target.value = '';
  });
  $('pickExamCam').addEventListener('change', function (e) {
    addExamFiles(e.target.files);
    e.target.value = '';
  });
  document.querySelectorAll('.q-btn[data-ek]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.q-btn[data-ek]').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      examKind = b.dataset.ek;
      $('examKindHint').textContent = { mcq: 'اختيار من متعدد', essay: 'مقالي', mixed: 'ميكس' }[examKind];
    });
  });
  document.querySelectorAll('.q-btn[data-en]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.q-btn[data-en]').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      examCount = parseInt(b.dataset.en, 10) || 10;
      $('examCountHint').textContent = 'عدد الأسئلة: ' + arDigits(examCount);
    });
  });
  $('examBtn').addEventListener('click', makeExam);
  $('examGradeBtn').addEventListener('click', gradeExam);
  $('examAgainBtn').addEventListener('click', makeExam);
  renderExamFiles();

  /* حل امتحان جاهز */
  $('pickSolveExam').addEventListener('change', function (e) { addSolveFiles(e.target.files, 'exam'); e.target.value = ''; });
  $('pickSolveImg').addEventListener('change', function (e) { addSolveFiles(e.target.files, 'exam'); e.target.value = ''; });
  $('pickSolveCam').addEventListener('change', function (e) { addSolveFiles(e.target.files, 'exam'); e.target.value = ''; });
  $('pickSolveCtx').addEventListener('change', function (e) { addSolveFiles(e.target.files, 'ctx'); e.target.value = ''; });
  $('solveBtn').addEventListener('click', solveNow);
  renderSolveFiles();

  /* شات مع المساعد */
  $('chatFab').addEventListener('click', function () {
    if (chatSheetIsOpen()) return;
    /* الأيقونة الطايرة = مساعد الموقع دايماً، مش الشات العام */
    var cur = chatCurrent();
    if (cur && cur.mode === 'general') { chatStartNew('site'); return; }
    history.pushState({ inApp: true, screen: NAV.cur, sheet: 'chat' }, '', navHash(NAV.cur));
    openChatSheet();
  });
  $('chatClose').addEventListener('click', requestCloseChatSheet);
  $('chatBackdrop').addEventListener('click', requestCloseChatSheet);
  $('chatSheet').addEventListener('click', function (e) {
    if (e.target === this) requestCloseChatSheet();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && chatSheetIsOpen()) requestCloseChatSheet();
  });
  chatLoad();
  $('chatSend').addEventListener('click', chatSendNow);
  $('chatInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      chatSendNow();
    }
  });
  $('chatInput').addEventListener('input', function () {
    var t = $('chatInput');
    t.style.height = 'auto';
    t.style.height = Math.min(140, t.scrollHeight) + 'px';
  });
  document.querySelectorAll('#chatSuggest .chip').forEach(function (b) {
    b.addEventListener('click', function () {
      if (chatShared || chatBusy) return;
      $('chatInput').value = b.dataset.say || b.textContent;
      chatSendNow();
    });
  });
  $('chatRetryBtn').addEventListener('click', function () {
    if (chatRetryable) chatAsk();
  });
  $('chatShareBtn').addEventListener('click', chatShareNow);
  $('chatCopyBtn').addEventListener('click', chatCopyLink);
  $('chatNativeShareBtn').addEventListener('click', chatNativeShare);
  $('chatNewBtn').addEventListener('click', function () { chatStartNew(); });
  document.querySelectorAll('#chatTools .chat-tool').forEach(function (b) {
    b.addEventListener('click', function () {
      var tool = b.dataset.tool;
      closeChatSheet();
      setTimeout(function () { navGo(tool); }, 60);
    });
  });
  $('chatListBtn').addEventListener('click', function () { chatListToggle(true); });
  $('examAskBtn').addEventListener('click', function () { chatStartFrom('امتحان المنهج', examContextText()); });
  $('solveAskBtn').addEventListener('click', function () { chatStartFrom('حل الامتحان', solveContextText()); });
  $('sumAskBtn').addEventListener('click', function () { chatStartFrom('ملخص المنهج', sumContextText()); });
  $('zipAskBtn').addEventListener('click', function () { chatStartFrom('ضغط PDF', zipContextText()); });
  $('buildAskBtn').addEventListener('click', function () { chatStartFrom('ملف PDF من صور', buildContextText()); });
  $('chatListBack').addEventListener('click', function () { chatListToggle(false); });
  $('chatListNew').addEventListener('click', function () { chatStartNew('site'); });
  $('chatGeneralBtn').addEventListener('click', function () { chatStartNew('general'); });
  $('chatStartMine').addEventListener('click', function () {
    chatStartNew();
    setChatStatus('');
  });
  noteLoadAll();
  noteBindAll();
  zipApplyNote();
  photoApplyNote();
  renderChatAtts();
  $('chatFiles').addEventListener('change', function (e) {
    addChatAtts(e.target.files);
    e.target.value = '';
  });
  $('chatCamInput').addEventListener('change', function (e) {
    addChatAtts(e.target.files);
    e.target.value = '';
  });
  chatVoiceLoad();
  chatVoiceToggleUi();
  $('chatVoiceToggle').addEventListener('click', chatVoiceToggle);
  $('chatMic').addEventListener('click', recStart);
  $('chatRecSend').addEventListener('click', recStopAndSend);
  $('chatRecCancel').addEventListener('click', recCancel);
  if (!recSupported) {
    $('chatMic').hidden = true;
  }
  chatRender();
  render();
  if (!PDFLib) {
    setStatus('مكتبة الـPDF مش محمّلة. تأكد إن فولدر vendor موجود جانب الملفات.', 'err');
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
