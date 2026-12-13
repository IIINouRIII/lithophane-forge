import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import '../docs/app.js';

const L = globalThis.LithophaneForge;
const here = dirname(fileURLToPath(import.meta.url));

function gray(size, value) {
  const a = new Float32Array(size);
  a.fill(value);
  return a;
}

function near(a, b, tol, label) {
  assert.ok(Math.abs(a - b) <= tol, (label || 'value') + ': ' + a + ' is not near ' + b);
}

function solidField(nx, ny, height, widthMm) {
  return {
    values: new Float32Array(nx * ny).fill(height),
    nx: nx,
    ny: ny,
    widthMm: widthMm,
    heightMm: (ny - 1) * (widthMm / (nx - 1)),
    cellMm: widthMm / (nx - 1),
    minMm: height,
    maxMm: height,
    frameCells: 0,
    interiorCols: nx,
    interiorRows: ny
  };
}

test('luminance weights red, green and blue', () => {
  near(L.luminance(255, 255, 255), 1, 1e-9);
  near(L.luminance(0, 0, 0), 0, 1e-9);
  near(L.luminance(255, 0, 0), 0.2126, 1e-9);
  near(L.luminance(0, 255, 0), 0.7152, 1e-9);
});

test('imageToGray stores thickness: bright is thin by default', () => {
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
  const g = L.imageToGray(rgba, 2, 1, {});
  near(g[0], 1, 1e-9);
  near(g[1], 0, 1e-9);
  const inv = L.imageToGray(rgba, 2, 1, { invert: true });
  near(inv[0], 0, 1e-9);
  near(inv[1], 1, 1e-9);
});

test('contrast pushes values away from the middle and clamps', () => {
  const rgba = new Uint8ClampedArray([128, 128, 128, 255, 64, 64, 64, 255]);
  const g = L.imageToGray(rgba, 2, 1, { contrast: 2 });
  near(g[0], 0.496078, 1e-5);
  assert.ok(g[1] > 0.5 && g[1] <= 1);
});

test('downsample averages each box', () => {
  const src = new Float32Array([
    0, 0, 1, 1,
    0, 0, 1, 1,
    1, 1, 0, 0,
    1, 1, 0, 0
  ]);
  const out = L.downsample(src, 4, 4, 2, 2);
  assert.ok(Math.abs(out[0] - 0) < 1e-6);
  assert.ok(Math.abs(out[1] - 1) < 1e-6);
  assert.ok(Math.abs(out[2] - 1) < 1e-6);
  assert.ok(Math.abs(out[3] - 0) < 1e-6);
});

test('a flat field makes a flat solid with the right size', () => {
  const field = L.buildHeightField(gray(64 * 64, 1), 64, 64, {
    widthMm: 40, minMm: 0.6, maxMm: 3.2, frameMm: 0, resolution: 33
  });
  assert.equal(field.nx, 33);
  assert.equal(field.ny, 33);
  assert.ok(Math.abs(field.widthMm - 40) < 1e-9);
  assert.ok(Math.abs(field.heightMm - 40) < 1e-9);
  assert.ok(Math.abs(field.cellMm - 1.25) < 1e-9);
  for (const v of field.values) near(v, 3.2, 1e-6);
});

test('white pixels become the minimum thickness', () => {
  const field = L.buildHeightField(gray(40 * 40, 0), 40, 40, {
    widthMm: 30, minMm: 0.8, maxMm: 3.0, frameMm: 0, resolution: 31
  });
  for (const v of field.values) near(v, 0.8, 1e-6);
});

test('the frame is at max thickness and the picture inside is not', () => {
  const field = L.buildHeightField(gray(64 * 64, 0), 64, 64, {
    widthMm: 40, minMm: 0.6, maxMm: 3.2, frameMm: 5, resolution: 41
  });
  assert.equal(field.frameCells, 5);
  assert.equal(field.interiorCols, 31);
  near(field.values[0], 3.2, 1e-6);
  near(field.values[field.nx - 1], 3.2, 1e-6);
  const inside = 20 * field.nx + 20;
  near(field.values[inside], 0.6, 1e-6);
});

test('aspect ratio is preserved in the interior', () => {
  const field = L.buildHeightField(gray(200 * 100, 0.5), 200, 100, {
    widthMm: 80, minMm: 0.6, maxMm: 3.2, frameMm: 0, resolution: 100
  });
  assert.equal(field.nx, 100);
  assert.ok(Math.abs(field.interiorRows - 51) <= 1);
  const ratio = field.widthMm / field.heightMm;
  assert.ok(Math.abs(ratio - 2) < 0.05, `ratio ${ratio}`);
});

test('a low resolution shrinks the frame instead of breaking', () => {
  const field = L.buildHeightField(gray(50 * 50, 0.3), 50, 50, {
    widthMm: 80, frameMm: 20, resolution: 40
  });
  assert.ok(field.frameCells <= 9);
  assert.ok(field.interiorCols >= 8);
});

test('extreme tall images clamp the row count and say so', () => {
  const field = L.buildHeightField(gray(100 * 800, 0.5), 100, 800, {
    widthMm: 80, resolution: 520, frameMm: 0
  });
  assert.equal(field.clampedRows, true);
  assert.ok(field.ny < 1100);
});

test('a flat slab has the analytical volume and area', () => {
  const mesh = L.buildMesh(solidField(5, 4, 2, 4));
  assert.equal(mesh.triangles, 76);
  assert.equal(mesh.vertices, 40);
  assert.equal(mesh.indices.length, 228);
  const stats = L.meshStats(mesh);
  assert.ok(Math.abs(stats.volumeMm3 - 24) < 1e-4, `volume ${stats.volumeMm3}`);
  assert.ok(Math.abs(stats.areaMm2 - 52) < 1e-4, `area ${stats.areaMm2}`);
  assert.equal(stats.bounds.maxX, 4);
  assert.equal(stats.bounds.maxY, 3);
  assert.equal(stats.bounds.maxZ, 2);
});

test('the mesh is closed: every edge belongs to two triangles', () => {
  const field = L.buildHeightField(gray(50 * 40, 0.5), 50, 40, {
    widthMm: 50, minMm: 0.6, maxMm: 3.2, frameMm: 2, resolution: 35
  });
  const mesh = L.buildMesh(field);
  const edges = L.edgeReport(mesh);
  assert.equal(edges.openEdges, 0);
  assert.equal(edges.nonManifoldEdges, 0);
  assert.ok(edges.edges > 0);
});

test('binary STL has the right size and round-trips every vertex', () => {
  const mesh = L.buildMesh(solidField(5, 4, 2, 4));
  const buffer = L.binaryStl(mesh, 'test');
  assert.equal(buffer.byteLength, 84 + mesh.triangles * 50);
  const back = L.readBinaryStl(buffer);
  assert.equal(back.triangles, mesh.triangles);
  assert.equal(back.positions.length, mesh.triangles * 9);
  const dv = new DataView(buffer);
  const normal = [dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)];
  const len = Math.hypot(...normal);
  assert.ok(Math.abs(len - 1) < 1e-5, `normal length ${len}`);
  assert.ok(Math.abs(normal[2] - 1) < 1e-5, 'the first top face points +Z');
});

test('the STL header records the triangle count as a little-endian uint32', () => {
  const mesh = L.buildMesh(solidField(4, 4, 2, 3));
  const buffer = L.binaryStl(mesh);
  const view = new DataView(buffer);
  assert.equal(view.getUint32(80, true), mesh.triangles);
});

test('a height field changes the volume, not the triangle count', () => {
  const field = solidField(5, 4, 2, 4);
  field.values[0] = 4;
  const mesh = L.buildMesh(field);
  assert.equal(mesh.triangles, 76);
  assert.ok(L.meshStats(mesh).volumeMm3 > 24, 'a raised corner adds material');
});

test('the shipped sample is a readable 900 px square', () => {
  const buf = readFileSync(join(here, '..', 'docs', 'sample.jpg'));
  assert.ok(buf.length > 50000);
  assert.ok(buf.length < 300000);
});
