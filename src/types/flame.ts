export type VariationId =
  | 'linear'
  | 'sinusoidal'
  | 'spherical'
  | 'swirl'
  | 'julia'
  | 'bubble'
  | 'eyefish'
  | 'horseshoe'
  | 'spiral'
  | 'diamond'
  | 'polar'
  | 'handkerchief'
  | 'heart'
  | 'disc'
  | 'hyperbolic'
  | 'ex'
  | 'fisheye'
  | 'exponential'
  | 'cosine'
  | 'cross'
  | 'tangent'
  | 'blur'
  | 'gaussian'
  | 'glynnia'
  | 'loonie'
  | 'scry'
  | 'bent'
  | 'square'
  | 'blade'
  | 'rays'
  | 'twintrian'
  | 'popcorn'
  | 'julian'
  | 'juliascope'
  | 'curl'
  | 'waves2'
  | 'ngon'
  | 'mobius'
  | 'splits'
  | 'pie'
  | 'rectangles'
  | 'fan2'
  | 'rings2'
  | 'perspective'
  | 'bwraps'
  | 'hypertile1'
  | 'hypertile2'
  | 'elliptic'
  | 'crop'
  | 'lazysusan'
  | 'boarders'
  | 'wedge'
  | 'wedge_julia'
  | 'whorl'
  | 'auger'
  | 'flower'
  | 'escher'
  | 'secant'
  | 'arch'
  | 'flux'
  | 'ztranslate'
  | 'zscale'
  | 'zcone'
  | 'flatten'
  | 'hemisphere'
  | 'curl3d'
  | 'bubble3d'
  | 'torus3d'
  | 'julian3d'
  | 'waves2_3d'
  | 'splits3d'
  | 'post_rotate_x'
  | 'post_rotate_y'
  | 'subflame';

export type ParameterizedVariationId =
  | 'julian'
  | 'juliascope'
  | 'curl'
  | 'curl3d'
  | 'waves2'
  | 'ngon'
  | 'mobius'
  | 'splits'
  | 'pie'
  | 'rectangles'
  | 'fan2'
  | 'rings2'
  | 'perspective'
  | 'bwraps'
  | 'hypertile1'
  | 'hypertile2'
  | 'crop'
  | 'lazysusan'
  | 'wedge'
  | 'wedge_julia'
  | 'whorl'
  | 'auger'
  | 'flower'
  | 'escher'
  | 'flux'
  | 'torus3d'
  | 'julian3d'
  | 'waves2_3d'
  | 'splits3d';

export interface JulianParams {
  power: number;
  dist: number;
}

export interface JuliascopeParams {
  power: number;
  dist: number;
}

export interface CurlParams {
  c1: number;
  c2: number;
}

export interface Curl3dParams {
  c1: number;
  c2: number;
  c3: number;
}

export interface Waves2Params {
  freqx: number;
  freqy: number;
  scalex: number;
  scaley: number;
}

export interface NgonParams {
  power: number;
  sides: number;
  corners: number;
  circle: number;
}

export interface MobiusParams {
  re_a: number;
  im_a: number;
  re_b: number;
  im_b: number;
  re_c: number;
  im_c: number;
  re_d: number;
  im_d: number;
}

export interface SplitsParams {
  x: number;
  y: number;
}

export interface PieParams {
  slices: number;
  rotation: number;
  thickness: number;
}

export interface RectanglesParams {
  x: number;
  y: number;
}

export interface Fan2Params {
  x: number;
  y: number;
}

export interface Rings2Params {
  val: number;
}

export interface PerspectiveParams {
  angle: number;
  dist: number;
}

export interface BwrapsParams {
  cellsize: number;
  space: number;
  gain: number;
}

export interface Hypertile1Params {
  p: number;
  q: number;
}

export interface Hypertile2Params {
  p: number;
  q: number;
}

export interface CropParams {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scatter_area: number;
  zero: number;
}

export interface LazysusanParams {
  space: number;
  twist: number;
  spin: number;
  x: number;
  y: number;
}

export interface WedgeParams {
  angle: number;
  hole: number;
  count: number;
  swirl: number;
}

export interface WedgeJuliaParams {
  angle: number;
  hole: number;
  count: number;
  swirl: number;
  power: number;
  dist: number;
}

export interface WhorlParams {
  inside: number;
  outside: number;
}

export interface AugerParams {
  sym: number;
  weight: number;
  freq: number;
  scale: number;
}

export interface FlowerParams {
  petals: number;
  holes: number;
}

export interface EscherParams {
  beta: number;
}

export interface FluxParams {
  spread: number;
}

export interface Torus3dParams {
  majorRadius: number;
  minorRadius: number;
}

export interface Julian3dParams {
  power: number;
  dist: number;
  zpower: number;
}

export interface Waves2_3dParams {
  freqx: number;
  freqy: number;
  freqz: number;
  scalex: number;
  scaley: number;
  scalez: number;
}

export interface Splits3dParams {
  x: number;
  y: number;
  z: number;
}

export interface VariationParams {
  julian: JulianParams;
  juliascope: JuliascopeParams;
  curl: CurlParams;
  curl3d: Curl3dParams;
  waves2: Waves2Params;
  ngon: NgonParams;
  mobius: MobiusParams;
  splits: SplitsParams;
  pie: PieParams;
  rectangles: RectanglesParams;
  fan2: Fan2Params;
  rings2: Rings2Params;
  perspective: PerspectiveParams;
  bwraps: BwrapsParams;
  hypertile1: Hypertile1Params;
  hypertile2: Hypertile2Params;
  crop: CropParams;
  lazysusan: LazysusanParams;
  wedge: WedgeParams;
  wedge_julia: WedgeJuliaParams;
  whorl: WhorlParams;
  auger: AugerParams;
  flower: FlowerParams;
  escher: EscherParams;
  flux: FluxParams;
  torus3d: Torus3dParams;
  julian3d: Julian3dParams;
  waves2_3d: Waves2_3dParams;
  splits3d: Splits3dParams;
}

export type VariationWeights = Record<VariationId, number>;

export interface AffineMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export type TriangleEditMode = 'pre' | 'post';

export type TriangleViewMode = 'fit' | 'camera';

export type SubFlameColorMode = 'parent' | 'subflame' | 'blend';

export interface SubFlameConfig {
  preset: FlamePreset;
  colorMode: SubFlameColorMode;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface Transform extends AffineMatrix {
  id: string;
  name?: string;
  weight: number;
  colorIndex: number;
  colorSpeed?: number;
  variationWeights: VariationWeights;
  variationParams?: VariationParams;
  subflameConfig?: SubFlameConfig;
  postTransform?: AffineMatrix;
  postTransformEnabled: boolean;
  enabled?: boolean;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  camPitch?: number;
  camYaw?: number;
  camPerspective?: number;
  camDOF?: number;
  camZFocus?: number;
}

export interface GradientStop {
  position: number;
  color: string;
  hard?: boolean;
}

export interface SavedGradient {
  id: string;
  name: string;
  stops: GradientStop[];
  savedAt: number;
  category?: string;
}

export interface GradientCategoryNote {
  filename: string;
  content: string;
}

export type GradientCategoryNotes = Record<string, GradientCategoryNote[]>;

export interface SavedScript {
  id: string;
  name: string;
  code: string;
  savedAt: number;
  category?: string;
  filename?: string;
  description?: string;
}

export interface ScriptCategoryNote {
  filename: string;
  content: string;
}

export type ScriptCategoryNotes = Record<string, ScriptCategoryNote[]>;

export interface ToneMapping {
  gamma: number;
  brightness: number;
  vibrancy: number;
}

export interface CurvePoint {
  x: number;
  y: number;
}

export interface PostProcessSettings {
  enabled: boolean;
  blackPoint: number;
  whitePoint: number;
  highlightCompression: number;
  curvePoints: CurvePoint[];
  hueShift: number;
  saturation: number;
  contrast: number;
  bloomEnabled: boolean;
  bloomThreshold: number;
  bloomIntensity: number;
  bloomRadius: number;
}

export type ColoringMode = 'ifs' | 'radial' | 'velocity' | 'z-depth';

export interface FlamePreset {
  id: string;
  name: string;
  transforms: Transform[];
  finalTransforms: Transform[];
  camera: Camera;
  camPitch?: number;
  camYaw?: number;
  camPerspective?: number;
  camDOF?: number;
  camZFocus?: number;
  toneMapping: ToneMapping;
  gradientStops: GradientStop[];
  coloringMode?: ColoringMode;
  colorScale?: number;
  transparentBackground: boolean;
  postProcess?: PostProcessSettings;
}

export interface SavedFlame extends FlamePreset {
  savedAt: number;
  thumbnail?: string;
}

export interface FlameSnapshot {
  id: string;
  label: string;
  capturedAt: number;
  flame: FlamePreset;
  thumbnail?: string;
  sampleCount: number;
  selectedTransformId?: string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface RenderStats {
  totalSamples: number;
  passes: number;
  isPaused: boolean;
  targetSamples: number;
  targetReached: boolean;
  isDenoised: boolean;
}
