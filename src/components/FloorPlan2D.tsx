import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Grid,
  Home,
  Layers,
  Link2,
  Maximize2,
  MousePointer,
  PenLine,
  Plus,
  Ruler,
  Satellite,
  Sofa,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  PhotoPin,
  Point2D,
  ProjectData,
  SatelliteUnderlay,
  SavedMeasurement,
  SceneItem,
  SelectionTarget,
  Tool2D,
  Wall,
  WallKind,
  Zone,
} from '../types/plan';
import {
  collectSnapPoints,
  computeItemClearances,
  dist2D,
  findNearestSnapPoint,
  getDoorSwingPolygon,
  getItemPolygon,
  getOpeningMetrics,
  getWallPolygon,
  getWallVector,
  moveConnectedVertex,
  moveWallWithConnections,
  polygonArea,
  polygonCentroid,
  roundM,
  snapValue,
  uid,
} from '../utils/geometry';
import { compressImageFile } from '../utils/storage';

interface FloorPlan2DProps {
  project: ProjectData;
  mediaMap: Record<string, string>;
  tool: Tool2D;
  selection: SelectionTarget;
  keepConnected: boolean;
  onToggleKeepConnected: () => void;
  onSelectTool: (t: Tool2D) => void;
  onSelect: (sel: SelectionTarget) => void;
  onAddWall: (wall: Wall) => void;
  onCompleteClosedLoop: (points: Point2D[], kind: WallKind) => void;
  onApplyTopology: (walls: Wall[], zones: Zone[], recordUndo: boolean, snapshotForUndo?: ProjectData) => void;
  onUpdateItem: (itemId: string, updater: (it: SceneItem) => SceneItem, recordUndo?: boolean) => void;
  onUpdateSatellite: (patch: Partial<SatelliteUnderlay>, recordUndo?: boolean) => void;
  onSaveMeasurement: (m: SavedMeasurement) => void;
  onAddPhotoPin: (pin: PhotoPin, dataUrl: string) => void;
  onCalibrateSatellite: (pixelSpanWorldM: number, realMeters: number) => void;
  onAlignSatelliteByAngle: (deltaDeg: number) => void;
  onOpenWizard: (mode: 'lot' | 'room' | 'catalog') => void;
  onLoadSample: () => void;
}

export const FloorPlan2D: React.FC<FloorPlan2DProps> = ({
  project,
  mediaMap,
  tool,
  selection,
  keepConnected,
  onToggleKeepConnected,
  onSelectTool,
  onSelect,
  onAddWall,
  onCompleteClosedLoop,
  onApplyTopology,
  onUpdateItem,
  onUpdateSatellite,
  onSaveMeasurement,
  onAddPhotoPin,
  onCalibrateSatellite,
  onAlignSatelliteByAngle,
  onOpenWizard,
  onLoadSample,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pinFileRef = useRef<HTMLInputElement | null>(null);

  const [pxPerM, setPxPerM] = useState(26);
  const [pan, setPan] = useState<Point2D>({ x: 160, y: 80 });
  const [orthoLock, setOrthoLock] = useState(false);
  const [layers, setLayers] = useState({
    satellite: true,
    external: true,
    innerDims: true,
    outerDims: true,
    items: true,
    measurements: true,
    pins: true,
    grid: true,
  });
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapPreview, setSnapPreview] = useState<{ pt: Point2D; isCloseLoop: boolean } | null>(null);

  // Cadeia de pontos para traçado contínuo e fechamento automático de polígono
  const [chainPoints, setChainPoints] = useState<Point2D[]>([]);
  const [measureA, setMeasureA] = useState<Point2D | null>(null);
  const [measureB, setMeasureB] = useState<Point2D | null>(null);
  const [measureLabel, setMeasureLabel] = useState('Vão Livre Medido');

  const [calA, setCalA] = useState<Point2D | null>(null);
  const [calB, setCalB] = useState<Point2D | null>(null);
  const [calRealM, setCalRealM] = useState(15);

  const [alignA, setAlignA] = useState<Point2D | null>(null);
  const [alignB, setAlignB] = useState<Point2D | null>(null);

  const [pendingPinPt, setPendingPinPt] = useState<Point2D | null>(null);

  const dragRef = useRef<
    | { kind: 'pan'; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
    | { kind: 'item'; itemId: string; offsetX: number; offsetY: number }
    | {
        kind: 'vertexMove';
        wallId: string;
        endpoint: 'start' | 'end';
        originPt: Point2D;
        snapshot: ProjectData;
        didMove: boolean;
      }
    | {
        kind: 'wallMove';
        wallId: string;
        startWorld: Point2D;
        snapshot: ProjectData;
        didMove: boolean;
      }
    | {
        kind: 'satelliteMove';
        startWorld: Point2D;
        initOffsetX: number;
        initOffsetY: number;
      }
    | null
  >(null);

  const clearDraftStates = () => {
    setChainPoints([]);
    setMeasureA(null);
    setMeasureB(null);
    setCalA(null);
    setCalB(null);
    setAlignA(null);
    setAlignB(null);
    setPendingPinPt(null);
    setSnapPreview(null);
  };

  // Sempre que voltar para 'select', garante limpeza de qualquer traço temporário
  useEffect(() => {
    if (tool === 'select') {
      clearDraftStates();
    } else {
      // Limpa rascunhos ao trocar entre ferramentas
      setChainPoints([]);
      setMeasureA(null);
      setMeasureB(null);
      setCalA(null);
      setCalB(null);
      setAlignA(null);
      setAlignB(null);
    }
  }, [tool]);

  const cancelToolToSelect = () => {
    clearDraftStates();
    onSelectTool('select');
  };

  const snapPoints = useMemo(() => collectSnapPoints(project), [project]);

  const selectedItemClearance = useMemo(() => {
    if (selection?.type !== 'item') return null;
    const it = project.items.find((x) => x.id === selection.id);
    if (!it) return null;
    return computeItemClearances(it, project);
  }, [selection, project]);

  const fitView = () => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    const pts: Point2D[] = [];
    project.walls.forEach((w) => pts.push(w.start, w.end));
    project.zones.forEach((z) => pts.push(...z.points));
    if (pts.length === 0 && project.satellite.mediaId) {
      pts.push(
        { x: project.satellite.offsetX, y: project.satellite.offsetY },
        {
          x: project.satellite.offsetX + project.satellite.widthM,
          y: project.satellite.offsetY + project.satellite.heightM,
        }
      );
    }
    if (pts.length === 0) {
      setPxPerM(30);
      setPan({ x: box.width * 0.25, y: box.height * 0.2 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const wM = Math.max(4, maxX - minX + 3);
    const hM = Math.max(4, maxY - minY + 3);
    const scale = Math.max(8, Math.min(90, Math.min((box.width - 60) / wM, (box.height - 60) / hM)));
    setPxPerM(scale);
    setPan({
      x: (box.width - (maxX + minX) * scale) / 2,
      y: (box.height - (maxY + minY) * scale) / 2,
    });
  };

  useEffect(() => {
    fitView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const clientToWorld = (clientX: number, clientY: number): Point2D => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: (clientX - box.left - pan.x) / pxPerM,
      y: (clientY - box.top - pan.y) / pxPerM,
    };
  };

  const resolveCursorPoint = (
    raw: Point2D,
    orthogonalTo?: Point2D | null,
    opts?: { bypassSnap?: boolean; forceOrtho?: boolean; checkCloseLoop?: boolean }
  ): Point2D => {
    // 1. Fechamento prioritário no ponto inicial da cadeia atual
    if (!opts?.bypassSnap && opts?.checkCloseLoop && chainPoints.length >= 3) {
      const firstPt = chainPoints[0];
      if (dist2D(raw, firstPt) <= 22 / pxPerM) {
        setSnapPreview({ pt: firstPt, isCloseLoop: true });
        return firstPt;
      }
    }

    // 2. Snap magnético para vértices/faces existentes (desligado se segurar Ctrl)
    if (!opts?.bypassSnap) {
      const snapped = findNearestSnapPoint(raw, snapPoints, 16 / pxPerM);
      if (snapped) {
        setSnapPreview({ pt: snapped, isCloseLoop: false });
        return snapped;
      }
    }

    setSnapPreview(null);
    // Ajuste fino milimétrico (1 mm) em vez de 5 cm!
    let p = { x: snapValue(raw.x, 0.001), y: snapValue(raw.y, 0.001) };

    if (orthogonalTo) {
      const dx = Math.abs(p.x - orthogonalTo.x);
      const dy = Math.abs(p.y - orthogonalTo.y);
      const useStrictOrtho = orthoLock || opts?.forceOrtho;
      if (useStrictOrtho) {
        p = dx >= dy ? { x: p.x, y: orthogonalTo.y } : { x: orthogonalTo.x, y: p.y };
      } else {
        // Snap suave de 90° apenas quando muito próximo (< 8 px)
        const orthoThreshold = 8 / pxPerM;
        if (dx < orthoThreshold && dy > 0.2) p = { x: orthogonalTo.x, y: p.y };
        else if (dy < orthoThreshold && dx > 0.2) p = { x: p.x, y: orthogonalTo.y };
      }
    }
    return p;
  };

  const activeDrawKind: WallKind =
    tool === 'draw-perimeter'
      ? 'perimeter'
      : tool === 'draw-half-wall'
        ? 'half-wall'
        : 'wall';

  const makeSegmentWall = (startPt: Point2D, endPt: Point2D, kind: WallKind): Wall => ({
    id: uid('wall'),
    name:
      kind === 'perimeter'
        ? `Muro ${project.walls.filter((w) => w.kind === 'perimeter').length + 1}`
        : kind === 'half-wall'
          ? 'Mureta'
          : `Parede ${project.walls.filter((w) => w.kind === 'wall').length + 1}`,
    kind,
    start: { x: roundM(startPt.x, 4), y: roundM(startPt.y, 4) },
    end: { x: roundM(endPt.x, 4), y: roundM(endPt.y, 4) },
    thickness: kind === 'perimeter' ? project.defaults.perimeterThickness : project.defaults.wallThickness,
    height:
      kind === 'perimeter'
        ? project.defaults.perimeterHeight
        : kind === 'half-wall'
          ? 1.1
          : project.defaults.wallHeight,
    sideA: { color: '#F8FAFC', paintable: true },
    sideB: { color: kind === 'perimeter' ? '#CBD5E1' : '#F8FAFC', paintable: true },
    openings: [],
  });

  const handleClosePolygonNow = () => {
    if (chainPoints.length < 3) return;
    const first = chainPoints[0];
    const last = chainPoints[chainPoints.length - 1];
    if (dist2D(last, first) >= 0.1) {
      onAddWall(makeSegmentWall(last, first, activeDrawKind));
    }
    onCompleteClosedLoop(chainPoints, activeDrawKind);
    cancelToolToSelect();
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Botão do meio faz pan
    if (e.button === 1) {
      e.preventDefault();
      setIsPanning(true);
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }

    // Qualquer outro botão que não seja esquerdo (ex: botão direito = 2) NUNCA desenha!
    if (e.button !== 0) {
      return;
    }

    const raw = clientToWorld(e.clientX, e.clientY);

    if (tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall') {
      const prevPt = chainPoints.length > 0 ? chainPoints[chainPoints.length - 1] : null;
      const pt = resolveCursorPoint(raw, prevPt, {
        bypassSnap: e.ctrlKey,
        forceOrtho: e.shiftKey,
        checkCloseLoop: true,
      });

      if (chainPoints.length === 0) {
        setChainPoints([pt]);
        return;
      }

      // Verifica se fechou no 1º vértice da cadeia
      if (chainPoints.length >= 3 && dist2D(pt, chainPoints[0]) <= 0.04) {
        const closingWall = makeSegmentWall(prevPt!, chainPoints[0], activeDrawKind);
        onAddWall(closingWall);
        onCompleteClosedLoop(chainPoints, activeDrawKind);
        cancelToolToSelect();
        return;
      }

      if (prevPt && dist2D(prevPt, pt) >= 0.1) {
        onAddWall(makeSegmentWall(prevPt, pt, activeDrawKind));
        setChainPoints((prev) => [...prev, pt]);
      }
      return;
    }

    if (tool === 'measure') {
      const pt = resolveCursorPoint(raw, measureA, {
        bypassSnap: e.ctrlKey,
        forceOrtho: e.shiftKey,
      });
      if (!measureA || (measureA && measureB)) {
        setMeasureA(pt);
        setMeasureB(null);
      } else {
        setMeasureB(pt);
      }
      return;
    }

    if (tool === 'calibrate-satellite') {
      if (!calA || (calA && calB)) {
        setCalA(raw);
        setCalB(null);
      } else {
        setCalB(raw);
      }
      return;
    }

    if (tool === 'align-satellite') {
      if (!alignA || (alignA && alignB)) {
        setAlignA(raw);
        setAlignB(null);
      } else {
        setAlignB(raw);
      }
      return;
    }

    if (tool === 'add-pin') {
      setPendingPinPt(resolveCursorPoint(raw));
      pinFileRef.current?.click();
      return;
    }

    // Tool 'select': clicar no fundo limpa seleção e inicia pan
    onSelect(null);
    setIsPanning(true);
    dragRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = clientToWorld(e.clientX, e.clientY);
    const prevChainPt = chainPoints.length > 0 ? chainPoints[chainPoints.length - 1] : null;
    const orthoBase =
      tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall'
        ? prevChainPt
        : tool === 'measure'
          ? measureA
          : null;

    if (tool !== 'select') {
      setCursorWorld(
        resolveCursorPoint(raw, orthoBase, {
          bypassSnap: e.ctrlKey,
          forceOrtho: e.shiftKey,
          checkCloseLoop: tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall',
        })
      );
    } else {
      setCursorWorld(null);
      setSnapPreview(null);
    }

    const d = dragRef.current;
    if (!d) return;

    if (d.kind === 'pan') {
      setPan({
        x: d.startPanX + (e.clientX - d.startClientX),
        y: d.startPanY + (e.clientY - d.startClientY),
      });
    } else if (d.kind === 'item') {
      onUpdateItem(
        d.itemId,
        (it) => ({
          ...it,
          x: roundM(snapValue(raw.x - d.offsetX, 0.01), 3),
          y: roundM(snapValue(raw.y - d.offsetY, 0.01), 3),
        }),
        false
      );
    } else if (d.kind === 'vertexMove') {
      const targetPt = resolveCursorPoint(raw, null, { bypassSnap: e.ctrlKey });
      const effectiveKeep = e.altKey ? false : keepConnected;
      const patch = moveConnectedVertex(
        d.snapshot,
        d.originPt,
        targetPt,
        effectiveKeep,
        d.wallId,
        d.endpoint
      );
      d.didMove = true;
      onApplyTopology(patch.walls, patch.zones, false);
    } else if (d.kind === 'wallMove') {
      const delta = {
        x: snapValue(raw.x - d.startWorld.x, 0.005),
        y: snapValue(raw.y - d.startWorld.y, 0.005),
      };
      const effectiveKeep = e.altKey ? false : keepConnected;
      const patch = moveWallWithConnections(d.snapshot, d.wallId, delta, effectiveKeep);
      d.didMove = true;
      onApplyTopology(patch.walls, patch.zones, false);
    } else if (d.kind === 'satelliteMove') {
      const dx = raw.x - d.startWorld.x;
      const dy = raw.y - d.startWorld.y;
      onUpdateSatellite(
        {
          offsetX: roundM(d.initOffsetX + dx, 3),
          offsetY: roundM(d.initOffsetY + dy, 3),
        },
        false
      );
    }
  };

  const handleSvgPointerUp = () => {
    const d = dragRef.current;
    if (d && (d.kind === 'vertexMove' || d.kind === 'wallMove') && d.didMove) {
      // Grava 1 única entrada no histórico de Undo para o movimento inteiro
      onApplyTopology(project.walls, project.zones, true, d.snapshot);
    }
    dragRef.current = null;
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextPx = Math.max(6, Math.min(140, pxPerM * factor));
    const mx = e.clientX - box.left;
    const my = e.clientY - box.top;
    const wx = (mx - pan.x) / pxPerM;
    const wy = (my - pan.y) / pxPerM;
    setPxPerM(nextPx);
    setPan({
      x: mx - wx * nextPx,
      y: my - wy * nextPx,
    });
  };

  const handlePinUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pendingPinPt) return;
    const { dataUrl } = await compressImageFile(file, 1400, 0.84);
    const title = file.name.replace(/\.[^.]+$/, '') || 'Foto do local';
    onAddPhotoPin(
      {
        id: uid('pin'),
        title,
        x: roundM(pendingPinPt.x, 3),
        y: roundM(pendingPinPt.y, 3),
        elevation: 1.5,
        mediaId: uid('media'),
        createdAt: new Date().toISOString(),
      },
      dataUrl
    );
    setPendingPinPt(null);
    e.target.value = '';
    onSelectTool('select');
  };

  const handleAlignAxis = (targetAxis: 'vertical' | 'horizontal') => {
    if (!alignA || !alignB) return;
    const angleRad = Math.atan2(alignB.y - alignA.y, alignB.x - alignA.x);
    const angleDeg = (angleRad * 180) / Math.PI;
    const targetDeg =
      targetAxis === 'vertical'
        ? angleDeg >= 0
          ? 90
          : -90
        : Math.abs(angleDeg) <= 90
          ? 0
          : 180;
    let delta = targetDeg - angleDeg;
    while (delta > 90) delta -= 180;
    while (delta < -90) delta += 180;
    onAlignSatelliteByAngle(delta);
    cancelToolToSelect();
  };

  const isEmpty = project.walls.length === 0 && project.zones.length === 0 && project.items.length === 0;
  const satUrl = project.satellite.mediaId ? mediaMap[project.satellite.mediaId] : null;
  const lastChainPt = chainPoints.length > 0 ? chainPoints[chainPoints.length - 1] : null;
  const measuredDist =
    measureA && measureB ? dist2D(measureA, measureB) : measureA && cursorWorld ? dist2D(measureA, cursorWorld) : null;

  const selectedWall =
    selection?.type === 'wall' ? project.walls.find((w) => w.id === selection.id) ?? null : null;

  const svgCursorClass =
    isPanning ? 'cursor-grabbing' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair';

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-slate-100 select-none">
      <input ref={pinFileRef} type="file" accept="image/*" className="hidden" onChange={handlePinUpload} />

      {/* Barra superior flutuante de ferramentas */}
      <div className="no-print absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur-xs">
          {(
            [
              { id: 'select', label: 'Selecionar', icon: MousePointer },
              { id: 'draw-wall', label: 'Parede', icon: PenLine },
              { id: 'draw-perimeter', label: 'Muro', icon: Compass },
              { id: 'measure', label: 'Trena', icon: Ruler },
              { id: 'add-pin', label: 'Pin Foto', icon: Camera },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  // Clicar na ferramenta já ativa volta para Selecionar (toggle)
                  if (active && t.id !== 'select') {
                    cancelToolToSelect();
                  } else {
                    onSelectTool(t.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  active ? 'bg-sky-700 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={onToggleKeepConnected}
            title="Quando ligado, mover uma parede ou quina arrasta junto as pontas conectadas"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition ${
              keepConnected ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Quinas Unidas</span>
          </button>

          <button
            type="button"
            onClick={() => setOrthoLock((v) => !v)}
            title="Travar desenho em ângulos retos (0° / 90°)"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition ${
              orthoLock ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Trava 90°</span>
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => onOpenWizard('lot')}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Terreno</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenWizard('room')}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Cômodo</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenWizard('catalog')}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
          >
            <Sofa className="h-3.5 w-3.5" />
            <span>Móvel / Planta</span>
          </button>
        </div>

        {/* Zoom e Camadas */}
        <div className="pointer-events-auto relative flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setPxPerM((v) => Math.min(140, v * 1.2))}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            title="Aproximar"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerM((v) => Math.max(6, v * 0.82))}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            title="Afastar"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={fitView}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"
            title="Enquadrar Tudo"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelect({ type: 'satellite' })}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium ${
              selection?.type === 'satellite' ? 'bg-sky-100 text-sky-900' : 'text-slate-700 hover:bg-slate-100'
            }`}
            title="Imagem de Satélite"
          >
            <Satellite className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Satélite</span>
          </button>
          {project.measurements.length > 0 && (
            <button
              type="button"
              onClick={() => setLayers((prev) => ({ ...prev, measurements: !prev.measurements }))}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium ${
                layers.measurements
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'text-slate-500 hover:bg-slate-100'
              }`}
              title={
                layers.measurements
                  ? 'Ocultar marcações laranjas da trena na planta'
                  : 'Mostrar marcações laranjas da trena na planta'
              }
            >
              {layers.measurements ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">
                Trena ({project.measurements.filter((m) => !m.hidden).length})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLayerMenu((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Camadas</span>
          </button>

          {showLayerMenu && (
            <div className="absolute right-0 top-12 z-30 w-60 space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5" /> Camadas Visíveis
              </div>
              {(
                [
                  ['grid', 'Grade Métrica (1m)'],
                  ['satellite', 'Imagem de Satélite'],
                  ['external', 'Zonas Externas / Quintal'],
                  ['innerDims', 'Cotas Internas'],
                  ['outerDims', 'Cotas Externas (c/ muro)'],
                  ['items', 'Móveis e Paisagismo'],
                  ['measurements', 'Medições da Trena (Laranja)'],
                  ['pins', 'Pins de Fotos'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer py-0.5">
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Barra inferior flutuante de qualquer ferramenta ativa (SEMPRE visível com botão Cancelar!) */}
      {(tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall') && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex flex-wrap -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-200 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <span className="font-medium text-slate-700 tabular-nums">
            {lastChainPt
              ? `Trecho: ${cursorWorld ? dist2D(lastChainPt, cursorWorld).toFixed(2) : '0.00'} m ${
                  snapPreview?.isCloseLoop ? '• Clique para FECHAR polígono!' : '(Ctrl = sem imã)'
                }`
              : `Modo ${tool === 'draw-perimeter' ? 'Muro' : 'Parede'}: clique no ponto inicial`}
          </span>
          {chainPoints.length >= 3 && (
            <button
              type="button"
              onClick={handleClosePolygonNow}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
            >
              <Check className="h-3.5 w-3.5" /> Fechar Polígono
            </button>
          )}
          {chainPoints.length >= 2 && (
            <button
              type="button"
              onClick={cancelToolToSelect}
              className="rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-900"
            >
              Concluir
            </button>
          )}
          <button
            type="button"
            onClick={cancelToolToSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" /> Cancelar (Esc / Botão Dir.)
          </button>
        </div>
      )}

      {tool === 'measure' && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex flex-wrap -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-300 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <Ruler className="h-4 w-4 text-amber-600" />
          <span className="font-semibold text-slate-800 tabular-nums">
            {measuredDist !== null
              ? `Distância: ${measuredDist.toFixed(2)} m (${Math.round(measuredDist * 100)} cm)`
              : 'Clique no ponto A e no ponto B (encosta em faces e batentes)'}
          </span>
          {measureA && measureB && (
            <>
              <input
                type="text"
                value={measureLabel}
                onChange={(e) => setMeasureLabel(e.target.value)}
                className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                placeholder="Nome do vão..."
              />
              <button
                type="button"
                onClick={() => {
                  onSaveMeasurement({
                    id: uid('meas'),
                    label: measureLabel.trim() || 'Medição Salva',
                    from: measureA,
                    to: measureB,
                    environment: 'internal',
                  });
                  cancelToolToSelect();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 font-semibold text-white hover:bg-amber-700"
              >
                <Check className="h-3.5 w-3.5" /> Salvar Medição
              </button>
            </>
          )}
          <button
            type="button"
            onClick={cancelToolToSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" /> Cancelar
          </button>
        </div>
      )}

      {tool === 'calibrate-satellite' && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex flex-wrap -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-300 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <Satellite className="h-4 w-4 text-sky-700" />
          {!calA || !calB ? (
            <span className="font-medium text-slate-800">
              {!calA
                ? 'Clique no 1º ponto de referência na imagem de satélite (ex: quina do muro)'
                : 'Clique no 2º ponto de referência na imagem de satélite'}
            </span>
          ) : (
            <>
              <span>Medida real entre os 2 pontos (m):</span>
              <input
                type="number"
                step="0.01"
                value={calRealM}
                onChange={(e) => setCalRealM(Number(e.target.value) || 10)}
                className="w-20 rounded border border-slate-300 px-2 py-1 tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  const span = dist2D(calA, calB);
                  if (span > 0.05) {
                    onCalibrateSatellite(span, calRealM);
                  }
                  cancelToolToSelect();
                }}
                className="rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white"
              >
                Aplicar Escala
              </button>
            </>
          )}
          <button
            type="button"
            onClick={cancelToolToSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" /> Cancelar
          </button>
        </div>
      )}

      {tool === 'align-satellite' && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex flex-wrap -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-300 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <Satellite className="h-4 w-4 text-sky-700" />
          {!alignA || !alignB ? (
            <span className="font-medium text-slate-800">
              {!alignA
                ? 'Endireitar Satélite: clique na 1ª ponta de um muro reto na imagem'
                : 'Agora clique na 2ª ponta do mesmo muro na imagem'}
            </span>
          ) : (
            <>
              <span className="font-medium text-slate-700">Alinhar esta linha como:</span>
              <button
                type="button"
                onClick={() => handleAlignAxis('vertical')}
                className="rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-800"
              >
                Vertical (↑↓)
              </button>
              <button
                type="button"
                onClick={() => handleAlignAxis('horizontal')}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Horizontal (←→)
              </button>
            </>
          )}
          <button
            type="button"
            onClick={cancelToolToSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" /> Cancelar
          </button>
        </div>
      )}

      {tool === 'add-pin' && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-sky-200 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <span className="font-medium text-slate-700">Clique na planta para posicionar o Pin de Foto</span>
          <button
            type="button"
            onClick={cancelToolToSelect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" /> Cancelar
          </button>
        </div>
      )}

      {/* Card discreto de início quando a planta está vazia */}
      {isEmpty && !satUrl && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <div className="pointer-events-auto max-w-md rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-xl backdrop-blur-xs">
            <div className="flex items-center gap-2 text-sky-800">
              <Grid className="h-5 w-5" />
              <h2 className="text-base font-bold text-slate-900">Planta Livre Pronta para Suas Medidas</h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              O espaço começou limpo para você montar seu terreno (retangular ou topográfico com azimutes) e os cômodos com desconto real de espessura e batentes.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onSelect({ type: 'satellite' })}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Satellite className="h-4 w-4 text-sky-700" />
                Subir Satélite
              </button>
              <button
                type="button"
                onClick={() => onOpenWizard('lot')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Compass className="h-4 w-4" />
                Criar Terreno / Topografia
              </button>
              <button
                type="button"
                onClick={() => onOpenWizard('room')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2.5 text-xs font-semibold text-white hover:bg-sky-800"
              >
                <Home className="h-4 w-4" />
                Adicionar Cômodo
              </button>
              <button
                type="button"
                onClick={onLoadSample}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Sparkles className="h-4 w-4 text-amber-600" />
                Carregar Exemplo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Canvas SVG Principal */}
      <svg
        className={`h-full w-full touch-none ${svgCursorClass}`}
        onContextMenu={(e) => {
          e.preventDefault();
          if (tool !== 'select') {
            cancelToolToSelect();
          }
        }}
        onDoubleClick={() => {
          if (tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall') {
            cancelToolToSelect();
          }
        }}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onWheel={handleWheel}
      >
        <defs>
          <pattern
            id="grid-1m"
            width={pxPerM}
            height={pxPerM}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${pan.x} ${pan.y})`}
          >
            <path
              d={`M ${pxPerM} 0 L 0 0 0 ${pxPerM}`}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth="0.7"
            />
          </pattern>
        </defs>

        {layers.grid && <rect width="100%" height="100%" fill="url(#grid-1m)" />}

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${pxPerM})`}>
          {/* Imagem de Satélite (arrastável no modo select quando destravada) */}
          {layers.satellite && satUrl && (
            <g
              opacity={project.satellite.opacity}
              transform={`translate(${project.satellite.offsetX + project.satellite.widthM / 2}, ${
                project.satellite.offsetY + project.satellite.heightM / 2
              }) rotate(${project.satellite.rotationDeg}) translate(${-project.satellite.widthM / 2}, ${
                -project.satellite.heightM / 2
              })`}
              className={tool === 'select' && !project.satellite.locked ? 'cursor-move' : ''}
              onPointerDown={(e) => {
                if (tool !== 'select' || e.button !== 0 || project.satellite.locked) return;
                e.stopPropagation();
                onSelect({ type: 'satellite' });
                const raw = clientToWorld(e.clientX, e.clientY);
                dragRef.current = {
                  kind: 'satelliteMove',
                  startWorld: raw,
                  initOffsetX: project.satellite.offsetX,
                  initOffsetY: project.satellite.offsetY,
                };
              }}
            >
              <image
                href={satUrl}
                width={project.satellite.widthM}
                height={project.satellite.heightM}
                preserveAspectRatio="none"
              />
            </g>
          )}

          {/* Zonas (Externas primeiro, Internas depois) */}
          {project.zones
            .slice()
            .sort((a, b) => (a.environment === b.environment ? 0 : a.environment === 'external' ? -1 : 1))
            .map((z) => {
              if (z.environment === 'external' && !layers.external) return null;
              const isSelected = selection?.type === 'zone' && selection.id === z.id;
              const ptsStr = z.points.map((p) => `${p.x},${p.y}`).join(' ');
              const c = polygonCentroid(z.points);
              const area = polygonArea(z.points);

              let minX = Infinity;
              let minY = Infinity;
              let maxX = -Infinity;
              let maxY = -Infinity;
              z.points.forEach((p) => {
                minX = Math.min(minX, p.x);
                minY = Math.min(minY, p.y);
                maxX = Math.max(maxX, p.x);
                maxY = Math.max(maxY, p.y);
              });
              const zw = maxX - minX;
              const zd = maxY - minY;

              return (
                <g
                  key={z.id}
                  onPointerDown={(e) => {
                    if (tool !== 'select' || e.button !== 0) return;
                    e.stopPropagation();
                    onSelect({ type: 'zone', id: z.id });
                  }}
                  className={tool === 'select' ? 'cursor-pointer' : ''}
                >
                  <polygon
                    points={ptsStr}
                    fill={z.floorColor}
                    fillOpacity={z.category === 'yard' ? 0.3 : 0.78}
                    stroke={isSelected ? '#0284C7' : '#94A3B8'}
                    strokeWidth={(isSelected ? 2.5 : 0.8) / pxPerM}
                  />
                  {layers.innerDims && z.category !== 'yard' && (
                    <g pointerEvents="none">
                      <text
                        x={c.x}
                        y={c.y - 0.12}
                        textAnchor="middle"
                        fontSize={10.5 / pxPerM}
                        fontWeight="700"
                        fill="#0F172A"
                      >
                        {z.name}
                      </text>
                      <text
                        x={c.x}
                        y={c.y + 11 / pxPerM}
                        textAnchor="middle"
                        fontSize={9 / pxPerM}
                        fill="#334155"
                      >
                        {zw.toFixed(2)}×{zd.toFixed(2)} m ({area.toFixed(1)} m²)
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

          {/* Paredes & Muros (corpo arrastável no modo select) */}
          {project.walls.map((w) => {
            const poly = getWallPolygon(w);
            const { length, ux, uy, nx, ny } = getWallVector(w);
            const isSelected = selection?.type === 'wall' && selection.id === w.id;
            const fill =
              w.kind === 'perimeter' ? '#64748B' : w.kind === 'half-wall' ? '#94A3B8' : '#1E293B';

            return (
              <g key={w.id}>
                <polygon
                  points={poly.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill={fill}
                  stroke={isSelected ? '#0EA5E9' : '#0F172A'}
                  strokeWidth={(isSelected ? 2.6 : 0.7) / pxPerM}
                  className={tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''}
                  onPointerDown={(e) => {
                    if (tool !== 'select' || e.button !== 0) return;
                    e.stopPropagation();
                    onSelect({ type: 'wall', id: w.id });
                    const raw = clientToWorld(e.clientX, e.clientY);
                    dragRef.current = {
                      kind: 'wallMove',
                      wallId: w.id,
                      startWorld: raw,
                      snapshot: project,
                      didMove: false,
                    };
                  }}
                />

                {/* Aberturas */}
                {w.openings.map((op) => {
                  const m = getOpeningMetrics(op);
                  const halfStruct = m.structuralWidth / 2;
                  const halfLeaf = op.leafWidth / 2;
                  const halfT = w.thickness / 2;
                  const cx = w.start.x + ux * op.offset;
                  const cy = w.start.y + uy * op.offset;
                  const p1 = { x: cx - ux * halfStruct, y: cy - uy * halfStruct };
                  const p2 = { x: cx + ux * halfStruct, y: cy + uy * halfStruct };

                  const gapPoly = [
                    { x: p1.x + nx * halfT, y: p1.y + ny * halfT },
                    { x: p2.x + nx * halfT, y: p2.y + ny * halfT },
                    { x: p2.x - nx * halfT, y: p2.y - ny * halfT },
                    { x: p1.x - nx * halfT, y: p1.y - ny * halfT },
                  ];

                  const swingPoly = getDoorSwingPolygon(w, op, 10);

                  return (
                    <g key={op.id} pointerEvents="none">
                      <polygon
                        points={gapPoly.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill={op.type === 'window' ? '#BAE6FD' : '#FFFFFF'}
                        stroke="#475569"
                        strokeWidth={0.8 / pxPerM}
                      />
                      {op.frameThickness > 0.005 && (
                        <>
                          <line
                            x1={cx - ux * halfLeaf + nx * halfT}
                            y1={cy - uy * halfLeaf + ny * halfT}
                            x2={cx - ux * halfLeaf - nx * halfT}
                            y2={cy - uy * halfLeaf - ny * halfT}
                            stroke="#92400E"
                            strokeWidth={Math.max(1.5 / pxPerM, op.frameThickness)}
                          />
                          <line
                            x1={cx + ux * halfLeaf + nx * halfT}
                            y1={cy + uy * halfLeaf + ny * halfT}
                            x2={cx + ux * halfLeaf - nx * halfT}
                            y2={cy + uy * halfLeaf - ny * halfT}
                            stroke="#92400E"
                            strokeWidth={Math.max(1.5 / pxPerM, op.frameThickness)}
                          />
                        </>
                      )}
                      {swingPoly && (
                        <polygon
                          points={swingPoly.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="rgba(14, 165, 233, 0.10)"
                          stroke="#0284C7"
                          strokeDasharray={`${4 / pxPerM} ${3 / pxPerM}`}
                          strokeWidth={1 / pxPerM}
                        />
                      )}
                    </g>
                  );
                })}

                {layers.outerDims && length >= 1.2 && (pxPerM >= 18 || w.kind === 'perimeter') && (() => {
                  const tx = (w.start.x + w.end.x) / 2 - nx * (w.thickness / 2 + 11 / pxPerM);
                  const ty = (w.start.y + w.end.y) / 2 - ny * (w.thickness / 2 + 11 / pxPerM);
                  let deg = (Math.atan2(uy, ux) * 180) / Math.PI;
                  if (deg > 90) deg -= 180;
                  if (deg < -90) deg += 180;
                  return (
                    <text
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      transform={`rotate(${deg} ${tx} ${ty})`}
                      fontSize={9 / pxPerM}
                      fontWeight="600"
                      fill="#475569"
                      pointerEvents="none"
                    >
                      {length.toFixed(2)}m ({Math.round(w.thickness * 100)}cm)
                    </text>
                  );
                })()}
              </g>
            );
          })}

          {/* Móveis e Paisagismo */}
          {layers.items &&
            project.items.map((it) => {
              const poly = getItemPolygon(it);
              const isSelected = selection?.type === 'item' && selection.id === it.id;
              return (
                <g
                  key={it.id}
                  onPointerDown={(e) => {
                    if (tool !== 'select' || e.button !== 0) return;
                    e.stopPropagation();
                    onSelect({ type: 'item', id: it.id });
                    const raw = clientToWorld(e.clientX, e.clientY);
                    dragRef.current = {
                      kind: 'item',
                      itemId: it.id,
                      offsetX: raw.x - it.x,
                      offsetY: raw.y - it.y,
                    };
                  }}
                  className={tool === 'select' ? 'cursor-move' : ''}
                >
                  <polygon
                    points={poly.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill={it.color}
                    fillOpacity={it.category === 'tree' || it.category === 'bush' ? 0.55 : 0.85}
                    stroke={isSelected ? '#F59E0B' : '#0F172A'}
                    strokeWidth={(isSelected ? 2.6 : 1) / pxPerM}
                  />
                  <text
                    x={it.x}
                    y={it.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={9.5 / pxPerM}
                    fontWeight="600"
                    fill="#FFFFFF"
                    pointerEvents="none"
                  >
                    {it.name}
                  </text>
                </g>
              );
            })}

          {/* Linhas de Folga Automática do Móvel Selecionado */}
          {selection?.type === 'item' && selectedItemClearance && (
            <g pointerEvents="none">
              {selectedItemClearance.directions.map((d) => {
                if (d.distanceM === null) return null;
                const col = d.distanceM < 0.02 ? '#DC2626' : d.distanceM < 0.6 ? '#D97706' : '#0D9488';
                const mx = (d.from.x + d.to.x) / 2;
                const my = (d.from.y + d.to.y) / 2;
                return (
                  <g key={d.direction}>
                    <line
                      x1={d.from.x}
                      y1={d.from.y}
                      x2={d.to.x}
                      y2={d.to.y}
                      stroke={col}
                      strokeWidth={1.8 / pxPerM}
                      strokeDasharray={`${4 / pxPerM} ${3 / pxPerM}`}
                    />
                    <rect
                      x={mx - 22 / pxPerM}
                      y={my - 9 / pxPerM}
                      width={44 / pxPerM}
                      height={18 / pxPerM}
                      rx={4 / pxPerM}
                      fill={col}
                    />
                    <text
                      x={mx}
                      y={my}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={9.5 / pxPerM}
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      {d.distanceM.toFixed(2)}m
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Medições Salvas */}
          {layers.measurements &&
            project.measurements.map((m) => {
              if (m.hidden) return null;
              const d = dist2D(m.from, m.to);
              const mx = (m.from.x + m.to.x) / 2;
              const my = (m.from.y + m.to.y) / 2;
              const isSelected = selection?.type === 'measurement' && selection.id === m.id;
              return (
                <g
                  key={m.id}
                  pointerEvents={tool === 'select' ? 'auto' : 'none'}
                  className={tool === 'select' ? 'cursor-pointer' : ''}
                  onPointerDown={(e) => {
                    if (tool !== 'select' || e.button !== 0) return;
                    e.stopPropagation();
                    onSelect({ type: 'measurement', id: m.id });
                  }}
                >
                  {/* Hit-area transparente facilita clicar na linha */}
                  <line
                    x1={m.from.x}
                    y1={m.from.y}
                    x2={m.to.x}
                    y2={m.to.y}
                    stroke="transparent"
                    strokeWidth={14 / pxPerM}
                  />
                  <line
                    x1={m.from.x}
                    y1={m.from.y}
                    x2={m.to.x}
                    y2={m.to.y}
                    stroke={isSelected ? '#0284C7' : '#D97706'}
                    strokeWidth={(isSelected ? 3 : 2) / pxPerM}
                  />
                  <circle cx={m.from.x} cy={m.from.y} r={4 / pxPerM} fill={isSelected ? '#0284C7' : '#D97706'} />
                  <circle cx={m.to.x} cy={m.to.y} r={4 / pxPerM} fill={isSelected ? '#0284C7' : '#D97706'} />
                  <rect
                    x={mx - 36 / pxPerM}
                    y={my - 10 / pxPerM}
                    width={72 / pxPerM}
                    height={20 / pxPerM}
                    rx={4 / pxPerM}
                    fill={isSelected ? '#0369A1' : '#B45309'}
                    stroke={isSelected ? '#FFFFFF' : 'none'}
                    strokeWidth={1.5 / pxPerM}
                  />
                  <text
                    x={mx}
                    y={my}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={10 / pxPerM}
                    fontWeight="700"
                    fill="#FFFFFF"
                    pointerEvents="none"
                  >
                    {d.toFixed(2)} m
                  </text>
                </g>
              );
            })}

          {/* Pins de Foto */}
          {layers.pins &&
            project.photoPins.map((pin) => {
              const isSelected = selection?.type === 'pin' && selection.id === pin.id;
              return (
                <g
                  key={pin.id}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    onSelect({ type: 'pin', id: pin.id });
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r={10 / pxPerM}
                    fill={isSelected ? '#0284C7' : '#0F4C81'}
                    stroke="#FFFFFF"
                    strokeWidth={2 / pxPerM}
                  />
                  <text
                    x={pin.x}
                    y={pin.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={9 / pxPerM}
                    fill="#FFFFFF"
                    fontWeight="700"
                  >
                    📷
                  </text>
                </g>
              );
            })}

          {/* CAMADA DEDICADA ACIMA DE TUDO: Alças da Parede Selecionada (Z-order fix) */}
          {selectedWall && tool === 'select' && (
            <g>
              {/* Alça central para mover a parede inteira */}
              <circle
                cx={(selectedWall.start.x + selectedWall.end.x) / 2}
                cy={(selectedWall.start.y + selectedWall.end.y) / 2}
                r={7 / pxPerM}
                fill="#0D9488"
                stroke="#FFFFFF"
                strokeWidth={2 / pxPerM}
                className="cursor-move"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  const raw = clientToWorld(e.clientX, e.clientY);
                  dragRef.current = {
                    kind: 'wallMove',
                    wallId: selectedWall.id,
                    startWorld: raw,
                    snapshot: project,
                    didMove: false,
                  };
                }}
              />
              {/* Alças das extremidades (sempre clicáveis acima de paredes vizinhas) */}
              {(['start', 'end'] as const).map((ep) => (
                <circle
                  key={ep}
                  cx={selectedWall[ep].x}
                  cy={selectedWall[ep].y}
                  r={8 / pxPerM}
                  fill="#0284C7"
                  stroke="#FFFFFF"
                  strokeWidth={2.2 / pxPerM}
                  className="cursor-crosshair"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    dragRef.current = {
                      kind: 'vertexMove',
                      wallId: selectedWall.id,
                      endpoint: ep,
                      originPt: { ...selectedWall[ep] },
                      snapshot: project,
                      didMove: false,
                    };
                  }}
                />
              ))}
            </g>
          )}

          {/* Prévia da Cadeia de Desenho + Indicador de Fechamento no Ponto Inicial */}
          {chainPoints.length >= 3 && (
            <circle
              cx={chainPoints[0].x}
              cy={chainPoints[0].y}
              r={10 / pxPerM}
              fill="rgba(16, 185, 129, 0.25)"
              stroke="#059669"
              strokeWidth={2.5 / pxPerM}
              pointerEvents="none"
            />
          )}

          {lastChainPt && cursorWorld && (
            <g pointerEvents="none">
              <line
                x1={lastChainPt.x}
                y1={lastChainPt.y}
                x2={cursorWorld.x}
                y2={cursorWorld.y}
                stroke={snapPreview?.isCloseLoop ? '#059669' : '#0284C7'}
                strokeWidth={0.15}
                strokeOpacity={0.65}
              />
              <text
                x={(lastChainPt.x + cursorWorld.x) / 2}
                y={(lastChainPt.y + cursorWorld.y) / 2 - 10 / pxPerM}
                textAnchor="middle"
                fontSize={10.5 / pxPerM}
                fontWeight="700"
                fill={snapPreview?.isCloseLoop ? '#065F46' : '#0369A1'}
              >
                {dist2D(lastChainPt, cursorWorld).toFixed(2)} m
                {snapPreview?.isCloseLoop ? ' (Fechar)' : ''}
              </text>
            </g>
          )}

          {/* Prévia da Trena */}
          {measureA && (measureB || cursorWorld) && (
            <line
              x1={measureA.x}
              y1={measureA.y}
              x2={(measureB ?? cursorWorld)!.x}
              y2={(measureB ?? cursorWorld)!.y}
              stroke="#F59E0B"
              strokeWidth={2.5 / pxPerM}
              pointerEvents="none"
            />
          )}

          {/* Prévia Calibração / Alinhamento Satélite */}
          {calA && (
            <g pointerEvents="none">
              <circle cx={calA.x} cy={calA.y} r={6 / pxPerM} fill="#0EA5E9" />
              {calB && (
                <>
                  <circle cx={calB.x} cy={calB.y} r={6 / pxPerM} fill="#0EA5E9" />
                  <line x1={calA.x} y1={calA.y} x2={calB.x} y2={calB.y} stroke="#0EA5E9" strokeWidth={2 / pxPerM} />
                </>
              )}
            </g>
          )}

          {alignA && (
            <g pointerEvents="none">
              <circle cx={alignA.x} cy={alignA.y} r={6 / pxPerM} fill="#059669" />
              {(alignB || cursorWorld) && (
                <>
                  {alignB && <circle cx={alignB.x} cy={alignB.y} r={6 / pxPerM} fill="#059669" />}
                  <line
                    x1={alignA.x}
                    y1={alignA.y}
                    x2={(alignB ?? cursorWorld)!.x}
                    y2={(alignB ?? cursorWorld)!.y}
                    stroke="#059669"
                    strokeWidth={2 / pxPerM}
                  />
                </>
              )}
            </g>
          )}

          {/* Indicador de Snap Magnético */}
          {snapPreview && (
            <circle
              cx={snapPreview.pt.x}
              cy={snapPreview.pt.y}
              r={(snapPreview.isCloseLoop ? 11 : 6) / pxPerM}
              fill={snapPreview.isCloseLoop ? 'rgba(16, 185, 129, 0.25)' : 'none'}
              stroke="#10B981"
              strokeWidth={2.2 / pxPerM}
              pointerEvents="none"
            />
          )}
        </g>
      </svg>
    </div>
  );
};
