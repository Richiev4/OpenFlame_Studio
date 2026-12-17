import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera as CameraIcon,
  Check,
  Cpu,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { AboutModal } from './components/AboutModal';
import { BatchModal, type BatchModalMode } from './components/BatchModal';
import { BottomCameraBar } from './components/BottomCameraBar';
import {
  CompositionGuideControl,
  CompositionOverlay,
  type CompositionGuideMode,
} from './components/CompositionOverlay';
import { ControlPanel } from './components/ControlPanel';
import { HelpModal } from './components/HelpModal';
import { ImportFlameModal } from './components/ImportFlameModal';
import { RandomFlameStrip } from './components/RandomFlameStrip';
import { SaveBeforeSwitchModal } from './components/SaveBeforeSwitchModal';
import { SavedFlamesModal } from './components/SavedFlamesModal';
import {
  getBuiltInScriptKey,
  getSavedScriptKey,
} from './components/QuickScriptMenu';
import { ScriptsModal, type ExecutedScriptSource } from './components/ScriptsModal';
import { SnapshotHistoryModal } from './components/SnapshotHistoryModal';
import { TopBar } from './components/TopBar';
import { TriangleEditor } from './components/TriangleEditor';
import {
  computeFittedFrameSize,
  resolveTargetAspectRatio,
  ViewportSizer,
  type ViewportSizerValue,
} from './components/ViewportSizer';
import {
  FlameEngineController,
  loadSavedRenderBackend,
  type EngineStatus,
} from './engine/FlameEngineController';
import {
  useFlameHistory,
  type FlameHistoryEntry,
} from './hooks/useFlameHistory';
import {
  cloneSolidShadingSettings,
  DEFAULT_DENOISE_STRENGTH,
  DEFAULT_TARGET_SAMPLES,
  screenToWorld,
} from './engine/FlameRenderer';
import {
  BUILT_IN_SCRIPTS,
  runCustomFlameScript,
  savedScriptToFlameScript,
  type FlameScript,
} from './engine/flameScripts';
import { serializeFlameXml } from './engine/flameXml';
import {
  applySymmetry,
  generateFlame,
  type GeneratorType,
} from './engine/generators';
import { buildGradientLUT } from './engine/gradient';
import {
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  HighResExporter,
  type ExportProgress,
} from './engine/HighResExporter';
import {
  clonePreset,
  createDefaultFinalTransform,
  createDefaultSubFlameConfig,
  createNewTransform,
  FLAME_PRESETS,
  sanitizeSubFlamePreset,
} from './engine/presets';
import {
  captureCanvasThumbnail,
  exportFlameLibraryToJson,
  exportFlameToJson,
  loadFavoriteScriptKeys,
  loadGpuScriptKeys,
  loadRecentScriptKeys,
  loadSavedFlames,
  loadSavedScripts,
  persistFavoriteScriptKeys,
  persistGpuScriptKeys,
  persistRecentScriptKeys,
  persistSavedFlames,
  SAVED_SCRIPTS_UPDATED_EVENT,
  slugifyFilename,
} from './engine/storage';
import {
  cloneVariationParams,
  createIdentityAffine,
  createZeroVariationWeights,
  DEFAULT_VARIATION_PARAMS,
} from './engine/variations';
import {
  clonePostProcessSettings,
  createDefaultPostProcessSettings,
} from './engine/postProcess';
import type {
  AffineMatrix,
  Camera,
  ColoringMode,
  FlamePreset,
  FlameSnapshot,
  GradientStop,
  ParameterizedVariationId,
  PostProcessSettings,
  RenderBackend,
  RenderStats,
  SavedFlame,
  SavedScript,
  SolidShadingSettings,
  SubFlameConfig,
  ToneMapping,
  Transform,
  TriangleEditMode,
  TriangleViewMode,
  VariationId,
  VariationParams,
} from './types/flame';

interface PanSession {
  startX: number;
  startY: number;
  initialCamera: Camera;
}

interface RotateSession {
  centerX: number;
  centerY: number;
  startAngle: number;
  initialCamera: Camera;
}

interface OrbitSession {
  startX: number;
  startY: number;
  initialCamera: Camera;
}

function formatSampleCount(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return `${count}`;
}

function formatSamplesMillions(samples: number): string {
  const millions = samples / 1_000_000;
  return Number.isInteger(millions) ? String(millions) : Number(millions.toFixed(2)).toString();
}

function roundCoeff(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function rotateAffineBasis(matrix: AffineMatrix, deltaDegrees: number): Partial<AffineMatrix> {
  const rad = (deltaDegrees * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  return {
    a: roundCoeff(matrix.a * cosA - matrix.d * sinA),
    d: roundCoeff(matrix.a * sinA + matrix.d * cosA),
    b: roundCoeff(matrix.b * cosA - matrix.e * sinA),
    e: roundCoeff(matrix.b * sinA + matrix.e * cosA),
  };
}

function normalizeDegrees(deg: number): number {
  let wrapped = ((deg % 360) + 360) % 360;
  if (wrapped > 180) wrapped -= 360;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

function wrapRadians(rad: number): number {
  const twoPi = Math.PI * 2;
  let wrapped = (((rad + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI;
  if (wrapped <= -Math.PI) wrapped += twoPi;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

function serializeFlameState(state: {
  transforms: Transform[];
  finalTransforms: Transform[];
  camera: Camera;
  toneMapping: ToneMapping;
  gradientStops: GradientStop[];
  coloringMode: ColoringMode;
  colorScale: number;
  transparentBackground: boolean;
  postProcess: PostProcessSettings;
  shading3D: SolidShadingSettings;
}): string {
  return JSON.stringify(state);
}

export default function App() {
  const initialPreset = clonePreset(FLAME_PRESETS[2]);

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [transforms, setTransforms] = useState<Transform[]>(initialPreset.transforms);
  const [finalTransforms, setFinalTransforms] = useState<Transform[]>(
    initialPreset.finalTransforms
  );
  const [selectedTransformId, setSelectedTransformId] = useState<string | null>(
    initialPreset.transforms[0]?.id ?? null
  );
  const [camera, setCamera] = useState<Camera>(initialPreset.camera);
  const [toneMapping, setToneMapping] = useState<ToneMapping>(initialPreset.toneMapping);
  const [gradientStops, setGradientStops] = useState<GradientStop[]>(
    initialPreset.gradientStops
  );
  const [coloringMode, setColoringMode] = useState<ColoringMode>(
    initialPreset.coloringMode ?? 'ifs'
  );
  const [colorScale, setColorScale] = useState<number>(initialPreset.colorScale ?? 1.0);
  const [transparentBackground, setTransparentBackground] = useState<boolean>(
    initialPreset.transparentBackground
  );
  const [postProcess, setPostProcess] = useState<PostProcessSettings>(() =>
    clonePostProcessSettings(initialPreset.postProcess)
  );
  const [shading3D, setShading3D] = useState<SolidShadingSettings>(() =>
    cloneSolidShadingSettings(initialPreset.shading3D)
  );
  const [showTriangles, setShowTriangles] = useState<boolean>(true);
  const [showRandomStrip, setShowRandomStrip] = useState<boolean>(true);
  const [compositionGuide, setCompositionGuide] = useState<CompositionGuideMode>('none');
  const [compositionOrientation, setCompositionOrientation] = useState<number>(0);
  const [generatorType, setGeneratorType] = useState<GeneratorType>('random-all');
  const [customFlameName, setCustomFlameName] = useState<string>(initialPreset.name);
  const [baselineFlameName, setBaselineFlameName] = useState<string>(initialPreset.name);
  const [loadedBaseCamera, setLoadedBaseCamera] = useState<Camera>(initialPreset.camera);
  const [triangleEditMode, setTriangleEditMode] = useState<TriangleEditMode>('pre');
  const [triangleViewMode, setTriangleViewMode] = useState<TriangleViewMode>('fit');
  const [viewportSizer, setViewportSizer] = useState<ViewportSizerValue>({
    presetId: 'fit',
    customWidth: 16,
    customHeight: 9,
  });
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 600,
  });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 600,
  });
  const [stats, setStats] = useState<RenderStats>({
    totalSamples: 0,
    passes: 0,
    isPaused: false,
    targetSamples: DEFAULT_TARGET_SAMPLES,
    targetReached: false,
    isDenoised: false,
  });
  const [denoiseEnabled, setDenoiseEnabled] = useState<boolean>(true);
  const [denoiseStrength, setDenoiseStrength] = useState<number>(DEFAULT_DENOISE_STRENGTH);
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const [ctrlPressed, setCtrlPressed] = useState<boolean>(false);
  const [altPressed, setAltPressed] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [isRotating, setIsRotating] = useState<boolean>(false);
  const [isOrbiting, setIsOrbiting] = useState<boolean>(false);
  const [exportZBuffer, setExportZBuffer] = useState<boolean>(false);

  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [exportResolutionId, setExportResolutionId] = useState<string>(
    EXPORT_RESOLUTIONS[0].id
  );
  const [exportTargetSamples, setExportTargetSamples] = useState<number>(
    EXPORT_QUALITIES[1].samples
  );
  const [customExportSamplesInput, setCustomExportSamplesInput] = useState<string>(() =>
    formatSamplesMillions(EXPORT_QUALITIES[1].samples)
  );
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [savedFlames, setSavedFlames] = useState<SavedFlame[]>(() => loadSavedFlames());
  const [savedModalOpen, setSavedModalOpen] = useState<boolean>(false);
  const [importFlameModalOpen, setImportFlameModalOpen] = useState<boolean>(false);
  const [aboutModalOpen, setAboutModalOpen] = useState<boolean>(false);
  const [helpModalOpen, setHelpModalOpen] = useState<boolean>(false);
  const [batchModalOpen, setBatchModalOpen] = useState<boolean>(false);
  const [batchModalMode, setBatchModalMode] = useState<BatchModalMode>('random');
  const [mutateBaseFlame, setMutateBaseFlame] = useState<FlamePreset | undefined>(undefined);
  const [previewScript, setPreviewScript] = useState<FlameScript | undefined>(undefined);
  const [scriptsModalOpen, setScriptsModalOpen] = useState<boolean>(false);
  const [scriptsModalInitialMode, setScriptsModalInitialMode] = useState<'browser' | 'editor'>('browser');
  const [quickScriptsOpen, setQuickScriptsOpen] = useState<boolean>(false);
  const [savedScripts, setSavedScripts] = useState<SavedScript[]>(() => loadSavedScripts());
  const [favoriteScriptKeys, setFavoriteScriptKeys] = useState<string[]>(() =>
    loadFavoriteScriptKeys()
  );
  const [gpuScriptKeys, setGpuScriptKeys] = useState<string[]>(() =>
    loadGpuScriptKeys()
  );
  const [recentScriptKeys, setRecentScriptKeys] = useState<string[]>(() =>
    loadRecentScriptKeys()
  );
  const [preScriptSnapshot, setPreScriptSnapshot] = useState<FlamePreset | null>(null);
  const [lastAppliedScriptName, setLastAppliedScriptName] = useState<string | null>(null);
  const [lastExecutedScript, setLastExecutedScript] = useState<ExecutedScriptSource | null>(null);
  const [scriptRerunError, setScriptRerunError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [pendingFlameSwitch, setPendingFlameSwitch] = useState<FlamePreset | null>(null);
  const [quickSaveSuccess, setQuickSaveSuccess] = useState<boolean>(false);
  const [canvasSnapshotFeedback, setCanvasSnapshotFeedback] = useState<boolean>(false);
  const [snapshots, setSnapshots] = useState<FlameSnapshot[]>([]);
  const [activeSnapshotId, setActiveSnapshotId] = useState<string | null>(null);
  const [snapshotModalOpen, setSnapshotModalOpen] = useState<boolean>(false);
  const [lastSavedOrigin, setLastSavedOrigin] = useState<{
    sourceId: string;
    seq: number;
  } | null>(null);

  const gradientLUT = useMemo(() => buildGradientLUT(gradientStops), [gradientStops]);
  const targetAspectRatio = useMemo(
    () => resolveTargetAspectRatio(viewportSizer),
    [viewportSizer]
  );
  const fittedFrameSize = useMemo(
    () => computeFittedFrameSize(stageSize.width, stageSize.height, targetAspectRatio),
    [stageSize.height, stageSize.width, targetAspectRatio]
  );
  const scaleRefWidth =
    targetAspectRatio !== null ? fittedFrameSize.width : viewportSize.width;
  const scaleRefHeight =
    targetAspectRatio !== null ? fittedFrameSize.height : viewportSize.height;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gpuCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<FlameEngineController | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>(() => ({
    requestedBackend: loadSavedRenderBackend(),
    activeBackend: 'cpu',
    webgpuAvailable: false,
    webgpuProbed: false,
    adapterLabel: null,
    fallbackReason: null,
  }));
  const finalTransformsRef = useRef<Transform[]>(finalTransforms);
  finalTransformsRef.current = finalTransforms;
  const transformsRef = useRef<Transform[]>(transforms);
  transformsRef.current = transforms;
  const panRef = useRef<PanSession | null>(null);
  const rotateRef = useRef<RotateSession | null>(null);
  const orbitRef = useRef<OrbitSession | null>(null);
  const exporterRef = useRef<HighResExporter | null>(null);
  const quickSaveTimerRef = useRef<number | null>(null);
  const canvasSnapshotTimerRef = useRef<number | null>(null);
  const snapshotCounterRef = useRef<number>(0);
  const baselineSignatureRef = useRef<string | null>(null);
  if (baselineSignatureRef.current === null) {
    baselineSignatureRef.current = serializeFlameState({
      transforms,
      finalTransforms,
      camera,
      toneMapping,
      gradientStops,
      coloringMode,
      colorScale,
      transparentBackground,
      postProcess,
      shading3D,
    });
  }

  useEffect(() => {
    const cpuCanvas = canvasRef.current;
    const gpuCanvas = gpuCanvasRef.current;
    if (!cpuCanvas || !gpuCanvas) return;

    const renderer = new FlameEngineController(
      cpuCanvas,
      gpuCanvas,
      loadSavedRenderBackend()
    );
    rendererRef.current = renderer;

    const stageEl = stageRef.current;
    if (stageEl) {
      const stageRect = stageEl.getBoundingClientRect();
      const sW = Math.max(1, Math.floor(stageRect.width));
      const sH = Math.max(1, Math.floor(stageRect.height));
      setStageSize((prev) =>
        prev.width === sW && prev.height === sH ? prev : { width: sW, height: sH }
      );
    }

    const container = viewportRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(1, Math.floor(rect.width));
      const nextH = Math.max(1, Math.floor(rect.height));
      renderer.resize(nextW, nextH);
      setViewportSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    }

    renderer.setTransforms(initialPreset.transforms);
    renderer.setFinalTransforms(initialPreset.finalTransforms);
    renderer.setCamera(initialPreset.camera);
    renderer.setColoringMode(initialPreset.coloringMode ?? 'ifs');
    renderer.setColorScale(initialPreset.colorScale ?? 1.0);
    renderer.setGradientLUT(buildGradientLUT(initialPreset.gradientStops));
    renderer.setToneMapping(initialPreset.toneMapping);
    renderer.setTransparentBackground(initialPreset.transparentBackground);
    renderer.setPostProcess(clonePostProcessSettings(initialPreset.postProcess));
    renderer.setSolidShading(cloneSolidShadingSettings(initialPreset.shading3D));

    let rafId = 0;
    let lastHudUpdate = 0;
    let disposed = false;
    let lastCommittedStats: RenderStats | null = null;
    let pendingStats: RenderStats | null = null;
    let statsFlushQueued = false;

    const areStatsEqual = (a: RenderStats | null, b: RenderStats): boolean =>
      a !== null &&
      a.totalSamples === b.totalSamples &&
      a.passes === b.passes &&
      a.isPaused === b.isPaused &&
      a.targetSamples === b.targetSamples &&
      a.targetReached === b.targetReached &&
      a.isDenoised === b.isDenoised &&
      a.backend === b.backend &&
      a.fallbackReason === b.fallbackReason;

    const scheduleStatsUpdate = (nextStats: RenderStats) => {
      if (disposed) return;
      if (areStatsEqual(pendingStats ?? lastCommittedStats, nextStats)) {
        return;
      }
      pendingStats = nextStats;
      if (statsFlushQueued) return;
      statsFlushQueued = true;
      queueMicrotask(() => {
        statsFlushQueued = false;
        if (disposed || !pendingStats) return;
        const latest = pendingStats;
        pendingStats = null;
        if (areStatsEqual(lastCommittedStats, latest)) return;
        lastCommittedStats = latest;
        setStats(latest);
      });
    };

    const frame = (now: number) => {
      rafId = 0;
      if (renderer.isPaused) {
        return;
      }

      const didAccumulate = renderer.accumulatePass();
      if (didAccumulate) {
        renderer.renderToCanvas();
        if (!renderer.isPaused && now - lastHudUpdate > 160) {
          scheduleStatsUpdate(renderer.getStats());
          lastHudUpdate = now;
        }
      }

      if (!renderer.isPaused) {
        rafId = requestAnimationFrame(frame);
      }
    };

    const ensureLoopRunning = () => {
      if (rafId === 0 && !renderer.isPaused) {
        lastHudUpdate = 0;
        rafId = requestAnimationFrame(frame);
      }
    };

    renderer.setOnStatusChange((nextStatus) => {
      if (!disposed) {
        setEngineStatus(nextStatus);
      }
    });
    setEngineStatus(renderer.getStatus());

    renderer.setOnStateChange((nextStats) => {
      scheduleStatsUpdate(nextStats);
      if (!nextStats.isPaused) {
        ensureLoopRunning();
      } else if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    });

    scheduleStatsUpdate(renderer.getStats());
    ensureLoopRunning();

    return () => {
      disposed = true;
      pendingStats = null;
      renderer.setOnStateChange(null);
      renderer.setOnStatusChange(null);
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
      }
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const stageEl = stageRef.current;
    const container = viewportRef.current;
    if (!stageEl && !container) return;

    const stageObserver = stageEl
      ? new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry) return;
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          setStageSize((prev) =>
            prev.width === w && prev.height === h ? prev : { width: w, height: h }
          );
        })
      : null;

    const viewportObserver = container
      ? new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry) return;
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          setViewportSize((prev) =>
            prev.width === w && prev.height === h ? prev : { width: w, height: h }
          );
          rendererRef.current?.resize(w, h);
        })
      : null;

    if (stageEl && stageObserver) stageObserver.observe(stageEl);
    if (container && viewportObserver) viewportObserver.observe(container);
    return () => {
      stageObserver?.disconnect();
      viewportObserver?.disconnect();
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setTransforms(transforms);
  }, [transforms]);

  useEffect(() => {
    rendererRef.current?.setFinalTransforms(finalTransforms);
  }, [finalTransforms]);

  useEffect(() => {
    rendererRef.current?.setCamera(camera);
  }, [camera]);

  useEffect(() => {
    rendererRef.current?.setToneMapping(toneMapping);
  }, [toneMapping]);

  useEffect(() => {
    rendererRef.current?.setGradientLUT(gradientLUT);
  }, [gradientLUT]);

  useEffect(() => {
    rendererRef.current?.setColoringMode(coloringMode);
  }, [coloringMode]);

  useEffect(() => {
    rendererRef.current?.setColorScale(colorScale);
  }, [colorScale]);

  useEffect(() => {
    rendererRef.current?.setTransparentBackground(transparentBackground);
  }, [transparentBackground]);

  useEffect(() => {
    rendererRef.current?.setPostProcess(postProcess);
  }, [postProcess]);

  useEffect(() => {
    rendererRef.current?.setSolidShading(shading3D);
  }, [shading3D]);

  useEffect(() => {
    rendererRef.current?.setDenoiseEnabled(denoiseEnabled);
  }, [denoiseEnabled]);

  useEffect(() => {
    rendererRef.current?.setDenoiseStrength(denoiseStrength);
  }, [denoiseStrength]);

  useEffect(() => {
    if (targetAspectRatio !== null) {
      rendererRef.current?.setScaleReferenceSize(fittedFrameSize.width, fittedFrameSize.height);
    } else {
      rendererRef.current?.setScaleReferenceSize(null, null);
    }
  }, [fittedFrameSize.height, fittedFrameSize.width, targetAspectRatio]);

  useEffect(() => {
    return () => {
      exporterRef.current?.cancel();
      if (quickSaveTimerRef.current !== null) {
        window.clearTimeout(quickSaveTimerRef.current);
      }
      if (canvasSnapshotTimerRef.current !== null) {
        window.clearTimeout(canvasSnapshotTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setQuickSaveSuccess(false);
    if (quickSaveTimerRef.current !== null) {
      window.clearTimeout(quickSaveTimerRef.current);
      quickSaveTimerRef.current = null;
    }
  }, [activePresetId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        setCtrlPressed(true);
        return;
      }
      if (e.key === 'Alt') {
        setAltPressed(true);
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditingText =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickScriptsOpen((prev) => !prev);
        return;
      }

      if ((e.key === 'F1' || (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey)) && !isEditingText) {
        e.preventDefault();
        setHelpModalOpen((prev) => (e.key === 'F1' ? !prev : true));
        return;
      }

      if (e.code !== 'Space') return;
      if (isEditingText) return;
      e.preventDefault();
      setSpacePressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        setCtrlPressed(false);
        return;
      }
      if (e.key === 'Alt') {
        setAltPressed(false);
        return;
      }
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    const onBlur = () => {
      setSpacePressed(false);
      setCtrlPressed(false);
      setAltPressed(false);
      setIsPanning(false);
      setIsRotating(false);
      setIsOrbiting(false);
      panRef.current = null;
      rotateRef.current = null;
      orbitRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const getCurrentFlameSignature = useCallback(
    () =>
      serializeFlameState({
        transforms,
        finalTransforms,
        camera,
        toneMapping,
        gradientStops,
        coloringMode,
        colorScale,
        transparentBackground,
        postProcess,
        shading3D,
      }),
    [
      camera,
      colorScale,
      coloringMode,
      finalTransforms,
      gradientStops,
      postProcess,
      shading3D,
      toneMapping,
      transforms,
      transparentBackground,
    ]
  );

  const applyFlamePreset = useCallback((preset: FlamePreset) => {
    const cloned = clonePreset(preset);
    const nextColoringMode = cloned.coloringMode ?? 'ifs';
    const nextColorScale = cloned.colorScale ?? 1.0;
    const clonedPostProcess = clonePostProcessSettings(cloned.postProcess);
    const clonedShading3D = cloneSolidShadingSettings(cloned.shading3D);
    baselineSignatureRef.current = serializeFlameState({
      transforms: cloned.transforms,
      finalTransforms: cloned.finalTransforms,
      camera: cloned.camera,
      toneMapping: cloned.toneMapping,
      gradientStops: cloned.gradientStops,
      coloringMode: nextColoringMode,
      colorScale: nextColorScale,
      transparentBackground: cloned.transparentBackground,
      postProcess: clonedPostProcess,
      shading3D: clonedShading3D,
    });
    setActivePresetId(cloned.id);
    setCustomFlameName(cloned.name);
    setBaselineFlameName(cloned.name);
    setLoadedBaseCamera({ ...cloned.camera });
    setTransforms(cloned.transforms);
    finalTransformsRef.current = cloned.finalTransforms;
    setFinalTransforms(cloned.finalTransforms);
    setSelectedTransformId(cloned.transforms[0]?.id ?? null);
    setCamera(cloned.camera);
    setToneMapping(cloned.toneMapping);
    setGradientStops(cloned.gradientStops);
    setColoringMode(nextColoringMode);
    setColorScale(nextColorScale);
    setTransparentBackground(cloned.transparentBackground);
    setPostProcess(clonedPostProcess);
    setShading3D(clonedShading3D);
    setTriangleEditMode('pre');
    setPreScriptSnapshot(null);
    setLastAppliedScriptName(null);
    setLastExecutedScript(null);
    setScriptRerunError(null);
  }, []);

  const requestFlameSwitch = useCallback(
    (nextPreset: FlamePreset) => {
      if (nextPreset.id === activePresetId) {
        return;
      }
      if (baselineSignatureRef.current === getCurrentFlameSignature()) {
        applyFlamePreset(nextPreset);
        return;
      }
      setPendingFlameSwitch(clonePreset(nextPreset));
    },
    [activePresetId, applyFlamePreset, getCurrentFlameSignature]
  );

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const found = FLAME_PRESETS.find((p) => p.id === presetId);
      if (!found) return;
      requestFlameSwitch(found);
    },
    [requestFlameSwitch]
  );

  const handleGenerateFlame = useCallback(() => {
    const generated = generateFlame(generatorType);
    requestFlameSwitch(generated);
  }, [generatorType, requestFlameSwitch]);

  const activeSavedFlame = useMemo(
    () => savedFlames.find((f) => f.id === activePresetId) ?? null,
    [activePresetId, savedFlames]
  );

  const activeFlameName = useMemo(() => {
    return customFlameName.trim() || 'Custom Flame';
  }, [customFlameName]);

  const buildCurrentFlameSnapshot = useCallback(
    (id: string, name: string): SavedFlame => {
      const cloned = clonePreset({
        id,
        name,
        transforms,
        finalTransforms,
        camera,
        toneMapping,
        gradientStops,
        coloringMode,
        colorScale,
        transparentBackground,
        postProcess: clonePostProcessSettings(postProcess),
        shading3D: cloneSolidShadingSettings(shading3D),
      });
      return {
        ...cloned,
        savedAt: Date.now(),
        thumbnail: captureCanvasThumbnail(
          rendererRef.current?.getActiveCanvasForCapture() ?? canvasRef.current
        ),
      };
    },
    [
      camera,
      colorScale,
      coloringMode,
      finalTransforms,
      gradientStops,
      postProcess,
      shading3D,
      toneMapping,
      transforms,
      transparentBackground,
    ]
  );

  const currentActiveFlame = useMemo<FlamePreset>(
    () => ({
      id: activePresetId,
      name: activeFlameName,
      transforms,
      finalTransforms,
      camera,
      toneMapping,
      gradientStops,
      coloringMode,
      colorScale,
      transparentBackground,
      postProcess,
      shading3D,
    }),
    [
      activeFlameName,
      activePresetId,
      camera,
      colorScale,
      coloringMode,
      finalTransforms,
      gradientStops,
      postProcess,
      shading3D,
      toneMapping,
      transforms,
      transparentBackground,
    ]
  );

  const cloneCurrentActiveFlame = useCallback((): FlamePreset => {
    const cloned = clonePreset(currentActiveFlame);
    return {
      ...cloned,
      postProcess: clonePostProcessSettings(currentActiveFlame.postProcess),
      shading3D: cloneSolidShadingSettings(currentActiveFlame.shading3D),
    };
  }, [currentActiveFlame]);

  const applyFlameInPlace = useCallback((nextFlame: FlamePreset) => {
    const cloned = clonePreset(nextFlame);
    const clonedPostProcess = clonePostProcessSettings(nextFlame.postProcess);
    const clonedShading3D = cloneSolidShadingSettings(nextFlame.shading3D);
    setCustomFlameName(cloned.name);
    setBaselineFlameName(cloned.name);
    setTransforms(cloned.transforms);
    finalTransformsRef.current = cloned.finalTransforms;
    setFinalTransforms(cloned.finalTransforms);
    setSelectedTransformId(cloned.transforms[0]?.id ?? null);
    setCamera(cloned.camera);
    setToneMapping(cloned.toneMapping);
    setGradientStops(cloned.gradientStops);
    setColoringMode(cloned.coloringMode ?? 'ifs');
    setColorScale(cloned.colorScale ?? 1.0);
    setTransparentBackground(cloned.transparentBackground);
    setPostProcess(clonedPostProcess);
    setShading3D(clonedShading3D);
    setTriangleEditMode('pre');
  }, []);

  const currentFlameSignature = useMemo(
    () => getCurrentFlameSignature(),
    [getCurrentFlameSignature]
  );

  const handleRestoreHistoryEntry = useCallback((entry: FlameHistoryEntry) => {
    const cloned = clonePreset(entry.flame);
    const clonedPostProcess = clonePostProcessSettings(entry.flame.postProcess);
    const clonedShading3D = cloneSolidShadingSettings(entry.flame.shading3D);
    setActivePresetId(cloned.id);
    setCustomFlameName(cloned.name);
    setTransforms(cloned.transforms);
    finalTransformsRef.current = cloned.finalTransforms;
    setFinalTransforms(cloned.finalTransforms);
    const preferredId = entry.selectedTransformId;
    if (
      preferredId &&
      (cloned.transforms.some((t) => t.id === preferredId) ||
        cloned.finalTransforms.some((t) => t.id === preferredId))
    ) {
      setSelectedTransformId(preferredId);
    } else {
      setSelectedTransformId(cloned.transforms[0]?.id ?? null);
    }
    setCamera(cloned.camera);
    setToneMapping(cloned.toneMapping);
    setGradientStops(cloned.gradientStops);
    setColoringMode(cloned.coloringMode ?? 'ifs');
    setColorScale(cloned.colorScale ?? 1.0);
    setTransparentBackground(cloned.transparentBackground);
    setPostProcess(clonedPostProcess);
    setShading3D(clonedShading3D);
  }, []);

  const {
    canUndo,
    canRedo,
    undoCount,
    redoCount,
    undo: handleUndo,
    redo: handleRedo,
  } = useFlameHistory({
    currentFlame: currentActiveFlame,
    selectedTransformId,
    signature: currentFlameSignature,
    onRestore: handleRestoreHistoryEntry,
    maxHistory: 100,
    debounceMs: 350,
  });

  useEffect(() => {
    const onUndoRedoKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;

      if (
        exportModalOpen ||
        savedModalOpen ||
        importFlameModalOpen ||
        batchModalOpen ||
        scriptsModalOpen ||
        pendingFlameSwitch !== null
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inputType =
        tag === 'INPUT' ? ((target as HTMLInputElement).type || 'text').toLowerCase() : '';
      const isTextEditing =
        (tag === 'INPUT' &&
          !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(
            inputType
          )) ||
        tag === 'TEXTAREA' ||
        Boolean(target?.isContentEditable);

      if (isTextEditing) return;

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', onUndoRedoKeyDown);
    return () => window.removeEventListener('keydown', onUndoRedoKeyDown);
  }, [
    batchModalOpen,
    exportModalOpen,
    handleRedo,
    handleUndo,
    importFlameModalOpen,
    pendingFlameSwitch,
    savedModalOpen,
    scriptsModalOpen,
  ]);

  const handleCaptureSnapshot = useCallback(() => {
    snapshotCounterRef.current += 1;
    const count = snapshotCounterRef.current;
    const flame = cloneCurrentActiveFlame();
    const entry: FlameSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: `${activeFlameName} #${count}`,
      capturedAt: Date.now(),
      flame,
      thumbnail: captureCanvasThumbnail(
        rendererRef.current?.getActiveCanvasForCapture() ?? canvasRef.current
      ),
      sampleCount: stats.totalSamples,
      selectedTransformId,
    };
    setSnapshots((prev) => [entry, ...prev]);
    setActiveSnapshotId(entry.id);
  }, [activeFlameName, cloneCurrentActiveFlame, selectedTransformId, stats.totalSamples]);

  const handleCanvasSnapshot = useCallback(() => {
    handleCaptureSnapshot();
    setCanvasSnapshotFeedback(true);
    if (canvasSnapshotTimerRef.current !== null) {
      window.clearTimeout(canvasSnapshotTimerRef.current);
    }
    canvasSnapshotTimerRef.current = window.setTimeout(() => {
      setCanvasSnapshotFeedback(false);
      canvasSnapshotTimerRef.current = null;
    }, 1200);
  }, [handleCaptureSnapshot]);

  const handleRestoreSnapshot = useCallback(
    (snapshot: FlameSnapshot) => {
      applyFlameInPlace(snapshot.flame);
      const preferredId = snapshot.selectedTransformId;
      if (
        preferredId &&
        (snapshot.flame.transforms.some((t) => t.id === preferredId) ||
          snapshot.flame.finalTransforms.some((t) => t.id === preferredId))
      ) {
        setSelectedTransformId(preferredId);
      }
      setActiveSnapshotId(snapshot.id);
    },
    [applyFlameInPlace]
  );

  const handleRenameSnapshot = useCallback((id: string, nextLabel: string) => {
    const cleaned = nextLabel.trim().slice(0, 64);
    if (!cleaned) return;
    setSnapshots((prev) =>
      prev.map((snap) => (snap.id === id ? { ...snap, label: cleaned } : snap))
    );
  }, []);

  const handleDeleteSnapshot = useCallback((id: string) => {
    setSnapshots((prev) => prev.filter((snap) => snap.id !== id));
    setActiveSnapshotId((curr) => (curr === id ? null : curr));
  }, []);

  const handleClearSnapshots = useCallback(() => {
    setSnapshots([]);
    setActiveSnapshotId(null);
  }, []);

  const hasUnsavedSnapshotEdits = useMemo(() => {
    if (!activeSnapshotId) return false;
    const activeSnap = snapshots.find((s) => s.id === activeSnapshotId);
    if (!activeSnap) return false;
    const snapSig = serializeFlameState({
      transforms: activeSnap.flame.transforms,
      finalTransforms: activeSnap.flame.finalTransforms,
      camera: activeSnap.flame.camera,
      toneMapping: activeSnap.flame.toneMapping,
      gradientStops: activeSnap.flame.gradientStops,
      coloringMode: activeSnap.flame.coloringMode ?? 'ifs',
      colorScale: activeSnap.flame.colorScale ?? 1.0,
      transparentBackground: activeSnap.flame.transparentBackground,
      postProcess: clonePostProcessSettings(activeSnap.flame.postProcess),
      shading3D: cloneSolidShadingSettings(activeSnap.flame.shading3D),
    });
    return snapSig !== getCurrentFlameSignature();
  }, [activeSnapshotId, getCurrentFlameSignature, snapshots]);

  useEffect(() => {
    const handleSavedScriptsUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<readonly SavedScript[]>;
      if (Array.isArray(customEvent.detail)) {
        setSavedScripts([...customEvent.detail]);
      } else {
        setSavedScripts(loadSavedScripts());
      }
    };

    window.addEventListener(SAVED_SCRIPTS_UPDATED_EVENT, handleSavedScriptsUpdated);
    return () => {
      window.removeEventListener(SAVED_SCRIPTS_UPDATED_EVENT, handleSavedScriptsUpdated);
    };
  }, []);

  const getExecutedScriptKey = useCallback(
    (scriptSource?: ExecutedScriptSource | null): string | null => {
      if (!scriptSource) return null;
      return scriptSource.kind === 'builtin'
        ? BUILT_IN_SCRIPTS.some((s) => s.id === scriptSource.script.id)
          ? getBuiltInScriptKey(scriptSource.script.id)
          : getSavedScriptKey(scriptSource.script.id)
        : scriptSource.savedId
          ? getSavedScriptKey(scriptSource.savedId)
          : null;
    },
    []
  );

  const recordRecentScript = useCallback(
    (scriptSource?: ExecutedScriptSource) => {
      const key = getExecutedScriptKey(scriptSource);
      if (!key) return;
      setRecentScriptKeys((prev) => {
        const next = [key, ...prev.filter((item) => item !== key)].slice(0, 12);
        persistRecentScriptKeys(next);
        return next;
      });
    },
    [getExecutedScriptKey]
  );

  const handleToggleFavoriteScript = useCallback((scriptKey: string) => {
    setFavoriteScriptKeys((prev) => {
      const exists = prev.includes(scriptKey);
      const next = exists
        ? prev.filter((item) => item !== scriptKey)
        : [scriptKey, ...prev].slice(0, 100);
      persistFavoriteScriptKeys(next);
      return next;
    });
  }, []);

  const handleToggleGpuScript = useCallback((scriptKey: string) => {
    setGpuScriptKeys((prev) => {
      const exists = prev.includes(scriptKey);
      const next = exists
        ? prev.filter((item) => item !== scriptKey)
        : [scriptKey, ...prev].slice(0, 500);
      persistGpuScriptKeys(next);
      return next;
    });
  }, []);

  const lastExecutedScriptKey = useMemo(
    () => getExecutedScriptKey(lastExecutedScript),
    [getExecutedScriptKey, lastExecutedScript]
  );
  const isLastScriptFavorite = Boolean(
    lastExecutedScriptKey && favoriteScriptKeys.includes(lastExecutedScriptKey)
  );
  const isLastScriptGpu = Boolean(
    lastExecutedScriptKey && gpuScriptKeys.includes(lastExecutedScriptKey)
  );

  const handleApplyScriptResult = useCallback(
    (
      nextFlame: FlamePreset,
      scriptName: string,
      scriptSource?: ExecutedScriptSource
    ) => {
      setPreScriptSnapshot((prev) => prev ?? cloneCurrentActiveFlame());
      setLastAppliedScriptName(scriptName);
      if (scriptSource) {
        setLastExecutedScript(scriptSource);
        recordRecentScript(scriptSource);
      }
      setScriptRerunError(null);
      applyFlameInPlace(nextFlame);
    },
    [applyFlameInPlace, cloneCurrentActiveFlame, recordRecentScript]
  );

  const handleRunQuickBuiltInScript = useCallback(
    (script: FlameScript) => {
      try {
        const transformed = script.apply(currentActiveFlame);
        handleApplyScriptResult(transformed, script.name, { kind: 'builtin', script });
      } catch (err) {
        setScriptRerunError(
          err instanceof Error ? err.message : `Failed to run "${script.name}".`
        );
      }
    },
    [currentActiveFlame, handleApplyScriptResult]
  );

  const handleRunQuickSavedScript = useCallback(
    (saved: SavedScript): { ok: boolean; error?: string } => {
      const result = runCustomFlameScript(saved.code, currentActiveFlame);
      if (result.error || !result.flame) {
        return { ok: false, error: result.error ?? `Failed to run "${saved.name}".` };
      }
      handleApplyScriptResult(result.flame, saved.name, {
        kind: 'code',
        name: saved.name,
        code: saved.code,
        savedId: saved.id,
      });
      return { ok: true };
    },
    [currentActiveFlame, handleApplyScriptResult]
  );

  const handleOpenScriptsBrowser = useCallback(() => {
    setScriptsModalInitialMode('browser');
    setScriptsModalOpen(true);
  }, []);

  const handleOpenScriptsEditor = useCallback(() => {
    setScriptsModalInitialMode('editor');
    setScriptsModalOpen(true);
  }, []);

  const handleRevertScript = useCallback(() => {
    if (!preScriptSnapshot) return;
    applyFlameInPlace(preScriptSnapshot);
    setPreScriptSnapshot(null);
    setLastAppliedScriptName(null);
    setScriptRerunError(null);
  }, [applyFlameInPlace, preScriptSnapshot]);

  const handleRerunLastScript = useCallback(() => {
    if (!lastExecutedScript) return;
    if (lastExecutedScript.kind === 'builtin') {
      try {
        const nextFlame = lastExecutedScript.script.apply(currentActiveFlame);
        handleApplyScriptResult(
          nextFlame,
          lastExecutedScript.script.name,
          lastExecutedScript
        );
      } catch (err) {
        setScriptRerunError(
          err instanceof Error ? err.message : 'Failed to re-run script.'
        );
      }
      return;
    }

    const result = runCustomFlameScript(lastExecutedScript.code, currentActiveFlame);
    if (result.error || !result.flame) {
      setScriptRerunError(result.error ?? 'Failed to re-run script.');
      return;
    }
    handleApplyScriptResult(result.flame, lastExecutedScript.name, lastExecutedScript);
  }, [currentActiveFlame, handleApplyScriptResult, lastExecutedScript]);

  const handleOpenRandomBatch = useCallback(() => {
    setPreviewScript(undefined);
    setBatchModalMode('random');
    setBatchModalOpen(true);
  }, []);

  const handleOpenMutateBatch = useCallback(() => {
    setPreviewScript(undefined);
    setMutateBaseFlame(cloneCurrentActiveFlame());
    setBatchModalMode('mutate');
    setBatchModalOpen(true);
  }, [cloneCurrentActiveFlame]);

  const handlePreviewScriptVariations = useCallback(
    (script: FlameScript) => {
      setMutateBaseFlame(cloneCurrentActiveFlame());
      setPreviewScript(script);
      setBatchModalMode('script');
      setScriptsModalOpen(false);
      setQuickScriptsOpen(false);
      setBatchModalOpen(true);
    },
    [cloneCurrentActiveFlame]
  );

  const handlePreviewQuickSavedScript = useCallback(
    (saved: SavedScript) => {
      handlePreviewScriptVariations(savedScriptToFlameScript(saved));
    },
    [handlePreviewScriptVariations]
  );

  const handleSelectBatchFlame = useCallback(
    (preset: FlamePreset) => {
      if (batchModalMode === 'script' && previewScript) {
        handleApplyScriptResult(preset, previewScript.name, {
          kind: 'builtin',
          script: previewScript,
        });
        return;
      }
      requestFlameSwitch(preset);
    },
    [batchModalMode, handleApplyScriptResult, previewScript, requestFlameSwitch]
  );

  const commitSavedFlames = useCallback((next: SavedFlame[]): boolean => {
    const result = persistSavedFlames(next);
    setStorageError(result.ok ? null : (result.error ?? 'Failed to save flames.'));
    setSavedFlames(next);
    return result.ok;
  }, []);

  const handleSaveNewFlame = useCallback(
    (name: string): boolean => {
      const originId = activePresetId;
      const id = `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry = buildCurrentFlameSnapshot(id, name);
      const ok = commitSavedFlames([entry, ...savedFlames]);
      setActivePresetId(entry.id);
      setCustomFlameName(entry.name);
      setBaselineFlameName(entry.name);
      baselineSignatureRef.current = getCurrentFlameSignature();
      if (ok) {
        setLastSavedOrigin((prev) => ({
          sourceId: originId,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
      return ok;
    },
    [
      activePresetId,
      buildCurrentFlameSnapshot,
      commitSavedFlames,
      getCurrentFlameSignature,
      savedFlames,
    ]
  );

  const handleSaveStripFlames = useCallback(
    (
      items: Array<{
        preset: FlamePreset;
        name: string;
        thumbnail: string | null;
      }>
    ): boolean => {
      if (items.length === 0) return true;
      const now = Date.now();
      const newSaved: SavedFlame[] = items.map((item, idx) => {
        const cloned = clonePreset({
          ...item.preset,
          id: `saved-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          name: item.name.trim() || item.preset.name || 'Custom Flame',
          postProcess: clonePostProcessSettings(item.preset.postProcess),
          shading3D: cloneSolidShadingSettings(item.preset.shading3D),
        });
        return {
          ...cloned,
          savedAt: now,
          thumbnail: item.thumbnail ?? undefined,
        };
      });
      const ok = commitSavedFlames([...newSaved, ...savedFlames]);
      if (!ok) return false;

      const activeIdx = items.findIndex((item) => item.preset.id === activePresetId);
      if (activeIdx !== -1) {
        const savedActive = newSaved[activeIdx];
        setActivePresetId(savedActive.id);
        setCustomFlameName(savedActive.name);
        setBaselineFlameName(savedActive.name);
        baselineSignatureRef.current = getCurrentFlameSignature();
      }
      return true;
    },
    [activePresetId, commitSavedFlames, getCurrentFlameSignature, savedFlames]
  );

  const handleOverwriteSavedFlame = useCallback(
    (id: string, nextName?: string): boolean => {
      const existing = savedFlames.find((f) => f.id === id);
      if (!existing) return false;
      const updated = buildCurrentFlameSnapshot(id, nextName ?? existing.name);
      const next = [updated, ...savedFlames.filter((f) => f.id !== id)];
      const ok = commitSavedFlames(next);
      setActivePresetId(id);
      setCustomFlameName(updated.name);
      setBaselineFlameName(updated.name);
      baselineSignatureRef.current = getCurrentFlameSignature();
      return ok;
    },
    [buildCurrentFlameSnapshot, commitSavedFlames, getCurrentFlameSignature, savedFlames]
  );

  const hasUnsavedChanges = baselineSignatureRef.current !== getCurrentFlameSignature();

  const handleQuickUpdateSave = useCallback(() => {
    if (!activeSavedFlame) return;
    const ok = handleOverwriteSavedFlame(activeSavedFlame.id, activeFlameName);
    if (!ok) return;
    setQuickSaveSuccess(true);
    if (quickSaveTimerRef.current !== null) {
      window.clearTimeout(quickSaveTimerRef.current);
    }
    quickSaveTimerRef.current = window.setTimeout(() => {
      setQuickSaveSuccess(false);
      quickSaveTimerRef.current = null;
    }, 1800);
  }, [activeFlameName, activeSavedFlame, handleOverwriteSavedFlame]);

  const handleSaveRenamedToLibrary = useCallback((): boolean => {
    return handleSaveNewFlame(activeFlameName);
  }, [activeFlameName, handleSaveNewFlame]);

  const handleRenameSavedFlame = useCallback(
    (id: string, nextName: string): boolean => {
      const cleaned = nextName.trim().slice(0, 64);
      if (!cleaned) return false;
      const existing = savedFlames.find((f) => f.id === id);
      if (!existing) return false;
      if (existing.name === cleaned) return true;

      const next = savedFlames.map((f) =>
        f.id === id ? { ...f, name: cleaned } : f
      );
      const ok = commitSavedFlames(next);
      if (id === activePresetId) {
        setBaselineFlameName(cleaned);
        if (customFlameName.trim() === existing.name) {
          setCustomFlameName(cleaned);
        }
      }
      return ok;
    },
    [activePresetId, commitSavedFlames, customFlameName, savedFlames]
  );

  const handleDeleteSavedFlame = useCallback(
    (id: string) => {
      commitSavedFlames(savedFlames.filter((f) => f.id !== id));
    },
    [commitSavedFlames, savedFlames]
  );

  const handleExportCurrentJson = useCallback(
    (name: string) => {
      exportFlameToJson({
        id: activePresetId,
        name: name.trim() || activeFlameName,
        transforms,
        finalTransforms,
        camera,
        toneMapping,
        gradientStops,
        coloringMode,
        colorScale,
        transparentBackground,
        postProcess: clonePostProcessSettings(postProcess),
        shading3D: cloneSolidShadingSettings(shading3D),
      });
    },
    [
      activeFlameName,
      activePresetId,
      camera,
      colorScale,
      coloringMode,
      finalTransforms,
      gradientStops,
      postProcess,
      shading3D,
      toneMapping,
      transforms,
      transparentBackground,
    ]
  );

  const handleExportLibraryJson = useCallback(() => {
    if (savedFlames.length === 0) return;
    exportFlameLibraryToJson(savedFlames);
  }, [savedFlames]);

  const handleClearLibrary = useCallback(() => {
    if (activeSavedFlame) {
      setCustomFlameName(activeSavedFlame.name);
      setBaselineFlameName(activeSavedFlame.name);
    }
    commitSavedFlames([]);
  }, [activeSavedFlame, commitSavedFlames]);

  const handleImportFlames = useCallback(
    (
      flames: SavedFlame[],
      kind: 'single' | 'library',
      mode: 'merge' | 'overwrite'
    ): boolean => {
      if (mode === 'overwrite') {
        if (activeSavedFlame) {
          setCustomFlameName(activeSavedFlame.name);
          setBaselineFlameName(activeSavedFlame.name);
        }
        return commitSavedFlames(flames);
      }
      const ok = commitSavedFlames([...flames, ...savedFlames]);
      if (kind === 'single' && flames[0]) {
        setSavedModalOpen(false);
        requestFlameSwitch(flames[0]);
      }
      return ok;
    },
    [activeSavedFlame, commitSavedFlames, requestFlameSwitch, savedFlames]
  );

  const handleConfirmSwitchUpdateExisting = useCallback(
    (name: string) => {
      if (!pendingFlameSwitch) return;
      if (activeSavedFlame) {
        handleOverwriteSavedFlame(activeSavedFlame.id, name);
      }
      const next = pendingFlameSwitch;
      setPendingFlameSwitch(null);
      applyFlamePreset(next);
    },
    [activeSavedFlame, applyFlamePreset, handleOverwriteSavedFlame, pendingFlameSwitch]
  );

  const handleConfirmSwitchSaveAsNew = useCallback(
    (name: string) => {
      if (!pendingFlameSwitch) return;
      handleSaveNewFlame(name);
      const next = pendingFlameSwitch;
      setPendingFlameSwitch(null);
      applyFlamePreset(next);
    },
    [applyFlamePreset, handleSaveNewFlame, pendingFlameSwitch]
  );

  const handleConfirmSwitchDiscard = useCallback(() => {
    if (!pendingFlameSwitch) return;
    const next = pendingFlameSwitch;
    setPendingFlameSwitch(null);
    applyFlamePreset(next);
  }, [applyFlamePreset, pendingFlameSwitch]);

  const handleCancelFlameSwitch = useCallback(() => {
    setPendingFlameSwitch(null);
  }, []);

  const handleExportFlameXml = useCallback(() => {
    const xml = serializeFlameXml({
      id: activePresetId,
      name: activeFlameName,
      transforms,
      finalTransforms,
      camera,
      toneMapping,
      gradientStops,
      transparentBackground,
    });
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugifyFilename(activeFlameName)}.flame`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [
    activeFlameName,
    activePresetId,
    camera,
    finalTransforms,
    gradientStops,
    toneMapping,
    transforms,
    transparentBackground,
  ]);

  const handleResetCamera = useCallback(() => {
    setCamera({ ...loadedBaseCamera });
  }, [loadedBaseCamera]);

  const handleUpdateCamera = useCallback((patch: Partial<Camera>) => {
    setCamera((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetCamera3D = useCallback(() => {
    setCamera((prev) => ({
      ...prev,
      camPitch: 0,
      camYaw: 0,
      camBank: 0,
      camZ: 0,
      camPerspective: 0,
      camDOF: 0,
      camZFocus: 0,
      camDOFShape: 'circle',
      camDOFSides: 6,
      camDOFExponent: 2,
    }));
  }, []);

  const handleUpdateShading3D = useCallback((patch: Partial<SolidShadingSettings>) => {
    setShading3D((prev) => cloneSolidShadingSettings({ ...prev, ...patch }));
  }, []);

  const handleResetShading3D = useCallback(() => {
    setShading3D(cloneSolidShadingSettings());
  }, []);

  const handleAddTransform = useCallback(() => {
    setTransforms((prev) => {
      const created = createNewTransform(prev.length);
      setSelectedTransformId(created.id);
      return [...prev, created];
    });
  }, []);

  const handleApplySymmetry = useCallback((order: number, bilateral: boolean) => {
    setTransforms((prev) => {
      const next = applySymmetry(prev, order, bilateral);
      const firstAdded = next[prev.length];
      if (firstAdded) {
        setSelectedTransformId(firstAdded.id);
      }
      return next;
    });
  }, []);

  const handleDeleteTransform = useCallback((id: string) => {
    setTransforms((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((t) => t.id !== id);
      setSelectedTransformId((curr) => (curr === id ? next[0]?.id ?? null : curr));
      return next;
    });
  }, []);

  const handleAddFinalTransform = useCallback(() => {
    const created = createDefaultFinalTransform(finalTransformsRef.current.length);
    setFinalTransforms((prev) => [...prev, created]);
    setSelectedTransformId(created.id);
  }, []);

  const handleDeleteFinalTransform = useCallback((id: string) => {
    setFinalTransforms((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      if (idx === -1) return prev;
      const next = prev.filter((t) => t.id !== id);
      setSelectedTransformId((curr) => {
        if (curr !== id) return curr;
        const fallbackFx = next[Math.min(idx, next.length - 1)];
        return fallbackFx?.id ?? transformsRef.current[0]?.id ?? null;
      });
      return next;
    });
  }, []);

  const handleToggleFinalTransformEnabled = useCallback((id: string) => {
    setFinalTransforms((prev) =>
      prev.map((t) => (t.id === id ? { ...t, enabled: t.enabled === false } : t))
    );
  }, []);

  const handleMoveFinalTransform = useCallback(
    (id: string, direction: 'up' | 'down') => {
      setFinalTransforms((prev) => {
        const idx = prev.findIndex((t) => t.id === id);
        if (idx === -1) return prev;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(idx, 1);
        next.splice(targetIdx, 0, moved);
        return next;
      });
    },
    []
  );

  const updateTransformById = useCallback(
    (id: string, updater: (t: Transform) => Transform) => {
      if (finalTransformsRef.current.some((t) => t.id === id)) {
        setFinalTransforms((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
        return;
      }
      setTransforms((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
    },
    []
  );

  const handleUpdateTransform = useCallback(
    (id: string, patch: Partial<Transform>) => {
      updateTransformById(id, (t) => ({ ...t, ...patch }));
    },
    [updateTransformById]
  );

  const handleSpreadTransformColors = useCallback(() => {
    setTransforms((prev) => {
      const activeIndices = prev
        .map((t, idx) => (t.weight > 0 ? idx : -1))
        .filter((idx) => idx !== -1);
      if (activeIndices.length === 0) return prev;
      if (activeIndices.length === 1) {
        const onlyIdx = activeIndices[0];
        return prev.map((t, idx) => (idx === onlyIdx ? { ...t, colorIndex: 0.5 } : t));
      }
      const next = [...prev];
      const denom = activeIndices.length - 1;
      activeIndices.forEach((txIdx, orderIdx) => {
        const distributed = Number((0.05 + (orderIdx / denom) * 0.9).toFixed(3));
        next[txIdx] = { ...next[txIdx], colorIndex: distributed };
      });
      return next;
    });
  }, []);

  const handleUpdateVariation = useCallback(
    (id: string, variationId: VariationId, value: number) => {
      updateTransformById(id, (t) => ({
        ...t,
        variationWeights: {
          ...t.variationWeights,
          [variationId]: value,
        },
        ...(variationId === 'subflame' && value !== 0 && !t.subflameConfig
          ? { subflameConfig: createDefaultSubFlameConfig() }
          : {}),
      }));
    },
    [updateTransformById]
  );

  const handleQuickSwapVariation = useCallback(
    (id: string, variationId: VariationId) => {
      updateTransformById(id, (t) => {
        const existingWeight = t.variationWeights[variationId];
        const nextWeight =
          Number.isFinite(existingWeight) && existingWeight !== 0
            ? existingWeight
            : 1.0;
        return {
          ...t,
          variationWeights: {
            ...createZeroVariationWeights(),
            [variationId]: nextWeight,
          },
          ...(variationId === 'subflame' && !t.subflameConfig
            ? { subflameConfig: createDefaultSubFlameConfig() }
            : {}),
        };
      });
    },
    [updateTransformById]
  );

  const handleUpdateSubFlameConfig = useCallback(
    (id: string, patch: Partial<SubFlameConfig>) => {
      updateTransformById(id, (t) => {
        const base = t.subflameConfig ?? createDefaultSubFlameConfig();
        const nextPreset = patch.preset
          ? sanitizeSubFlamePreset(patch.preset)
          : base.preset;
        return {
          ...t,
          subflameConfig: {
            ...base,
            ...patch,
            preset: nextPreset,
          },
        };
      });
    },
    [updateTransformById]
  );

  const handleUpdateVariationParam = useCallback(
    <K extends ParameterizedVariationId>(
      id: string,
      variationId: K,
      paramKey: keyof VariationParams[K],
      value: number
    ) => {
      updateTransformById(id, (t) => {
        const currentParams = cloneVariationParams(t.variationParams);
        return {
          ...t,
          variationParams: {
            ...currentParams,
            [variationId]: {
              ...currentParams[variationId],
              [paramKey]: value,
            },
          },
        };
      });
    },
    [updateTransformById]
  );

  const handleResetVariationParams = useCallback(
    (id: string, variationId: ParameterizedVariationId) => {
      updateTransformById(id, (t) => {
        const currentParams = cloneVariationParams(t.variationParams);
        return {
          ...t,
          variationParams: {
            ...currentParams,
            [variationId]: { ...DEFAULT_VARIATION_PARAMS[variationId] },
          },
        };
      });
    },
    [updateTransformById]
  );

  const handleZeroVariations = useCallback(
    (id: string) => {
      updateTransformById(id, (t) => ({
        ...t,
        variationWeights: createZeroVariationWeights(),
      }));
    },
    [updateTransformById]
  );

  const handleUpdatePostTransform = useCallback(
    (id: string, patch: Partial<AffineMatrix>) => {
      updateTransformById(id, (t) => ({
        ...t,
        postTransform: {
          ...(t.postTransform ?? createIdentityAffine()),
          ...patch,
        },
      }));
    },
    [updateTransformById]
  );

  const handleResetPostTransform = useCallback(
    (id: string) => {
      updateTransformById(id, (t) => ({
        ...t,
        postTransform: createIdentityAffine(),
      }));
    },
    [updateTransformById]
  );

  const handleRotateTransform = useCallback(
    (id: string, deltaDegrees: number) => {
      updateTransformById(id, (t) => ({
        ...t,
        ...rotateAffineBasis(t, deltaDegrees),
      }));
    },
    [updateTransformById]
  );

  const handleRotatePostTransform = useCallback(
    (id: string, deltaDegrees: number) => {
      updateTransformById(id, (t) => {
        const base = t.postTransform ?? createIdentityAffine();
        return {
          ...t,
          postTransform: {
            ...base,
            ...rotateAffineBasis(base, deltaDegrees),
          },
        };
      });
    },
    [updateTransformById]
  );

  const handleUpdateToneMapping = useCallback((patch: Partial<ToneMapping>) => {
    setToneMapping((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdatePostProcess = useCallback(
    (patch: Partial<PostProcessSettings>) => {
      setPostProcess((prev) => ({
        ...prev,
        ...patch,
        curvePoints: patch.curvePoints
          ? patch.curvePoints.map((pt) => ({ x: pt.x, y: pt.y }))
          : prev.curvePoints,
      }));
    },
    []
  );

  const handleResetPostProcess = useCallback(() => {
    setPostProcess(createDefaultPostProcessSettings());
  }, []);

  const handleTogglePause = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setPaused(!renderer.isPaused);
  }, []);

  const handleChangeTargetSamples = useCallback((nextTarget: number) => {
    rendererRef.current?.setTargetSamples(nextTarget);
  }, []);

  const handleDenoiseNow = useCallback(() => {
    rendererRef.current?.denoiseNow();
  }, []);

  const handleCancelExport = useCallback(() => {
    exporterRef.current?.cancel();
    exporterRef.current = null;
    setIsExporting(false);
    setExportProgress(null);
  }, []);

  const handleCloseExportModal = useCallback(() => {
    if (exporterRef.current) {
      exporterRef.current.cancel();
      exporterRef.current = null;
    }
    setIsExporting(false);
    setExportProgress(null);
    setExportError(null);
    setExportModalOpen(false);
  }, []);

  const handleCloseSavedModal = useCallback(() => setSavedModalOpen(false), []);
  const handleCloseImportFlameModal = useCallback(() => setImportFlameModalOpen(false), []);
  const handleCloseAboutModal = useCallback(() => setAboutModalOpen(false), []);
  const handleCloseHelpModal = useCallback(() => setHelpModalOpen(false), []);
  const handleCloseBatchModal = useCallback(() => setBatchModalOpen(false), []);
  const handleCloseScriptsModal = useCallback(() => setScriptsModalOpen(false), []);
  const handleCloseSnapshotModal = useCallback(() => setSnapshotModalOpen(false), []);

  const resolveExportTargetSamples = useCallback(
    (rawInput: string): number => {
      const parsed = parseFloat(rawInput.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        const clampedMillions = Math.min(10_000, Math.max(0.1, parsed));
        return Math.round(clampedMillions * 1_000_000);
      }
      return exportTargetSamples;
    },
    [exportTargetSamples]
  );

  const handleSelectExportSamplesPreset = useCallback((samples: number) => {
    setExportTargetSamples(samples);
    setCustomExportSamplesInput(formatSamplesMillions(samples));
  }, []);

  const commitCustomExportSamples = useCallback(() => {
    const nextSamples = resolveExportTargetSamples(customExportSamplesInput);
    setExportTargetSamples(nextSamples);
    setCustomExportSamplesInput(formatSamplesMillions(nextSamples));
  }, [customExportSamplesInput, resolveExportTargetSamples]);

  const handleStartExport = useCallback(async () => {
    const resolution =
      EXPORT_RESOLUTIONS.find((r) => r.id === exportResolutionId) ??
      EXPORT_RESOLUTIONS[0];
    const targetSamples = resolveExportTargetSamples(customExportSamplesInput);
    setExportTargetSamples(targetSamples);
    setCustomExportSamplesInput(formatSamplesMillions(targetSamples));

    const exporter = new HighResExporter();
    exporterRef.current = exporter;
    setIsExporting(true);
    setExportError(null);
    setExportProgress({
      percent: 0,
      accumulatedSamples: 0,
      targetSamples,
      stage: 'rendering',
    });

    try {
      const result = await exporter.exportPNG({
        width: resolution.width,
        height: resolution.height,
        targetSamples,
        transforms,
        finalTransforms,
        camera,
        toneMapping,
        gradientStops,
        coloringMode,
        colorScale,
        transparentBackground,
        postProcess,
        shading3D,
        exportZBuffer,
        denoiseEnabled,
        denoiseStrength,
        preferredBackend: engineStatus.requestedBackend,
        filename: `${slugifyFilename(activeFlameName)}-${resolution.width}x${resolution.height}.png`,
        onProgress: (progress) => setExportProgress(progress),
      });

      if (!result.cancelled) {
        setExportModalOpen(false);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      if (exporterRef.current === exporter) {
        exporterRef.current = null;
      }
      setIsExporting(false);
      setExportProgress(null);
    }
  }, [
    activeFlameName,
    camera,
    colorScale,
    coloringMode,
    customExportSamplesInput,
    denoiseEnabled,
    denoiseStrength,
    engineStatus.requestedBackend,
    exportResolutionId,
    exportZBuffer,
    finalTransforms,
    gradientStops,
    postProcess,
    resolveExportTargetSamples,
    shading3D,
    toneMapping,
    transforms,
    transparentBackground,
  ]);

  const handleChangeRenderBackend = useCallback((backend: RenderBackend) => {
    rendererRef.current?.setRequestedBackend(backend);
  }, []);

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = (viewportRef.current ?? stageEl).getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

      setCamera((prev) => {
        const nextZoom = Math.max(0.05, Math.min(40, prev.zoom * zoomFactor));
        const before = screenToWorld(
          localX,
          localY,
          prev,
          viewportSize.width,
          viewportSize.height,
          scaleRefWidth,
          scaleRefHeight
        );
        const provisional = { ...prev, zoom: nextZoom };
        const after = screenToWorld(
          localX,
          localY,
          provisional,
          viewportSize.width,
          viewportSize.height,
          scaleRefWidth,
          scaleRefHeight
        );

        return {
          ...provisional,
          x: prev.x + (before.x - after.x),
          y: prev.y + (before.y - after.y),
        };
      });
    };

    stageEl.addEventListener('wheel', onWheel, { passive: false });
    return () => stageEl.removeEventListener('wheel', onWheel);
  }, [scaleRefHeight, scaleRefWidth, viewportSize.height, viewportSize.width]);

  const handleViewportPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const isAltOrbit =
        (altPressed || e.altKey) &&
        e.button === 0 &&
        !spacePressed &&
        !ctrlPressed &&
        !e.ctrlKey;
      if (isAltOrbit) {
        e.preventDefault();
        orbitRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          initialCamera: { ...camera },
        };
        setIsOrbiting(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      const isCtrlRotate = (ctrlPressed || e.ctrlKey) && e.button === 0 && !spacePressed;
      if (isCtrlRotate) {
        e.preventDefault();
        const rect = (viewportRef.current ?? e.currentTarget).getBoundingClientRect();
        const centerX = rect.left + rect.width * 0.5;
        const centerY = rect.top + rect.height * 0.5;
        const startAngle = Math.atan2(-(e.clientY - centerY), e.clientX - centerX);
        rotateRef.current = {
          centerX,
          centerY,
          startAngle,
          initialCamera: { ...camera },
        };
        setIsRotating(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      const isMiddleButton = e.button === 1;
      const isSpaceDrag = spacePressed && e.button === 0;
      if (!isMiddleButton && !isSpaceDrag) return;

      e.preventDefault();
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        initialCamera: { ...camera },
      };
      setIsPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [altPressed, camera, ctrlPressed, spacePressed]
  );

  const handleViewportPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const orbit = orbitRef.current;
      if (orbit) {
        const dx = e.clientX - orbit.startX;
        const dy = e.clientY - orbit.startY;
        const baseYaw = orbit.initialCamera.camYaw ?? 0;
        const basePitch = orbit.initialCamera.camPitch ?? 0;
        let nextYaw = normalizeDegrees(baseYaw + dx * 0.35);
        let nextPitch = Math.max(-180, Math.min(180, basePitch + dy * 0.35));
        if (e.shiftKey) {
          nextYaw = normalizeDegrees(Math.round(nextYaw / 15) * 15);
          nextPitch = Math.max(-180, Math.min(180, Math.round(nextPitch / 15) * 15));
        } else {
          nextYaw = Math.round(nextYaw * 10) / 10;
          nextPitch = Math.round(nextPitch * 10) / 10;
        }
        setCamera({
          ...orbit.initialCamera,
          camYaw: Object.is(nextYaw, -0) ? 0 : nextYaw,
          camPitch: Object.is(nextPitch, -0) ? 0 : nextPitch,
        });
        return;
      }

      const rot = rotateRef.current;
      if (rot) {
        const dx = e.clientX - rot.centerX;
        const dy = e.clientY - rot.centerY;
        if (Math.hypot(dx, dy) < 4) return;
        const currentAngle = Math.atan2(-dy, dx);
        const rawRotation = rot.initialCamera.rotation + (currentAngle - rot.startAngle);
        let nextRotation: number;
        if (e.shiftKey) {
          const deg = normalizeDegrees((rawRotation * 180) / Math.PI);
          const snappedDeg = normalizeDegrees(Math.round(deg / 15) * 15);
          nextRotation = (snappedDeg * Math.PI) / 180;
        } else {
          nextRotation = wrapRadians(rawRotation);
        }
        setCamera({
          ...rot.initialCamera,
          rotation: nextRotation,
        });
        return;
      }

      const pan = panRef.current;
      if (!pan) return;

      const dxScreen = e.clientX - pan.startX;
      const dyScreen = e.clientY - pan.startY;
      const scale =
        Math.max(1e-6, Math.min(scaleRefWidth, scaleRefHeight) * 0.5 * pan.initialCamera.zoom);

      const rx = -dxScreen / scale;
      const ry = dyScreen / scale;
      const cosR = Math.cos(pan.initialCamera.rotation);
      const sinR = Math.sin(pan.initialCamera.rotation);

      setCamera({
        ...pan.initialCamera,
        x: pan.initialCamera.x + rx * cosR + ry * sinR,
        y: pan.initialCamera.y - rx * sinR + ry * cosR,
      });
    },
    [scaleRefHeight, scaleRefWidth]
  );

  const handleViewportPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!panRef.current && !rotateRef.current && !orbitRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panRef.current = null;
    rotateRef.current = null;
    orbitRef.current = null;
    setIsPanning(false);
    setIsRotating(false);
    setIsOrbiting(false);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b0f] text-slate-200 overflow-hidden">
      <TopBar
        presets={FLAME_PRESETS}
        activePresetId={activePresetId}
        flameName={customFlameName}
        baselineFlameName={baselineFlameName}
        onChangeFlameName={setCustomFlameName}
        onSaveToCurrentLibrary={handleSaveRenamedToLibrary}
        isActiveFlameSaved={savedFlames.some((f) => f.id === activePresetId)}
        savedCount={savedFlames.length}
        generatorType={generatorType}
        showTriangles={showTriangles}
        showRandomStrip={showRandomStrip}
        compositionGuide={compositionGuide}
        onChangeGeneratorType={setGeneratorType}
        onGenerateFlame={handleGenerateFlame}
        onOpenBatchModal={handleOpenRandomBatch}
        onOpenMutateModal={handleOpenMutateBatch}
        onOpenScriptsModal={handleOpenScriptsBrowser}
        onOpenScriptsEditor={handleOpenScriptsEditor}
        quickScriptsOpen={quickScriptsOpen}
        onQuickScriptsOpenChange={setQuickScriptsOpen}
        savedScripts={savedScripts}
        favoriteScriptKeys={favoriteScriptKeys}
        gpuScriptKeys={gpuScriptKeys}
        recentScriptKeys={recentScriptKeys}
        onRunBuiltInScript={handleRunQuickBuiltInScript}
        onPreviewBuiltInScript={handlePreviewScriptVariations}
        onRunSavedScript={handleRunQuickSavedScript}
        onPreviewSavedScript={handlePreviewQuickSavedScript}
        onToggleFavoriteScript={handleToggleFavoriteScript}
        onToggleGpuScript={handleToggleGpuScript}
        canRevertScript={preScriptSnapshot !== null}
        lastAppliedScriptName={lastAppliedScriptName}
        onRevertScript={handleRevertScript}
        onSelectPreset={handleSelectPreset}
        onToggleTriangles={() => setShowTriangles((v) => !v)}
        onToggleRandomStrip={() => setShowRandomStrip((v) => !v)}
        onChangeCompositionGuide={setCompositionGuide}
        onCycleCompositionOrientation={() =>
          setCompositionOrientation((prev) => (prev + 1) % 4)
        }
        onResetCamera={handleResetCamera}
        onOpenSavedModal={() => {
          setStorageError(null);
          setSavedModalOpen(true);
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        undoCount={undoCount}
        redoCount={redoCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        snapshotCount={snapshots.length}
        onCaptureSnapshot={handleCaptureSnapshot}
        onOpenSnapshotHistoryModal={() => setSnapshotModalOpen(true)}
        onOpenImportFlameModal={() => setImportFlameModalOpen(true)}
        onExportFlameXml={handleExportFlameXml}
        onOpenExportPngModal={() => {
          setExportError(null);
          setExportModalOpen(true);
        }}
        onOpenAboutModal={() => setAboutModalOpen(true)}
        onOpenHelpModal={() => setHelpModalOpen(true)}
      />

      <main className="flex-1 flex min-h-0">
        {showRandomStrip && (
          <RandomFlameStrip
            activeFlameId={activePresetId}
            activeFlame={currentActiveFlame}
            hasUnsavedChanges={hasUnsavedChanges}
            savedOriginSignal={lastSavedOrigin}
            onLoadFlame={applyFlamePreset}
            onSaveFlames={handleSaveStripFlames}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div
            ref={stageRef}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          onContextMenu={(e) => {
            if (e.ctrlKey || rotateRef.current) e.preventDefault();
          }}
          onAuxClick={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          className={`flex-1 relative overflow-hidden flex items-center justify-center select-none bg-[#050608] ${
            isPanning || isRotating || isOrbiting
              ? 'cursor-grabbing'
              : spacePressed || ctrlPressed || altPressed
                ? 'cursor-grab'
                : 'cursor-crosshair'
          }`}
        >
          <div
            ref={viewportRef}
            className={`relative w-full h-full overflow-hidden ${
              transparentBackground ? 'checkerboard-bg' : 'bg-[#07080b]'
            }`}
          >
            <canvas ref={canvasRef} className="block w-full h-full" />
            <canvas
              ref={gpuCanvasRef}
              className="block w-full h-full"
              style={{ display: 'none' }}
            />

            {targetAspectRatio !== null ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
              >
                <div
                  style={{
                    width: `${fittedFrameSize.width}px`,
                    height: `${fittedFrameSize.height}px`,
                  }}
                  className="relative shrink-0 border border-amber-400/55 shadow-[0_0_0_9999px_rgba(5,6,8,0.58)]"
                >
                  <CompositionOverlay
                    mode={compositionGuide}
                    orientation={compositionOrientation}
                    width={fittedFrameSize.width}
                    height={fittedFrameSize.height}
                  />
                  <span className="absolute -top-px -left-px w-3 h-3 border-t-2 border-l-2 border-amber-300/90" />
                  <span className="absolute -top-px -right-px w-3 h-3 border-t-2 border-r-2 border-amber-300/90" />
                  <span className="absolute -bottom-px -left-px w-3 h-3 border-b-2 border-l-2 border-amber-300/90" />
                  <span className="absolute -bottom-px -right-px w-3 h-3 border-b-2 border-r-2 border-amber-300/90" />
                </div>
              </div>
            ) : (
              <CompositionOverlay
                mode={compositionGuide}
                orientation={compositionOrientation}
                width={viewportSize.width}
                height={viewportSize.height}
              />
            )}

            <TriangleEditor
              transforms={transforms}
              finalTransforms={finalTransforms}
              selectedTransformId={selectedTransformId}
              camera={camera}
              width={viewportSize.width}
              height={viewportSize.height}
              scaleWidth={scaleRefWidth}
              scaleHeight={scaleRefHeight}
              visible={showTriangles}
              disabled={
                spacePressed ||
                isPanning ||
                ctrlPressed ||
                isRotating ||
                altPressed ||
                isOrbiting
              }
              editMode={triangleEditMode}
              viewMode={triangleViewMode}
              onSelectTransform={setSelectedTransformId}
              onUpdateTransform={handleUpdateTransform}
              onUpdatePostTransform={handleUpdatePostTransform}
            />

            <div
              className="absolute top-3.5 left-4 z-10 pointer-events-auto flex flex-wrap items-center gap-2 max-w-[calc(100%-14rem)]"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div
                role="radiogroup"
                aria-label="Render engine"
                className="inline-flex items-center p-0.5 bg-[#0e1117]/90 backdrop-blur-sm border border-[#252c3b] rounded-md shadow-sm"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={engineStatus.requestedBackend === 'gpu'}
                  disabled={engineStatus.webgpuProbed && !engineStatus.webgpuAvailable}
                  onClick={() => handleChangeRenderBackend('gpu')}
                  title={
                    engineStatus.webgpuProbed && !engineStatus.webgpuAvailable
                      ? engineStatus.fallbackReason ?? 'WebGPU unavailable on this device'
                      : engineStatus.fallbackReason
                        ? `WebGPU selected (CPU fallback: ${engineStatus.fallbackReason})`
                        : engineStatus.adapterLabel
                          ? `WebGPU Compute (${engineStatus.adapterLabel})`
                          : 'WebGPU Compute Shader Engine'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    engineStatus.webgpuProbed && !engineStatus.webgpuAvailable
                      ? 'text-slate-600 cursor-not-allowed'
                      : engineStatus.requestedBackend === 'gpu'
                        ? engineStatus.activeBackend === 'gpu'
                          ? 'bg-[#232a3a] text-amber-300 cursor-pointer'
                          : 'bg-[#232a3a] text-slate-300 cursor-pointer'
                        : 'text-slate-400 hover:text-slate-200 cursor-pointer'
                  }`}
                >
                  <Zap className="w-3 h-3 shrink-0" />
                  GPU
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={engineStatus.requestedBackend === 'cpu'}
                  onClick={() => handleChangeRenderBackend('cpu')}
                  title="CPU Software Renderer (supports all variations including SubFlame)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    engineStatus.requestedBackend === 'cpu'
                      ? 'bg-[#232a3a] text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cpu className="w-3 h-3 shrink-0" />
                  CPU
                </button>
              </div>

              <button
                type="button"
                aria-pressed={showTriangles}
                onClick={() => setShowTriangles((v) => !v)}
                title={showTriangles ? 'Hide affine triangle overlay' : 'Show affine triangle overlay'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer whitespace-nowrap ${
                  showTriangles
                    ? 'bg-[#171d29]/95 border-amber-500/60 text-amber-300'
                    : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] text-slate-300 hover:text-slate-100'
                }`}
              >
                {showTriangles ? (
                  <Eye className="w-3 h-3 text-amber-400 shrink-0" />
                ) : (
                  <EyeOff className="w-3 h-3 text-slate-500 shrink-0" />
                )}
                Show Triangles
              </button>

              <button
                type="button"
                disabled={!showTriangles}
                aria-pressed={showTriangles && triangleViewMode === 'fit'}
                onClick={() =>
                  setTriangleViewMode((mode) => (mode === 'fit' ? 'camera' : 'fit'))
                }
                title={
                  !showTriangles
                    ? 'Show triangles to switch framing mode'
                    : triangleViewMode === 'fit'
                      ? 'Auto-fitted to ~65% of viewport; click to match fractal camera 1:1'
                      : 'Locked 1:1 to fractal camera; click to auto-fit all triangles'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors whitespace-nowrap ${
                  !showTriangles
                    ? 'bg-[#0e1117]/60 border-[#252c3b]/70 text-slate-500 opacity-50 cursor-not-allowed'
                    : triangleViewMode === 'fit'
                      ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-300 cursor-pointer'
                      : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-sky-300 cursor-pointer'
                }`}
              >
                {triangleViewMode === 'fit' ? (
                  <Maximize2 className="w-3 h-3 shrink-0" />
                ) : (
                  <Crosshair className="w-3 h-3 shrink-0" />
                )}
                {triangleViewMode === 'fit' ? 'Fit Triangles' : 'Match Camera'}
              </button>

              {showTriangles && (
                <>
                  <div className="inline-flex items-center p-0.5 bg-[#0e1117]/90 backdrop-blur-sm border border-[#252c3b] rounded-md shadow-sm">
                    <button
                      type="button"
                      onClick={() => setTriangleEditMode('pre')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        triangleEditMode === 'pre'
                          ? 'bg-[#232a3a] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Edit Pre-Transform
                    </button>
                    <button
                      type="button"
                      onClick={() => setTriangleEditMode('post')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        triangleEditMode === 'post'
                          ? 'bg-[#232a3a] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Edit Post-Transform
                    </button>
                  </div>

                  {triangleEditMode === 'post' &&
                    !transforms.some((t) => t.postTransformEnabled) &&
                    !finalTransforms.some(
                      (t) =>
                        (t.enabled !== false || t.id === selectedTransformId) &&
                        t.postTransformEnabled
                    ) && (
                      <span className="px-2 py-1 text-[11px] text-slate-400 bg-[#0e1117]/85 border border-[#252c3b] rounded-md">
                        Enable Post-Transform on a transform to edit
                      </span>
                    )}
                </>
              )}
            </div>
          </div>

          {(activeSavedFlame || lastExecutedScript) && (
            <div
              className="absolute top-3.5 right-4 z-10 pointer-events-auto flex flex-col items-end gap-1.5"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {activeSavedFlame && (
                <button
                  type="button"
                  onClick={handleQuickUpdateSave}
                  title={`Update "${activeSavedFlame.name}" in library`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer max-w-[240px] ${
                    quickSaveSuccess
                      ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300'
                      : hasUnsavedChanges
                        ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-300'
                        : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-200 hover:text-amber-300'
                  }`}
                >
                  {quickSaveSuccess ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">Saved &ldquo;{activeSavedFlame.name}&rdquo;</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3 h-3 text-amber-400 shrink-0" />
                      <span className="truncate">
                        Update Save{hasUnsavedChanges ? ' *' : ''}
                      </span>
                    </>
                  )}
                </button>
              )}
              {lastExecutedScript && (
                <>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleRerunLastScript}
                      title={`Re-run "${lastExecutedScript.kind === 'builtin' ? lastExecutedScript.script.name : lastExecutedScript.name}" on active flame`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#0e1117]/90 hover:bg-[#1a202d] backdrop-blur-sm border border-[#252c3b] hover:border-amber-500/50 text-slate-200 hover:text-amber-300 shadow-sm transition-colors cursor-pointer max-w-[240px]"
                    >
                      <RotateCw className="w-3 h-3 text-amber-400 shrink-0" />
                      <span className="truncate">
                        Re-run{' '}
                        {lastExecutedScript.kind === 'builtin'
                          ? lastExecutedScript.script.name
                          : lastExecutedScript.name}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!lastExecutedScriptKey}
                      aria-pressed={isLastScriptFavorite}
                      aria-label={
                        isLastScriptFavorite
                          ? 'Remove script from favorites'
                          : 'Favorite this script'
                      }
                      onClick={() => {
                        if (lastExecutedScriptKey) {
                          handleToggleFavoriteScript(lastExecutedScriptKey);
                        }
                      }}
                      title={
                        !lastExecutedScriptKey
                          ? 'Save this script first to favorite it'
                          : isLastScriptFavorite
                            ? 'Favorited (click to remove)'
                            : 'Favorite this script'
                      }
                      className={`inline-flex items-center justify-center p-1.5 rounded-md backdrop-blur-sm border shadow-sm transition-colors ${
                        !lastExecutedScriptKey
                          ? 'bg-[#0e1117]/60 border-[#252c3b]/70 text-slate-600 opacity-50 cursor-not-allowed'
                          : isLastScriptFavorite
                            ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-400 cursor-pointer'
                            : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-400 hover:text-amber-300 cursor-pointer'
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 shrink-0 ${isLastScriptFavorite ? 'fill-current' : ''}`}
                      />
                    </button>
                    <button
                      type="button"
                      disabled={!lastExecutedScriptKey}
                      aria-pressed={isLastScriptGpu}
                      aria-label={
                        isLastScriptGpu
                          ? 'Unmark script as GPU-friendly'
                          : 'Mark script as working well with GPU'
                      }
                      onClick={() => {
                        if (lastExecutedScriptKey) {
                          handleToggleGpuScript(lastExecutedScriptKey);
                        }
                      }}
                      title={
                        !lastExecutedScriptKey
                          ? 'Save this script first to tag it as GPU-friendly'
                          : isLastScriptGpu
                            ? 'Marked as works well with GPU (click to remove)'
                            : 'Mark as works well with GPU'
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors whitespace-nowrap ${
                        !lastExecutedScriptKey
                          ? 'bg-[#0e1117]/60 border-[#252c3b]/70 text-slate-600 opacity-50 cursor-not-allowed'
                          : isLastScriptGpu
                            ? 'bg-emerald-950/90 hover:bg-emerald-900/80 border-emerald-500/60 text-emerald-300 cursor-pointer'
                            : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-emerald-500/50 text-slate-400 hover:text-emerald-300 cursor-pointer'
                      }`}
                    >
                      <Zap
                        className={`w-3 h-3 shrink-0 ${isLastScriptGpu ? 'fill-current' : ''}`}
                      />
                      GPU
                    </button>
                  </div>
                  {scriptRerunError && (
                    <div
                      role="alert"
                      className="max-w-[260px] px-2.5 py-1.5 rounded-md bg-rose-950/90 border border-rose-700/70 text-[11px] text-rose-200 flex items-center gap-1.5 shadow-md"
                    >
                      <span className="truncate">{scriptRerunError}</span>
                      <button
                        type="button"
                        onClick={() => setScriptRerunError(null)}
                        aria-label="Dismiss script error"
                        className="text-rose-300 hover:text-rose-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-4 bottom-3 z-10 flex items-end justify-between gap-4">
            <div className="min-w-0 flex-1 flex flex-col gap-1 text-[11px] font-mono tabular-nums text-slate-400/90">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="whitespace-nowrap">Zoom {camera.zoom.toFixed(2)}x</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  Rot {Math.round(normalizeDegrees((camera.rotation * 180) / Math.PI))}°
                </span>
                {((camera.camPitch ?? 0) !== 0 || (camera.camYaw ?? 0) !== 0) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      3D ({Math.round(camera.camPitch ?? 0)}°/{Math.round(camera.camYaw ?? 0)}°)
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">
                  Center ({camera.x.toFixed(2)}, {camera.y.toFixed(2)})
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-sans font-medium whitespace-nowrap ${
                    engineStatus.activeBackend === 'gpu'
                      ? 'text-amber-300/90'
                      : engineStatus.fallbackReason
                        ? 'text-amber-300/75'
                        : 'text-slate-400'
                  }`}
                >
                  {engineStatus.activeBackend === 'gpu'
                    ? 'WebGPU'
                    : engineStatus.fallbackReason
                      ? `CPU · ${engineStatus.fallbackReason}`
                      : 'CPU'}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`whitespace-nowrap ${
                    stats.targetReached ? 'text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  {formatSampleCount(stats.totalSamples)}
                  {stats.targetSamples > 0
                    ? ` / ${formatSampleCount(stats.targetSamples)} samples`
                    : ' / ∞ samples'}
                </span>
                {(stats.targetReached || stats.isPaused) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-sans font-medium whitespace-nowrap ${
                        stats.targetReached ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {stats.targetReached ? 'Target Reached' : 'Paused'}
                    </span>
                  </>
                )}
                {stats.isDenoised && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans font-medium text-sky-300 whitespace-nowrap">
                      Denoised
                    </span>
                  </>
                )}
              </div>
              {stats.targetSamples > 0 && (
                <div
                  className="h-1 w-64 max-w-full bg-[#141821]/90 rounded-full overflow-hidden border border-[#222834]/80"
                  role="progressbar"
                  aria-label="Viewport render progress"
                  aria-valuemin={0}
                  aria-valuemax={stats.targetSamples}
                  aria-valuenow={stats.totalSamples}
                >
                  <div
                    className={`h-full transition-[width] duration-150 ${
                      stats.targetReached
                        ? 'bg-emerald-400'
                        : stats.isPaused
                          ? 'bg-amber-400/70'
                          : 'bg-amber-500'
                    }`}
                    style={{
                      width: `${Math.min(100, (stats.totalSamples / stats.targetSamples) * 100)}%`,
                    }}
                  />
                </div>
              )}
              <div className="text-[10px] font-sans text-slate-500 truncate">
                Scroll to zoom · Space+Drag pan · Ctrl+Drag rotate · Alt+Drag orbit 3D (Shift snaps 15°)
              </div>
            </div>

            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={handleCanvasSnapshot}
                title="Capture state snapshot with thumbnail"
                className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  canvasSnapshotFeedback
                    ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300'
                    : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-200 hover:text-amber-300'
                }`}
              >
                {canvasSnapshotFeedback ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    Captured
                  </>
                ) : (
                  <>
                    <CameraIcon className="w-3 h-3 text-amber-400 shrink-0" />
                    Snapshot
                  </>
                )}
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={handleTogglePause}
                title={
                  stats.targetReached
                    ? 'Resume rendering (switches Hard Stop to Unlimited)'
                    : stats.isPaused
                      ? 'Resume progressive rendering'
                      : 'Pause progressive rendering'
                }
                className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md backdrop-blur-sm border shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  stats.isPaused
                    ? 'bg-[#171d29]/95 hover:bg-[#1f2737] border-amber-500/60 text-amber-200'
                    : 'bg-[#0e1117]/90 hover:bg-[#1a202d] border-[#252c3b] hover:border-amber-500/50 text-slate-200'
                }`}
              >
                {stats.isPaused ? (
                  <>
                    <Play className="w-3 h-3 fill-current text-amber-400" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3 fill-current text-slate-400" />
                    Pause
                  </>
                )}
              </button>
              <span
                className="h-4 w-px bg-[#252c3b] mx-0.5 shrink-0"
                aria-hidden="true"
              />
              <CompositionGuideControl
                mode={compositionGuide}
                orientation={compositionOrientation}
                onChangeMode={setCompositionGuide}
                onCycleOrientation={() =>
                  setCompositionOrientation((prev) => (prev + 1) % 4)
                }
              />
              <ViewportSizer
                value={viewportSizer}
                viewportSize={
                  targetAspectRatio !== null ? fittedFrameSize : viewportSize
                }
                onChange={setViewportSizer}
              />
            </div>
          </div>
          </div>

          <BottomCameraBar
            camera={camera}
            baseCamera={loadedBaseCamera}
            onUpdateCamera={handleUpdateCamera}
            onResetCamera={handleResetCamera}
            onResetCamera3D={handleResetCamera3D}
          />
        </div>

        <ControlPanel
          transforms={transforms}
          finalTransforms={finalTransforms}
          selectedTransformId={selectedTransformId}
          camera={camera}
          toneMapping={toneMapping}
          postProcess={postProcess}
          gradientStops={gradientStops}
          gradientLUT={gradientLUT}
          transparentBackground={transparentBackground}
          renderStats={stats}
          engineStatus={engineStatus}
          onChangeRenderBackend={handleChangeRenderBackend}
          denoiseEnabled={denoiseEnabled}
          denoiseStrength={denoiseStrength}
          onTogglePause={handleTogglePause}
          onChangeTargetSamples={handleChangeTargetSamples}
          onToggleDenoise={setDenoiseEnabled}
          onChangeDenoiseStrength={setDenoiseStrength}
          onDenoiseNow={handleDenoiseNow}
          onSelectTransform={setSelectedTransformId}
          onAddFinalTransform={handleAddFinalTransform}
          onDeleteFinalTransform={handleDeleteFinalTransform}
          onToggleFinalTransformEnabled={handleToggleFinalTransformEnabled}
          onMoveFinalTransform={handleMoveFinalTransform}
          onAddTransform={handleAddTransform}
          onApplySymmetry={handleApplySymmetry}
          onDeleteTransform={handleDeleteTransform}
          onUpdateTransform={handleUpdateTransform}
          onRotateTransform={handleRotateTransform}
          onUpdateVariation={handleUpdateVariation}
          onQuickSwapVariation={handleQuickSwapVariation}
          onUpdateSubFlameConfig={handleUpdateSubFlameConfig}
          onUpdateVariationParam={handleUpdateVariationParam}
          onResetVariationParams={handleResetVariationParams}
          onZeroVariations={handleZeroVariations}
          onUpdatePostTransform={handleUpdatePostTransform}
          onRotatePostTransform={handleRotatePostTransform}
          onResetPostTransform={handleResetPostTransform}
          onUpdateCamera={handleUpdateCamera}
          onResetCamera3D={handleResetCamera3D}
          shading3D={shading3D}
          onUpdateShading3D={handleUpdateShading3D}
          onResetShading3D={handleResetShading3D}
          onUpdateToneMapping={handleUpdateToneMapping}
          onUpdatePostProcess={handleUpdatePostProcess}
          onResetPostProcess={handleResetPostProcess}
          onChangeGradientStops={setGradientStops}
          coloringMode={coloringMode}
          colorScale={colorScale}
          onChangeColoringMode={setColoringMode}
          onChangeColorScale={setColorScale}
          onSpreadTransformColors={handleSpreadTransformColors}
          onToggleTransparentBackground={setTransparentBackground}
        />
      </main>

      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isExporting) {
              handleCloseExportModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-modal-title"
            className="w-full max-w-md bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between">
              <h2
                id="export-modal-title"
                className="text-sm font-semibold text-slate-100"
              >
                Export High-Resolution PNG
              </h2>
              <button
                type="button"
                onClick={handleCloseExportModal}
                aria-label="Close export dialog"
                className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-300">
                  Resolution
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {EXPORT_RESOLUTIONS.map((res) => {
                    const active = res.id === exportResolutionId;
                    return (
                      <button
                        key={res.id}
                        type="button"
                        disabled={isExporting}
                        onClick={() => setExportResolutionId(res.id)}
                        className={`px-3 py-2 text-left rounded border text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                          active
                            ? 'bg-[#1a202d] border-amber-500/60 text-amber-300'
                            : 'bg-[#141821] border-[#252c3b] text-slate-300 hover:border-[#374156]'
                        }`}
                      >
                        <div className="font-mono tabular-nums font-medium">
                          {res.width} × {res.height}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {res.label.replace(/^[^(]+\(([^)]+)\)$/, '$1')}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="block text-xs font-medium text-slate-300">
                    Sample Quality
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {formatSamplesMillions(exportTargetSamples)}M samples
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {EXPORT_QUALITIES.map((q) => {
                    const active = exportTargetSamples === q.samples;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        disabled={isExporting}
                        onClick={() => handleSelectExportSamplesPreset(q.samples)}
                        className={`px-2 py-2 text-left rounded border text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                          active
                            ? 'bg-[#1a202d] border-amber-500/60 text-amber-300'
                            : 'bg-[#141821] border-[#252c3b] text-slate-300 hover:border-[#374156]'
                        }`}
                      >
                        <div className="font-mono tabular-nums font-medium">
                          {q.label.replace(' Samples', '')}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{q.hint}</div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="flex-1 flex items-center bg-[#141821] border border-[#252c3b] focus-within:border-amber-500/60 rounded px-2.5 py-1.5">
                    <span className="text-xs text-slate-500 mr-2 shrink-0">Custom</span>
                    <input
                      type="number"
                      min={0.1}
                      max={10000}
                      step="any"
                      inputMode="decimal"
                      disabled={isExporting}
                      aria-label="Custom export sample count in millions"
                      value={customExportSamplesInput}
                      onChange={(e) => setCustomExportSamplesInput(e.target.value)}
                      onBlur={commitCustomExportSamples}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          setCustomExportSamplesInput(
                            formatSamplesMillions(exportTargetSamples)
                          );
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full bg-transparent text-right font-mono tabular-nums text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none disabled:opacity-50"
                    />
                    <span className="text-xs font-mono text-slate-400 ml-1 shrink-0">M</span>
                  </label>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={commitCustomExportSamples}
                    className="px-3 py-1.5 text-xs font-medium bg-[#1a1f2b] hover:bg-[#232a3a] text-slate-200 border border-[#2a3242] rounded transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    Set
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-[#1e2430] flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-300">
                    Transparent Background
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Export alpha channel without solid backdrop
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={isExporting}
                  aria-checked={transparentBackground}
                  onClick={() => setTransparentBackground((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                    transparentBackground
                      ? 'bg-amber-500/25 border-amber-500/60'
                      : 'bg-[#141821] border-[#2a3242]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                      transparentBackground
                        ? 'translate-x-4 bg-amber-400'
                        : 'translate-x-0.5 bg-slate-500'
                    }`}
                  />
                </button>
              </div>

              <div className="pt-2 border-t border-[#1e2430] flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-300">
                    Export Z-Buffer Depth Map
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Also download 8-bit grayscale depth pass (_depth.png)
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={isExporting}
                  aria-checked={exportZBuffer}
                  aria-label="Export Z-Buffer Depth Map"
                  onClick={() => setExportZBuffer((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                    exportZBuffer
                      ? 'bg-amber-500/25 border-amber-500/60'
                      : 'bg-[#141821] border-[#2a3242]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                      exportZBuffer
                        ? 'translate-x-4 bg-amber-400'
                        : 'translate-x-0.5 bg-slate-500'
                    }`}
                  />
                </button>
              </div>

              {isExporting && exportProgress && (
                <div className="p-3 bg-[#141821] border border-[#252c3b] rounded space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">
                      {exportProgress.stage === 'denoising'
                        ? 'Denoising render...'
                        : exportProgress.stage === 'encoding'
                          ? 'Encoding lossless PNG...'
                          : 'Accumulating samples...'}
                    </span>
                    <span className="font-mono tabular-nums text-amber-300 font-semibold">
                      {exportProgress.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#0b0e14] rounded-sm overflow-hidden border border-[#222834]">
                    <div
                      className="h-full bg-amber-500 transition-[width] duration-100"
                      style={{ width: `${exportProgress.percent}%` }}
                    />
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400">
                    {formatSampleCount(exportProgress.accumulatedSamples)} /{' '}
                    {formatSampleCount(exportProgress.targetSamples)} samples
                  </div>
                </div>
              )}

              {exportError && (
                <div className="px-3 py-2 rounded bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200">
                  {exportError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-[#0d1016] border-t border-[#222834] flex items-center justify-end gap-2">
              {isExporting ? (
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="px-3.5 py-1.5 text-xs font-medium rounded bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-800/70 transition-colors cursor-pointer"
                >
                  Cancel Render
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleCloseExportModal}
                    className="px-3.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={handleStartExport}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 text-[#090b0f] transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Render & Download
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <SavedFlamesModal
        open={savedModalOpen}
        savedFlames={savedFlames}
        activeFlameId={activePresetId}
        defaultName={activeFlameName}
        storageError={storageError}
        onClose={handleCloseSavedModal}
        onSaveNew={handleSaveNewFlame}
        onOverwrite={handleOverwriteSavedFlame}
        onRename={handleRenameSavedFlame}
        onLoad={requestFlameSwitch}
        onDelete={handleDeleteSavedFlame}
        onExportCurrentJson={handleExportCurrentJson}
        onExportSavedJson={exportFlameToJson}
        onExportLibraryJson={handleExportLibraryJson}
        onClearLibrary={handleClearLibrary}
        onImportFlames={handleImportFlames}
      />
      <ImportFlameModal
        open={importFlameModalOpen}
        onClose={handleCloseImportFlameModal}
        onLoadFlame={requestFlameSwitch}
      />
      <AboutModal
        open={aboutModalOpen}
        onClose={handleCloseAboutModal}
      />
      <HelpModal
        open={helpModalOpen}
        onClose={handleCloseHelpModal}
      />
      <BatchModal
        open={batchModalOpen}
        mode={batchModalMode}
        baseFlame={mutateBaseFlame}
        script={previewScript}
        preferredBackend={engineStatus.requestedBackend}
        onClose={handleCloseBatchModal}
        onSelectFlame={handleSelectBatchFlame}
      />
      <ScriptsModal
        open={scriptsModalOpen}
        initialViewMode={scriptsModalInitialMode}
        activeFlame={currentActiveFlame}
        canRevert={preScriptSnapshot !== null}
        lastAppliedScriptName={lastAppliedScriptName}
        onClose={handleCloseScriptsModal}
        onApplyScriptResult={handleApplyScriptResult}
        onPreviewScriptVariations={handlePreviewScriptVariations}
        onRevertScript={handleRevertScript}
      />
      <SaveBeforeSwitchModal
        open={pendingFlameSwitch !== null}
        currentFlameName={activeFlameName}
        nextFlameName={pendingFlameSwitch?.name ?? 'New Flame'}
        activeSavedFlame={activeSavedFlame}
        onUpdateExisting={handleConfirmSwitchUpdateExisting}
        onSaveAsNew={handleConfirmSwitchSaveAsNew}
        onDiscard={handleConfirmSwitchDiscard}
        onCancel={handleCancelFlameSwitch}
      />
      <SnapshotHistoryModal
        open={snapshotModalOpen}
        snapshots={snapshots}
        activeSnapshotId={activeSnapshotId}
        hasUnsavedSnapshotEdits={hasUnsavedSnapshotEdits}
        onClose={handleCloseSnapshotModal}
        onCaptureSnapshot={handleCaptureSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onRenameSnapshot={handleRenameSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onClearSnapshots={handleClearSnapshots}
      />
    </div>
  );
}
