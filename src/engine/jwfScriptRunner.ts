import type {
  AffineMatrix,
  FlamePreset,
  GradientStop,
  ParameterizedVariationId,
  Transform,
  VariationId,
  VariationParams,
} from '../types/flame';
import {
  buildGradientLUT,
  clamp01,
  cloneGradientStops,
  normalizeGradientStops,
  rgbToHex,
} from './gradient';
import { clonePostProcessSettings } from './postProcess';
import { clonePreset } from './presets';
import {
  cloneVariationParams,
  createDefaultVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  isParameterizedVariation,
  VARIATION_DEFINITIONS,
  VARIATION_PARAM_SPECS,
} from './variations';

export interface JwfScriptResult {
  flame?: FlamePreset;
  error?: string;
}

const VALID_VARIATION_IDS = new Set<VariationId>(
  VARIATION_DEFINITIONS.map((def) => def.id)
);

const RANDOM_VARIATION_POOL: readonly string[] = VARIATION_DEFINITIONS.filter(
  (def) => def.id !== 'subflame'
).map((def) => def.id);

const SKIPPED_3D_ONLY_VARIATIONS = new Set<string>();

const JWF_VARIATION_ALIASES: Readonly<Record<string, VariationId>> = {
  linear: 'linear',
  linear3d: 'linear',
  lineart: 'linear',
  lineart3d: 'linear',
  pre_linear: 'linear',
  post_linear: 'linear',
  sinusoidal: 'sinusoidal',
  sinusoidal3d: 'sinusoidal',
  spherical: 'spherical',
  spherical3d: 'spherical3d',
  sphericaln: 'spherical',
  hemisphere: 'hemisphere',
  ztranslate: 'ztranslate',
  zscale: 'zscale',
  zcone: 'zcone',
  zblur: 'zblur',
  pre_rotate_x: 'pre_rotate_x',
  pre_rotate_y: 'pre_rotate_y',
  pre_ztranslate: 'pre_ztranslate',
  pre_zscale: 'pre_zscale',
  pre_flatten: 'pre_flatten',
  post_rotate_x: 'post_rotate_x',
  post_rotate_y: 'post_rotate_y',
  post_ztranslate: 'post_ztranslate',
  post_zscale: 'post_zscale',
  post_flatten: 'post_flatten',
  flatten: 'flatten',
  torus3d: 'torus3d',
  swirl: 'swirl',
  swirl3: 'swirl',
  swirl3r: 'swirl',
  julia: 'julia',
  julia3d: 'julia3dz',
  julia3dz: 'julia3dz',
  juliaq: 'julia',
  mandelbulb: 'mandelbulb',
  menger_sponge: 'menger_sponge',
  menger: 'menger_sponge',
  sierpinski3d: 'sierpinski3d',
  sierpinski_3d: 'sierpinski3d',
  supershape3d: 'supershape3d',
  supershape: 'supershape3d',
  helix3d: 'helix3d',
  helix: 'helix3d',
  primitives3d: 'primitives3d',
  primitives_wf: 'primitives3d',
  bubble: 'bubble',
  bubble3d: 'bubble3d',
  bubble2: 'bubble',
  bubblet3d: 'bubble',
  eyefish: 'eyefish',
  horseshoe: 'horseshoe',
  spiral: 'spiral',
  spiralwing: 'spiral',
  diamond: 'diamond',
  polar: 'polar',
  polar2: 'polar',
  handkerchief: 'handkerchief',
  heart: 'heart',
  heart_wf: 'heart',
  disc: 'disc',
  disc2: 'disc',
  disc3d: 'disc',
  hyperbolic: 'hyperbolic',
  ex: 'ex',
  fisheye: 'fisheye',
  exponential: 'exponential',
  exp: 'exponential',
  cosine: 'cosine',
  cross: 'cross',
  tangent: 'tangent',
  tangent3d: 'tangent',
  blur: 'blur',
  blur3d: 'blur',
  radial_blur: 'blur',
  pre_blur: 'blur',
  gaussian: 'gaussian',
  gaussian_blur: 'gaussian',
  glynnia: 'glynnia',
  glynnsim1: 'glynnia',
  glynnsim2: 'glynnia',
  glynnsim3: 'glynnia',
  loonie: 'loonie',
  loonie2: 'loonie',
  loonie_3d: 'loonie',
  scry: 'scry',
  scry2: 'scry',
  scry_3d: 'scry',
  bent: 'bent',
  bent2: 'bent',
  square: 'square',
  square3d: 'square',
  blade: 'blade',
  blade3d: 'blade',
  rays: 'rays',
  rays1: 'rays',
  rays2: 'rays',
  rays3: 'rays',
  twintrian: 'twintrian',
  popcorn: 'popcorn',
  popcorn2: 'popcorn',
  popcorn2_3d: 'popcorn',
  julian: 'julian',
  julian2: 'julian',
  julian3d: 'julian3d',
  julian3dx: 'julian',
  julian2dc: 'julian',
  juliascope: 'juliascope',
  juliascope3d: 'juliascope3d',
  juliascope3dc: 'juliascope3d',
  curl: 'curl',
  curl3d: 'curl3d',
  curl_sp: 'curl',
  waves: 'waves2',
  waves2: 'waves2',
  waves2_wf: 'waves2',
  waves2b: 'waves2',
  waves2_3d: 'waves2_3d',
  waves3_wf: 'waves2',
  waves4_wf: 'waves2',
  ngon: 'ngon',
  mobius: 'mobius',
  mobius3d: 'mobius',
  mobiusn: 'mobius',
  mobius_strip: 'mobius_strip',
  mobius_strip_3d: 'mobius_strip',
  mobiusstrip: 'mobius_strip',
  splits: 'splits',
  splits3d: 'splits3d',
  pie: 'pie',
  pie3d: 'pie',
  rectangles: 'rectangles',
  fan: 'fan2',
  fan2: 'fan2',
  rings: 'rings2',
  rings2: 'rings2',
  perspective: 'perspective',
  bwraps: 'bwraps',
  bwraps7: 'bwraps',
  bwraps2: 'bwraps',
  hypertile: 'hypertile1',
  hypertile1: 'hypertile1',
  hypertile3d: 'hypertile1',
  hypertile3d1: 'hypertile1',
  hypertile2: 'hypertile2',
  hypertile3d2: 'hypertile2',
  elliptic: 'elliptic',
  elliptic2: 'elliptic',
  crop: 'crop',
  cropn: 'crop',
  lazysusan: 'lazysusan',
  boarders: 'boarders',
  boarders2: 'boarders',
  wedge: 'wedge',
  wedge_sph: 'wedge',
  wedge_julia: 'wedge_julia',
  whorl: 'whorl',
  auger: 'auger',
  flower: 'flower',
  flower_db: 'flower',
  escher: 'escher',
  secant: 'secant',
  secant2: 'secant',
  arch: 'arch',
  flux: 'flux',
};

const PARAM_KEY_ALIASES: Readonly<Record<string, string>> = {
  freq_x: 'freqx',
  freq_y: 'freqy',
  freq_z: 'freqz',
  scale_x: 'scalex',
  scale_y: 'scaley',
  scale_z: 'scalez',
  cell_size: 'cellsize',
  major_radius: 'majorRadius',
  minor_radius: 'minorRadius',
  rea: 're_a',
  ima: 'im_a',
  reb: 're_b',
  imb: 'im_b',
  rec: 're_c',
  imc: 'im_c',
  red: 're_d',
  imd: 'im_d',
  scatter: 'scatter_area',
  cx: 'c1',
  cy: 'c2',
  cz: 'c3',
};

function resolveVariationId(rawName: string): VariationId | null {
  const normalized = rawName.trim().toLowerCase();
  if (!normalized || SKIPPED_3D_ONLY_VARIATIONS.has(normalized)) {
    return null;
  }
  if (JWF_VARIATION_ALIASES[normalized]) {
    return JWF_VARIATION_ALIASES[normalized];
  }
  if (VALID_VARIATION_IDS.has(normalized as VariationId)) {
    return normalized as VariationId;
  }
  const stripped = normalized
    .replace(/^(?:pre_|post_|dc_)/, '')
    .replace(/(?:_?3d|_wf|_js)$/, '');
  if (JWF_VARIATION_ALIASES[stripped]) {
    return JWF_VARIATION_ALIASES[stripped];
  }
  if (VALID_VARIATION_IDS.has(stripped as VariationId)) {
    return stripped as VariationId;
  }
  return null;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function isIdentityAffine(m: AffineMatrix): boolean {
  return (
    Math.abs(m.a - 1) < 1e-6 &&
    Math.abs(m.b) < 1e-6 &&
    Math.abs(m.c) < 1e-6 &&
    Math.abs(m.d) < 1e-6 &&
    Math.abs(m.e - 1) < 1e-6 &&
    Math.abs(m.f) < 1e-6
  );
}

const JWF_OBJECT_GETTER_RE =
  /^get.*(?:Settings|Config|Info|Options|Mixer|Shader|Light|Camera|Curve|Channel|Environment|Helper|Manager|Builder|Service|Factory)$/;
const JWF_LIST_GETTER_RE =
  /^get.*(?:Lights|Materials|Shaders|Layers|XForms|Variations|Items|List|Entries|Colors|Palettes|Points|Flames|Controls|Steps)$/;
const JS_INTERNAL_PROPS = new Set([
  'then',
  'catch',
  'finally',
  'toJSON',
  'constructor',
  'valueOf',
  'toString',
]);

function getDefaultForUnknownGetter(
  prop: string,
  dynamicProps: Map<string, unknown>,
  ownerLabel: string
): unknown {
  const key = prop.slice(3);
  if (dynamicProps.has(key)) {
    return dynamicProps.get(key);
  }
  if (JWF_LIST_GETTER_RE.test(prop)) {
    const list = new JwfList<unknown>();
    dynamicProps.set(key, list);
    return list;
  }
  if (JWF_OBJECT_GETTER_RE.test(prop)) {
    const subObj = createFallbackJavaInstance(`${ownerLabel}.${key}`);
    dynamicProps.set(key, subObj);
    return subObj;
  }
  return 0;
}

function wrapWithGracefulJwfProxy<T extends object>(instance: T): T {
  const dynamicProps = new Map<string, unknown>();
  const ownerLabel = instance.constructor?.name || 'JwfObject';
  return new Proxy(instance, {
    get(target, prop, receiver) {
      if (prop in target || typeof prop === 'symbol') {
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      if (typeof prop === 'string') {
        if (JS_INTERNAL_PROPS.has(prop)) {
          return Reflect.get(target, prop, receiver);
        }
        if (/^set[A-Z]/.test(prop)) {
          const key = prop.slice(3);
          return (val: unknown) => {
            dynamicProps.set(key, val);
          };
        }
        if (/^get[A-Z]/.test(prop)) {
          return () => getDefaultForUnknownGetter(prop, dynamicProps, ownerLabel);
        }
        if (/^is[A-Z]/.test(prop)) {
          const key = prop.slice(2);
          return () => Boolean(dynamicProps.get(key));
        }
        if (/^[a-z][A-Za-z0-9_]*$/.test(prop)) {
          return (..._args: unknown[]) =>
            createFallbackJavaInstance(`${ownerLabel}.${prop}`);
        }
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

// ---------------------------------------------------------------------------
// JWildfire Script Detector
// ---------------------------------------------------------------------------

export function isJwfScript(code: string): boolean {
  return (
    /\bimport\s+(?:static\s+)?(?:org\.jwildfire|java\.|javax\.)/m.test(code) ||
    /\bpublic\s+void\s+run\s*\(\s*ScriptRunnerEnvironment\b/.test(code) ||
    /\bScriptRunnerEnvironment\b/.test(code) ||
    /\b(?:XFormTransformService|VariationFuncList)\b/.test(code)
  );
}

// ---------------------------------------------------------------------------
// Java-to-JavaScript Transpiler (for Janino / JWildfire .jwfscript)
// ---------------------------------------------------------------------------

const JAVA_TYPE_KEYWORDS = [
  'double',
  'float',
  'int',
  'long',
  'short',
  'byte',
  'boolean',
  'char',
  'void',
  'String',
  'Object',
  'Integer',
  'Double',
  'Float',
  'Long',
  'Boolean',
  'Number',
  'Character',
  'Flame',
  'Layer',
  'XForm',
  'Variation',
  'VariationFunc',
  'RGBPalette',
  'RGBColor',
  'Color',
  'EditPlane',
  'SymmetryKind',
  'Random',
  'AbstractRandomGenerator',
  'MarsagliaRandomGenerator',
  'ScriptRunnerEnvironment',
  'StringBuilder',
  'StringBuffer',
  'List',
  'ArrayList',
  'LinkedList',
  'Map',
  'HashMap',
  'Set',
  'HashSet',
  'Collection',
  'Iterator',
  'Exception',
  'Throwable',
  'GradientCreator',
  'RandomGradientGenerator',
  'AllRandomGradientGenerator',
  'FlameTransformationContext',
  'Point',
  'Point2D',
  'AffineTransform',
  'VariationFuncType',
  'UniversalPaletteReader',
  'PaletteReader',
  'UGRReader',
  'MAPReader',
  'XMLPaletteReader',
  'DrawMode',
  'PostSymmetryType',
  'SymmetryType',
  'ColorType',
  'BGColorType',
  'Shading',
  'SolidRenderSettings',
  'MaterialSettings',
  'PointLight',
  'ShadowType',
  'Stereo3dSettings',
  'File',
  'FileReader',
  'BufferedReader',
  'InputStream',
  'ByteArrayInputStream',
  'StringReader',
];

const JAVA_CONTROL_WORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'try',
  'catch',
  'finally',
  'return',
  'throw',
  'throws',
  'new',
  'break',
  'continue',
  'instanceof',
  'extends',
  'implements',
  'class',
  'interface',
  'enum',
  'import',
  'package',
  'super',
  'this',
  'true',
  'false',
  'null',
]);

function maskStringsAndComments(source: string): { masked: string; strings: string[] } {
  const strings: string[] = [];
  let out = '';
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : '';

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let lit = ch;
      i++;
      while (i < n) {
        const c = source[i];
        lit += c;
        if (c === '\\' && i + 1 < n) {
          i++;
          lit += source[i];
          i++;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      const token = `__JWF_STR_${strings.length}__`;
      strings.push(lit);
      out += token;
      continue;
    }

    out += ch;
    i++;
  }

  return { masked: out, strings };
}

function findMatchingBrace(str: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function convertBracesToBracketsRecursive(block: string): string {
  let result = '';
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === '{') result += '[';
    else if (ch === '}') result += ']';
    else result += ch;
  }
  return result;
}

function replaceNewArrayInitializers(code: string): string {
  const re = /\bnew\s+[A-Za-z_$][A-Za-z0-9_$.]*(?:\s*\[\s*\])+\s*\{/g;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(code)) !== null) {
    const openBrace = match.index + match[0].length - 1;
    const closeBrace = findMatchingBrace(code, openBrace);
    if (closeBrace === -1) continue;
    result += code.slice(lastIndex, match.index);
    const inner = code.slice(openBrace, closeBrace + 1);
    result += convertBracesToBracketsRecursive(inner);
    lastIndex = closeBrace + 1;
    re.lastIndex = lastIndex;
  }

  result += code.slice(lastIndex);
  return result;
}

function replaceTypedArrayBraceDecls(code: string): string {
  const typeAlternation = JAVA_TYPE_KEYWORDS.join('|');
  const re = new RegExp(
    `(?:(?:public|private|protected)\\s+)?(?:static\\s+)?(?:final\\s+)?(?:${typeAlternation}|[A-Z][A-Za-z0-9_]*)(?:<[^;{}()]*>)?\\s*(?:\\[\\s*\\])+\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*=\\s*\\{|` +
      `(?:(?:public|private|protected)\\s+)?(?:static\\s+)?(?:final\\s+)?(?:${typeAlternation}|[A-Z][A-Za-z0-9_]*)(?:<[^;{}()]*>)?\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*(?:\\[\\s*\\])+\\s*=\\s*\\{`,
    'g'
  );

  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(code)) !== null) {
    const varName = match[1] || match[2];
    if (!varName || JAVA_CONTROL_WORDS.has(varName)) continue;
    const openBrace = match.index + match[0].length - 1;
    const closeBrace = findMatchingBrace(code, openBrace);
    if (closeBrace === -1) continue;
    result += code.slice(lastIndex, match.index);
    result += `let ${varName} = ${convertBracesToBracketsRecursive(
      code.slice(openBrace, closeBrace + 1)
    )}`;
    lastIndex = closeBrace + 1;
    re.lastIndex = lastIndex;
  }

  result += code.slice(lastIndex);
  return result;
}

function stripParamListTypes(rawParams: string): string {
  const trimmed = rawParams.trim();
  if (!trimmed) return '';

  const parts: string[] = [];
  let current = '';
  let angleDepth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '<') angleDepth++;
    else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
    else if (ch === ',' && angleDepth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());

  return parts
    .map((param) => {
      if (param.includes('=')) return param;
      const cleaned = param.replace(/\s*\[\s*\]/g, '').trim();
      const isVarargs = /\.\.\./.test(cleaned);
      const tokens = cleaned.split(/[\s.]+/).filter(Boolean);
      const name = tokens[tokens.length - 1] ?? 'arg';
      return isVarargs ? `...${name}` : name;
    })
    .join(', ');
}

function unwrapTopLevelScriptClass(code: string): string {
  const classRe =
    /^\s*(?:(?:public|private|protected)\s+)?(?:static\s+)?(?:final\s+)?(?:abstract\s+)?class\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s*<[^;{}()]*>)?(?:\s+extends\s+[A-Za-z0-9_.<>]+)?(?:\s+implements\s+[A-Za-z0-9_.,<>\s]+)?\s*\{/m;
  const match = classRe.exec(code);
  if (!match) return code;
  const openBrace = match.index + match[0].length - 1;
  const closeBrace = findMatchingBrace(code, openBrace);
  if (closeBrace === -1) return code;
  const inner = code.slice(openBrace + 1, closeBrace);
  if (!/\brun\s*\(/.test(inner)) return code;
  return `${code.slice(0, match.index)}\n${inner}\n${code.slice(closeBrace + 1)}`;
}

function replaceMethodDeclarations(code: string): {
  code: string;
  methodNames: string[];
} {
  const typeAlternation = JAVA_TYPE_KEYWORDS.join('|');
  const re = new RegExp(
    `(^|[;{}])\\s*(?:(?:public|private|protected)\\s+)?(?:static\\s+)?(?:final\\s+)?(?:synchronized\\s+)?(?:${typeAlternation}|[A-Z][A-Za-z0-9_]*)(?:<[^;{}()]*>)?(?:\\s*\\[\\s*\\])*\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*\\(([^)]*)\\)\\s*(?:throws\\s+[A-Za-z0-9_.,\\s]+)?\\s*\\{`,
    'gm'
  );

  const methodNames: string[] = [];
  let replaced = code.replace(
    re,
    (full, prefix: string, name: string, params: string) => {
      if (JAVA_CONTROL_WORDS.has(name)) {
        return full;
      }
      methodNames.push(name);
      return `${prefix}function ${name}(${stripParamListTypes(params)}) {`;
    }
  );

  // Also strip Java types inside JS-style `function name(Type param) {` declarations
  replaced = replaced.replace(
    /\bfunction(?:\s+([A-Za-z_$][A-Za-z0-9_$]*))?\s*\(([^)]*)\)\s*\{/g,
    (full, name: string | undefined, params: string) => {
      if (name) methodNames.push(name);
      if (!params.trim() || /[{}=]|\[[^\]]+\]/.test(params)) {
        return full;
      }
      const stripped = stripParamListTypes(params);
      return name ? `function ${name}(${stripped}) {` : `function (${stripped}) {`;
    }
  );

  return { code: replaced, methodNames };
}

function findUnaryOperandEnd(str: string, start: number): number {
  let i = start;
  const n = str.length;
  while (i < n && /\s/.test(str[i])) i++;
  if (i >= n) return i;

  while (i < n && (str[i] === '+' || str[i] === '-' || str[i] === '~' || str[i] === '!')) {
    i++;
    while (i < n && /\s/.test(str[i])) i++;
  }

  if (i < n && str[i] === '(') {
    let depth = 0;
    while (i < n) {
      if (str[i] === '(') depth++;
      else if (str[i] === ')') {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
      i++;
    }
  } else {
    while (i < n && /[A-Za-z0-9_$.]/.test(str[i])) i++;
  }

  // Follow postfix chains: .prop, (...), [...]
  while (i < n) {
    const ch = str[i];
    if (ch === '.') {
      i++;
      while (i < n && /[A-Za-z0-9_$]/.test(str[i])) i++;
    } else if (ch === '(' || ch === '[') {
      const open = ch;
      const close = ch === '(' ? ')' : ']';
      let depth = 0;
      while (i < n) {
        if (str[i] === open) depth++;
        else if (str[i] === close) {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
    } else {
      break;
    }
  }

  return i;
}

function replaceIntegerCasts(code: string): string {
  const re = /\(\s*(?:int|long|short|byte)\s*\)/g;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(code)) !== null) {
    const operandStart = match.index + match[0].length;
    const operandEnd = findUnaryOperandEnd(code, operandStart);
    const operand = code.slice(operandStart, operandEnd).trim();
    if (!operand) continue;

    result += code.slice(lastIndex, match.index);
    if (operand.startsWith('(') && operand.endsWith(')')) {
      result += `Math.trunc${operand}`;
    } else {
      result += `Math.trunc(${operand})`;
    }
    lastIndex = operandEnd;
    re.lastIndex = lastIndex;
  }

  result += code.slice(lastIndex);
  return result;
}

function findReceiverStart(str: string, dotIndex: number): number {
  let i = dotIndex - 1;
  while (i >= 0 && /\s/.test(str[i])) i--;

  while (i >= 0) {
    const ch = str[i];
    if (ch === ')' || ch === ']') {
      const close = ch;
      const open = ch === ')' ? '(' : '[';
      let depth = 0;
      while (i >= 0) {
        if (str[i] === close) depth++;
        else if (str[i] === open) {
          depth--;
          if (depth === 0) {
            i--;
            break;
          }
        }
        i--;
      }
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      while (i >= 0 && /[A-Za-z0-9_$]/.test(str[i])) i--;
      if (i >= 0 && str[i] === '.') {
        i--;
        continue;
      }
      break;
    }
    break;
  }

  return i + 1;
}

function rewriteReceiverMethod(
  code: string,
  methodName: string,
  helperName: string,
  zeroArgOnly: boolean
): string {
  const pattern = zeroArgOnly
    ? new RegExp(`\\.${methodName}\\s*\\(\\s*\\)`, 'g')
    : new RegExp(`\\.${methodName}\\s*\\(`, 'g');

  let current = code;
  let guard = 0;
  while (guard++ < 500) {
    pattern.lastIndex = 0;
    const match = pattern.exec(current);
    if (!match) break;

    const dotIndex = match.index;
    const recvStart = findReceiverStart(current, dotIndex);
    const receiver = current.slice(recvStart, dotIndex).trim();
    if (!receiver) {
      break;
    }

    if (zeroArgOnly) {
      const after = match.index + match[0].length;
      current =
        current.slice(0, recvStart) +
        `${helperName}(${receiver})` +
        current.slice(after);
    } else {
      const afterOpenParen = match.index + match[0].length;
      current =
        current.slice(0, recvStart) +
        `${helperName}(${receiver}, ` +
        current.slice(afterOpenParen);
    }
  }
  return current;
}

const JS_GLOBAL_TYPES = new Set([
  'Math',
  'Object',
  'Array',
  'String',
  'Number',
  'Boolean',
  'Date',
  'RegExp',
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'Promise',
  'JSON',
  'Symbol',
  'Proxy',
  'Reflect',
  'Function',
  'BigInt',
  'Int8Array',
  'Uint8Array',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float32Array',
  'Float64Array',
  'ArrayBuffer',
  'DataView',
  'URL',
  'NaN',
  'Infinity',
]);

function extractImportedAndReferencedClasses(maskedSource: string): {
  importedClasses: string[];
  referencedClasses: string[];
} {
  const importedSet = new Set<string>();
  const referencedSet = new Set<string>();

  // Collect explicit imported Java class names before import lines are stripped
  const importRe = /^\s*import\s+(?:static\s+)?([A-Za-z0-9_$.*]+)\s*;/gm;
  let match: RegExpExecArray | null;
  while ((match = importRe.exec(maskedSource)) !== null) {
    const parts = match[1].split('.');
    const last = parts[parts.length - 1];
    if (last && last !== '*' && /^[A-Z][A-Za-z0-9_]*$/.test(last)) {
      importedSet.add(last);
      referencedSet.add(last);
    } else if (last === '*' && parts.length >= 2) {
      // e.g. import static org.jwildfire.base.mathlib.MathLib.*;
      const prev = parts[parts.length - 2];
      if (prev && /^[A-Z][A-Za-z0-9_]*$/.test(prev)) {
        importedSet.add(prev);
        referencedSet.add(prev);
      }
    }
  }

  // Strip import/package lines before scanning inline class references
  const bodyOnly = maskedSource
    .replace(/^\s*package\s+[^;]+;/gm, '')
    .replace(/^\s*import\s+(?:static\s+)?[^;]+;/gm, '')
    .replace(
      /\b(?:org\.jwildfire|java|javax)\.(?:[a-z_][a-z0-9_]*\.)*([A-Z][A-Za-z0-9_]*)\b/g,
      '$1'
    );

  // new ClassName(...)
  const newRe = /\bnew\s+([A-Z][A-Za-z0-9_]*)\s*(?:<[^;{}()]*>)?\s*\(/g;
  while ((match = newRe.exec(bodyOnly)) !== null) {
    referencedSet.add(match[1]);
  }

  // ClassName.member or ClassName.ENUM_VALUE
  const staticRe = /(?<![A-Za-z0-9_$.])\b([A-Z][A-Za-z0-9_]*)\.[A-Za-z_][A-Za-z0-9_]*\b/g;
  while ((match = staticRe.exec(bodyOnly)) !== null) {
    referencedSet.add(match[1]);
  }

  return {
    importedClasses: Array.from(importedSet),
    referencedClasses: Array.from(referencedSet),
  };
}

function transpileJwfToJs(source: string): {
  js: string;
  referencedClasses: string[];
} {
  const { masked, strings } = maskStringsAndComments(source);
  const { importedClasses, referencedClasses } =
    extractImportedAndReferencedClasses(masked);
  let code = masked;

  // 1. Strip package, import, and annotations
  code = code.replace(/^\s*package\s+[^;]+;/gm, '');
  code = code.replace(/^\s*import\s+(?:static\s+)?[^;]+;/gm, '');
  code = code.replace(/@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?/g, '');

  // 1b. Simplify inline fully-qualified Java package prefixes (e.g. org.jwildfire.create.tina.base.XForm -> XForm)
  code = code.replace(
    /\b(?:org\.jwildfire|java|javax)\.(?:[a-z_][a-z0-9_]*\.)*([A-Z][A-Za-z0-9_]*)\b/g,
    '$1'
  );

  // 1c. Unwrap top-level `class ... { ... }` wrapper if present
  code = unwrapTopLevelScriptClass(code);

  // 2. Numeric suffixes (1.0f, 2.5d, 10L)
  code = code.replace(
    /(?<![A-Za-z0-9_$])(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)[fFdDlL](?![A-Za-z0-9_$])/g,
    '$1'
  );

  // 3. Catch blocks: catch (final? ExceptionType e) -> catch (e)
  code = code.replace(
    /\bcatch\s*\(\s*(?:final\s+)?[A-Za-z0-9_$.|\s]+\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/g,
    'catch ($1)'
  );

  // 4. Enhanced for loops: for (final? Type item : collection) -> for (let item of collection)
  code = code.replace(
    /\bfor\s*\(\s*(?:final\s+)?[A-Za-z_$][A-Za-z0-9_$.<>[\]]*\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*/g,
    'for (let $1 of '
  );

  // 5. Method declarations & lambdas inside the script class body
  const { code: withMethods, methodNames } = replaceMethodDeclarations(code);
  code = withMethods;
  code = code.replace(
    /\(([^()]*)\)\s*(?:(?<!-)->|=>)/g,
    (full, params: string) => {
      if (/[{}=]|\[[^\]]+\]/.test(params)) {
        return full.replace(/(?<!-)->/, '=>');
      }
      return `(${stripParamListTypes(params)}) =>`;
    }
  );
  code = code.replace(/(?<![->])(\b[A-Za-z_$][A-Za-z0-9_$]*)\s*->/g, '$1 =>');

  // 6. Array initializers: new Type[] { ... } and Type[] x = { ... }
  code = replaceNewArrayInitializers(code);
  code = replaceTypedArrayBraceDecls(code);

  // 7. Array allocations: new Type[r][c] and new Type[n]
  code = code.replace(
    /\bnew\s+(double|float|int|long|short|byte|boolean|char|[A-Za-z_$][A-Za-z0-9_$.]*)\s*\[([^\]]+)\]\s*\[([^\]]+)\]/g,
    (_m, type: string, r: string, c: string) => {
      const def =
        type === 'boolean'
          ? 'false'
          : /^(?:double|float|int|long|short|byte)$/.test(type)
            ? '0'
            : 'null';
      return `__newArray2D(${r}, ${c}, ${def})`;
    }
  );
  code = code.replace(
    /\bnew\s+(double|float|int|long|short|byte|boolean|char|[A-Za-z_$][A-Za-z0-9_$.]*)\s*\[([^\]]+)\]/g,
    (_m, type: string, size: string) => {
      const def =
        type === 'boolean'
          ? 'false'
          : /^(?:double|float|int|long|short|byte)$/.test(type)
            ? '0'
            : 'null';
      return `__newArray(${size}, ${def})`;
    }
  );

  // 8. Strip diamond/generic parameters on constructors: new ArrayList<XForm>() -> new ArrayList()
  code = code.replace(
    /\bnew\s+([A-Za-z_$][A-Za-z0-9_$.]*)\s*<[^;{}()]*>\s*\(/g,
    'new $1('
  );

  // 9. Variable / field declarations with known Java/JWildfire types + imported classes
  const allKnownTypes = Array.from(new Set([...JAVA_TYPE_KEYWORDS, ...importedClasses]));
  const knownTypePattern = allKnownTypes.join('|');
  const knownDeclRe = new RegExp(
    `(?:(?:public|private|protected)\\s+)?(?:static\\s+)?(?:final\\s+)?\\b(?:${knownTypePattern})\\b(?:<[^;{}()]*>)?(?:\\s*\\[\\s*\\])*\\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\\s*\\[\\s*\\])*`,
    'g'
  );
  code = code.replace(knownDeclRe, (full, varName: string) => {
    if (JAVA_CONTROL_WORDS.has(varName)) return full;
    return `let ${varName}`;
  });

  // 9b. Fallback for custom PascalCase class variable declarations at statement boundaries
  code = code.replace(
    /(^|[;{}\n(]\s*)(?:(?:public|private|protected)\s+)?(?:static\s+)?(?:final\s+)?([A-Z][A-Za-z0-9_]*)(?:<[^;{}()]*>)?(?:\s*\[\s*\])*\s+([a-z_$][A-Za-z0-9_$]*)(?:\s*\[\s*\])*\s*(?=[=,;])/gm,
    (full, prefix: string, typeName: string, varName: string) => {
      if (JAVA_CONTROL_WORDS.has(typeName) || JAVA_CONTROL_WORDS.has(varName)) {
        return full;
      }
      return `${prefix}let ${varName} `;
    }
  );

  // 10. Java type casts
  code = replaceIntegerCasts(code);
  code = code.replace(
    /\(\s*(?:double|float|boolean|char)\s*(?:\[\s*\])*\s*\)/g,
    ' '
  );
  const castTypes = Array.from(
    new Set([...JAVA_TYPE_KEYWORDS, ...importedClasses, ...referencedClasses])
  ).filter((t) => !/^(?:int|long|short|byte|void|double|float|boolean|char)$/.test(t));
  if (castTypes.length > 0) {
    const objCastRe = new RegExp(
      `\\(\\s*(?:${castTypes.join('|')})\\s*(?:<[^>]*>)?(?:\\s*\\[\\s*\\])*\\s*\\)(?=\\s*[A-Za-z0-9_$("'!~])`,
      'g'
    );
    code = code.replace(objCastRe, ' ');
  }

  // 11. Common Java String/Object/List method rewrites
  code = rewriteReceiverMethod(code, 'equalsIgnoreCase', '__eqi', false);
  code = rewriteReceiverMethod(code, 'equals', '__eq', false);
  code = rewriteReceiverMethod(code, 'contains', '__contains', false);
  code = rewriteReceiverMethod(code, 'isEmpty', '__isEmpty', true);
  code = rewriteReceiverMethod(code, 'hashCode', '__hashCode', true);
  code = code.replace(/\.length\s*\(\s*\)/g, '.length');

  // 12. Restore string literals
  code = code.replace(/__JWF_STR_(\d+)__/g, (_m, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10);
    return strings[idx] ?? '""';
  });

  // 13. Bind helper methods on __self (with ScriptRunner base methods) and invoke run(pEnv)
  const selfBindings = Array.from(new Set(methodNames))
    .map((m) => `__self.${m} = ${m};`)
    .join('\n');

  const js = `${code}
const __self = __createSelf();
${selfBindings}
if (typeof run === 'function') {
  run.call(__self, pEnv);
}
`;

  return { js, referencedClasses };
}

// ---------------------------------------------------------------------------
// JWildfire API Compatibility Shim
// ---------------------------------------------------------------------------

class JwfList<T> extends Array<T> {
  size(): number {
    return this.length;
  }

  get(index: number): T {
    return this[index];
  }

  set(index: number, item: T): T {
    const prev = this[index];
    this[index] = item;
    return prev;
  }

  add(indexOrItem: number | T, maybeItem?: T): boolean {
    if (typeof indexOrItem === 'number' && arguments.length >= 2) {
      this.splice(indexOrItem, 0, maybeItem as T);
      return true;
    }
    this.push(indexOrItem as T);
    return true;
  }

  addAll(items: Iterable<T>): boolean {
    for (const item of items) {
      this.push(item);
    }
    return true;
  }

  remove(indexOrItem: number | T): T | boolean {
    if (typeof indexOrItem === 'number') {
      const removed = this.splice(indexOrItem, 1);
      return removed[0];
    }
    const idx = this.indexOf(indexOrItem);
    if (idx >= 0) {
      this.splice(idx, 1);
      return true;
    }
    return false;
  }

  clear(): void {
    this.length = 0;
  }

  isEmpty(): boolean {
    return this.length === 0;
  }

  contains(item: T): boolean {
    return this.includes(item);
  }
}

class JwfRGBColor {
  red: number;
  green: number;
  blue: number;

  constructor(r = 0, g = 0, b = 0) {
    this.red = Math.max(0, Math.min(255, Math.round(r)));
    this.green = Math.max(0, Math.min(255, Math.round(g)));
    this.blue = Math.max(0, Math.min(255, Math.round(b)));
  }

  getRed(): number {
    return this.red;
  }
  getGreen(): number {
    return this.green;
  }
  getBlue(): number {
    return this.blue;
  }
  setRed(v: number): void {
    this.red = Math.max(0, Math.min(255, Math.round(v)));
  }
  setGreen(v: number): void {
    this.green = Math.max(0, Math.min(255, Math.round(v)));
  }
  setBlue(v: number): void {
    this.blue = Math.max(0, Math.min(255, Math.round(v)));
  }
}

class JwfRGBPalette {
  private colors: JwfRGBColor[] = [];
  public modified = false;
  private modShift = 0;
  private modBlur = 0;
  private modHue = 0;
  private modSaturation = 0;
  private modBrightness = 0;
  private modContrast = 0;
  private modGamma = 0;
  private modFrequency = 1;
  private modSwapRGB = false;

  constructor(stops?: GradientStop[]) {
    if (stops && stops.length >= 2) {
      const lut = buildGradientLUT(stops);
      for (let i = 0; i < 256; i++) {
        this.colors.push(new JwfRGBColor(lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]));
      }
    } else {
      for (let i = 0; i < 256; i++) {
        this.colors.push(new JwfRGBColor(i, i, i));
      }
    }
    return wrapWithGracefulJwfProxy(this);
  }

  getSize(): number {
    return this.colors.length;
  }

  getColor(index: number): JwfRGBColor {
    const safeIdx = ((Math.floor(index) % 256) + 256) % 256;
    return this.colors[safeIdx];
  }

  setColor(index: number, r: number, g: number, b: number): void {
    const safeIdx = ((Math.floor(index) % 256) + 256) % 256;
    this.colors[safeIdx] = new JwfRGBColor(r, g, b);
    this.modified = true;
  }

  addColor(r: number, g: number, b: number): void {
    this.colors.push(new JwfRGBColor(r, g, b));
    this.modified = true;
  }

  setModShift(shift: number): void {
    this.modShift = Math.round(shift) || 0;
    this.modified = true;
  }

  getModShift(): number {
    return this.modShift;
  }

  setModBlur(blur: number): void {
    this.modBlur = Math.max(0, Math.round(Number(blur) || 0));
    this.modified = true;
  }

  getModBlur(): number {
    return this.modBlur;
  }

  setModHue(hue: number): void {
    this.modHue = Math.round(Number(hue) || 0);
    this.modified = true;
  }

  getModHue(): number {
    return this.modHue;
  }

  setModSaturation(saturation: number): void {
    this.modSaturation = Math.round(Number(saturation) || 0);
    this.modified = true;
  }

  getModSaturation(): number {
    return this.modSaturation;
  }

  setModBrightness(brightness: number): void {
    this.modBrightness = Math.round(Number(brightness) || 0);
    this.modified = true;
  }

  getModBrightness(): number {
    return this.modBrightness;
  }

  setModContrast(contrast: number): void {
    this.modContrast = Math.round(Number(contrast) || 0);
    this.modified = true;
  }

  getModContrast(): number {
    return this.modContrast;
  }

  setModGamma(gamma: number): void {
    this.modGamma = Math.round(Number(gamma) || 0);
    this.modified = true;
  }

  getModGamma(): number {
    return this.modGamma;
  }

  setModFrequency(frequency: number): void {
    this.modFrequency = Math.max(1, Math.round(Number(frequency) || 1));
    this.modified = true;
  }

  getModFrequency(): number {
    return this.modFrequency;
  }

  setModSwapRGB(swap: boolean): void {
    this.modSwapRGB = Boolean(swap);
    this.modified = true;
  }

  isModSwapRGB(): boolean {
    return this.modSwapRGB;
  }

  makeCopy(): JwfRGBPalette {
    const copy = new JwfRGBPalette();
    copy.colors = this.colors.map((c) => new JwfRGBColor(c.red, c.green, c.blue));
    copy.modified = this.modified;
    copy.modShift = this.modShift;
    copy.modBlur = this.modBlur;
    copy.modHue = this.modHue;
    copy.modSaturation = this.modSaturation;
    copy.modBrightness = this.modBrightness;
    copy.modContrast = this.modContrast;
    copy.modGamma = this.modGamma;
    copy.modFrequency = this.modFrequency;
    copy.modSwapRGB = this.modSwapRGB;
    return copy;
  }

  toGradientStops(): GradientStop[] {
    const count = Math.min(256, this.colors.length);
    if (count < 2) {
      return [
        { position: 0, color: '#071230' },
        { position: 1, color: '#e6fcff' },
      ];
    }

    let sourceColors = this.colors.slice(0, count);
    if (this.modBlur > 0) {
      const radius = Math.min(64, this.modBlur);
      const kernelSize = radius * 2 + 1;
      sourceColors = sourceColors.map((_, idx) => {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        for (let offset = -radius; offset <= radius; offset++) {
          const sampleIdx = (((idx + offset) % count) + count) % count;
          const c = this.colors[sampleIdx];
          sumR += c.red;
          sumG += c.green;
          sumB += c.blue;
        }
        return new JwfRGBColor(sumR / kernelSize, sumG / kernelSize, sumB / kernelSize);
      });
    }

    const sampleCount = 12;
    const stops: GradientStop[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const t = i / (sampleCount - 1);
      const rawIdx = Math.round(t * (count - 1)) + this.modShift;
      const idx = ((rawIdx % count) + count) % count;
      const c = sourceColors[idx];
      stops.push({
        position: Number(t.toFixed(4)),
        color: rgbToHex(c.red, c.green, c.blue),
      });
    }
    return normalizeGradientStops(stops);
  }
}

class JwfVariationFunc {
  private readonly name: string;
  public readonly params: Record<string, number> = {};
  private readonly resources: Record<string, unknown> = {};

  constructor(name: string) {
    this.name = String(name || 'linear');
  }

  getName(): string {
    return this.name;
  }

  setParameter(paramName: string, value: number): void {
    if (typeof paramName !== 'string') return;
    const num = Number(value);
    if (Number.isFinite(num)) {
      this.params[paramName.trim().toLowerCase()] = num;
    }
  }

  getParameter(paramName: string): number {
    const key = String(paramName || '').trim().toLowerCase();
    if (key in this.params) return this.params[key];
    return 0;
  }

  getParameterNames(): string[] {
    const resolved = resolveVariationId(this.name);
    if (resolved && isParameterizedVariation(resolved)) {
      return VARIATION_PARAM_SPECS[resolved].map((s) => s.key);
    }
    return Object.keys(this.params);
  }

  setRessource(name: string, val: unknown): void {
    this.resources[name] = val;
  }

  getRessource(name: string): unknown {
    return this.resources[name] ?? null;
  }

  makeCopy(): JwfVariationFunc {
    const copy = new JwfVariationFunc(this.name);
    Object.assign(copy.params, this.params);
    Object.assign(copy.resources, this.resources);
    return copy;
  }
}

class JwfVariation {
  private amount: number;
  private func: JwfVariationFunc;
  private priority = 0;

  constructor(amount: number, func: JwfVariationFunc) {
    this.amount = Number.isFinite(amount) ? amount : 1;
    this.func = func;
  }

  getAmount(): number {
    return this.amount;
  }
  setAmount(v: number): void {
    if (Number.isFinite(v)) this.amount = v;
  }
  getFunc(): JwfVariationFunc {
    return this.func;
  }
  setFunc(fn: JwfVariationFunc): void {
    this.func = fn;
  }
  getPriority(): number {
    return this.priority;
  }
  setPriority(p: number): void {
    this.priority = p;
  }
  makeCopy(): JwfVariation {
    const copy = new JwfVariation(this.amount, this.func.makeCopy());
    copy.priority = this.priority;
    return copy;
  }
}

class JwfXForm {
  private id: string;
  private name = '';
  private weight = 0.5;
  private color = 0.5;
  private colorSymmetry = 0;
  private material = 0;
  private materialSpeed = 0;
  private drawMode = 'NORMAL';
  private opacity = 1;
  private enabled = true;

  // XY affine: x' = coeff00*x + coeff10*y + coeff20, y' = coeff01*x + coeff11*y + coeff21
  private coeff00 = 1;
  private coeff01 = 0;
  private coeff10 = 0;
  private coeff11 = 1;
  private coeff20 = 0;
  private coeff21 = 0;

  private postCoeff00 = 1;
  private postCoeff01 = 0;
  private postCoeff10 = 0;
  private postCoeff11 = 1;
  private postCoeff20 = 0;
  private postCoeff21 = 0;
  private postModified = false;

  // 3D plane stubs (YZ / ZX) so 3D scripts never fail
  private yzCoeffs = [1, 0, 0, 1, 0, 0];
  private zxCoeffs = [1, 0, 0, 1, 0, 0];

  private modifiedWeights: number[] = new Array(64).fill(1);
  private variations: JwfVariation[] = [];

  constructor() {
    this.id = uid('jwf-tx');
    return wrapWithGracefulJwfProxy(this);
  }

  static fromTransform(tx: Transform): JwfXForm {
    const xf = new JwfXForm();
    xf.id = tx.id || uid('jwf-tx');
    xf.name = tx.name ?? '';
    xf.weight = tx.weight;
    xf.color = tx.colorIndex;
    xf.enabled = tx.enabled !== false;
    xf.coeff00 = tx.a;
    xf.coeff01 = tx.d;
    xf.coeff10 = tx.b;
    xf.coeff11 = tx.e;
    xf.coeff20 = tx.c;
    xf.coeff21 = tx.f;

    if (tx.postTransform && tx.postTransformEnabled) {
      xf.postCoeff00 = tx.postTransform.a;
      xf.postCoeff01 = tx.postTransform.d;
      xf.postCoeff10 = tx.postTransform.b;
      xf.postCoeff11 = tx.postTransform.e;
      xf.postCoeff20 = tx.postTransform.c;
      xf.postCoeff21 = tx.postTransform.f;
      xf.postModified = true;
    }

    const params = cloneVariationParams(tx.variationParams);
    for (const def of VARIATION_DEFINITIONS) {
      const w = tx.variationWeights[def.id];
      if (!Number.isFinite(w) || w === 0) continue;
      const vf = new JwfVariationFunc(def.id);
      if (def.parameterized) {
        const pid = def.id as ParameterizedVariationId;
        const group = params[pid] as unknown as Record<string, number>;
        for (const [k, v] of Object.entries(group)) {
          if (Number.isFinite(v)) vf.setParameter(k, v);
        }
      }
      xf.addVariation(w, vf);
    }

    return xf;
  }

  toTransform(index: number, isFinal: boolean): Transform {
    const variationWeights = createZeroVariationWeights();
    const variationParams: VariationParams = createDefaultVariationParams();
    let hasActiveVariation = false;

    for (const v of this.variations) {
      const amt = v.getAmount();
      if (!Number.isFinite(amt) || amt === 0) continue;
      const func = v.getFunc();
      const resolved = resolveVariationId(func.getName());
      if (!resolved) continue;

      variationWeights[resolved] = (variationWeights[resolved] || 0) + amt;
      if (variationWeights[resolved] !== 0) {
        hasActiveVariation = true;
      }

      if (isParameterizedVariation(resolved)) {
        const specs = VARIATION_PARAM_SPECS[resolved];
        const validKeys = new Set<string>(specs.map((s) => s.key));
        const group = variationParams[resolved] as unknown as Record<string, number>;
        for (const [rawKey, rawVal] of Object.entries(func.params)) {
          if (!Number.isFinite(rawVal)) continue;
          const stripped = rawKey.startsWith(`${resolved}_`)
            ? rawKey.slice(resolved.length + 1)
            : rawKey;
          const mappedKey = PARAM_KEY_ALIASES[stripped] ?? stripped;
          if (validKeys.has(mappedKey)) {
            group[mappedKey] = rawVal;
          }
        }
      }
    }

    if (!hasActiveVariation) {
      variationWeights.linear = 1;
    }

    const postTransform: AffineMatrix = {
      a: this.postCoeff00,
      b: this.postCoeff10,
      c: this.postCoeff20,
      d: this.postCoeff01,
      e: this.postCoeff11,
      f: this.postCoeff21,
    };
    const postEnabled = this.postModified && !isIdentityAffine(postTransform);

    return {
      id: this.id || uid(isFinal ? 'jwf-fx' : 'jwf-tx'),
      name: this.name || (isFinal ? `FX ${index + 1}` : `Transform ${index + 1}`),
      a: Number.isFinite(this.coeff00) ? this.coeff00 : 1,
      b: Number.isFinite(this.coeff10) ? this.coeff10 : 0,
      c: Number.isFinite(this.coeff20) ? this.coeff20 : 0,
      d: Number.isFinite(this.coeff01) ? this.coeff01 : 0,
      e: Number.isFinite(this.coeff11) ? this.coeff11 : 1,
      f: Number.isFinite(this.coeff21) ? this.coeff21 : 0,
      weight: Math.max(0.01, Number.isFinite(this.weight) ? this.weight : 0.5),
      colorIndex: clamp01(this.color),
      variationWeights,
      variationParams,
      postTransform: postEnabled ? postTransform : createIdentityAffine(),
      postTransformEnabled: postEnabled,
      ...(isFinal ? { enabled: this.enabled } : {}),
    };
  }

  getName(): string {
    return this.name;
  }
  setName(n: string): void {
    this.name = String(n ?? '');
  }
  getWeight(): number {
    return this.weight;
  }
  setWeight(w: number): void {
    if (Number.isFinite(w)) this.weight = w;
  }
  getColor(): number {
    return this.color;
  }
  setColor(c: number): void {
    if (Number.isFinite(c)) this.color = clamp01(c);
  }
  getColorSymmetry(): number {
    return this.colorSymmetry;
  }
  setColorSymmetry(v: number): void {
    this.colorSymmetry = Number(v) || 0;
  }
  getMaterial(): number {
    return this.material;
  }
  setMaterial(v: number): void {
    this.material = Number(v) || 0;
  }
  getMaterialSpeed(): number {
    return this.materialSpeed;
  }
  setMaterialSpeed(v: number): void {
    this.materialSpeed = Number(v) || 0;
  }
  getDrawMode(): string {
    return this.drawMode;
  }
  setDrawMode(m: string): void {
    this.drawMode = String(m ?? 'NORMAL');
  }
  getOpacity(): number {
    return this.opacity;
  }
  setOpacity(v: number): void {
    this.opacity = Number(v) || 0;
  }
  getModifiedWeights(): number[] {
    return this.modifiedWeights;
  }
  setModifiedWeights(arr: number[]): void {
    if (Array.isArray(arr)) this.modifiedWeights = [...arr];
  }

  // Pre-affine getters/setters (including XY aliases)
  getCoeff00(): number { return this.coeff00; }
  setCoeff00(v: number): void { if (Number.isFinite(v)) this.coeff00 = v; }
  getCoeff01(): number { return this.coeff01; }
  setCoeff01(v: number): void { if (Number.isFinite(v)) this.coeff01 = v; }
  getCoeff10(): number { return this.coeff10; }
  setCoeff10(v: number): void { if (Number.isFinite(v)) this.coeff10 = v; }
  getCoeff11(): number { return this.coeff11; }
  setCoeff11(v: number): void { if (Number.isFinite(v)) this.coeff11 = v; }
  getCoeff20(): number { return this.coeff20; }
  setCoeff20(v: number): void { if (Number.isFinite(v)) this.coeff20 = v; }
  getCoeff21(): number { return this.coeff21; }
  setCoeff21(v: number): void { if (Number.isFinite(v)) this.coeff21 = v; }

  getXYCoeff00(): number { return this.coeff00; }
  setXYCoeff00(v: number): void { this.setCoeff00(v); }
  getXYCoeff01(): number { return this.coeff01; }
  setXYCoeff01(v: number): void { this.setCoeff01(v); }
  getXYCoeff10(): number { return this.coeff10; }
  setXYCoeff10(v: number): void { this.setCoeff10(v); }
  getXYCoeff11(): number { return this.coeff11; }
  setXYCoeff11(v: number): void { this.setCoeff11(v); }
  getXYCoeff20(): number { return this.coeff20; }
  setXYCoeff20(v: number): void { this.setCoeff20(v); }
  getXYCoeff21(): number { return this.coeff21; }
  setXYCoeff21(v: number): void { this.setCoeff21(v); }

  // Post-affine getters/setters (including XY aliases)
  getPostCoeff00(): number { return this.postCoeff00; }
  setPostCoeff00(v: number): void { if (Number.isFinite(v)) { this.postCoeff00 = v; this.postModified = true; } }
  getPostCoeff01(): number { return this.postCoeff01; }
  setPostCoeff01(v: number): void { if (Number.isFinite(v)) { this.postCoeff01 = v; this.postModified = true; } }
  getPostCoeff10(): number { return this.postCoeff10; }
  setPostCoeff10(v: number): void { if (Number.isFinite(v)) { this.postCoeff10 = v; this.postModified = true; } }
  getPostCoeff11(): number { return this.postCoeff11; }
  setPostCoeff11(v: number): void { if (Number.isFinite(v)) { this.postCoeff11 = v; this.postModified = true; } }
  getPostCoeff20(): number { return this.postCoeff20; }
  setPostCoeff20(v: number): void { if (Number.isFinite(v)) { this.postCoeff20 = v; this.postModified = true; } }
  getPostCoeff21(): number { return this.postCoeff21; }
  setPostCoeff21(v: number): void { if (Number.isFinite(v)) { this.postCoeff21 = v; this.postModified = true; } }

  getXYPostCoeff00(): number { return this.postCoeff00; }
  setXYPostCoeff00(v: number): void { this.setPostCoeff00(v); }
  getXYPostCoeff01(): number { return this.postCoeff01; }
  setXYPostCoeff01(v: number): void { this.setPostCoeff01(v); }
  getXYPostCoeff10(): number { return this.postCoeff10; }
  setXYPostCoeff10(v: number): void { this.setPostCoeff10(v); }
  getXYPostCoeff11(): number { return this.postCoeff11; }
  setXYPostCoeff11(v: number): void { this.setPostCoeff11(v); }
  getXYPostCoeff20(): number { return this.postCoeff20; }
  setXYPostCoeff20(v: number): void { this.setPostCoeff20(v); }
  getXYPostCoeff21(): number { return this.postCoeff21; }
  setXYPostCoeff21(v: number): void { this.setPostCoeff21(v); }

  // YZ / ZX stubs
  getYZCoeff00(): number { return this.yzCoeffs[0]; }
  setYZCoeff00(v: number): void { this.yzCoeffs[0] = v; }
  getYZCoeff01(): number { return this.yzCoeffs[1]; }
  setYZCoeff01(v: number): void { this.yzCoeffs[1] = v; }
  getYZCoeff10(): number { return this.yzCoeffs[2]; }
  setYZCoeff10(v: number): void { this.yzCoeffs[2] = v; }
  getYZCoeff11(): number { return this.yzCoeffs[3]; }
  setYZCoeff11(v: number): void { this.yzCoeffs[3] = v; }
  getYZCoeff20(): number { return this.yzCoeffs[4]; }
  setYZCoeff20(v: number): void { this.yzCoeffs[4] = v; }
  getYZCoeff21(): number { return this.yzCoeffs[5]; }
  setYZCoeff21(v: number): void { this.yzCoeffs[5] = v; }

  getZXCoeff00(): number { return this.zxCoeffs[0]; }
  setZXCoeff00(v: number): void { this.zxCoeffs[0] = v; }
  getZXCoeff01(): number { return this.zxCoeffs[1]; }
  setZXCoeff01(v: number): void { this.zxCoeffs[1] = v; }
  getZXCoeff10(): number { return this.zxCoeffs[2]; }
  setZXCoeff10(v: number): void { this.zxCoeffs[2] = v; }
  getZXCoeff11(): number { return this.zxCoeffs[3]; }
  setZXCoeff11(v: number): void { this.zxCoeffs[3] = v; }
  getZXCoeff20(): number { return this.zxCoeffs[4]; }
  setZXCoeff20(v: number): void { this.zxCoeffs[4] = v; }
  getZXCoeff21(): number { return this.zxCoeffs[5]; }
  setZXCoeff21(v: number): void { this.zxCoeffs[5] = v; }

  isHasPostCoeffs(): boolean {
    return this.postModified;
  }

  addVariation(amount: number, func: JwfVariationFunc): JwfVariation {
    const vFunc =
      func instanceof JwfVariationFunc
        ? func
        : new JwfVariationFunc(typeof func === 'string' ? func : 'linear');
    const variation = new JwfVariation(amount, vFunc);
    this.variations.push(variation);
    return variation;
  }

  getVariationCount(): number {
    return this.variations.length;
  }

  getVariation(index: number): JwfVariation {
    return this.variations[index];
  }

  clearVariations(): void {
    this.variations.length = 0;
  }

  removeVariation(indexOrVariation: number | JwfVariation): void {
    if (typeof indexOrVariation === 'number') {
      this.variations.splice(indexOrVariation, 1);
      return;
    }
    const idx = this.variations.indexOf(indexOrVariation);
    if (idx >= 0) this.variations.splice(idx, 1);
  }

  makeCopy(): JwfXForm {
    const copy = new JwfXForm();
    copy.assign(this);
    copy.id = uid('jwf-tx');
    return copy;
  }

  assign(other: JwfXForm): void {
    this.name = other.name;
    this.weight = other.weight;
    this.color = other.color;
    this.colorSymmetry = other.colorSymmetry;
    this.material = other.material;
    this.materialSpeed = other.materialSpeed;
    this.drawMode = other.drawMode;
    this.opacity = other.opacity;
    this.enabled = other.enabled;
    this.coeff00 = other.coeff00;
    this.coeff01 = other.coeff01;
    this.coeff10 = other.coeff10;
    this.coeff11 = other.coeff11;
    this.coeff20 = other.coeff20;
    this.coeff21 = other.coeff21;
    this.postCoeff00 = other.postCoeff00;
    this.postCoeff01 = other.postCoeff01;
    this.postCoeff10 = other.postCoeff10;
    this.postCoeff11 = other.postCoeff11;
    this.postCoeff20 = other.postCoeff20;
    this.postCoeff21 = other.postCoeff21;
    this.postModified = other.postModified;
    this.modifiedWeights = [...other.modifiedWeights];
    this.variations = other.variations.map((v) => v.makeCopy());
  }
}

class JwfLayer {
  private xForms = new JwfList<JwfXForm>();
  private finalXForms = new JwfList<JwfXForm>();
  private palette: JwfRGBPalette;
  private weight = 1;
  private density = 1;
  private visible = true;
  private name = 'Layer 1';

  constructor(palette?: JwfRGBPalette) {
    this.palette = palette ?? new JwfRGBPalette();
    return wrapWithGracefulJwfProxy(this);
  }

  getXForms(): JwfList<JwfXForm> {
    return this.xForms;
  }
  getFinalXForms(): JwfList<JwfXForm> {
    return this.finalXForms;
  }
  getPalette(): JwfRGBPalette {
    return this.palette;
  }
  setPalette(palette: JwfRGBPalette): void {
    if (palette instanceof JwfRGBPalette) {
      this.palette = palette;
      this.palette.modified = true;
    }
  }
  getWeight(): number {
    return this.weight;
  }
  setWeight(v: number): void {
    this.weight = Number(v) || 1;
  }
  getDensity(): number {
    return this.density;
  }
  setDensity(v: number): void {
    this.density = Number(v) || 1;
  }
  isVisible(): boolean {
    return this.visible;
  }
  setVisible(v: boolean): void {
    this.visible = Boolean(v);
  }
  getName(): string {
    return this.name;
  }
  setName(n: string): void {
    this.name = String(n ?? '');
  }

  randomizeColors(): void {
    for (const xf of this.xForms) {
      xf.setColor(Math.random());
    }
  }

  distributeColors(): void {
    const count = this.xForms.length;
    if (count === 0) return;
    if (count === 1) {
      this.xForms[0].setColor(0.5);
      return;
    }
    for (let i = 0; i < count; i++) {
      this.xForms[i].setColor(i / (count - 1));
    }
  }

  makeCopy(): JwfLayer {
    const copy = new JwfLayer(this.palette.makeCopy());
    copy.weight = this.weight;
    copy.density = this.density;
    copy.visible = this.visible;
    copy.name = this.name;
    for (const xf of this.xForms) copy.xForms.add(xf.makeCopy());
    for (const fx of this.finalXForms) copy.finalXForms.add(fx.makeCopy());
    return copy;
  }
}

class JwfFlame {
  private basePreset: FlamePreset;
  private layers = new JwfList<JwfLayer>();
  private name: string;
  private camZoom: number;
  private camRoll: number;
  private camPitch = 0;
  private camYaw = 0;
  private camBank = 0;
  private camZ = 0;
  private camPerspective = 0;
  private camDOF = 0;
  private camZFocus = 0;
  private centreX: number;
  private centreY: number;
  private pixelsPerUnit: number;
  private zoomExplicitlySet = false;
  private ppuExplicitlySet = false;
  private brightness: number;
  private gamma: number;
  private vibrancy: number;
  private contrast = 1;
  private gammaThreshold = 0.01;
  private saturation = 1;
  private preserveZ = false;
  private editPlane = 'XY';
  private width = 800;
  private height = 600;
  private bgColor = [0, 0, 0];
  private solidRenderSettings = new JwfSolidRenderSettings();
  private extraProps: Record<string, unknown> = {};

  constructor(basePreset: FlamePreset, emptyTransforms = false) {
    this.basePreset = clonePreset(basePreset);
    this.name = basePreset.name;
    this.camZoom = basePreset.camera.zoom;
    this.camRoll = (basePreset.camera.rotation * 180) / Math.PI;
    this.camPitch = basePreset.camera.camPitch ?? basePreset.camPitch ?? 0;
    this.camYaw = basePreset.camera.camYaw ?? basePreset.camYaw ?? 0;
    this.camBank = basePreset.camera.camBank ?? basePreset.camBank ?? 0;
    this.camZ = basePreset.camera.camZ ?? basePreset.camZ ?? 0;
    this.camPerspective = basePreset.camera.camPerspective ?? basePreset.camPerspective ?? 0;
    this.camDOF = basePreset.camera.camDOF ?? basePreset.camDOF ?? 0;
    this.camZFocus = basePreset.camera.camZFocus ?? basePreset.camZFocus ?? 0;
    this.centreX = basePreset.camera.x;
    this.centreY = basePreset.camera.y;
    this.pixelsPerUnit = basePreset.camera.zoom * 200;
    this.brightness = basePreset.toneMapping.brightness;
    this.gamma = basePreset.toneMapping.gamma;
    this.vibrancy = basePreset.toneMapping.vibrancy;

    const palette = new JwfRGBPalette(basePreset.gradientStops);
    const firstLayer = new JwfLayer(palette);
    if (!emptyTransforms) {
      for (const tx of basePreset.transforms) {
        firstLayer.getXForms().add(JwfXForm.fromTransform(tx));
      }
      for (const fx of basePreset.finalTransforms) {
        firstLayer.getFinalXForms().add(JwfXForm.fromTransform(fx));
      }
    }
    this.layers.add(firstLayer);
    return wrapWithGracefulJwfProxy(this);
  }

  getFirstLayer(): JwfLayer {
    if (this.layers.length === 0) {
      this.layers.add(new JwfLayer(new JwfRGBPalette(this.basePreset.gradientStops)));
    }
    return this.layers[0];
  }

  getLayers(): JwfList<JwfLayer> {
    return this.layers;
  }

  addLayer(layer?: JwfLayer): JwfLayer {
    const next = layer instanceof JwfLayer ? layer : new JwfLayer();
    this.layers.add(next);
    return next;
  }

  // Legacy direct accessors on Flame
  getXForms(): JwfList<JwfXForm> {
    return this.getFirstLayer().getXForms();
  }
  getFinalXForms(): JwfList<JwfXForm> {
    return this.getFirstLayer().getFinalXForms();
  }
  getPalette(): JwfRGBPalette {
    return this.getFirstLayer().getPalette();
  }
  setPalette(palette: JwfRGBPalette): void {
    this.getFirstLayer().setPalette(palette);
  }
  randomizeColors(): void {
    for (const layer of this.layers) layer.randomizeColors();
  }
  distributeColors(): void {
    for (const layer of this.layers) layer.distributeColors();
  }

  getName(): string { return this.name; }
  setName(n: string): void { this.name = String(n ?? ''); }
  getCamZoom(): number { return this.camZoom; }
  setCamZoom(v: number): void { if (Number.isFinite(v)) { this.camZoom = v; this.zoomExplicitlySet = true; } }
  getCamRoll(): number { return this.camRoll; }
  setCamRoll(v: number): void { if (Number.isFinite(v)) this.camRoll = v; }
  getCamPitch(): number { return this.camPitch; }
  setCamPitch(v: number): void { this.camPitch = Number(v) || 0; }
  getCamYaw(): number { return this.camYaw; }
  setCamYaw(v: number): void { this.camYaw = Number(v) || 0; }
  getCamPerspective(): number { return this.camPerspective; }
  setCamPerspective(v: number): void { this.camPerspective = Number(v) || 0; }
  getCamDOF(): number { return this.camDOF; }
  setCamDOF(v: number): void { this.camDOF = Number(v) || 0; }
  getCamZFocus(): number { return this.camZFocus; }
  setCamZFocus(v: number): void { this.camZFocus = Number(v) || 0; }
  setNewCamDOF(v: boolean): void { this.extraProps.newCamDOF = Boolean(v); }
  getCentreX(): number { return this.centreX; }
  setCentreX(v: number): void { if (Number.isFinite(v)) this.centreX = v; }
  getCentreY(): number { return this.centreY; }
  setCentreY(v: number): void { if (Number.isFinite(v)) this.centreY = v; }
  getPixelsPerUnit(): number { return this.pixelsPerUnit; }
  setPixelsPerUnit(v: number): void { if (Number.isFinite(v) && v > 0) { this.pixelsPerUnit = v; this.ppuExplicitlySet = true; } }
  getBrightness(): number { return this.brightness; }
  setBrightness(v: number): void { if (Number.isFinite(v)) this.brightness = v; }
  getGamma(): number { return this.gamma; }
  setGamma(v: number): void { if (Number.isFinite(v)) this.gamma = v; }
  getVibrancy(): number { return this.vibrancy; }
  setVibrancy(v: number): void { if (Number.isFinite(v)) this.vibrancy = v; }
  getContrast(): number { return this.contrast; }
  setContrast(v: number): void { this.contrast = Number(v) || 1; }
  getGammaThreshold(): number { return this.gammaThreshold; }
  setGammaThreshold(v: number): void { this.gammaThreshold = Number(v) || 0; }
  getSaturation(): number { return this.saturation; }
  setSaturation(v: number): void { this.saturation = Number(v) || 1; }
  isPreserveZ(): boolean { return this.preserveZ; }
  setPreserveZ(v: boolean): void { this.preserveZ = Boolean(v); }
  getEditPlane(): string { return this.editPlane; }
  setEditPlane(p: string): void { this.editPlane = String(p ?? 'XY'); }
  getWidth(): number { return this.width; }
  setWidth(w: number): void { this.width = Number(w) || 800; }
  getHeight(): number { return this.height; }
  setHeight(h: number): void { this.height = Number(h) || 600; }
  setBGColorRed(v: number): void { this.bgColor[0] = v; }
  setBGColorGreen(v: number): void { this.bgColor[1] = v; }
  setBGColorBlue(v: number): void { this.bgColor[2] = v; }
  setSpatialFilterRadius(v: number): void { this.extraProps.spatialFilterRadius = v; }
  setSampleDensity(v: number): void { this.extraProps.sampleDensity = v; }
  setAntialiasAmount(v: number): void { this.extraProps.antialiasAmount = v; }
  setAntialiasRadius(v: number): void { this.extraProps.antialiasRadius = v; }
  getCamBank(): number { return this.camBank; }
  setCamBank(v: number): void { this.camBank = Number(v) || 0; }
  setCamPosX(v: number): void { this.extraProps.camPosX = v; }
  setCamPosY(v: number): void { this.extraProps.camPosY = v; }
  setCamPosZ(v: number): void { this.extraProps.camPosZ = v; }
  getCamZ(): number { return this.camZ; }
  setCamZ(v: number): void { this.camZ = Number(v) || 0; }
  setFocusX(v: number): void { this.extraProps.focusX = v; }
  setFocusY(v: number): void { this.extraProps.focusY = v; }
  getFocusZ(): number { return this.camZFocus; }
  setFocusZ(v: number): void {
    this.extraProps.focusZ = v;
    if (Number.isFinite(Number(v))) {
      this.camZFocus = Number(v);
    }
  }
  setDimishZ(v: number): void { this.extraProps.dimishZ = v; }
  setWhiteLevel(v: number): void { this.extraProps.whiteLevel = v; }
  setPostSymmetryType(v: unknown): void { this.extraProps.postSymmetryType = v; }
  setPostSymmetryOrder(v: unknown): void { this.extraProps.postSymmetryOrder = v; }
  setPostSymmetryDistance(v: unknown): void { this.extraProps.postSymmetryDistance = v; }
  setPostSymmetryRotation(v: unknown): void { this.extraProps.postSymmetryRotation = v; }
  getSolidRenderSettings(): JwfSolidRenderSettings { return this.solidRenderSettings; }
  setSolidRenderSettings(settings: JwfSolidRenderSettings): void {
    if (settings instanceof JwfSolidRenderSettings) {
      this.solidRenderSettings = settings;
    }
  }

  makeCopy(): JwfFlame {
    const copy = new JwfFlame(this.basePreset, true);
    copy.name = this.name;
    copy.camZoom = this.camZoom;
    copy.camRoll = this.camRoll;
    copy.camPitch = this.camPitch;
    copy.camYaw = this.camYaw;
    copy.camBank = this.camBank;
    copy.camZ = this.camZ;
    copy.camPerspective = this.camPerspective;
    copy.camDOF = this.camDOF;
    copy.camZFocus = this.camZFocus;
    copy.centreX = this.centreX;
    copy.centreY = this.centreY;
    copy.pixelsPerUnit = this.pixelsPerUnit;
    copy.zoomExplicitlySet = this.zoomExplicitlySet;
    copy.ppuExplicitlySet = this.ppuExplicitlySet;
    copy.brightness = this.brightness;
    copy.gamma = this.gamma;
    copy.vibrancy = this.vibrancy;
    copy.layers.clear();
    for (const layer of this.layers) {
      copy.layers.add(layer.makeCopy());
    }
    return copy;
  }

  assign(other: JwfFlame): void {
    this.name = other.name;
    this.camZoom = other.camZoom;
    this.camRoll = other.camRoll;
    this.camPitch = other.camPitch;
    this.camYaw = other.camYaw;
    this.camBank = other.camBank;
    this.camZ = other.camZ;
    this.camPerspective = other.camPerspective;
    this.camDOF = other.camDOF;
    this.camZFocus = other.camZFocus;
    this.centreX = other.centreX;
    this.centreY = other.centreY;
    this.pixelsPerUnit = other.pixelsPerUnit;
    this.zoomExplicitlySet = other.zoomExplicitlySet;
    this.ppuExplicitlySet = other.ppuExplicitlySet;
    this.brightness = other.brightness;
    this.gamma = other.gamma;
    this.vibrancy = other.vibrancy;
    this.layers.clear();
    for (const layer of other.layers) {
      this.layers.add(layer.makeCopy());
    }
  }

  toFlamePreset(): FlamePreset {
    const transforms: Transform[] = [];
    const finalTransforms: Transform[] = [];

    for (const layer of this.layers) {
      if (!layer.isVisible()) continue;
      for (const xf of layer.getXForms()) {
        transforms.push(xf.toTransform(transforms.length, false));
      }
      for (const fx of layer.getFinalXForms()) {
        finalTransforms.push(fx.toTransform(finalTransforms.length, true));
      }
    }

    let resolvedZoom = this.basePreset.camera.zoom;
    if (this.zoomExplicitlySet) {
      resolvedZoom = this.camZoom;
    } else if (this.ppuExplicitlySet) {
      resolvedZoom = this.pixelsPerUnit / 200;
    }

    const firstPalette = this.getFirstLayer().getPalette();
    const gradientStops = firstPalette.modified
      ? firstPalette.toGradientStops()
      : cloneGradientStops(this.basePreset.gradientStops);

    const clampNum = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, Number.isFinite(v) ? v : 0));

    const camPitch = clampNum(this.camPitch, -180, 180);
    const camYaw = clampNum(this.camYaw, -180, 180);
    const camBank = clampNum(this.camBank, -180, 180);
    const camZ = clampNum(this.camZ, -3, 3);
    const camPerspective = clampNum(this.camPerspective, 0, 1);
    const camDOF = clampNum(this.camDOF, 0, 1);
    const camZFocus = clampNum(this.camZFocus, -3, 3);

    return {
      id: this.basePreset.id,
      name: this.name.trim() || this.basePreset.name,
      transforms,
      finalTransforms,
      camera: {
        x: this.centreX,
        y: this.centreY,
        zoom: resolvedZoom,
        rotation: (this.camRoll * Math.PI) / 180,
        ...(camPitch !== 0 ? { camPitch } : {}),
        ...(camYaw !== 0 ? { camYaw } : {}),
        ...(camBank !== 0 ? { camBank } : {}),
        ...(camZ !== 0 ? { camZ } : {}),
        ...(camPerspective !== 0 ? { camPerspective } : {}),
        ...(camDOF !== 0 ? { camDOF } : {}),
        ...(camZFocus !== 0 ? { camZFocus } : {}),
      },
      toneMapping: {
        gamma: this.gamma,
        brightness: this.brightness,
        vibrancy: this.vibrancy,
      },
      gradientStops,
      transparentBackground: this.basePreset.transparentBackground,
      postProcess: clonePostProcessSettings(this.basePreset.postProcess),
    };
  }
}

const XFormTransformService = {
  scale(
    xForm: JwfXForm,
    scale: number,
    scaleX = true,
    scaleY = true,
    post = false
  ): void {
    if (!xForm || !Number.isFinite(scale)) return;
    if (post) {
      if (scaleX) {
        xForm.setPostCoeff00(xForm.getPostCoeff00() * scale);
        xForm.setPostCoeff01(xForm.getPostCoeff01() * scale);
      }
      if (scaleY) {
        xForm.setPostCoeff10(xForm.getPostCoeff10() * scale);
        xForm.setPostCoeff11(xForm.getPostCoeff11() * scale);
      }
    } else {
      if (scaleX) {
        xForm.setCoeff00(xForm.getCoeff00() * scale);
        xForm.setCoeff01(xForm.getCoeff01() * scale);
      }
      if (scaleY) {
        xForm.setCoeff10(xForm.getCoeff10() * scale);
        xForm.setCoeff11(xForm.getCoeff11() * scale);
      }
    }
  },

  rotate(xForm: JwfXForm, angleDegrees: number, post = false): void {
    if (!xForm || !Number.isFinite(angleDegrees)) return;
    const rad = (angleDegrees * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    if (post) {
      const c00 = xForm.getPostCoeff00();
      const c01 = xForm.getPostCoeff01();
      const c10 = xForm.getPostCoeff10();
      const c11 = xForm.getPostCoeff11();
      xForm.setPostCoeff00(c00 * cosA - c01 * sinA);
      xForm.setPostCoeff01(c00 * sinA + c01 * cosA);
      xForm.setPostCoeff10(c10 * cosA - c11 * sinA);
      xForm.setPostCoeff11(c10 * sinA + c11 * cosA);
    } else {
      const c00 = xForm.getCoeff00();
      const c01 = xForm.getCoeff01();
      const c10 = xForm.getCoeff10();
      const c11 = xForm.getCoeff11();
      xForm.setCoeff00(c00 * cosA - c01 * sinA);
      xForm.setCoeff01(c00 * sinA + c01 * cosA);
      xForm.setCoeff10(c10 * cosA - c11 * sinA);
      xForm.setCoeff11(c10 * sinA + c11 * cosA);
    }
  },

  localTranslate(xForm: JwfXForm, dx: number, dy: number, post = false): void {
    if (!xForm) return;
    const tx = Number.isFinite(dx) ? dx : 0;
    const ty = Number.isFinite(dy) ? dy : 0;
    if (post) {
      xForm.setPostCoeff20(xForm.getPostCoeff20() + tx);
      xForm.setPostCoeff21(xForm.getPostCoeff21() + ty);
    } else {
      xForm.setCoeff20(xForm.getCoeff20() + tx);
      xForm.setCoeff21(xForm.getCoeff21() + ty);
    }
  },

  globalTranslate(xForm: JwfXForm, dx: number, dy: number, post = false): void {
    XFormTransformService.localTranslate(xForm, dx, dy, post);
  },

  flipHorizontal(xForm: JwfXForm, post = false): void {
    if (!xForm) return;
    if (post) {
      xForm.setPostCoeff00(-xForm.getPostCoeff00());
      xForm.setPostCoeff10(-xForm.getPostCoeff10());
    } else {
      xForm.setCoeff00(-xForm.getCoeff00());
      xForm.setCoeff10(-xForm.getCoeff10());
    }
  },

  flipVertical(xForm: JwfXForm, post = false): void {
    if (!xForm) return;
    if (post) {
      xForm.setPostCoeff01(-xForm.getPostCoeff01());
      xForm.setPostCoeff11(-xForm.getPostCoeff11());
    } else {
      xForm.setCoeff01(-xForm.getCoeff01());
      xForm.setCoeff11(-xForm.getCoeff11());
    }
  },
};

const VariationFuncList = {
  getVariationFuncInstance(name: string, _fatal?: boolean): JwfVariationFunc {
    return new JwfVariationFunc(name || 'linear');
  },
  getRandomVariationname(): string {
    return RANDOM_VARIATION_POOL[
      Math.floor(Math.random() * RANDOM_VARIATION_POOL.length)
    ];
  },
  getNameList(): JwfList<string> {
    const list = new JwfList<string>();
    for (const name of RANDOM_VARIATION_POOL) list.add(name);
    return list;
  },
};

class JwfRandom {
  nextDouble(): number {
    return Math.random();
  }
  nextFloat(): number {
    return Math.random();
  }
  nextBoolean(): boolean {
    return Math.random() < 0.5;
  }
  nextInt(bound?: number): number {
    if (typeof bound === 'number' && bound > 0) {
      return Math.floor(Math.random() * bound);
    }
    return Math.floor((Math.random() - 0.5) * 0x7fffffff);
  }
  random(): number {
    return Math.random();
  }
  randomize(_seed?: number): void {
    // Uses Math.random()
  }
}

class JwfRandomGradientGenerator {
  generatePalette(count = 256): JwfRGBPalette {
    const palette = new JwfRGBPalette();
    const baseHue = Math.random() * 360;
    const hueSpan = 90 + Math.random() * 210;
    const size = Math.max(2, Math.min(256, Math.round(count)));
    for (let i = 0; i < size; i++) {
      const t = i / (size - 1);
      const h = (baseHue + t * hueSpan) % 360;
      const s = 0.65 + 0.3 * Math.sin(t * Math.PI);
      const l = 0.12 + 0.72 * t;
      const [r, g, b] = hslToRgbBytes(h, s, l);
      palette.setColor(i, r, g, b);
    }
    palette.modified = true;
    return palette;
  }
}

function parseEmbeddedPalette(source: unknown): JwfRGBPalette | null {
  const raw =
    typeof source === 'string'
      ? source
      : source && typeof source === 'object' && 'content' in source
        ? String((source as { content: unknown }).content ?? '')
        : '';
  if (!raw || raw.length < 12) return null;

  // 1. Match XML <color index="i" rgb="r g b" /> entries
  const colorTagRe = /index\s*=\s*"?(\d+)"?\s+rgb\s*=\s*"(\d+)\s+(\d+)\s+(\d+)"/gi;
  let match: RegExpExecArray | null;
  const tagColors: Array<[number, number, number, number]> = [];
  while ((match = colorTagRe.exec(raw)) !== null) {
    tagColors.push([
      Number.parseInt(match[1], 10),
      Number.parseInt(match[2], 10),
      Number.parseInt(match[3], 10),
      Number.parseInt(match[4], 10),
    ]);
  }
  if (tagColors.length >= 2) {
    const pal = new JwfRGBPalette();
    for (const [idx, r, g, b] of tagColors) {
      pal.setColor(idx, r, g, b);
    }
    pal.modified = true;
    return pal;
  }

  // 2. Match UGR "index=N color=BGR_INT" entries
  const ugrRe = /index\s*=\s*(\d+)\s+color\s*=\s*(\d+)/gi;
  const ugrStops: Array<{ idx: number; r: number; g: number; b: number }> = [];
  while ((match = ugrRe.exec(raw)) !== null) {
    const idx = Number.parseInt(match[1], 10);
    const bgr = Number.parseInt(match[2], 10);
    ugrStops.push({
      idx,
      r: bgr & 0xff,
      g: (bgr >> 8) & 0xff,
      b: (bgr >> 16) & 0xff,
    });
  }
  if (ugrStops.length >= 2) {
    ugrStops.sort((a, b) => a.idx - b.idx);
    const maxIdx = Math.max(1, ugrStops[ugrStops.length - 1].idx);
    const pal = new JwfRGBPalette();
    for (let i = 0; i < 256; i++) {
      const pos = (i / 255) * maxIdx;
      let left = ugrStops[0];
      let right = ugrStops[ugrStops.length - 1];
      for (let j = 0; j < ugrStops.length - 1; j++) {
        if (pos >= ugrStops[j].idx && pos <= ugrStops[j + 1].idx) {
          left = ugrStops[j];
          right = ugrStops[j + 1];
          break;
        }
      }
      const span = Math.max(1e-6, right.idx - left.idx);
      const t = Math.max(0, Math.min(1, (pos - left.idx) / span));
      pal.setColor(
        i,
        left.r + (right.r - left.r) * t,
        left.g + (right.g - left.g) * t,
        left.b + (right.b - left.b) * t
      );
    }
    pal.modified = true;
    return pal;
  }

  // 3. Match hex palette block (at least 16 RGB triplets = 96 hex chars)
  const hexMatches = raw.match(/[0-9a-fA-F]{96,}/);
  if (hexMatches) {
    const hex = hexMatches[0];
    const count = Math.min(256, Math.floor(hex.length / 6));
    if (count >= 2) {
      const pal = new JwfRGBPalette();
      for (let i = 0; i < 256; i++) {
        const srcIdx = Math.min(count - 1, Math.floor((i / 255) * (count - 1)));
        const off = srcIdx * 6;
        const r = Number.parseInt(hex.slice(off, off + 2), 16);
        const g = Number.parseInt(hex.slice(off + 2, off + 4), 16);
        const b = Number.parseInt(hex.slice(off + 4, off + 6), 16);
        pal.setColor(i, r, g, b);
      }
      pal.modified = true;
      return pal;
    }
  }

  return null;
}

class JwfUniversalPaletteReader {
  readPalettes(source?: unknown): JwfList<JwfRGBPalette> {
    const list = new JwfList<JwfRGBPalette>();
    const parsed = parseEmbeddedPalette(source);
    list.add(parsed ?? new JwfRandomGradientGenerator().generatePalette(256));
    return list;
  }

  readPalettesFromXML(xml?: unknown): JwfList<JwfRGBPalette> {
    return this.readPalettes(xml);
  }

  readPalettesFromStream(stream?: unknown, _name?: unknown): JwfList<JwfRGBPalette> {
    return this.readPalettes(stream);
  }

  readPalettesFromResource(path?: unknown): JwfList<JwfRGBPalette> {
    return this.readPalettes(path);
  }

  readPalette(source?: unknown): JwfRGBPalette {
    return this.readPalettes(source).get(0);
  }

  readPaletteFromXML(xml?: unknown): JwfRGBPalette {
    return this.readPalettes(xml).get(0);
  }

  readPaletteFromStream(stream?: unknown): JwfRGBPalette {
    return this.readPalettes(stream).get(0);
  }

  static readPalettes(source?: unknown): JwfList<JwfRGBPalette> {
    return new JwfUniversalPaletteReader().readPalettes(source);
  }

  static readPalettesFromXML(xml?: unknown): JwfList<JwfRGBPalette> {
    return new JwfUniversalPaletteReader().readPalettesFromXML(xml);
  }

  static readPalettesFromStream(stream?: unknown, name?: unknown): JwfList<JwfRGBPalette> {
    return new JwfUniversalPaletteReader().readPalettesFromStream(stream, name);
  }

  static readPalette(source?: unknown): JwfRGBPalette {
    return new JwfUniversalPaletteReader().readPalette(source);
  }
}

class JwfFileStub {
  public readonly content: string;
  constructor(pathOrParent?: unknown, child?: unknown) {
    this.content = child ? `${String(pathOrParent ?? '')}/${String(child)}` : String(pathOrParent ?? '');
  }
  getPath(): string { return this.content; }
  getAbsolutePath(): string { return this.content; }
  getName(): string { return this.content.split(/[\\/]/).pop() ?? this.content; }
  exists(): boolean { return false; }
  isFile(): boolean { return false; }
  isDirectory(): boolean { return false; }
  toString(): string { return this.content; }
}

class JwfRandomGradientMutation {
  execute(target?: unknown, _strength?: number): void {
    const palette = new JwfRandomGradientGenerator().generatePalette(256);
    if (target instanceof JwfLayer || target instanceof JwfFlame) {
      target.setPalette(palette);
    }
  }
  getCaption(): string {
    return 'Random Gradient';
  }
}

class JwfSolidRenderSettings {
  private solidRenderingEnabled = false;
  private lights = new JwfList<unknown>();
  private materials = new JwfList<unknown>();
  private shadowType = 'FAST';
  private aoEnabled = false;
  private aoIntensity = 1.0;

  constructor() {
    return wrapWithGracefulJwfProxy(this);
  }

  isSolidRenderingEnabled(): boolean {
    return this.solidRenderingEnabled;
  }
  setSolidRenderingEnabled(enabled: boolean): void {
    this.solidRenderingEnabled = Boolean(enabled);
  }
  getLights(): JwfList<unknown> {
    return this.lights;
  }
  addLight(light?: unknown): unknown {
    const item = light ?? createFallbackJavaInstance('PointLight');
    this.lights.add(item);
    return item;
  }
  getMaterials(): JwfList<unknown> {
    return this.materials;
  }
  addMaterial(material?: unknown): unknown {
    const item = material ?? createFallbackJavaInstance('MaterialSettings');
    this.materials.add(item);
    return item;
  }
  getShadowType(): string {
    return this.shadowType;
  }
  setShadowType(type: unknown): void {
    this.shadowType = String(type ?? 'FAST');
  }
  isAoEnabled(): boolean {
    return this.aoEnabled;
  }
  setAoEnabled(enabled: boolean): void {
    this.aoEnabled = Boolean(enabled);
  }
  getAoIntensity(): number {
    return this.aoIntensity;
  }
  setAoIntensity(v: number): void {
    if (Number.isFinite(v)) this.aoIntensity = v;
  }
}

function createFallbackJavaInstance(className: string): unknown {
  const dynamicProps = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === 'symbol') {
          if (prop === Symbol.toPrimitive) return () => className;
          return undefined;
        }
        if (prop === 'toString') return () => className;
        if (prop === 'valueOf') return () => 0;
        if (prop === 'then' || prop === 'catch' || prop === 'finally' || prop === 'toJSON') {
          return undefined;
        }
        if (/^set[A-Z]/.test(prop)) {
          const key = prop.slice(3);
          return (val: unknown) => {
            dynamicProps.set(key, val);
          };
        }
        if (/^get[A-Z]/.test(prop)) {
          return () => getDefaultForUnknownGetter(prop, dynamicProps, className);
        }
        if (/^is[A-Z]/.test(prop)) {
          const key = prop.slice(2);
          return () => Boolean(dynamicProps.get(key));
        }
        return (..._args: unknown[]) => createFallbackJavaInstance(`${className}.${prop}`);
      },
    }
  );
}

function createFallbackJavaClassProxy(className: string): unknown {
  const ctor = function JwfFallbackClass() {
    return createFallbackJavaInstance(className);
  };
  return new Proxy(ctor, {
    get(_target, prop) {
      if (typeof prop === 'symbol') {
        if (prop === Symbol.toPrimitive) return () => className;
        return undefined;
      }
      if (prop === 'prototype') return ctor.prototype;
      if (prop === 'values') return () => [];
      if (prop === 'valueOf') return (s?: unknown) => String(s ?? className);
      if (/^[A-Z][A-Z0-9_]+$/.test(prop)) {
        return prop;
      }
      return (..._args: unknown[]) => createFallbackJavaInstance(`${className}.${prop}`);
    },
    construct() {
      return createFallbackJavaInstance(className) as object;
    },
    apply() {
      return createFallbackJavaInstance(className);
    },
  });
}

function createPackageNamespaceProxy(scope: Record<string, unknown>, pathPrefix = ''): unknown {
  const callable = function JwfPackageNode() {
    return createFallbackJavaInstance(pathPrefix || 'JwfObject');
  };
  return new Proxy(callable, {
    get(_target, prop) {
      if (typeof prop === 'symbol') {
        if (prop === Symbol.toPrimitive) return () => pathPrefix;
        return undefined;
      }
      if (prop in scope) {
        return scope[prop];
      }
      // Enum-style ALL_CAPS constants return their string token
      if (/^[A-Z][A-Z0-9_]+$/.test(prop)) {
        return prop;
      }
      return createPackageNamespaceProxy(
        scope,
        pathPrefix ? `${pathPrefix}.${prop}` : prop
      );
    },
    construct() {
      return createFallbackJavaInstance(pathPrefix || 'JwfObject') as object;
    },
    apply() {
      return createFallbackJavaInstance(pathPrefix || 'JwfObject');
    },
  });
}

function hslToRgbBytes(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

class JwfStringBuilder {
  private buf = '';
  constructor(initial = '') {
    this.buf = String(initial ?? '');
  }
  append(v: unknown): this {
    this.buf += String(v ?? '');
    return this;
  }
  toString(): string {
    return this.buf;
  }
  get length(): number {
    return this.buf.length;
  }
}

class JwfHashMap<K = unknown, V = unknown> extends Map<K, V> {
  put(k: K, v: V): V | undefined {
    const prev = this.get(k);
    this.set(k, v);
    return prev;
  }
  containsKey(k: K): boolean {
    return this.has(k);
  }
  remove(k: K): V | undefined {
    const prev = this.get(k);
    this.delete(k);
    return prev;
  }
  isEmpty(): boolean {
    return this.size === 0;
  }
}

class JwfHashSet<T = unknown> extends Set<T> {
  contains(v: T): boolean {
    return this.has(v);
  }
  remove(v: T): boolean {
    return this.delete(v);
  }
  isEmpty(): boolean {
    return this.size === 0;
  }
}

class JwfScriptRunnerEnvironment {
  private currFlame: JwfFlame;
  private readonly basePreset: FlamePreset;
  private readonly props = new Map<string, unknown>();
  private readonly rand = new JwfRandom();

  constructor(activeFlame: FlamePreset) {
    this.basePreset = clonePreset(activeFlame);
    this.currFlame = new JwfFlame(this.basePreset, false);
  }

  getCurrFlame(): JwfFlame {
    return this.currFlame;
  }

  setCurrFlame(flame: JwfFlame): void {
    if (flame instanceof JwfFlame) {
      this.currFlame = flame;
    }
  }

  createNewFlame(fromFlame?: JwfFlame | null): JwfFlame {
    const template =
      fromFlame instanceof JwfFlame ? fromFlame.toFlamePreset() : this.basePreset;
    const next = new JwfFlame(template, true);
    this.currFlame = next;
    return next;
  }

  getCurrLayer(): JwfLayer {
    return this.currFlame.getFirstLayer();
  }

  refreshUI(): void {
    // No-op in headless runner; final currFlame is returned after run()
  }

  getFlameCount(): number {
    return 1;
  }

  getFlame(_index?: number): JwfFlame {
    return this.currFlame;
  }

  getRandGen(): JwfRandom {
    return this.rand;
  }

  setScriptProperty(key: string, value: unknown): void {
    this.props.set(String(key), value);
  }

  getScriptProperty(key: string, fallback?: unknown): unknown {
    return this.props.has(String(key)) ? this.props.get(String(key)) : fallback ?? null;
  }
}

// ---------------------------------------------------------------------------
// Execution Entry Point
// ---------------------------------------------------------------------------

function createJavaMath(): Record<string, unknown> {
  const jMath: Record<string, unknown> = Object.create(Math);
  jMath.toRadians = (deg: number) => (deg * Math.PI) / 180;
  jMath.toDegrees = (rad: number) => (rad * 180) / Math.PI;
  jMath.rint = (x: number) => Math.round(x);
  jMath.IEEEremainder = (a: number, b: number) => a - b * Math.round(a / b);
  jMath.copySign = (mag: number, sign: number) => (sign < 0 ? -Math.abs(mag) : Math.abs(mag));
  return jMath;
}

function createMathLib(): Record<string, unknown> {
  return {
    M_PI: Math.PI,
    M_2PI: Math.PI * 2,
    M_PI_2: Math.PI / 2,
    M_PI_4: Math.PI / 4,
    M_1_PI: 1 / Math.PI,
    M_2_PI: 2 / Math.PI,
    M_E: Math.E,
    PI: Math.PI,
    EPSILON: 1e-6,
    SMALL_EPSILON: 1e-10,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    atan2: Math.atan2,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    sqrt: Math.sqrt,
    pow: Math.pow,
    exp: Math.exp,
    log: Math.log,
    log10: Math.log10,
    abs: Math.abs,
    fabs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    rint: Math.round,
    trunc: Math.trunc,
    min: Math.min,
    max: Math.max,
    random: Math.random,
    sqr: (x: number) => x * x,
    fmod: (a: number, b: number) => (b === 0 ? 0 : a % b),
    toRadians: (deg: number) => (deg * Math.PI) / 180,
    toDegrees: (rad: number) => (rad * 180) / Math.PI,
  };
}

function hashCodeHelper(value: unknown): number {
  const str =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'getName' in value
        ? String((value as { getName: () => string }).getName())
        : String(value ?? '');
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function runJwfScript(
  code: string,
  activeFlame: FlamePreset
): JwfScriptResult {
  const pEnv = new JwfScriptRunnerEnvironment(activeFlame);
  const { js: transpiled, referencedClasses } = transpileJwfToJs(code);
  const mathLib = createMathLib();
  let scriptPath = '';
  const systemProps = new Map<string, string>([
    ['file.separator', '/'],
    ['path.separator', ':'],
    ['line.separator', '\n'],
    ['os.name', 'Linux'],
    ['user.home', '/'],
    ['user.dir', '/'],
    ['java.io.tmpdir', '/tmp'],
  ]);

  const scope: Record<string, unknown> = {
    pEnv,
    Math: createJavaMath(),
    MathLib: mathLib,
    // Static MathLib imports
    M_PI: Math.PI,
    M_2PI: Math.PI * 2,
    M_PI_2: Math.PI / 2,
    M_PI_4: Math.PI / 4,
    M_1_PI: 1 / Math.PI,
    M_2_PI: 2 / Math.PI,
    PI: Math.PI,
    EPSILON: 1e-6,
    SMALL_EPSILON: 1e-10,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    atan2: Math.atan2,
    sqrt: Math.sqrt,
    pow: Math.pow,
    exp: Math.exp,
    log: Math.log,
    abs: Math.abs,
    fabs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    trunc: Math.trunc,
    min: Math.min,
    max: Math.max,
    sqr: (x: number) => x * x,
    fmod: (a: number, b: number) => (b === 0 ? 0 : a % b),
    toRadians: (deg: number) => (deg * Math.PI) / 180,
    toDegrees: (rad: number) => (rad * 180) / Math.PI,

    // JWildfire classes & services
    Flame: class extends JwfFlame {
      constructor() {
        super(activeFlame, true);
      }
    },
    Layer: JwfLayer,
    XForm: JwfXForm,
    Variation: JwfVariation,
    VariationFunc: JwfVariationFunc,
    VariationFuncList,
    XFormTransformService,
    RGBPalette: JwfRGBPalette,
    RGBColor: JwfRGBColor,
    Color: JwfRGBColor,
    EditPlane: { XY: 'XY', YZ: 'YZ', ZX: 'ZX' },
    DrawMode: { NORMAL: 'NORMAL', HIDDEN: 'HIDDEN', OPAQUE: 'OPAQUE' },
    SymmetryKind: { NONE: 'NONE', X_AXIS: 'X_AXIS', Y_AXIS: 'Y_AXIS', POINT: 'POINT' },
    SymmetryType: { NONE: 'NONE', X_AXIS: 'X_AXIS', Y_AXIS: 'Y_AXIS', POINT: 'POINT' },
    PostSymmetryType: { NONE: 'NONE', X_AXIS: 'X_AXIS', Y_AXIS: 'Y_AXIS', POINT: 'POINT' },
    ColorType: {
      DIFFUSION: 'DIFFUSION',
      UNIFORM: 'UNIFORM',
      TARGET: 'TARGET',
      TARGETG: 'TARGETG',
      DISTANCE: 'DISTANCE',
      CYCLIC: 'CYCLIC',
    },
    BGColorType: {
      SINGLE_COLOR: 'SINGLE_COLOR',
      GRADIENT_2X2: 'GRADIENT_2X2',
      GRADIENT_2X2_C: 'GRADIENT_2X2_C',
    },
    Shading: { FLAT: 'FLAT', DISTANCE_COLOR: 'DISTANCE_COLOR' },
    SolidRenderSettings: JwfSolidRenderSettings,
    ShadowType: { OFF: 'OFF', FAST: 'FAST', SMOOTH: 'SMOOTH', UNIFORM: 'UNIFORM' },
    UniversalPaletteReader: JwfUniversalPaletteReader,
    PaletteReader: JwfUniversalPaletteReader,
    UGRReader: JwfUniversalPaletteReader,
    MAPReader: JwfUniversalPaletteReader,
    XMLPaletteReader: JwfUniversalPaletteReader,
    File: JwfFileStub,
    FileReader: JwfFileStub,
    BufferedReader: JwfFileStub,
    InputStream: JwfFileStub,
    ByteArrayInputStream: JwfFileStub,
    StringReader: JwfFileStub,
    RandomGradientMutation: JwfRandomGradientMutation,
    RandomGradientGenerator: JwfRandomGradientGenerator,
    AllRandomGradientGenerator: JwfRandomGradientGenerator,
    StrongHueRandomGradientGenerator: JwfRandomGradientGenerator,
    UniformRandomGradientGenerator: JwfRandomGradientGenerator,
    TwoColorsRandomGradientGenerator: JwfRandomGradientGenerator,
    UnevenCurvesRandomGradientGenerator: JwfRandomGradientGenerator,
    GradientCreator: JwfRandomGradientGenerator,
    Random: JwfRandom,
    AbstractRandomGenerator: JwfRandom,
    MarsagliaRandomGenerator: JwfRandom,

    // Java stdlib shims
    ArrayList: JwfList,
    LinkedList: JwfList,
    HashMap: JwfHashMap,
    HashSet: JwfHashSet,
    StringBuilder: JwfStringBuilder,
    StringBuffer: JwfStringBuilder,
    Integer: {
      parseInt: (s: string, radix = 10) => Number.parseInt(String(s), radix),
      valueOf: (v: unknown) => Math.trunc(Number(v)),
      toString: (v: unknown) => String(Math.trunc(Number(v))),
      MAX_VALUE: 2147483647,
      MIN_VALUE: -2147483648,
    },
    Double: {
      parseDouble: (s: string) => Number.parseFloat(String(s)),
      valueOf: (v: unknown) => Number(v),
      toString: (v: unknown) => String(Number(v)),
      isNaN: Number.isNaN,
      isInfinite: (v: number) => !Number.isFinite(v) && !Number.isNaN(v),
      MAX_VALUE: Number.MAX_VALUE,
      MIN_VALUE: Number.MIN_VALUE,
    },
    Float: {
      parseFloat: (s: string) => Number.parseFloat(String(s)),
      valueOf: (v: unknown) => Number(v),
      toString: (v: unknown) => String(Number(v)),
    },
    Long: {
      parseLong: (s: string) => Number.parseInt(String(s), 10),
      valueOf: (v: unknown) => Math.trunc(Number(v)),
    },
    Boolean: {
      parseBoolean: (s: unknown) => String(s).trim().toLowerCase() === 'true',
      valueOf: (v: unknown) => Boolean(v),
    },
    Arrays: {
      asList: <T>(...items: T[]) => {
        const list = new JwfList<T>();
        if (items.length === 1 && Array.isArray(items[0])) {
          list.addAll(items[0] as T[]);
        } else {
          list.addAll(items);
        }
        return list;
      },
      sort: <T>(arr: T[]) => arr.sort(),
      fill: <T>(arr: T[], val: T) => arr.fill(val),
      copyOf: <T>(arr: T[], len: number) => arr.slice(0, len),
    },
    Collections: {
      shuffle: <T>(arr: T[]) => {
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
      },
      reverse: <T>(arr: T[]) => arr.reverse(),
      sort: <T>(arr: T[]) => arr.sort(),
    },
    System: {
      out: { println: () => {}, print: () => {}, printf: () => {} },
      err: { println: () => {}, print: () => {}, printf: () => {} },
      currentTimeMillis: () => Date.now(),
      nanoTime: () => Math.round(performance.now() * 1e6),
      lineSeparator: () => '\n',
      getProperty: (key: string, fallback?: string) => {
        const k = String(key ?? '');
        if (systemProps.has(k)) return systemProps.get(k) as string;
        return fallback !== undefined ? String(fallback) : '';
      },
      setProperty: (key: string, value: unknown) => {
        const k = String(key ?? '');
        const prev = systemProps.get(k);
        systemProps.set(k, String(value ?? ''));
        return prev ?? null;
      },
      clearProperty: (key: string) => {
        const k = String(key ?? '');
        const prev = systemProps.get(k);
        systemProps.delete(k);
        return prev ?? null;
      },
      getenv: () => '',
      arraycopy: (
        src: unknown[],
        srcPos: number,
        dest: unknown[],
        destPos: number,
        length: number
      ) => {
        if (!Array.isArray(src) || !Array.isArray(dest)) return;
        for (let i = 0; i < length; i++) {
          dest[destPos + i] = src[srcPos + i];
        }
      },
      identityHashCode: (obj: unknown) => hashCodeHelper(obj),
    },
    JOptionPane: {
      showMessageDialog: () => {},
      showInputDialog: (_parent?: unknown, _msg?: unknown, initial?: unknown) =>
        initial !== undefined ? String(initial) : '',
      showConfirmDialog: () => 0,
      YES_OPTION: 0,
      NO_OPTION: 1,
      CANCEL_OPTION: 2,
    },
    Tools: {
      FTOI: (x: number) => Math.trunc(x),
      limitValue: (v: number, min: number, max: number) => Math.max(min, Math.min(max, v)),
      stringToDouble: (s: string) => Number.parseFloat(String(s)) || 0,
      stringToInt: (s: string) => Number.parseInt(String(s), 10) || 0,
      doubleToString: (v: number) => String(v),
      intToString: (v: number) => String(Math.trunc(v)),
    },
    Prefs: {
      getPrefs: () => ({
        getTinaRandomBatchSize: () => 12,
        isTinaPreserveZ: () => false,
      }),
    },
    Exception: Error,
    RuntimeException: Error,
    IllegalArgumentException: Error,
    IllegalStateException: Error,

    // Transpiler runtime helpers
    __eq: (a: unknown, b: unknown) => a === b,
    __eqi: (a: unknown, b: unknown) =>
      String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase(),
    __contains: (obj: unknown, val: unknown) => {
      if (obj == null) return false;
      if (typeof (obj as { contains?: (v: unknown) => boolean }).contains === 'function') {
        return (obj as { contains: (v: unknown) => boolean }).contains(val);
      }
      if (typeof obj === 'string') return obj.includes(String(val));
      if (Array.isArray(obj)) return obj.includes(val);
      return false;
    },
    __isEmpty: (obj: unknown) => {
      if (obj == null) return true;
      if (typeof (obj as { isEmpty?: () => boolean }).isEmpty === 'function') {
        return (obj as { isEmpty: () => boolean }).isEmpty();
      }
      if (typeof obj === 'string' || Array.isArray(obj)) return obj.length === 0;
      return false;
    },
    __hashCode: hashCodeHelper,
    __newArray: (size: number, fillVal: unknown) =>
      new Array(Math.max(0, Math.floor(Number(size) || 0))).fill(fillVal),
    __newArray2D: (rows: number, cols: number, fillVal: unknown) =>
      Array.from({ length: Math.max(0, Math.floor(Number(rows) || 0)) }, () =>
        new Array(Math.max(0, Math.floor(Number(cols) || 0))).fill(fillVal)
      ),
    // ScriptRunner base methods (available both bare and via `this.*`)
    getScriptPath: () => scriptPath,
    setScriptPath: (p: unknown) => {
      scriptPath = String(p ?? '');
    },
    getScriptProperty: (k: string, fallback?: unknown) =>
      pEnv.getScriptProperty(k, fallback),
    setScriptProperty: (k: string, v: unknown) => pEnv.setScriptProperty(k, v),
    __createSelf: () =>
      wrapWithGracefulJwfProxy({
        getScriptPath: () => scriptPath,
        setScriptPath: (p: unknown) => {
          scriptPath = String(p ?? '');
        },
        getScriptProperty: (k: string, fallback?: unknown) =>
          pEnv.getScriptProperty(k, fallback),
        setScriptProperty: (k: string, v: unknown) => pEnv.setScriptProperty(k, v),
        getName: () => activeFlame.name,
        getDescription: () => '',
        init: () => {},
      }),
  };

  scope.org = createPackageNamespaceProxy(scope, 'org');
  scope.java = createPackageNamespaceProxy(scope, 'java');
  scope.javax = createPackageNamespaceProxy(scope, 'javax');

  for (const clsName of referencedClasses) {
    if (!(clsName in scope) && !JS_GLOBAL_TYPES.has(clsName)) {
      scope[clsName] = createFallbackJavaClassProxy(clsName);
    }
  }

  const paramNames = Object.keys(scope);
  const paramValues = paramNames.map((k) => scope[k]);

  let compiledFn: (...args: unknown[]) => unknown;
  try {
    compiledFn = new Function(...paramNames, transpiled) as (
      ...args: unknown[]
    ) => unknown;
  } catch (err) {
    return {
      error: `JWildfire script syntax error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  try {
    compiledFn(...paramValues);
  } catch (err) {
    return {
      error: `JWildfire script runtime error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const outputFlame = pEnv.getCurrFlame().toFlamePreset();
  if (outputFlame.transforms.length === 0) {
    return {
      error: 'JWildfire script finished without creating or keeping any transforms.',
    };
  }

  return { flame: outputFlame };
}
