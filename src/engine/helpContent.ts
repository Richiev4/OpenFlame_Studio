export type HelpSectionId =
  | 'getting-started'
  | 'navigation-shortcuts'
  | 'transforms-triangles'
  | 'variations'
  | 'color-tone-post'
  | 'camera-render-export'
  | 'generators-batch-scripts'
  | 'files-library';

export type HelpIconName =
  | 'book'
  | 'keyboard'
  | 'triangle'
  | 'sparkles'
  | 'palette'
  | 'camera'
  | 'scroll'
  | 'folder';

export type HelpBlock =
  | {
      type: 'paragraph';
      text: string;
    }
  | {
      type: 'heading';
      text: string;
    }
  | {
      type: 'bullets';
      items: ReadonlyArray<{ label: string; detail: string }>;
    }
  | {
      type: 'shortcuts';
      items: ReadonlyArray<{ keys: string; action: string }>;
    }
  | {
      type: 'tip';
      title: string;
      text: string;
    }
  | {
      type: 'code';
      label?: string;
      code: string;
    };

export interface HelpSection {
  id: HelpSectionId;
  title: string;
  subtitle: string;
  icon: HelpIconName;
  keywords: readonly string[];
  blocks: readonly HelpBlock[];
}

export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: 'getting-started',
    title: 'Overview & Quick Start',
    subtitle: 'How OpenFlame Studio renders and organizes your workspace',
    icon: 'book',
    keywords: [
      'intro',
      'overview',
      'workspace',
      'chaos game',
      'progressive',
      'samples',
      'strip',
      'inspector',
      'preset',
    ],
    blocks: [
      {
        type: 'paragraph',
        text: 'OpenFlame Studio is an interactive 2D/3D Fractal Flame generator based on the Chaos Game (IFS) algorithm with log-density tone mapping. Every frame continuously accumulates millions of iterated points into a density histogram and maps them through your color gradient and post-processing pipeline.',
      },
      {
        type: 'heading',
        text: 'Workspace Layout',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Top Bar',
            detail:
              'Access File (Library, .flame XML import/export, PNG export, About), Presets, View overlays, Help, procedural Generators, Random Batch, Mutate, and Flame Scripts.',
          },
          {
            label: 'Random Flame Strip (Left)',
            detail:
              'A vertical strip of live-rendered thumbnails for instant exploration. Toggle its visibility anytime from View → Random Flame Strip.',
          },
          {
            label: 'Viewport & Triangle Editor (Center)',
            detail:
              'Displays the progressive fractal render, optional aspect-ratio crop frame, composition guides, interactive affine transform triangles, and bottom HUD stats.',
          },
          {
            label: 'Inspector & Variations Drawer (Right)',
            detail:
              'Collapsible sections for Viewport Render, 3D Camera, Transforms, Final Transforms, Post-Transforms, Gradient & Coloring, Tone Mapping, and Post-Process. Clicking Variations opens a dedicated two-column variation browser beside the Inspector.',
          },
        ],
      },
      {
        type: 'tip',
        title: 'Quick Workflow',
        text: 'Pick a Generator style or open Random Batch to find an interesting seed, refine geometry by dragging triangles in the viewport, tweak variation weights and gradient stops in the Inspector, then export a high-sample PNG.',
      },
    ],
  },
  {
    id: 'navigation-shortcuts',
    title: 'Navigation & Shortcuts',
    subtitle: 'Viewport camera controls, slider tricks, and keyboard shortcuts',
    icon: 'keyboard',
    keywords: [
      'zoom',
      'pan',
      'rotate',
      'mouse',
      'wheel',
      'space',
      'ctrl',
      'shift',
      'shortcut',
      'hotkey',
      'keyboard',
      'reset',
      'f1',
    ],
    blocks: [
      {
        type: 'heading',
        text: 'Viewport Camera Controls',
      },
      {
        type: 'shortcuts',
        items: [
          { keys: 'Scroll Wheel', action: 'Zoom in / out centered on cursor' },
          { keys: 'Space + Drag', action: 'Pan camera across the fractal plane' },
          { keys: 'Middle-Click + Drag', action: 'Pan camera (no keyboard modifier needed)' },
          { keys: 'Ctrl + Drag', action: 'Rotate viewport camera around center' },
          { keys: 'Ctrl + Shift + Drag', action: 'Rotate camera snapped to 15° increments' },
          { keys: 'View → Reset Camera', action: 'Restore camera to the loaded flame default' },
        ],
      },
      {
        type: 'heading',
        text: 'Editor & UI Shortcuts',
      },
      {
        type: 'shortcuts',
        items: [
          { keys: '? or F1', action: 'Open this Help Center' },
          { keys: 'Esc', action: 'Close active menu or modal dialog' },
          { keys: 'Shift + Rotate Handle', action: 'Snap triangle rotation to 15° steps' },
          { keys: 'Double-Click Slider', action: 'Reset slider parameter to its default value' },
          { keys: 'Double-Click Transform', action: 'Rename a Transform or Final Transform inline' },
        ],
      },
      {
        type: 'tip',
        title: 'Pause & Resume Anytime',
        text: 'Use the Pause / Resume button in the bottom-right viewport HUD (or under Viewport Render in the Inspector) to freeze accumulation while inspecting details or save CPU while editing.',
      },
    ],
  },
  {
    id: 'transforms-triangles',
    title: 'Transforms & Triangle Editor',
    subtitle: 'Affine matrices, Pre/Post modes, Final Transforms, and Symmetry',
    icon: 'triangle',
    keywords: [
      'affine',
      'triangle',
      'xform',
      'final',
      'post',
      'pre',
      'weight',
      'symmetry',
      'bilateral',
      'rotational',
      'handle',
      'color index',
      'color speed',
      'chaos',
      'opacity',
    ],
    blocks: [
      {
        type: 'paragraph',
        text: 'Each Transform (T1, T2, …) defines an affine coordinate system (a, b, c, d, e, f) and a blend of non-linear variations. During rendering, the Chaos Game randomly picks a transform proportional to its Weight, applies its affine matrix, evaluates its variations, and optionally applies its Post-Transform.',
      },
      {
        type: 'heading',
        text: 'Interactive Triangle Handles',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'O Vertex (Origin)',
            detail:
              'Moves the triangle origin (c, f) while keeping the X and Y tip endpoints fixed in world space—reshaping both axes at once.',
          },
          {
            label: 'X & Y Vertices',
            detail:
              'Drag the X or Y tip to scale, shear, or rotate the local X (a, d) or Y (b, e) basis vector.',
          },
          {
            label: 'Triangle Body / Center',
            detail:
              'Drag anywhere inside the triangle polygon or center ring to translate the entire transform without changing its shape.',
          },
          {
            label: 'Rotation Stem Handle',
            detail:
              'Drag the outer circular stem handle to rotate the transform cleanly around its origin. Hold Shift to snap to 15° increments.',
          },
          {
            label: 'Pre / Post Mode Pill',
            detail:
              'When Post-Transforms are enabled, use the floating Pre / Post pill in the viewport to switch triangle editing between standard Pre-Transforms (T1 / FX1) and Post-Transforms (P1 / FX1·P).',
          },
        ],
      },
      {
        type: 'heading',
        text: 'Transform Properties & Symmetry',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Weight, Color Index & Color Speed',
            detail:
              'Weight controls selection probability. Color Index picks where the transform pulls from the gradient (0–1), and Color Speed controls how fast points blend toward that color.',
          },
          {
            label: 'Opacity & Chaos',
            detail:
              'Lower Opacity (or set to 0) to make a transform structural/invisible while still guiding point trajectories. Use Direct Color for variations that output color coordinates.',
          },
          {
            label: 'Final Transforms (FX1, FX2…)',
            detail:
              'Final transforms run once after each iteration without affecting the main feedback loop—ideal for framing, tiling, spherical inversions, or curls. Multiple Final Transforms execute in top-to-bottom order and can be toggled or reordered.',
          },
          {
            label: 'Symmetry Helper',
            detail:
              'Inside the Transforms header, add rotational symmetry (order 2–12) with optional bilateral mirroring to build mandalas and kaleidoscopes in one click.',
          },
        ],
      },
    ],
  },
  {
    id: 'variations',
    title: 'Variations, Parameters & SubFlames',
    subtitle: 'Combining 70+ non-linear formulas, parameters, and nested flames',
    icon: 'sparkles',
    keywords: [
      'variation',
      'linear',
      'julian',
      'juliascope',
      'curl',
      'mobius',
      'ngon',
      'hypertile',
      'crop',
      'subflame',
      'parameter',
      'zero all',
      '3d',
    ],
    blocks: [
      {
        type: 'paragraph',
        text: 'Variations warp the transformed point using non-linear math. Open the Variations drawer from the selected Transform section to search, add, weight, or remove variations across 6 categories: Classic, Polar & Radial, Trig & Wave, Blur & Fractal, 3D, and Parameterized.',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Adding & Weighting',
            detail:
              'Click any variation in the left catalog to add it to the active transform, then adjust its weight from -2 to +2. Negative weights invert the warp direction.',
          },
          {
            label: 'Parameterized Variations (Params)',
            detail:
              'Variations marked Params (such as julian, juliascope, curl, curl3d, waves2, ngon, mobius, pie, bwraps, hypertile1/2, crop, lazysusan, wedge, whorl, auger, flower, escher, flux) automatically expand parameter sliders directly beneath their weight slider.',
          },
          {
            label: 'SubFlame Variation (Sub)',
            detail:
              'Embeds an entire nested Fractal Flame inside a transform! When SubFlame weight is non-zero, an inline SubFlame panel lets you load a built-in preset, generate a random subflame, or paste any .flame XML snippet, plus choose subflame color blending.',
          },
          {
            label: 'Zero All & Remove',
            detail:
              'Click the × button next to a variation to remove it, or click Zero All in the drawer header to clear every variation weight on the current transform.',
          },
        ],
      },
      {
        type: 'tip',
        title: 'Clean Hybrids',
        text: 'Try mixing a small weight of Linear (0.2–0.6) with a structured variation like Julian or Spherical to keep sharp geometry while adding organic branching.',
      },
    ],
  },
  {
    id: 'color-tone-post',
    title: 'Color, Tone Mapping & Post-Process',
    subtitle: 'Gradients, color modes, log-density curves, bloom, and grading',
    icon: 'palette',
    keywords: [
      'gradient',
      'palette',
      'ugr',
      'map',
      'cpt',
      'ggr',
      'zip',
      'coloring mode',
      'color scale',
      'spread colors',
      'brightness',
      'gamma',
      'vibrancy',
      'bloom',
      'chromatic aberration',
      'vignette',
      'tone curve',
      'hue',
    ],
    blocks: [
      {
        type: 'heading',
        text: 'Gradients & Coloring Modes',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Gradient Editor & Browser',
            detail:
              'Click stops to recolor, drag stops to reposition, or open the Gradient Browser to pick built-in palettes and import external gradient packs (.map, .ugr, .cpt, .ggr, or .zip archives).',
          },
          {
            label: 'Coloring Mode & Color Scale',
            detail:
              'Switch between IFS palette blending and geometric/speed coloring modes, then use Color Scale and Spread Colors to distribute transform color indices evenly across the active palette.',
          },
        ],
      },
      {
        type: 'heading',
        text: 'Log-Density Tone Mapping & Post-Process',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Tone Mapping',
            detail:
              'Brightness scales exposure, Gamma lifts midtones and faint tendrils, Vibrancy preserves saturation in bright highlights, and Gamma Threshold / Filter Radius smooth low-density noise.',
          },
          {
            label: 'Post-Processing',
            detail:
              'Non-destructive finishing pass featuring Bloom/Glow intensity & radius, Chromatic Aberration, Vignette, an interactive RGB Tone Curve editor, and Contrast / Saturation / Hue Shift.',
          },
        ],
      },
    ],
  },
  {
    id: 'camera-render-export',
    title: '3D Camera, Framing & Export',
    subtitle: '3D tilt/DOF, viewport render limits, guides, and high-res PNGs',
    icon: 'camera',
    keywords: [
      '3d',
      'pitch',
      'yaw',
      'perspective',
      'dof',
      'depth of field',
      'denoise',
      'samples',
      'hard stop',
      'aspect ratio',
      'composition',
      'thirds',
      'golden spiral',
      'export',
      'png',
      'transparent',
    ],
    blocks: [
      {
        type: 'heading',
        text: 'Viewport Render & Denoiser',
      },
      {
        type: 'bullets',
        items: [
          {
            label: 'Sample Target (Hard Stop)',
            detail:
              'Choose a sample budget (e.g., 5M, 15M, 40M, or Unlimited) in Viewport Render. Once reached, accumulation pauses automatically to save power and optionally triggers auto-denoising.',
          },
          {
            label: 'Adaptive Denoiser',
            detail:
              'Toggle Auto-Denoise, tune Denoise Strength, or click Denoise Now to smooth grainy sparse areas while preserving crisp high-density edges.',
          },
        ],
      },
      {
        type: 'heading',
        text: '3D Camera & Composition Framing',
      },
      {
        type: 'bullets',
        items: [
          {
            label: '3D Camera',
            detail:
              'Tilt the flame in 3D space using Pitch, Yaw, and Perspective, then add cinematic Depth of Field (DOF) and adjust Focal Depth (Z Focus).',
          },
          {
            label: 'Viewport Aspect Sizer',
            detail:
              'Use the bottom-right Aspect Ratio selector to preview exact framing for 16:9, 9:16, 1:1, 4:3, 3:2, 4:5, 21:9, or custom ratios without distorting the render.',
          },
          {
            label: 'Composition Overlays',
            detail:
              'Enable Rule of Thirds, Golden Ratio (Phi Grid), Golden Spiral, Golden Triangles, Diagonals, or Center Crosshair from View or the bottom HUD. Spiral and Triangles include a Flip button.',
          },
        ],
      },
      {
        type: 'heading',
        text: 'High-Resolution PNG Export',
      },
      {
        type: 'paragraph',
        text: 'Click Export PNG in the Top Bar to render an offscreen, full-resolution lossless PNG (up to 4K+ with custom sample targets in millions). Enable Transparent Background for alpha-channel compositing.',
      },
    ],
  },
  {
    id: 'generators-batch-scripts',
    title: 'Generators, Batch, Mutate & Scripts',
    subtitle: 'Procedural discovery, mutations, and JWildfire/JS scripting',
    icon: 'scroll',
    keywords: [
      'generate',
      'random',
      'batch',
      'mutate',
      'script',
      'jwfscript',
      'javascript',
      'undo',
      'rerun',
      're-run',
    ],
    blocks: [
      {
        type: 'bullets',
        items: [
          {
            label: 'Procedural Generator',
            detail:
              'Choose a style (Random All, Julian, Spiral, Bubble, Blur, Symmetry, etc.) next to Generate to synthesize a brand-new flame.',
          },
          {
            label: 'Random Batch (3×2)',
            detail:
              'Renders six fresh procedural flames side-by-side so you can pick your favorite starting point.',
          },
          {
            label: 'Mutate (6 Variations)',
            detail:
              'Generates six progressive mutations around your active flame—ideal for exploring subtle structural or palette variations without losing the core composition.',
          },
          {
            label: 'Flame Scripts & JWildfire Runner',
            detail:
              'Open Scripts to run built-in structural scripts, preview 6 script variations at once, import JWildfire .jwfscript files/folders, or write custom JavaScript scripts.',
          },
          {
            label: 'Re-run & Undo Script',
            detail:
              'After applying a script, Undo Script appears in the Top Bar to restore your pre-script flame, and a floating Re-run pill appears in the viewport for rapid iteration.',
          },
        ],
      },
      {
        type: 'code',
        label: 'Custom Script Helpers (JS Editor)',
        code: `// Available inside custom scripts:
// flame (cloned active FlamePreset), helpers:
const tx = helpers.createTransform({
  weight: 0.5,
  variations: { julian: 1.0 },
  variationParams: { julian: { power: 4, dist: 1.2 } }
});
helpers.rotateTransform(tx, 30);
helpers.scaleTransform(tx, 0.85);
flame.transforms.push(tx);
helpers.harmonizeColors(flame.transforms);
return flame;`,
      },
    ],
  },
  {
    id: 'files-library',
    title: 'Library & .flame XML Files',
    subtitle: 'Saving locally, JSON backups, and Apophysis/JWildfire interoperability',
    icon: 'folder',
    keywords: [
      'save',
      'library',
      'localstorage',
      'json',
      'xml',
      'flame',
      'apophysis',
      'jwildfire',
      'import',
      'export',
      'update save',
    ],
    blocks: [
      {
        type: 'bullets',
        items: [
          {
            label: 'Save / Library (File → Save / Library)',
            detail:
              'Store flames in your browser with auto-captured thumbnails. When editing a saved flame, a floating Update Save * button appears at the top-right of the viewport for one-click saves.',
          },
          {
            label: 'Unsaved Changes Protection',
            detail:
              'If you modify a flame and switch to another preset, generator, or batch item, OpenFlame Studio prompts you to Update, Save as New, or Discard before switching.',
          },
          {
            label: 'JSON Single & Library Backups',
            detail:
              'Inside Save / Library, export a single flame or your entire saved collection as .json for backup or sharing across browsers.',
          },
          {
            label: '.flame XML Import & Export',
            detail:
              'Import and export standard .flame XML files compatible with Apophysis 7X and JWildfire (File → Import .flame XML… / Export .flame XML).',
          },
        ],
      },
      {
        type: 'tip',
        title: 'Browser Storage Tip',
        text: 'Your saved library is stored in browser localStorage. Export a Library JSON backup periodically if you build a large collection.',
      },
    ],
  },
];

export function searchHelpSections(query: string): HelpSection[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...HELP_SECTIONS];

  const terms = normalized.split(/\s+/).filter(Boolean);
  return HELP_SECTIONS.filter((section) => {
    const haystackParts: string[] = [
      section.title,
      section.subtitle,
      ...section.keywords,
    ];
    for (const block of section.blocks) {
      if (block.type === 'paragraph' || block.type === 'heading') {
        haystackParts.push(block.text);
      } else if (block.type === 'tip') {
        haystackParts.push(block.title, block.text);
      } else if (block.type === 'bullets') {
        for (const item of block.items) {
          haystackParts.push(item.label, item.detail);
        }
      } else if (block.type === 'shortcuts') {
        for (const item of block.items) {
          haystackParts.push(item.keys, item.action);
        }
      } else if (block.type === 'code') {
        if (block.label) haystackParts.push(block.label);
        haystackParts.push(block.code);
      }
    }
    const haystack = haystackParts.join(' ').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
