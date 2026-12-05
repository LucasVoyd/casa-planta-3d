import React, { useState } from 'react';
import { Check, Compass, Plus, Trash2, X } from 'lucide-react';
import type {
  EnvironmentKind,
  ItemCategory,
  ItemShape,
  LCorner,
  SceneItem,
  Wall,
  Zone,
  ZoneCategory,
} from '../types/plan';
import {
  buildPolygonFromAzimuths,
  createPolygonLotStructure,
  createRectStructure,
  offsetPolygonInward,
  polygonArea,
  uid,
  type TopoSegmentInput,
} from '../utils/geometry';

export type WizardMode = 'lot' | 'room' | 'catalog' | null;

interface WizardsModalProps {
  mode: WizardMode;
  defaultWallThickness: number;
  defaultPerimeterThickness: number;
  defaultWallHeight: number;
  defaultPerimeterHeight: number;
  suggestedOriginX: number;
  suggestedOriginY: number;
  onClose: () => void;
  onCreateStructure: (res: { walls: Wall[]; zone: Zone }, mergeOverlaps: boolean) => void;
  onInsertItem: (item: SceneItem) => void;
}

interface CatalogPreset {
  label: string;
  environment: EnvironmentKind;
  category: ItemCategory;
  shape: ItemShape;
  width: number;
  depth: number;
  height: number;
  lArmDepth?: number;
  lSideWidth?: number;
  lCorner?: LCorner;
  color: string;
}

const CATALOG_PRESETS: CatalogPreset[] = [
  {
    label: 'Sofá em L',
    environment: 'internal',
    category: 'sofa-l',
    shape: 'l-shape',
    width: 2.4,
    depth: 1.75,
    height: 0.85,
    lArmDepth: 0.9,
    lSideWidth: 0.95,
    lCorner: 'tl',
    color: '#64748B',
  },
  {
    label: 'Sofá Reto 3 Lugares',
    environment: 'internal',
    category: 'sofa',
    shape: 'rect',
    width: 2.1,
    depth: 0.9,
    height: 0.85,
    color: '#64748B',
  },
  {
    label: 'Bancada Cozinha Reta',
    environment: 'internal',
    category: 'counter',
    shape: 'rect',
    width: 2.6,
    depth: 0.65,
    height: 0.92,
    color: '#334155',
  },
  {
    label: 'Bancada em L',
    environment: 'internal',
    category: 'counter-l',
    shape: 'l-shape',
    width: 2.8,
    depth: 2.0,
    height: 0.92,
    lArmDepth: 0.65,
    lSideWidth: 0.65,
    lCorner: 'tl',
    color: '#334155',
  },
  {
    label: 'Cama Queen',
    environment: 'internal',
    category: 'bed',
    shape: 'rect',
    width: 1.58,
    depth: 1.98,
    height: 0.55,
    color: '#CBD5E1',
  },
  {
    label: 'Cama Casal Padrão',
    environment: 'internal',
    category: 'bed',
    shape: 'rect',
    width: 1.38,
    depth: 1.88,
    height: 0.55,
    color: '#CBD5E1',
  },
  {
    label: 'Guarda-Roupa',
    environment: 'internal',
    category: 'wardrobe',
    shape: 'rect',
    width: 2.2,
    depth: 0.6,
    height: 2.3,
    color: '#94A3B8',
  },
  {
    label: 'Mesa de Jantar (6 lug.)',
    environment: 'internal',
    category: 'table',
    shape: 'rect',
    width: 1.6,
    depth: 0.9,
    height: 0.76,
    color: '#92400E',
  },
  {
    label: 'Geladeira',
    environment: 'internal',
    category: 'fridge',
    shape: 'rect',
    width: 0.75,
    depth: 0.75,
    height: 1.85,
    color: '#E2E8F0',
  },
  {
    label: 'Fogão / Cooktop',
    environment: 'internal',
    category: 'stove',
    shape: 'rect',
    width: 0.76,
    depth: 0.65,
    height: 0.9,
    color: '#475569',
  },
  {
    label: 'Pia / Vaso / Box',
    environment: 'internal',
    category: 'bathroom',
    shape: 'rect',
    width: 0.9,
    depth: 0.8,
    height: 0.85,
    color: '#BAE6FD',
  },
  {
    label: 'Canteiro Elevado',
    environment: 'external',
    category: 'garden-bed',
    shape: 'rect',
    width: 2.5,
    depth: 0.8,
    height: 0.4,
    color: '#78350F',
  },
  {
    label: 'Arbusto / Planta',
    environment: 'external',
    category: 'bush',
    shape: 'circle',
    width: 0.9,
    depth: 0.9,
    height: 1.0,
    color: '#22C55E',
  },
  {
    label: 'Árvore',
    environment: 'external',
    category: 'tree',
    shape: 'circle',
    width: 1.8,
    depth: 1.8,
    height: 3.4,
    color: '#15803D',
  },
  {
    label: 'Pilar de Varanda / Área',
    environment: 'external',
    category: 'pillar',
    shape: 'rect',
    width: 0.25,
    depth: 0.25,
    height: 2.8,
    color: '#CBD5E1',
  },
];

export const WizardsModal: React.FC<WizardsModalProps> = ({
  mode,
  defaultWallThickness,
  defaultPerimeterThickness,
  defaultWallHeight,
  defaultPerimeterHeight,
  suggestedOriginX,
  suggestedOriginY,
  onClose,
  onCreateStructure,
  onInsertItem,
}) => {
  // Lot state
  const [lotShapeMode, setLotShapeMode] = useState<'rect' | 'topo'>('rect');
  const [lotName, setLotName] = useState('Terreno Principal');
  const [lotWidth, setLotWidth] = useState(15);
  const [lotDepth, setLotDepth] = useState(36.67);
  const [lotMeasuredMode, setLotMeasuredMode] = useState<'external' | 'internal'>('external');
  const [lotThickness, setLotThickness] = useState(defaultPerimeterThickness);
  const [lotHeight, setLotHeight] = useState(defaultPerimeterHeight);
  const [alignLongestVert, setAlignLongestVert] = useState(true);
  const [topoSegments, setTopoSegments] = useState<TopoSegmentInput[]>([
    { label: 'M1 → M2 (Frente)', distanceM: 12.2, azimuth: "116°19'31\"" },
    { label: 'M2 → M3 (Lat. Dir.)', distanceM: 42.5, azimuth: "201°28'13\"" },
    { label: 'M3 → M4 (Fundos)', distanceM: 13.46, azimuth: "310°45'35\"" },
    { label: 'M4 → M1 (Lat. Esq.)', distanceM: 39.09, azimuth: "22°16'26\"" },
  ]);

  // Room state
  const [roomName, setRoomName] = useState('Sala + Cozinha');
  const [roomEnv, setRoomEnv] = useState<'internal' | 'external'>('internal');
  const [roomCat, setRoomCat] = useState<ZoneCategory>('kitchen-living');
  const [roomWidth, setRoomWidth] = useState(4.5);
  const [roomDepth, setRoomDepth] = useState(8.0);
  const [roomMeasuredMode, setRoomMeasuredMode] = useState<'internal' | 'external'>('internal');
  const [roomThickness, setRoomThickness] = useState(defaultWallThickness);
  const [roomHeight, setRoomHeight] = useState(defaultWallHeight);
  const [roomOriginX, setRoomOriginX] = useState(suggestedOriginX);
  const [roomOriginY, setRoomOriginY] = useState(suggestedOriginY);
  const [roomHasCeiling, setRoomHasCeiling] = useState(true);
  const [mergeOverlaps, setMergeOverlaps] = useState(true);

  // Catalog state
  const [selectedPreset, setSelectedPreset] = useState<CatalogPreset>(CATALOG_PRESETS[0]);
  const [itemName, setItemName] = useState(CATALOG_PRESETS[0].label);
  const [itemWidth, setItemWidth] = useState(CATALOG_PRESETS[0].width);
  const [itemDepth, setItemDepth] = useState(CATALOG_PRESETS[0].depth);
  const [itemHeight, setItemHeight] = useState(CATALOG_PRESETS[0].height);
  const [itemArmDepth, setItemArmDepth] = useState(CATALOG_PRESETS[0].lArmDepth ?? 0.9);
  const [itemSideWidth, setItemSideWidth] = useState(CATALOG_PRESETS[0].lSideWidth ?? 0.9);

  if (!mode) return null;

  const selectPreset = (p: CatalogPreset) => {
    setSelectedPreset(p);
    setItemName(p.label);
    setItemWidth(p.width);
    setItemDepth(p.depth);
    setItemHeight(p.height);
    if (p.lArmDepth) setItemArmDepth(p.lArmDepth);
    if (p.lSideWidth) setItemSideWidth(p.lSideWidth);
  };

  if (mode === 'lot') {
    const extW = lotMeasuredMode === 'external' ? lotWidth : lotWidth + 2 * lotThickness;
    const extD = lotMeasuredMode === 'external' ? lotDepth : lotDepth + 2 * lotThickness;
    const intW = Math.max(0.2, extW - 2 * lotThickness);
    const intD = Math.max(0.2, extD - 2 * lotThickness);

    const topoPts = lotShapeMode === 'topo' ? buildPolygonFromAzimuths(topoSegments) : [];
    const topoExtArea = topoPts.length >= 3 ? polygonArea(topoPts) : 0;
    const topoIntArea =
      topoPts.length >= 3 ? polygonArea(offsetPolygonInward(topoPts, lotThickness)) : 0;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
        <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-base font-semibold text-slate-900">Criar Terreno & Muros</h2>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="space-y-3 overflow-y-auto p-4 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setLotShapeMode('rect')}
                className={`rounded-md py-2 ${
                  lotShapeMode === 'rect' ? 'bg-white text-sky-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Retangular Simples
              </button>
              <button
                type="button"
                onClick={() => setLotShapeMode('topo')}
                className={`inline-flex items-center justify-center gap-1 rounded-md py-2 ${
                  lotShapeMode === 'topo' ? 'bg-white text-emerald-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                Poligonal / Topografia (Azimutes)
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Nome</label>
              <input
                type="text"
                value={lotName}
                onChange={(e) => setLotName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {lotShapeMode === 'rect' ? (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Como você mediu o terreno?</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setLotMeasuredMode('external')}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                        lotMeasuredMode === 'external'
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Por Fora / Satélite (desconta muro para dentro)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLotMeasuredMode('internal')}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                        lotMeasuredMode === 'internal'
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Por Dentro (trena entre faces internas)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Largura / Frente (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={lotWidth}
                      onChange={(e) => setLotWidth(Number(e.target.value) || 1)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Comprimento / Fundo (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={lotDepth}
                      onChange={(e) => setLotDepth(Number(e.target.value) || 1)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    Lados do Lote (Distância + Azimute da planta/escritura)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setTopoSegments((prev) => [
                        ...prev,
                        { label: `Lado ${prev.length + 1}`, distanceM: 10, azimuth: '90°00\'00"' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3 w-3" /> Lado
                  </button>
                </div>

                <div className="space-y-1.5">
                  {topoSegments.map((seg, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                      <input
                        type="text"
                        value={seg.label}
                        onChange={(e) =>
                          setTopoSegments((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s))
                          )
                        }
                        className="col-span-5 rounded border border-slate-300 bg-white px-2 py-1.5"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={seg.distanceM}
                        onChange={(e) =>
                          setTopoSegments((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, distanceM: Math.max(0.5, Number(e.target.value) || 1) } : s
                            )
                          )
                        }
                        className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 tabular-nums"
                        placeholder="m"
                      />
                      <input
                        type="text"
                        value={seg.azimuth}
                        onChange={(e) =>
                          setTopoSegments((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, azimuth: e.target.value } : s))
                          )
                        }
                        className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 tabular-nums"
                        placeholder={`116°19'31"`}
                      />
                      <button
                        type="button"
                        disabled={topoSegments.length <= 3}
                        onClick={() => setTopoSegments((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 flex justify-center text-slate-400 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <label className="flex items-center gap-2 pt-1 text-slate-700">
                  <input
                    type="checkbox"
                    checked={alignLongestVert}
                    onChange={(e) => setAlignLongestVert(e.target.checked)}
                  />
                  <span>Endireitar a lateral maior na vertical para facilitar desenhar a casa</span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Espessura do Muro (cm)</label>
                <input
                  type="number"
                  step="1"
                  min="5"
                  max="50"
                  value={Math.round(lotThickness * 100)}
                  onChange={(e) => setLotThickness(Math.max(0.05, (Number(e.target.value) || 15) / 100))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Altura do Muro (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.5"
                  value={lotHeight}
                  onChange={(e) => setLotHeight(Number(e.target.value) || 2.2)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            {lotShapeMode === 'rect' ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <div className="font-semibold">Prévia Construtiva Exata:</div>
                <div className="mt-1 tabular-nums">
                  • Divisa Externa (Satélite): <strong>{extW.toFixed(2)} m × {extD.toFixed(2)} m</strong> = {(extW * extD).toFixed(2)} m²
                </div>
                <div className="tabular-nums">
                  • Área Útil Interna (descontando muro de {Math.round(lotThickness * 100)} cm): <strong>{intW.toFixed(2)} m × {intD.toFixed(2)} m</strong> = {(intW * intD).toFixed(2)} m²
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 tabular-nums">
                <div className="font-semibold">Prévia Poligonal Topográfica:</div>
                <div className="mt-1">
                  • Área Externa (Divisa): <strong>{topoExtArea.toFixed(2)} m²</strong>
                </div>
                <div>
                  • Área Útil Interna (descontando muro de {Math.round(lotThickness * 100)} cm para dentro):{' '}
                  <strong>{topoIntArea.toFixed(2)} m²</strong>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                if (lotShapeMode === 'rect') {
                  const res = createRectStructure({
                    name: lotName.trim() || 'Terreno',
                    width: lotWidth,
                    depth: lotDepth,
                    measuredMode: lotMeasuredMode,
                    wallThickness: lotThickness,
                    wallHeight: lotHeight,
                    wallKind: 'perimeter',
                    originX: 0,
                    originY: 0,
                    environment: 'external',
                    category: 'yard',
                    floorColor: '#86EFAC',
                    hasCeiling: false,
                    ceilingHeight: defaultWallHeight,
                    baseboardExcluded: true,
                  });
                  onCreateStructure(res, false);
                } else {
                  const pts = buildPolygonFromAzimuths(topoSegments);
                  const res = createPolygonLotStructure({
                    name: lotName.trim() || 'Terreno Topográfico',
                    externalPoints: pts,
                    wallThickness: lotThickness,
                    wallHeight: lotHeight,
                    alignLongestEdgeVertical: alignLongestVert,
                    originX: 2,
                    originY: 2,
                  });
                  onCreateStructure(res, false);
                }
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800"
            >
              <Check className="h-4 w-4" />
              Criar Terreno & Muros
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'room') {
    const intW = roomMeasuredMode === 'internal' ? roomWidth : Math.max(0.2, roomWidth - 2 * roomThickness);
    const intD = roomMeasuredMode === 'internal' ? roomDepth : Math.max(0.2, roomDepth - 2 * roomThickness);
    const extW = roomMeasuredMode === 'external' ? roomWidth : roomWidth + 2 * roomThickness;
    const extD = roomMeasuredMode === 'external' ? roomDepth : roomDepth + 2 * roomThickness;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-base font-semibold text-slate-900">Adicionar Cômodo / Área</h2>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="max-h-[75vh] space-y-3 overflow-y-auto p-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Nome do Ambiente</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Tipo</label>
                <select
                  value={`${roomEnv}:${roomCat}`}
                  onChange={(e) => {
                    const [env, cat] = e.target.value.split(':') as ['internal' | 'external', ZoneCategory];
                    setRoomEnv(env);
                    setRoomCat(cat);
                    setRoomHasCeiling(env === 'internal' || cat === 'porch');
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="internal:kitchen-living">Interno — Sala / Cozinha</option>
                  <option value="internal:bedroom">Interno — Suíte / Quarto</option>
                  <option value="internal:bathroom">Interno — Banheiro</option>
                  <option value="internal:other">Interno — Outro Cômodo</option>
                  <option value="external:porch">Externo — Área / Varanda Coberta</option>
                  <option value="external:walkway">Externo — Calçada / Piso</option>
                  <option value="external:garden-bed">Externo — Canteiro</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Modo de Medição</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRoomMeasuredMode('internal')}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    roomMeasuredMode === 'internal'
                      ? 'border-sky-600 bg-sky-50 text-sky-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Medida Interna (trena por dentro)
                </button>
                <button
                  type="button"
                  onClick={() => setRoomMeasuredMode('external')}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    roomMeasuredMode === 'external'
                      ? 'border-sky-600 bg-sky-50 text-sky-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Medida Externa (incluindo paredes)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Largura X (m)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.5"
                  value={roomWidth}
                  onChange={(e) => setRoomWidth(Number(e.target.value) || 1)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Comprimento Y (m)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.5"
                  value={roomDepth}
                  onChange={(e) => setRoomDepth(Number(e.target.value) || 1)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Espessura da Parede (cm)</label>
                <input
                  type="number"
                  step="1"
                  min="5"
                  max="50"
                  value={Math.round(roomThickness * 100)}
                  onChange={(e) => setRoomThickness(Math.max(0.05, (Number(e.target.value) || 15) / 100))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Pé-direito / Altura (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="1.5"
                  value={roomHeight}
                  onChange={(e) => setRoomHeight(Number(e.target.value) || 2.8)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Posição X Inicial (m)</label>
                <input
                  type="number"
                  step="0.05"
                  value={roomOriginX}
                  onChange={(e) => setRoomOriginX(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Posição Y Inicial (m)</label>
                <input
                  type="number"
                  step="0.05"
                  value={roomOriginY}
                  onChange={(e) => setRoomOriginY(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={roomHasCeiling}
                  onChange={(e) => setRoomHasCeiling(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Possui teto / laje / forro (incluir no cálculo de teto)
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={mergeOverlaps}
                  onChange={(e) => setMergeOverlaps(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Mesclar automaticamente se encostar em parede já existente
              </label>
            </div>

            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
              <div className="font-semibold">Conferência Interna × Externa:</div>
              <div className="mt-1 tabular-nums">
                • Vão Útil Interno (Piso/Teto): <strong>{intW.toFixed(2)} m × {intD.toFixed(2)} m</strong> = {(intW * intD).toFixed(2)} m²
              </div>
              <div className="tabular-nums">
                • Medida Externa (Face-a-Face por fora): <strong>{extW.toFixed(2)} m × {extD.toFixed(2)} m</strong>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                const colorMap: Record<ZoneCategory, string> = {
                  bedroom: '#FEF3C7',
                  bathroom: '#E0F2FE',
                  'kitchen-living': '#F1F5F9',
                  porch: '#E2E8F0',
                  yard: '#86EFAC',
                  walkway: '#E2E8F0',
                  'garden-bed': '#92400E',
                  other: '#F8FAFC',
                };
                const res = createRectStructure({
                  name: roomName.trim() || 'Cômodo',
                  width: roomWidth,
                  depth: roomDepth,
                  measuredMode: roomMeasuredMode,
                  wallThickness: roomThickness,
                  wallHeight: roomHeight,
                  wallKind: roomEnv === 'internal' ? 'wall' : 'half-wall',
                  originX: roomOriginX,
                  originY: roomOriginY,
                  environment: roomEnv,
                  category: roomCat,
                  floorColor: colorMap[roomCat] ?? '#F1F5F9',
                  hasCeiling: roomHasCeiling,
                  ceilingHeight: roomHeight,
                  baseboardExcluded: roomEnv === 'external' || roomCat === 'bathroom',
                });
                // Para canteiro ou calçada sem parede ao redor, podemos gerar só a zona quando externo sem cobertura
                if (roomEnv === 'external' && (roomCat === 'walkway' || roomCat === 'garden-bed')) {
                  res.walls = [];
                }
                onCreateStructure(res, mergeOverlaps);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800"
            >
              <Check className="h-4 w-4" />
              Adicionar Ambiente
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Catalog mode
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-base font-semibold text-slate-900">Inserir Móvel, Bancada ou Paisagismo</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Modelos Prontos</div>
            <div className="grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto pr-1">
              {CATALOG_PRESETS.map((p) => {
                const active = selectedPreset.label === p.label;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => selectPreset(p)}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                      active
                        ? 'border-sky-600 bg-sky-50 font-semibold text-sky-900'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>{p.label}</span>
                    <span className="tabular-nums text-[11px] text-slate-500">
                      {p.width.toFixed(2)}×{p.depth.toFixed(2)}m
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 text-sm">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Ajuste as Medidas Exatas (da Loja)
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Nome</label>
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Largura (m)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={itemWidth}
                  onChange={(e) => setItemWidth(Number(e.target.value) || 0.5)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Profund. (m)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={itemDepth}
                  onChange={(e) => setItemDepth(Number(e.target.value) || 0.5)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Altura (m)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={itemHeight}
                  onChange={(e) => setItemHeight(Number(e.target.value) || 0.5)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            {selectedPreset.shape === 'l-shape' && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Prof. Braço Principal (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.25"
                    value={itemArmDepth}
                    onChange={(e) => setItemArmDepth(Number(e.target.value) || 0.8)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Largura da Chaise/Lado (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.25"
                    value={itemSideWidth}
                    onChange={(e) => setItemSideWidth(Number(e.target.value) || 0.8)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            <p className="text-xs text-slate-500">
              Após inserir, arraste na planta 2D para testar a passagem livre e o arco de abertura das portas.
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertItem({
                id: uid('item'),
                name: itemName.trim() || selectedPreset.label,
                environment: selectedPreset.environment,
                category: selectedPreset.category,
                shape: selectedPreset.shape,
                x: suggestedOriginX + 2,
                y: suggestedOriginY + 2,
                rotationDeg: 0,
                width: itemWidth,
                depth: itemDepth,
                height: itemHeight,
                elevation: 0,
                lArmDepth: selectedPreset.shape === 'l-shape' ? itemArmDepth : undefined,
                lSideWidth: selectedPreset.shape === 'l-shape' ? itemSideWidth : undefined,
                lCorner: selectedPreset.lCorner,
                color: selectedPreset.color,
              });
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800"
          >
            <Check className="h-4 w-4" />
            Colocar na Planta
          </button>
        </div>
      </div>
    </div>
  );
};
