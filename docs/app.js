/* Lithophane Forge — a dependency-free image-to-mesh engine.
 * Luminance becomes thickness, the thickness becomes a closed height-field
 * solid, and the solid becomes a binary STL.
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var MAX_NODES = 520000;

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function luminance(r, g, b) {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function imageToGray(data, width, height, options) {
    options = options || {};
    var invert = !!options.invert;
    var contrast = options.contrast > 0 ? options.contrast : 1;
    var out = new Float32Array(width * height);
    for (var i = 0, p = 0; p < out.length; i += 4, p += 1) {
      var l = luminance(data[i], data[i + 1], data[i + 2]);
      if (contrast !== 1) l = (l - 0.5) * contrast + 0.5;
      if (l < 0) l = 0; else if (l > 1) l = 1;
      out[p] = invert ? l : 1 - l; // stored as thickness fraction: bright = thin by default
    }
    return out;
  }

  function downsample(gray, sw, sh, tw, th) {
    if (tw === sw && th === sh) return Float32Array.from(gray);
    var out = new Float32Array(tw * th);
    for (var ty = 0; ty < th; ty += 1) {
      var y0 = Math.floor((ty * sh) / th);
      var y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / th));
      y1 = Math.min(y1, sh);
      for (var tx = 0; tx < tw; tx += 1) {
        var x0 = Math.floor((tx * sw) / tw);
        var x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / tw));
        x1 = Math.min(x1, sw);
        var sum = 0;
        var n = 0;
        for (var y = y0; y < y1; y += 1) {
          var row = y * sw;
          for (var x = x0; x < x1; x += 1) {
            sum += gray[row + x];
            n += 1;
          }
        }
        out[ty * tw + tx] = n ? sum / n : 0;
      }
    }
    return out;
  }

  function buildHeightField(gray, grayWidth, grayHeight, options) {
    options = options || {};
    var widthMm = clamp(Number(options.widthMm) || 80, 20, 250);
    var minMm = clamp(Number(options.minMm) || 0.6, 0.2, 5);
    var maxMm = clamp(Number(options.maxMm) || 3.2, minMm + 0.1, 12);
    if (maxMm <= minMm) maxMm = minMm + 0.5;
    var frameMm = clamp(Number(options.frameMm) || 0, 0, 20);
    var resolution = clamp(Math.round(Number(options.resolution) || 240), 32, 560);

    var nx = resolution;
    var cell = widthMm / (nx - 1);
    var frameCells = frameMm > 0 ? Math.round(frameMm / cell) : 0;
    frameCells = Math.min(frameCells, Math.floor((nx - 1) / 4));
    if (frameCells < 1) frameCells = 0;
    var interiorCols = nx - frameCells * 2;
    if (interiorCols < 8) {
      frameCells = 0;
      interiorCols = nx;
    }

    var aspect = grayHeight / grayWidth;
    var interiorRows = Math.max(3, Math.round((interiorCols - 1) * aspect) + 1);
    var maxRows = Math.floor(MAX_NODES / nx) - frameCells * 2;
    var clampedRows = false;
    if (interiorRows > maxRows) {
      interiorRows = Math.max(3, maxRows);
      clampedRows = true;
    }
    var ny = interiorRows + frameCells * 2;
    var heightMm = (ny - 1) * cell;

    var image = downsample(gray, grayWidth, grayHeight, interiorCols, interiorRows);
    var values = new Float32Array(nx * ny);
    var span = maxMm - minMm;
    for (var y = 0; y < ny; y += 1) {
      for (var x = 0; x < nx; x += 1) {
        var idx = y * nx + x;
        var border = x < frameCells || y < frameCells ||
          x >= nx - frameCells || y >= ny - frameCells;
        if (border && frameCells > 0) {
          values[idx] = maxMm;
        } else {
          var ix = clamp(x - frameCells, 0, interiorCols - 1);
          var iy = clamp(y - frameCells, 0, interiorRows - 1);
          var t = image[iy * interiorCols + ix];
          values[idx] = minMm + t * span;
        }
      }
    }

    return {
      values: values,
      gray: image,
      nx: nx,
      ny: ny,
      widthMm: widthMm,
      heightMm: heightMm,
      cellMm: cell,
      frameCells: frameCells,
      frameMm: frameCells * cell,
      interiorCols: interiorCols,
      interiorRows: interiorRows,
      minMm: minMm,
      maxMm: maxMm,
      imageWidth: grayWidth,
      imageHeight: grayHeight,
      clampedRows: clampedRows
    };
  }

  function buildMesh(field) {
    var nx = field.nx;
    var ny = field.ny;
    var n = nx * ny;
    var positions = new Float32Array(n * 2 * 3);
    var s = field.widthMm / (nx - 1);
    var i, x, y;

    for (y = 0; y < ny; y += 1) {
      for (x = 0; x < nx; x += 1) {
        i = y * nx + x;
        var px = x * s;
        var py = y * s;
        var top = field.values[i];
        var o = i * 3;
        positions[o] = px;
        positions[o + 1] = py;
        positions[o + 2] = top;
        var ob = (n + i) * 3;
        positions[ob] = px;
        positions[ob + 1] = py;
        positions[ob + 2] = 0;
      }
    }

    var indexCount = 12 * (nx - 1) * (ny - 1) + 12 * (nx - 1) + 12 * (ny - 1);
    var indices = new Uint32Array(indexCount);
    var k = 0;

    function tri(a, b, c) {
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = c;
    }

    for (y = 0; y < ny - 1; y += 1) {
      for (x = 0; x < nx - 1; x += 1) {
        var a = y * nx + x;
        var b = a + 1;
        var c = a + nx;
        var d = c + 1;
        // Top (+Z).
        tri(a, b, d);
        tri(a, d, c);
        // Bottom (−Z).
        tri(n + a, n + c, n + d);
        tri(n + a, n + d, n + b);
      }
    }

    // Front (y = 0, −Y) and back (y = height, +Y).
    for (x = 0; x < nx - 1; x += 1) {
      var f0 = x;
      var f1 = x + 1;
      tri(f0, n + f0, n + f1);
      tri(f0, n + f1, f1);
      var b0 = (ny - 1) * nx + x;
      var b1 = b0 + 1;
      tri(b0, b1, n + b1);
      tri(b0, n + b1, n + b0);
    }

    // Left (x = 0, −X) and right (x = width, +X).
    for (y = 0; y < ny - 1; y += 1) {
      var l0 = y * nx;
      var l1 = (y + 1) * nx;
      tri(l0, n + l1, n + l0);
      tri(l0, l1, n + l1);
      var r0 = y * nx + (nx - 1);
      var r1 = (y + 1) * nx + (nx - 1);
      tri(r0, n + r0, n + r1);
      tri(r0, n + r1, r1);
    }

    return {
      positions: positions,
      indices: indices,
      vertices: n * 2,
      triangles: indices.length / 3,
      widthMm: field.widthMm,
      heightMm: field.heightMm,
      minMm: field.minMm,
      maxMm: field.maxMm,
      cellMm: field.cellMm,
      nx: nx,
      ny: ny,
      field: field
    };
  }

  function meshStats(mesh) {
    var pos = mesh.positions;
    var idx = mesh.indices;
    var volume = 0;
    var area = 0;
    var minX = Infinity, minY = Infinity, minZ = Infinity;
    var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (var i = 0; i < pos.length; i += 3) {
      if (pos[i] < minX) minX = pos[i];
      if (pos[i] > maxX) maxX = pos[i];
      if (pos[i + 1] < minY) minY = pos[i + 1];
      if (pos[i + 1] > maxY) maxY = pos[i + 1];
      if (pos[i + 2] < minZ) minZ = pos[i + 2];
      if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
    }
    for (var t = 0; t < idx.length; t += 3) {
      var a = idx[t] * 3;
      var b = idx[t + 1] * 3;
      var c = idx[t + 2] * 3;
      var ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      var bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
      var cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
      volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
      var ux = bx - ax, uy = by - ay, uz = bz - az;
      var vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx2 = uy * vz - uz * vy;
      var ny2 = uz * vx - ux * vz;
      var nz2 = ux * vy - uy * vx;
      area += Math.sqrt(nx2 * nx2 + ny2 * ny2 + nz2 * nz2) / 2;
    }
    return {
      triangles: mesh.triangles,
      vertices: mesh.vertices,
      volumeMm3: Math.abs(volume),
      areaMm2: area,
      bounds: {
        minX: minX, minY: minY, minZ: minZ,
        maxX: maxX, maxY: maxY, maxZ: maxZ
      }
    };
  }

  function edgeReport(mesh) {
    var idx = mesh.indices;
    var edges = new Map();
    function key(a, b) { return a < b ? a + ':' + b : b + ':' + a; }
    for (var t = 0; t < idx.length; t += 3) {
      var a = idx[t], b = idx[t + 1], c = idx[t + 2];
      [key(a, b), key(b, c), key(c, a)].forEach(function (k) {
        edges.set(k, (edges.get(k) || 0) + 1);
      });
    }
    var open = 0, nonManifold = 0;
    edges.forEach(function (count) {
      if (count === 1) open += 1;
      else if (count > 2) nonManifold += 1;
    });
    return { openEdges: open, nonManifoldEdges: nonManifold, edges: edges.size };
  }

  function binaryStl(mesh, headerText) {
    var tris = mesh.indices.length / 3;
    var buf = new ArrayBuffer(84 + tris * 50);
    var dv = new DataView(buf);
    var header = headerText || 'Lithophane Forge binary STL';
    for (var h = 0; h < Math.min(80, header.length); h += 1) dv.setUint8(h, header.charCodeAt(h) & 0xff);
    dv.setUint32(80, tris, true);
    var pos = mesh.positions;
    var idx = mesh.indices;
    var off = 84;
    function normal(ax, ay, az, bx, by, bz, cx, cy, cz, out) {
      var ux = bx - ax, uy = by - ay, uz = bz - az;
      var vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy;
      var ny = uz * vx - ux * vz;
      var nz = ux * vy - uy * vx;
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      out[0] = nx / len; out[1] = ny / len; out[2] = nz / len;
    }
    var nrm = [0, 0, 0];
    for (var t = 0; t < idx.length; t += 3) {
      var a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      normal(pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], pos[c], pos[c + 1], pos[c + 2], nrm);
      dv.setFloat32(off, nrm[0], true); off += 4;
      dv.setFloat32(off, nrm[1], true); off += 4;
      dv.setFloat32(off, nrm[2], true); off += 4;
      dv.setFloat32(off, pos[a], true); off += 4;
      dv.setFloat32(off, pos[a + 1], true); off += 4;
      dv.setFloat32(off, pos[a + 2], true); off += 4;
      dv.setFloat32(off, pos[b], true); off += 4;
      dv.setFloat32(off, pos[b + 1], true); off += 4;
      dv.setFloat32(off, pos[b + 2], true); off += 4;
      dv.setFloat32(off, pos[c], true); off += 4;
      dv.setFloat32(off, pos[c + 1], true); off += 4;
      dv.setFloat32(off, pos[c + 2], true); off += 4;
      dv.setUint16(off, 0, true); off += 2;
    }
    return buf;
  }

  function readBinaryStl(buffer) {
    var dv = new DataView(buffer);
    var tris = dv.getUint32(80, true);
    if (buffer.byteLength !== 84 + tris * 50) throw new Error('STL size does not match its triangle count');
    var out = new Float32Array(tris * 9);
    var off = 84;
    for (var t = 0; t < tris; t += 1) {
      off += 12;
      for (var v = 0; v < 9; v += 1) {
        out[t * 9 + v] = dv.getFloat32(off, true);
        off += 4;
      }
      off += 2;
    }
    return { triangles: tris, positions: out };
  }

  function reportText(result) {
    var lines = [];
    lines.push('Lithophane Forge report');
    lines.push('Mesh: ' + result.mesh.widthMm.toFixed(1) + ' x ' + result.mesh.heightMm.toFixed(1) + ' mm');
    lines.push('Thickness: ' + result.mesh.minMm.toFixed(2) + ' to ' + result.mesh.maxMm.toFixed(2) + ' mm');
    lines.push('Triangles: ' + result.mesh.triangles.toLocaleString('en-US'));
    lines.push('Vertices: ' + result.mesh.vertices.toLocaleString('en-US'));
    lines.push('Volume: ' + (result.stats.volumeMm3 / 1000).toFixed(2) + ' cm3');
    lines.push('Mass at ' + result.density + ' g/cm3: ' + (result.stats.volumeMm3 / 1000 * result.density).toFixed(1) + ' g');
    lines.push('STL: ' + (result.stlBytes / 1048576).toFixed(2) + ' MB');
    return lines.join('\n');
  }

  root.LithophaneForge = {
    version: VERSION,
    luminance: luminance,
    imageToGray: imageToGray,
    downsample: downsample,
    buildHeightField: buildHeightField,
    buildMesh: buildMesh,
    meshStats: meshStats,
    edgeReport: edgeReport,
    binaryStl: binaryStl,
    readBinaryStl: readBinaryStl,
    reportText: reportText
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
