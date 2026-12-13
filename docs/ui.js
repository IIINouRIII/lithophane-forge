/* Lithophane Forge interface and software preview renderer. */
(function () {
  'use strict';

  var L = globalThis.LithophaneForge;
  var DEFAULTS = {
    widthMm: 80, minMm: 0.6, maxMm: 3.2, frameMm: 3,
    resolution: 260, contrast: 1, invert: false
  };
  var DENSITY = 1.24;

  var state = {
    imageData: null,
    srcW: 0,
    srcH: 0,
    iw: 0,
    ih: 0,
    sourceName: '',
    sourceBytes: 0,
    sourceUrl: '',
    mesh: null,
    field: null,
    stats: null,
    previewMesh: null,
    stlBytes: 0,
    opts: null,
    buildMs: 0,
    view: { yaw: -0.55, pitch: 0.58, zoom: 1 },
    drag: null,
    dragging: false,
    rebuildTimer: 0,
    renderPending: false,
    renderCache: null
  };

  var el = {};
  ['drop', 'file', 'sampleBtn', 'sampleBtn2', 'openBtn', 'work', 'empty',
    'imageName', 'imageMeta', 'view', 'canvasWrap', 'viewSize', 'previewBadge',
    'triValue', 'triNote', 'sizeValue', 'sizeNote', 'volValue', 'volNote',
    'fileValue', 'fileNote', 'width', 'widthValue', 'minT', 'minValue',
    'maxT', 'maxValue', 'frame', 'frameValue', 'res', 'resValue', 'contrast',
    'contrastValue', 'invert', 'resetBtn', 'thumb', 'sourceName', 'sourceMeta',
    'stlBtn', 'pngBtn', 'copyBtn', 'buildInfo', 'warnings', 'toast'].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
  function fmt(n, digits) {
    return n.toLocaleString('en-US', {
      minimumFractionDigits: digits || 0,
      maximumFractionDigits: digits == null ? 1 : digits
    });
  }
  function toast(text) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.toast.classList.remove('show'); }, 2400);
  }
  function setBusy(busy, text) {
    el.sampleBtn.disabled = busy;
    el.sampleBtn2.disabled = busy;
    if (text) el.sampleBtn.textContent = text;
    if (!busy) el.sampleBtn.textContent = 'No photo? Try the sunflower →';
  }

  function readOptions() {
    var min = Number(el.minT.value);
    var max = Number(el.maxT.value);
    if (max <= min + 0.2) {
      max = Math.min(6, min + 0.4);
      el.maxT.value = String(max);
    }
    return {
      widthMm: Number(el.width.value),
      minMm: min,
      maxMm: max,
      frameMm: Number(el.frame.value),
      resolution: Number(el.res.value),
      contrast: Number(el.contrast.value),
      invert: el.invert.checked
    };
  }

  function updateLabels() {
    el.widthValue.textContent = el.width.value + ' mm';
    el.minValue.textContent = Number(el.minT.value).toFixed(1) + ' mm';
    el.maxValue.textContent = Number(el.maxT.value).toFixed(1) + ' mm';
    el.frameValue.textContent = Number(el.frame.value).toFixed(1).replace('.0', '') + ' mm';
    el.resValue.textContent = el.res.value + ' px';
    el.contrastValue.textContent = Number(el.contrast.value).toFixed(2) + '×';
  }

  function scheduleRebuild() {
    clearTimeout(state.rebuildTimer);
    state.rebuildTimer = setTimeout(rebuild, 140);
  }

  function rebuild() {
    if (!state.imageData) return;
    var opts = readOptions();
    updateLabels();
    var t0 = performance.now();
    var gray = L.imageToGray(state.imageData.data, state.iw, state.ih, {
      invert: opts.invert,
      contrast: opts.contrast
    });
    var field = L.buildHeightField(gray, state.iw, state.ih, opts);
    var mesh = L.buildMesh(field);
    var stats = L.meshStats(mesh);
    var stlBytes = 84 + mesh.triangles * 50;
    var previewMesh = mesh;
    if (opts.resolution > 170) {
      var pf = L.buildHeightField(gray, state.iw, state.ih, {
        widthMm: opts.widthMm,
        minMm: opts.minMm,
        maxMm: opts.maxMm,
        frameMm: opts.frameMm,
        resolution: 150
      });
      previewMesh = L.buildMesh(pf);
    }
    state.opts = opts;
    state.field = field;
    state.mesh = mesh;
    state.stats = stats;
    state.stlBytes = stlBytes;
    state.previewMesh = previewMesh;
    state.buildMs = performance.now() - t0;
    state.renderCache = null;

    el.triValue.textContent = fmt(mesh.triangles);
    el.triNote.textContent = 'watertight height field';
    el.sizeValue.textContent = fmt(mesh.widthMm, 1) + ' × ' + fmt(mesh.heightMm, 1) + ' mm';
    el.sizeNote.textContent = fmt(mesh.minMm, 1) + '–' + fmt(mesh.maxMm, 1) + ' mm thick';
    var cm3 = stats.volumeMm3 / 1000;
    el.volValue.textContent = fmt(cm3, 2) + ' cm³';
    el.volNote.textContent = fmt(cm3 * DENSITY, 1) + ' g at ' + DENSITY + ' g/cm³';
    el.fileValue.textContent = fmt(stlBytes / 1048576, 2) + ' MB';
    el.fileNote.textContent = fmt(field.cellMm, 2) + ' mm per sample';
    el.viewSize.textContent = fmt(mesh.widthMm, 0) + ' × ' + fmt(mesh.heightMm, 0) + ' mm';

    el.buildInfo.textContent = 'Built in ' + Math.round(state.buildMs) + ' ms · ' +
      (state.iw + '×' + state.ih) + ' px working size';

    var warn = [];
    if (field.clampedRows) warn.push('This photo is very tall. The row count was reduced to keep the mesh within a safe size.');
    if (mesh.triangles > 500000) warn.push('This mesh is large. Some slicers slow down above 500,000 triangles; lower the resolution to make it smaller.');
    if (opts.frameMm === 0) warn.push('No frame. The panel edges are only as thick as the thin setting and can warp.');
    if (opts.minMm < 0.5) warn.push('A thin part below 0.5 mm can leak light through the base. Check the result at your nozzle size.');
    el.warnings.innerHTML = '';
    warn.forEach(function (text) {
      var d = document.createElement('div');
      d.className = 'warn';
      d.innerHTML = '<b>!</b><span></span>';
      d.lastChild.textContent = text;
      el.warnings.appendChild(d);
    });

    el.stlBtn.disabled = false;
    el.pngBtn.disabled = false;
    el.copyBtn.disabled = false;
    el.previewBadge.textContent = 'live';
    requestRender();
  }

  function requestRender() {
    if (state.renderPending) return;
    state.renderPending = true;
    requestAnimationFrame(function () {
      state.renderPending = false;
      render();
    });
  }

  function ensureCache(W, H, mesh) {
    var c = state.renderCache;
    if (!c || c.W !== W || c.H !== H) {
      c = {
        W: W, H: H,
        img: new ImageData(W, H),
        zbuf: new Float32Array(W * H)
      };
      state.renderCache = c;
    }
    var n = mesh.positions.length / 3;
    if (!c.px || c.n !== n) {
      c.n = n;
      c.px = new Float32Array(n);
      c.py = new Float32Array(n);
      c.pz = new Float32Array(n);
    }
    if (c.mesh !== mesh) {
      c.mesh = mesh;
      c.hf = new Float32Array(n);
      var values = mesh.field.values;
      var topN = values.length;
      var min = mesh.minMm;
      var span = Math.max(1e-6, mesh.maxMm - mesh.minMm);
      for (var i = 0; i < n; i += 1) {
        var h = i < topN ? values[i] : values[i - topN];
        c.hf[i] = (h - min) / span;
      }
    }
    return c;
  }

  function render() {
    var canvas = el.view;
    var cw = canvas.clientWidth;
    var ch = canvas.clientHeight;
    if (!cw || !ch) return;
    var dpr = Math.min(window.devicePixelRatio || 1, state.dragging ? 1 : 2);
    var W = Math.max(2, Math.round(cw * dpr));
    var H = Math.max(2, Math.round(ch * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    var mesh = state.previewMesh;
    if (!mesh) {
      var empty = canvas.getContext('2d');
      empty.fillStyle = '#0a0d12';
      empty.fillRect(0, 0, W, H);
      return;
    }
    var cache = ensureCache(W, H, mesh);
    var data = cache.img.data;

    // Studio background.
    var glowX = W * 0.5;
    var glowY = H * 0.44;
    for (var y = 0; y < H; y += 1) {
      var ty = y / H;
      var r0 = 22 - 14 * ty;
      var g0 = 27 - 17 * ty;
      var b0 = 35 - 23 * ty;
      for (var x = 0; x < W; x += 1) {
        var dx = (x - glowX) / W;
        var dy = (y - glowY) / H;
        var glow = Math.max(0, 1 - (dx * dx + dy * dy) * 5.5) * 13;
        var edge = Math.abs(x / W - 0.5) * 2;
        var vig = 1 - edge * edge * 0.12;
        var p = (y * W + x) * 4;
        data[p] = (r0 + glow) * vig;
        data[p + 1] = (g0 + glow * 0.95) * vig;
        data[p + 2] = (b0 + glow * 0.8) * vig;
        data[p + 3] = 255;
      }
    }

    var yaw = state.view.yaw;
    var pitch = state.view.pitch;
    var zoom = state.view.zoom;
    var cp = Math.cos(pitch);
    var sp = Math.sin(pitch);
    var cy = Math.cos(yaw);
    var sy = Math.sin(yaw);
    var dirx = cp * sy;
    var diry = -cp * cy;
    var dirz = sp;
    var rx = cy;
    var ry = sy;
    var ux = -dirz * sy;
    var uy = dirz * cy;
    var uz = dirx * sy - diry * cy;

    var cx = mesh.widthMm / 2;
    var cyy = mesh.heightMm / 2;
    var cz = mesh.maxMm / 2;

    function vcoord(x, y, z, out) {
      var px = x - cx, py = y - cyy, pz = z - cz;
      out[0] = px * rx + py * ry;
      out[1] = px * ux + py * uy + pz * uz;
      out[2] = px * dirx + py * diry + pz * dirz;
    }

    var minVX = Infinity, minVY = Infinity, maxVX = -Infinity, maxVY = -Infinity;
    var corner = [0, 0, 0];
    var xs = [0, mesh.widthMm];
    var ys = [0, mesh.heightMm];
    var zs = [0, mesh.maxMm];
    for (var zi = 0; zi < 2; zi += 1) {
      for (var yi = 0; yi < 2; yi += 1) {
        for (var xi = 0; xi < 2; xi += 1) {
          vcoord(xs[xi], ys[yi], zs[zi], corner);
          if (corner[0] < minVX) minVX = corner[0];
          if (corner[0] > maxVX) maxVX = corner[0];
          if (corner[1] < minVY) minVY = corner[1];
          if (corner[1] > maxVY) maxVY = corner[1];
        }
      }
    }
    var pad = 60 * dpr;
    var scale = Math.min((W - pad * 2) / Math.max(1e-6, maxVX - minVX), (H - pad * 2) / Math.max(1e-6, maxVY - minVY)) * zoom;
    var centerVX = (minVX + maxVX) / 2;
    var centerVY = (minVY + maxVY) / 2;
    var ox = W / 2 - centerVX * scale;
    var oy = H / 2 + centerVY * scale;

    // Contact shadow under the base.
    vcoord(cx, cyy, 0, corner);
    var baseX = ox + corner[0] * scale;
    var baseY = oy - corner[1] * scale;
    var radX = Math.max(12, mesh.widthMm * scale * 0.52);
    var radY = Math.max(6, radX * 0.2);
    var sx0 = Math.max(0, Math.floor(baseX - radX));
    var sx1 = Math.min(W - 1, Math.ceil(baseX + radX));
    var sy0 = Math.max(0, Math.floor(baseY - radY));
    var sy1 = Math.min(H - 1, Math.ceil(baseY + radY));
    for (var shY = sy0; shY <= sy1; shY += 1) {
      var ndy = (shY - baseY) / radY;
      for (var shX = sx0; shX <= sx1; shX += 1) {
        var ndx = (shX - baseX) / radX;
        var rr = ndx * ndx + ndy * ndy;
        if (rr >= 1) continue;
        var alpha = (1 - rr) * 0.5;
        var pp = (shY * W + shX) * 4;
        data[pp] = data[pp] * (1 - alpha);
        data[pp + 1] = data[pp + 1] * (1 - alpha);
        data[pp + 2] = data[pp + 2] * (1 - alpha);
      }
    }

    var pos = mesh.positions;
    var n = mesh.positions.length / 3;
    var px = cache.px;
    var py = cache.py;
    var pz = cache.pz;
    for (var vi = 0; vi < n; vi += 1) {
      var o3 = vi * 3;
      var vx = (pos[o3] - cx) * rx + (pos[o3 + 1] - cyy) * ry;
      var vy = (pos[o3] - cx) * ux + (pos[o3 + 1] - cyy) * uy + (pos[o3 + 2] - cz) * uz;
      var vz = (pos[o3] - cx) * dirx + (pos[o3 + 1] - cyy) * diry + (pos[o3 + 2] - cz) * dirz;
      px[vi] = ox + vx * scale;
      py[vi] = oy - vy * scale;
      pz[vi] = vz;
    }

    var zbuf = cache.zbuf;
    zbuf.fill(-Infinity);
    var idx = mesh.indices;
    var hf = cache.hf;
    var lx = -0.45, ly = 0.55, lz = -0.70;
    var ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
    lx /= ll; ly /= ll; lz /= ll;

    for (var t = 0; t < idx.length; t += 3) {
      var a = idx[t], b = idx[t + 1], c = idx[t + 2];
      var x0 = px[a], y0 = py[a], z0 = pz[a];
      var x1 = px[b], y1 = py[b], z1 = pz[b];
      var x2 = px[c], y2 = py[c], z2 = pz[c];
      var area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (area > -1e-6 && area < 1e-6) continue;

      var ux2 = x1 - x0, uy2 = y1 - y0, uz2 = z1 - z0;
      var vx2 = x2 - x0, vy2 = y2 - y0, vz2 = z2 - z0;
      var nx = uy2 * vz2 - uz2 * vy2;
      var ny = uz2 * vx2 - ux2 * vz2;
      var nz = ux2 * vy2 - uy2 * vx2;
      if (nz >= 0) continue;

      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-9) continue;
      var diff = Math.max(0, (nx * lx + ny * ly + nz * lz) / nl);
      var shade = 0.26 + 0.74 * diff;
      var h = (hf[a] + hf[b] + hf[c]) / 3;
      var cr = Math.min(255, (208 + 34 * h) * shade + 10);
      var cg = Math.min(255, (194 + 32 * h) * shade + 9);
      var cb = Math.min(255, (168 + 30 * h) * shade + 8);

      var minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      var maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      var minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      var maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      if (minX > maxX || minY > maxY) continue;
      var inv = 1 / area;

      for (var yy = minY; yy <= maxY; yy += 1) {
        var pyy = yy + 0.5;
        for (var xx = minX; xx <= maxX; xx += 1) {
          var pxx = xx + 0.5;
          var w0 = ((x1 - pxx) * (y2 - pyy) - (x2 - pxx) * (y1 - pyy)) * inv;
          if (w0 < 0) continue;
          var w1 = ((x2 - pxx) * (y0 - pyy) - (x0 - pxx) * (y2 - pyy)) * inv;
          if (w1 < 0) continue;
          var w2 = 1 - w0 - w1;
          if (w2 < 0) continue;
          var depth = w0 * z0 + w1 * z1 + w2 * z2;
          var pix = yy * W + xx;
          if (depth <= zbuf[pix]) continue;
          zbuf[pix] = depth;
          var dp = pix * 4;
          data[dp] = cr;
          data[dp + 1] = cg;
          data[dp + 2] = cb;
          data[dp + 3] = 255;
        }
      }
    }

    canvas.getContext('2d').putImageData(cache.img, 0, 0);
  }

  function loadImageSource(src, name, bytes, shouldScroll, objectUrl, naturalW, naturalH) {
    var img = new Image();
    img.onload = function () {
      var maxSide = 1400;
      var scale = Math.min(1, maxSide / img.naturalWidth, maxSide / img.naturalHeight);
      var w = Math.max(1, Math.round(img.naturalWidth * scale));
      var h = Math.max(1, Math.round(img.naturalHeight * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      var data;
      try {
        data = ctx.getImageData(0, 0, w, h);
      } catch (err) {
        setBusy(false);
        toast('The browser refused to read this image.');
        return;
      }
      if (state.sourceUrl && state.sourceUrl.indexOf('blob:') === 0) URL.revokeObjectURL(state.sourceUrl);
      state.imageData = data;
      state.iw = w;
      state.ih = h;
      state.srcW = naturalW || img.naturalWidth;
      state.srcH = naturalH || img.naturalHeight;
      state.sourceName = name;
      state.sourceBytes = bytes || 0;
      state.sourceUrl = objectUrl || src;
      state.view = { yaw: -0.55, pitch: 0.58, zoom: 1 };
      el.thumb.src = state.sourceUrl;
      el.thumb.alt = name;
      el.sourceName.textContent = name;
      el.sourceMeta.textContent = state.srcW + ' × ' + state.srcH + ' px' +
        (bytes ? ' · ' + (bytes / 1048576).toFixed(1) + ' MB' : '');
      el.imageName.textContent = name;
      el.imageMeta.textContent = state.srcW + ' × ' + state.srcH + ' px' +
        (bytes ? ' · ' + (bytes / 1048576).toFixed(1) + ' MB' : '') +
        ' · working at ' + w + ' × ' + h;
      el.empty.classList.add('hidden');
      el.work.classList.remove('hidden');
      setBusy(false);
      clearTimeout(state.rebuildTimer);
      rebuild();
      if (shouldScroll) el.work.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    img.onerror = function () {
      setBusy(false);
      toast('This image did not load. Try PNG or JPEG.');
    };
    img.src = src;
  }

  function openFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
      toast('Use a PNG, JPEG, WebP, GIF or BMP image.');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast('This image is over 30 MB. Use a smaller copy.');
      return;
    }
    setBusy(true, 'Reading…');
    var url = URL.createObjectURL(file);
    loadImageSource(url, file.name, file.size, true, url);
  }

  function loadSample(auto) {
    setBusy(true, 'Loading sample…');
    loadImageSource('sample.jpg', 'sample.jpg', 0, !auto);
  }

  el.drop.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#sampleBtn')) return;
    el.file.click();
  });
  el.drop.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.file.click();
    }
  });
  el.file.addEventListener('change', function () {
    if (el.file.files && el.file.files[0]) openFile(el.file.files[0]);
    el.file.value = '';
  });
  el.sampleBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    loadSample(false);
  });
  el.sampleBtn2.addEventListener('click', function () { loadSample(false); });
  el.openBtn.addEventListener('click', function () { el.file.click(); });

  var dragDepth = 0;
  window.addEventListener('dragenter', function (e) {
    if (!e.dataTransfer || Array.from(e.dataTransfer.types || []).indexOf('Files') < 0) return;
    dragDepth += 1;
    el.drop.classList.add('hot');
  });
  window.addEventListener('dragleave', function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.drop.classList.remove('hot');
  });
  window.addEventListener('dragover', function (e) {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  window.addEventListener('drop', function (e) {
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    e.preventDefault();
    dragDepth = 0;
    el.drop.classList.remove('hot');
    openFile(e.dataTransfer.files[0]);
  });

  ['width', 'minT', 'maxT', 'frame', 'res', 'contrast'].forEach(function (id) {
    el[id].addEventListener('input', function () {
      updateLabels();
      scheduleRebuild();
    });
  });
  el.invert.addEventListener('change', scheduleRebuild);
  el.resetBtn.addEventListener('click', function () {
    el.width.value = String(DEFAULTS.widthMm);
    el.minT.value = String(DEFAULTS.minMm);
    el.maxT.value = String(DEFAULTS.maxMm);
    el.frame.value = String(DEFAULTS.frameMm);
    el.res.value = String(DEFAULTS.resolution);
    el.contrast.value = String(DEFAULTS.contrast);
    el.invert.checked = DEFAULTS.invert;
    updateLabels();
    clearTimeout(state.rebuildTimer);
    rebuild();
    toast('Settings reset');
  });

  // Canvas orbit.
  el.canvasWrap.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    state.drag = { x: e.clientX, y: e.clientY, yaw: state.view.yaw, pitch: state.view.pitch };
    state.dragging = true;
    el.canvasWrap.classList.add('dragging');
    el.canvasWrap.setPointerCapture(e.pointerId);
  });
  el.canvasWrap.addEventListener('pointermove', function (e) {
    if (!state.drag) return;
    state.view.yaw = state.drag.yaw + (e.clientX - state.drag.x) * 0.008;
    state.view.pitch = clamp(state.drag.pitch + (e.clientY - state.drag.y) * 0.006, 0.12, 1.35);
    requestRender();
  });
  function endDrag(e) {
    if (!state.drag) return;
    state.drag = null;
    state.dragging = false;
    el.canvasWrap.classList.remove('dragging');
    if (el.canvasWrap.hasPointerCapture && el.canvasWrap.hasPointerCapture(e.pointerId)) {
      el.canvasWrap.releasePointerCapture(e.pointerId);
    }
    requestRender();
  }
  el.canvasWrap.addEventListener('pointerup', endDrag);
  el.canvasWrap.addEventListener('pointercancel', endDrag);
  el.canvasWrap.addEventListener('dblclick', function () {
    state.view = { yaw: -0.55, pitch: 0.58, zoom: 1 };
    requestRender();
  });
  el.canvasWrap.addEventListener('wheel', function (e) {
    e.preventDefault();
    state.view.zoom = clamp(state.view.zoom * Math.exp(-e.deltaY * 0.0015), 0.5, 3);
    requestRender();
  }, { passive: false });

  // Exports.
  function baseName() {
    return (state.sourceName || 'lithophane').replace(/\.[^.]+$/, '') || 'lithophane';
  }
  function download(name, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
  }
  el.stlBtn.addEventListener('click', function () {
    if (!state.mesh) return;
    var buf = L.binaryStl(state.mesh, 'Lithophane Forge ' + fmt(state.opts.widthMm, 0) + 'mm');
    download(baseName() + '-' + fmt(state.opts.widthMm, 0) + 'mm.stl', new Blob([buf], { type: 'model/stl' }));
    toast('STL downloaded · ' + (buf.byteLength / 1048576).toFixed(2) + ' MB');
  });
  el.pngBtn.addEventListener('click', function () {
    if (!state.previewMesh) return;
    el.view.toBlob(function (blob) {
      if (!blob) { toast('Could not save the preview.'); return; }
      download(baseName() + '-preview.png', blob);
      toast('Preview PNG downloaded');
    }, 'image/png');
  });
  el.copyBtn.addEventListener('click', function () {
    if (!state.mesh) return;
    var text = L.reportText({
      mesh: state.mesh,
      stats: state.stats,
      density: DENSITY,
      stlBytes: state.stlBytes
    });
    text += '\nWidth: ' + state.opts.widthMm + ' mm';
    text += '\nFrame: ' + state.opts.frameMm + ' mm';
    text += '\nSamples: ' + state.opts.resolution + ' across';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Report copied'); }, function () { toast('Copy failed'); });
    } else {
      toast('Copy is not available in this browser.');
    }
  });

  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(requestRender, 100);
  });
  if (window.ResizeObserver) {
    new ResizeObserver(function () { requestRender(); }).observe(el.canvasWrap);
  }

  updateLabels();

  var params = new URLSearchParams(location.search);
  if (params.get('sample') === '1' || location.hash === '#sample') {
    loadSample(true);
  }
})();
