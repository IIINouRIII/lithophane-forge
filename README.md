# Lithophane Forge

[![tests](https://github.com/IIINouRIII/lithophane-forge/actions/workflows/tests.yml/badge.svg)](https://github.com/IIINouRIII/lithophane-forge/actions/workflows/tests.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Turn a photo into a printable lithophane STL, in your browser.** Bright pixels
become thin, dark pixels become thick, and a frame holds the panel together.
The result is one closed solid, sized in millimetres, ready for a slicer.

No install. No account. No upload — the image is read and converted on your
computer.

![Lithophane Forge window: the sunflower sample as a raised 80 mm solid, with 270,396 triangles, 15.64 cm³ and a 12.89 MB STL](docs/screenshot.png)

**[Open the app →](https://iiinouriii.github.io/lithophane-forge/)** · a built-in
sunflower works without a file.

## Why

A lithophane is a simple idea with a geometry problem inside it. The picture is
a height field, but a slicer needs a solid: a closed surface with a back, walls
and a consistent winding. Many image-to-STL tools stop at the height field and
leave the repair to you.

Lithophane Forge builds the closed solid in one pass. Every edge is shared by
exactly two triangles, the normals point outwards, and the result opens in a
slicer without a repair step. The 80 mm sample (270,396 triangles) loads in
trimesh as watertight with consistent winding and a volume of 15.64 cm³.

## What you control

| Setting | Default | What it does |
| --- | --- | --- |
| Width | 80 mm | Physical width; height follows the photo's aspect ratio |
| Thin part | 0.6 mm | Thickness of a white pixel |
| Thick part | 3.2 mm | Thickness of a black pixel and of the frame |
| Frame | 3 mm | Border held at full thickness; set 0 for a bare panel |
| Resolution | 260 px | Samples across the width; more detail, larger STL |
| Contrast | 1.00× | Expands or compresses the midtones around grey |
| Invert | off | Swaps light and dark: dark pixels become thin |

The viewer is a software-rendered solid view. Drag to turn it, wheel to zoom,
double-click to reset. The statistics update with every change: triangles,
mesh size, volume, mass at 1.24 g/cm³, STL size and sampling pitch. Export a
binary STL, a PNG of the preview, or a text report.

## How the mesh is built

1. **Luminance.** Each pixel becomes `0.2126 R + 0.7152 G + 0.0722 B`, scaled
   to 0–1. Contrast is applied around 0.5 and the result is clamped. Bright is
   thin; invert flips it.
2. **Grid.** The image is box-filtered to the sample grid. Width fixes the cell
   size; height follows the image aspect. The frame is a ring of cells at full
   thickness.
3. **Height.** Each top vertex is at
   `min + (max − min) × thicknessFraction`. Each bottom vertex is at Z = 0.
4. **Closure.** Two triangles per top cell, two per bottom cell, and two per
   boundary segment on each of the four walls. The winding is outward on every
   face: top +Z, bottom −Z, front −Y, back +Y, left −X, right +X.
5. **STL.** A binary STL with a computed normal per face. 84 bytes of header
   and 50 bytes per triangle.

The grid is built from typed arrays, so a 270,000-triangle mesh is ready in
about 60 ms on a laptop. The preview uses a smaller grid (150 samples) and a
z-buffer rasterizer in Canvas 2D; the download uses the full grid.

## Files

| File | Role |
| --- | --- |
| `docs/app.js` | Luminance, resampling, height field, mesh, STL reader/writer. No DOM. |
| `docs/ui.js` | Controls, software 3D preview, exports |
| `docs/index.html` | The page and its styles |
| `docs/sample.jpg` | 900 × 900 sunflower used by the sample link |
| `tests/app.test.mjs` | 16 Node tests |
| `docs/tests.html` | 10 browser tests, including a real page load and render |

There is no build step and no dependency.

## Run it

Open `docs/index.html` in a browser. For the built-in sample, serve the folder:

```bash
python -m http.server 8792 --bind 127.0.0.1 --directory docs
# open http://127.0.0.1:8792/
# tests: http://127.0.0.1:8792/tests.html
```

## Test it

```bash
node --test tests/app.test.mjs
```

The Node suite checks the luminance weights, the default bright-is-thin mapping,
contrast clamping, box downsampling, the frame, aspect ratio, the analytical
volume and area of a flat slab, edge manifoldness (every edge twice), the
binary STL size and round-trip, and the shipped sample. The browser page repeats
the core checks and loads the real page in an iframe, then verifies the mesh,
the renderer and a width change.

GitHub Actions runs the Node suite on every push and pull request.

## Printing

- Print it **standing up**, with the picture facing the nozzle. A 0.4 mm nozzle
  and 100% infill work well; use 0.1–0.16 mm layers for smoother gradients.
- The thin part needs to be printable. Below 0.5 mm, light can leak through the
  base and the panel gets fragile.
- White filament gives the cleanest result. Hold it in front of a lamp or a
  window; the frame keeps the edges straight.
- The STL is in millimetres. A 80 mm panel takes about 20 g of PLA at the
  default settings.

## Limits

- One image per mesh. No cropping, rotation or perspective correction; prepare
  the photo before loading it.
- The image is reduced to at most 1400 px on its long side before sampling.
- Resolution is capped at 480 samples across, and the total grid is capped at
  520,000 nodes to keep the browser responsive.
- The preview is a solid view, not a backlit simulation. A thin panel can look
  flat in the preview and still read well when lit.
- The frame is rectangular. There are no holes, stands or curved panels.
- An image above 30 MB is refused.

## License

MIT.
