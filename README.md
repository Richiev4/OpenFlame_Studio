# Fractal Flame Studio

A high-performance, browser-based **3D Fractal Flame** generator and interactive editor inspired by **JWildfire** and **Apophysis**. Built with TypeScript, React, and a progressive Monte Carlo `Float32Array` histogram rendering engine.

## Features

### Rendering & 3D Math Engine
* **Progressive 3D Chaos Game:** Real-time `Float32Array` linear histogram accumulation with full Z-axis trajectory support (`ztranslate`, `zscale`, `zcone`, `flatten`, `hemisphere`, `curl3d`).
* **3D Camera & Depth:** Interactive pan, zoom-to-cursor, **Pitch**, **Yaw**, **Perspective** projection, and **Depth of Field (DOF)** bokeh blur.
* **Native High-DPI Sharpness:** Automatically backs the viewport histogram with `devicePixelRatio` scaling for razor-sharp filaments on deep zooms.
* **Smart Sample Control:** Pause/Resume toggle plus configurable automatic **Hard Stop** targets (preset milestones or custom sample limits in millions).

### Variations, SubFlames & Transforms
* **60+ Variations:** Classic Apophysis variations, parameterized JWildfire favorites (`Julian`, `Juliascope`, `Waves2`, `Curl`, `Splits`, `Bwraps`, `Hypertile1/2`, `Elliptic`, `Pie`, `Wedge_Julia`, `Flower`, `Escher`, and more), plus 3D Z-variations.
* **Nested SubFlames (`subflame`):** Embed any built-in preset, generated flame, or imported `.flame` XML inside a transform with independent scale, offset, and color inheritance modes (`Parent`, `Blend`, `SubFlame Palette`).
* **Multi-Stage Final Transforms (`FX` Chain):** Stack, reorder, toggle, and visually edit one or more Final Transforms outside the Chaos Game feedback loop.
* **Interactive Triangle Editor:** Drag, scale, and rotate affine triangles (`O, X, Y`) directly on the canvas, with dynamic variation naming and inline quick-swap menus.

### Exploration & Scripting
* **Structured Procedural Generators:** Built-in archetype recipes (*Botanical Flower*, *Cardioid Heart*, *Sacred Mandala*, *Julian Lace*, *Gnarl*, *Spiral Vortex*, and more).
* **Random Batch & Mutate Grids:** JWildfire-style 6-card visual thumbnail grids for rolling diverse batches or evolving `Subtle`, `Medium`, and `Wild` mutations around your active flame.
* **JavaScript Scripting Engine:** Built-in transformation macros (*Julianize*, *Bubble-Wrap Frame*, *Kaleidoscope*, *Gnarlize*, *3D Lotus Lift*) plus a live custom JS script runner and in-app reference guide.

### Coloring, Denoising & Post-Processing
* **Multi-Shade Coloring Controls:** Per-transform `Color Speed`, one-click `Spread Transform Colors`, and alternative coloring modes (`IFS Classic`, `Radial Distance`, `Step Velocity`, `3D Z-Depth`).
* **Hit-Normalized Density Estimation (DE):** Edge-preserving linear histogram denoiser that automatically cleans sparse background grain when your Hard Stop target is reached—without blurring crisp filaments or muddying colors.
* **Real-Time HDR Post-Processing:** Instantaneous `Black/White Point` Levels, Highlight Compression, interactive spline **Tone Curve** editor, Hue/Saturation/Contrast controls, and separable **Threshold Bloom**.
* **Import & Export:** Standard Apophysis/JWildfire `.flame` XML import/export and high-resolution PNG rendering (with optional transparent background).

---
