import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Eye,
  Grid,
  Home,
  Layers,
  Maximize2,
  MousePointer,
  PenLine,
  Plus,
  Ruler,
  Satellite,
  Sofa,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  PhotoPin,
  Point2D,
  ProjectData,
  SavedMeasurement,
  SceneItem,
  SelectionTarget,
  Tool2D,
  Wall,
  WallKind,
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
  onSelectTool: (t: Tool2D) => void;
  onSelect: (sel: SelectionTarget) => void;
  onAddWall: (wall: Wall) => void;
  onUpdateWall: (wallId: string, updater: (w: Wall) => Wall) => void;
  onUpdateItem: (itemId: string, updater: (it: SceneItem) => SceneItem) => void;
  onSaveMeasurement: (m: SavedMeasurement) => void;
  onAddPhotoPin: (pin: PhotoPin, dataUrl: string) => void;
  onCalibrateSatellite: (pixelSpanWorldM: number, realMeters: number) => void;
  onOpenWizard: (mode: 'lot' | 'room' | 'catalog') => void;
  onLoadSample: () => void;
}

export const FloorPlan2D: React.FC<FloorPlan2DProps> = ({
  project,
  mediaMap,
  tool,
  selection,
  onSelectTool,
  onSelect,
  onAddWall,
  onUpdateWall,
  onUpdateItem,
  onSaveMeasurement,
  onAddPhotoPin,
  onCalibrateSatellite,
  onOpenWizard,
  onLoadSample,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pinFileRef = useRef<HTMLInputElement | null>(null);

  // Viewport: world meters -> screen pixels: sx = panX + x * pxPerM
  const [pxPerM, setPxPerM] = useState(26);
  const [pan, setPan] = useState<Point2D>({ x: 160, y: 80 });
  const [layers, setLayers] = useState({
    satellite: true,
    external: true,
    innerDims: true,
    outerDims: true,
    items: true,
    pins: true,
    grid: true,
  });
  const [showLayerMenu, setShowLayerMenu] = useState(false);

  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapPreview, setSnapPreview] = useState<Point2D | null>(null);

  // Estados de ferramentas ativas
  const [wallDraftStart, setWallDraftStart] = useState<Point2D | null>(null);
  const [measureA, setMeasureA] = useState<Point2D | null>(null);
  const [measureB, setMeasureB] = useState<Point2D | null>(null);
  const [measureLabel, setMeasureLabel] = useState('Vão Livre Medido');

  const [calA, setCalA] = useState<Point2D | null>(null);
  const [calB, setCalB] = useState<Point2D | null>(null);
  const [calRealM, setCalRealM] = useState(15);

  const [pendingPinPt, setPendingPinPt] = useState<Point2D | null>(null);

  // Dragging state
  const dragRef = useRef<
    | { kind: 'pan'; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
    | { kind: 'item'; itemId: string; offsetX: number; offsetY: number }
    | { kind: 'wallEnd'; wallId: string; endpoint: 'start' | 'end' }
    | null
  >(null);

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
    if (pts.length === 0) {
      setPxPerM(34);
      setPan({ x: box.width * 0.25, y: box.height * 0.25 });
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

  const resolveCursorPoint = (raw: Point2D, orthogonalTo?: Point2D | null): Point2D => {
    const snapped = findNearestSnapPoint(raw, snapPoints, 14 / pxPerM);
    if (snapped) {
      setSnapPreview(snapped);
      return snapped;
    }
    setSnapPreview(null);
    let p = { x: snapValue(raw.x, 0.05), y: snapValue(raw.y, 0.05) };
    if (orthogonalTo) {
      const dx = Math.abs(p.x - orthogonalTo.x);
      const dy = Math.abs(p.y - orthogonalTo.y);
      if (dx < 0.25 && dy > 0.3) p = { x: orthogonalTo.x, y: p.y };
      else if (dy < 0.25 && dx > 0.3) p = { x: p.x, y: orthogonalTo.y };
    }
    return p;
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.shiftKey) {
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }

    const raw = clientToWorld(e.clientX, e.clientY);

    if (tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall') {
      const pt = resolveCursorPoint(raw, wallDraftStart);
      if (!wallDraftStart) {
        setWallDraftStart(pt);
      } else {
        if (dist2D(wallDraftStart, pt) >= 0.15) {
          const kind: WallKind =
            tool === 'draw-perimeter'
              ? 'perimeter'
              : tool === 'draw-half-wall'
                ? 'half-wall'
                : 'wall';
          const newWall: Wall = {
            id: uid('wall'),
            name:
              kind === 'perimeter'
                ? `Muro ${project.walls.filter((w) => w.kind === 'perimeter').length + 1}`
                : kind === 'half-wall'
                  ? 'Mureta'
                  : `Parede ${project.walls.filter((w) => w.kind === 'wall').length + 1}`,
            kind,
            start: wallDraftStart,
            end: pt,
            thickness: kind === 'perimeter' ? project.defaults.perimeterThickness : project.defaults.wallThickness,
            height: kind === 'perimeter' ? project.defaults.perimeterHeight : kind === 'half-wall' ? 1.1 : project.defaults.wallHeight,
            sideA: { color: '#F8FAFC', paintable: true },
            sideB: { color: kind === 'perimeter' ? '#CBD5E1' : '#F8FAFC', paintable: true },
            openings: [],
          };
          onAddWall(newWall);
          setWallDraftStart(pt); // continua encadeado; ESC ou duplo clique encerra
        }
      }
      return;
    }

    if (tool === 'measure') {
      const pt = resolveCursorPoint(raw, measureA);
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

    if (tool === 'add-pin') {
      setPendingPinPt(resolveCursorPoint(raw));
      pinFileRef.current?.click();
      return;
    }

    // Tool 'select': clicar no fundo limpa seleção e inicia pan
    onSelect(null);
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
    const ortho =
      tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall'
        ? wallDraftStart
        : tool === 'measure'
          ? measureA
          : null;
    setCursorWorld(resolveCursorPoint(raw, ortho));

    const d = dragRef.current;
    if (!d) return;

    if (d.kind === 'pan') {
      setPan({
        x: d.startPanX + (e.clientX - d.startClientX),
        y: d.startPanY + (e.clientY - d.startClientY),
      });
    } else if (d.kind === 'item') {
      onUpdateItem(d.itemId, (it) => ({
        ...it,
        x: roundM(snapValue(raw.x - d.offsetX, 0.02), 3),
        y: roundM(snapValue(raw.y - d.offsetY, 0.02), 3),
      }));
    } else if (d.kind === 'wallEnd') {
      const snapped = resolveCursorPoint(raw);
      onUpdateWall(d.wallId, (w) => ({
        ...w,
        [d.endpoint]: snapped,
      }));
    }
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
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

  const isEmpty = project.walls.length === 0 && project.zones.length === 0 && project.items.length === 0;
  const satUrl = project.satellite.mediaId ? mediaMap[project.satellite.mediaId] : null;
  const measuredDist = measureA && measureB ? dist2D(measureA, measureB) : measureA && cursorWorld ? dist2D(measureA, cursorWorld) : null;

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
                onClick={() => {
                  onSelectTool(t.id);
                  setWallDraftStart(null);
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
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            title="Imagem de Satélite"
          >
            <Satellite className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Satélite</span>
          </button>
          <button
            type="button"
            onClick={() => setShowLayerMenu((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Camadas</span>
          </button>

          {showLayerMenu && (
            <div className="absolute right-0 top-12 z-30 w-56 space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl">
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

      {/* Banner de ferramenta ativa (Desenhar parede / Trena / Calibrar Satélite) */}
      {(tool === 'draw-wall' || tool === 'draw-perimeter' || tool === 'draw-half-wall') && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-sky-200 bg-white/95 px-4 py-2 text-xs shadow-lg md:bottom-4">
          <span className="font-medium text-slate-700">
            {wallDraftStart
              ? `Clique no próximo ponto (comprimento: ${
                  cursorWorld ? dist2D(wallDraftStart, cursorWorld).toFixed(2) : '0.00'
                } m)`
              : 'Clique no ponto inicial da parede/muro'}
          </span>
          {wallDraftStart && (
            <button
              type="button"
              onClick={() => setWallDraftStart(null)}
              className="rounded bg-slate-800 px-2.5 py-1 font-semibold text-white"
            >
              Encerrar Traço
            </button>
          )}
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
                className="w-44 rounded border border-slate-300 px-2 py-1 text-xs"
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
                  setMeasureA(null);
                  setMeasureB(null);
                }}
                className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700"
              >
                <Check className="h-3.5 w-3.5" /> Salvar Medição
              </button>
            </>
          )}
        </div>
      )}

      {tool === 'calibrate-satellite' && (
        <div className="no-print absolute bottom-20 left-1/2 z-20 flex flex-wrap -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-300 bg-white/95 px-3 py-2 text-xs shadow-lg md:bottom-4">
          <Satellite className="h-4 w-4 text-sky-700" />
          {!calA || !calB ? (
            <span className="font-medium text-slate-800">
              {!calA
                ? 'Clique no 1º ponto de referência na imagem de satélite (ex: canto do muro)'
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
                  setCalA(null);
                  setCalB(null);
                  onSelectTool('select');
                }}
                className="rounded bg-sky-700 px-3 py-1 font-semibold text-white"
              >
                Aplicar Escala
              </button>
            </>
          )}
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
              O espaço começou limpo para você montar sua casa com precisão real (paredes/muros de 15 cm, medida interna × externa, batentes e folgas). Comece por uma das opções abaixo:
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
                Criar Terreno (~550 m²)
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
        className="h-full w-full touch-none cursor-crosshair"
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
          {/* Imagem de Satélite */}
          {layers.satellite && satUrl && (
            <g
              opacity={project.satellite.opacity}
              transform={`translate(${project.satellite.offsetX + project.satellite.widthM / 2}, ${
                project.satellite.offsetY + project.satellite.heightM / 2
              }) rotate(${project.satellite.rotationDeg}) translate(${-project.satellite.widthM / 2}, ${
                -project.satellite.heightM / 2
              })`}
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

              // Dimensões internas aproximadas (bounding box)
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
                    if (tool !== 'select') return;
                    e.stopPropagation();
                    onSelect({ type: 'zone', id: z.id });
                  }}
                  className="cursor-pointer"
                >
                  <polygon
                    points={ptsStr}
                    fill={z.floorColor}
                    fillOpacity={z.category === 'yard' ? 0.35 : 0.78}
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

          {/* Paredes & Muros com espessura real */}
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
                  className="cursor-pointer"
                  onPointerDown={(e) => {
                    if (tool !== 'select') return;
                    e.stopPropagation();
                    onSelect({ type: 'wall', id: w.id });
                  }}
                />

                {/* Aberturas (batente, guarnição e arco da porta) */}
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
                      {/* Batentes laterais */}
                      {op.frameThickness > 0 && (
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
                      {/* Arco de giro */}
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

                {/* Cota Externa / Eixo da parede rotacionada ao longo da parede */}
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

                {/* Alças nas pontas quando selecionada */}
                {isSelected && tool === 'select' && (
                  <>
                    {(['start', 'end'] as const).map((ep) => (
                      <circle
                        key={ep}
                        cx={w[ep].x}
                        cy={w[ep].y}
                        r={7 / pxPerM}
                        fill="#0EA5E9"
                        stroke="#FFFFFF"
                        strokeWidth={2 / pxPerM}
                        className="cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragRef.current = { kind: 'wallEnd', wallId: w.id, endpoint: ep };
                        }}
                      />
                    ))}
                  </>
                )}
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
                    if (tool !== 'select') return;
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
                  className="cursor-move"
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
          {project.measurements.map((m) => {
            const d = dist2D(m.from, m.to);
            const mx = (m.from.x + m.to.x) / 2;
            const my = (m.from.y + m.to.y) / 2;
            return (
              <g key={m.id} pointerEvents="none">
                <line
                  x1={m.from.x}
                  y1={m.from.y}
                  x2={m.to.x}
                  y2={m.to.y}
                  stroke="#D97706"
                  strokeWidth={2 / pxPerM}
                />
                <circle cx={m.from.x} cy={m.from.y} r={4 / pxPerM} fill="#D97706" />
                <circle cx={m.to.x} cy={m.to.y} r={4 / pxPerM} fill="#D97706" />
                <rect
                  x={mx - 36 / pxPerM}
                  y={my - 10 / pxPerM}
                  width={72 / pxPerM}
                  height={20 / pxPerM}
                  rx={4 / pxPerM}
                  fill="#B45309"
                />
                <text
                  x={mx}
                  y={my}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={10 / pxPerM}
                  fontWeight="700"
                  fill="#FFFFFF"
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

          {/* Prévia de Desenho de Parede */}
          {wallDraftStart && cursorWorld && (
            <line
              x1={wallDraftStart.x}
              y1={wallDraftStart.y}
              x2={cursorWorld.x}
              y2={cursorWorld.y}
              stroke="#0284C7"
              strokeWidth={0.15}
              strokeOpacity={0.6}
            />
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
            />
          )}

          {/* Prévia Calibração Satélite */}
          {calA && (
            <>
              <circle cx={calA.x} cy={calA.y} r={6 / pxPerM} fill="#0EA5E9" />
              {calB && (
                <>
                  <circle cx={calB.x} cy={calB.y} r={6 / pxPerM} fill="#0EA5E9" />
                  <line
                    x1={calA.x}
                    y1={calA.y}
                    x2={calB.x}
                    y2={calB.y}
                    stroke="#0EA5E9"
                    strokeWidth={2 / pxPerM}
                  />
                </>
              )}
            </>
          )}

          {/* Indicador de Snap */}
          {snapPreview && (
            <circle
              cx={snapPreview.x}
              cy={snapPreview.y}
              r={5 / pxPerM}
              fill="none"
              stroke="#10B981"
              strokeWidth={2 / pxPerM}
              pointerEvents="none"
            />
          )}
        </g>
      </svg>
    </div>
  );
};
