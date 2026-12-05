import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CheckCircle2,
  Compass,
  DoorOpen,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Lock,
  Plus,
  RotateCw,
  Ruler,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  FloorTextureKind,
  LCorner,
  Opening,
  OpeningType,
  Point2D,
  ProjectData,
  SatelliteUnderlay,
  SavedMeasurement,
  SceneItem,
  SelectionTarget,
  Wall,
  WallKind,
  Zone,
} from '../types/plan';
import {
  computeItemClearances,
  dist2D,
  getOpeningMetrics,
  getWallVector,
  moveConnectedVertex,
  moveWallWithConnections,
  polygonArea,
  polygonPerimeter,
  roundM,
  uid,
} from '../utils/geometry';
import { compressImageFile } from '../utils/storage';

interface InspectorPanelProps {
  project: ProjectData;
  selection: SelectionTarget;
  mediaMap: Record<string, string>;
  keepConnected: boolean;
  onUpdateWall: (wallId: string, updater: (w: Wall) => Wall) => void;
  onApplyTopology: (walls: Wall[], zones: Zone[], recordUndo: boolean) => void;
  onWeldCorners: () => void;
  onDeleteWall: (wallId: string) => void;
  onUpdateZone: (zoneId: string, updater: (z: Zone) => Zone) => void;
  onDeleteZone: (zoneId: string) => void;
  onUpdateItem: (itemId: string, updater: (it: SceneItem) => SceneItem) => void;
  onDeleteItem: (itemId: string) => void;
  onUpdateMeasurement: (id: string, updater: (m: SavedMeasurement) => SavedMeasurement) => void;
  onDeleteMeasurement: (id: string) => void;
  onDeletePin: (pinId: string) => void;
  onUpdateSatellite: (patch: Partial<SatelliteUnderlay>, newMediaDataUrl?: string) => void;
  onStartCalibrateSatellite: () => void;
  onStartAlignSatellite: () => void;
  onOpenPhotoRectifier: (wallId: string, side: 'A' | 'B') => void;
  onClearSelection: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selection,
  mediaMap,
  keepConnected,
  onUpdateWall,
  onApplyTopology,
  onWeldCorners,
  onDeleteWall,
  onUpdateZone,
  onDeleteZone,
  onUpdateItem,
  onDeleteItem,
  onUpdateMeasurement,
  onDeleteMeasurement,
  onDeletePin,
  onUpdateSatellite,
  onStartCalibrateSatellite,
  onStartAlignSatellite,
  onOpenPhotoRectifier,
  onClearSelection,
}) => {
  const selectedWall =
    selection?.type === 'wall' ? project.walls.find((w) => w.id === selection.id) ?? null : null;
  const selectedZone =
    selection?.type === 'zone' ? project.zones.find((z) => z.id === selection.id) ?? null : null;
  const selectedItem =
    selection?.type === 'item' ? project.items.find((i) => i.id === selection.id) ?? null : null;
  const selectedMeasurement =
    selection?.type === 'measurement'
      ? project.measurements.find((m) => m.id === selection.id) ?? null
      : null;
  const selectedPin =
    selection?.type === 'pin' ? project.photoPins.find((p) => p.id === selection.id) ?? null : null;

  const itemClearance = useMemo(() => {
    if (!selectedItem) return null;
    return computeItemClearances(selectedItem, project);
  }, [selectedItem, project]);

  const handleSatelliteFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const { dataUrl, width, height } = await compressImageFile(file, 2000, 0.85);
    const ratio = width / Math.max(1, height);
    const defaultWidthM = 35;
    onUpdateSatellite(
      {
        widthM: defaultWidthM,
        heightM: roundM(defaultWidthM / ratio, 2),
      },
      dataUrl
    );
  };

  if (!selection || selection.type === 'satellite') {
    const sat = project.satellite;
    return (
      <div className="space-y-4 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-900">Imagem de Satélite & Guia</h3>
          {selection?.type === 'satellite' && (
            <button type="button" onClick={onClearSelection} className="text-slate-500 hover:text-slate-900">
              Fechar
            </button>
          )}
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-center font-medium text-slate-700 hover:border-sky-500 hover:bg-sky-50/40">
          <Upload className="h-4 w-4 text-sky-700" />
          {sat.mediaId ? 'Trocar Imagem de Satélite' : 'Subir Print do Google Maps / Satélite'}
          <input type="file" accept="image/*" className="hidden" onChange={handleSatelliteFile} />
        </label>

        {sat.mediaId && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={onStartCalibrateSatellite}
                className="w-full rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white hover:bg-sky-800"
              >
                Calibrar Escala (Clicar 2 Pontos)
              </button>
              <button
                type="button"
                onClick={onStartAlignSatellite}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800"
              >
                <Compass className="h-3.5 w-3.5" />
                Endireitar pelo Muro (2 Pontos)
              </button>
            </div>

            {/* Rotação da imagem de satélite */}
            <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Rotação (°)</span>
                <input
                  type="number"
                  step="0.1"
                  min="-180"
                  max="180"
                  value={roundM(sat.rotationDeg, 1)}
                  onChange={(e) => onUpdateSatellite({ rotationDeg: Number(e.target.value) || 0 })}
                  className="w-20 rounded border border-slate-300 px-2 py-0.5 text-right tabular-nums"
                />
              </div>
              <input
                type="range"
                min="-180"
                max="180"
                step="0.1"
                value={sat.rotationDeg}
                onChange={(e) => onUpdateSatellite({ rotationDeg: Number(e.target.value) })}
                className="w-full"
              />
              <div className="grid grid-cols-7 gap-1 text-[10px] font-semibold">
                {[-90, -1, -0.1, 0, 0.1, 1, 90].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() =>
                      onUpdateSatellite({
                        rotationDeg: val === 0 ? 0 : roundM(sat.rotationDeg + val, 2),
                      })
                    }
                    className="rounded border border-slate-200 bg-slate-50 py-1 hover:bg-sky-50 hover:text-sky-800 tabular-nums"
                  >
                    {val === 0 ? '0°' : val > 0 ? `+${val}°` : `${val}°`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-500">Largura Real (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={sat.widthM}
                  onChange={(e) => onUpdateSatellite({ widthM: Math.max(1, Number(e.target.value) || 10) })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-500">Altura Real (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={sat.heightM}
                  onChange={(e) => onUpdateSatellite({ heightM: Math.max(1, Number(e.target.value) || 10) })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-500">Deslocar X (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={sat.offsetX}
                  onChange={(e) => onUpdateSatellite({ offsetX: Number(e.target.value) || 0 })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-slate-500">Deslocar Y (m)</span>
                <input
                  type="number"
                  step="0.1"
                  value={sat.offsetY}
                  onChange={(e) => onUpdateSatellite({ offsetY: Number(e.target.value) || 0 })}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-slate-500">Opacidade ({Math.round(sat.opacity * 100)}%)</span>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={sat.opacity}
                onChange={(e) => onUpdateSatellite({ opacity: Number(e.target.value) })}
                className="mt-1 w-full"
              />
            </label>

            <button
              type="button"
              onClick={() => onUpdateSatellite({ locked: !sat.locked })}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium ${
                sat.locked
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {sat.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              {sat.locked ? 'Satélite Travado (clique p/ destravar)' : 'Travar Satélite no Fundo'}
            </button>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sat.showIn3D}
                onChange={(e) => onUpdateSatellite({ showIn3D: e.target.checked })}
              />
              <span>Mostrar satélite no chão do 3D</span>
            </label>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white p-3 text-slate-600">
          <div className="font-semibold text-slate-800">Dica de Precisão Construtiva</div>
          <p className="mt-1 leading-relaxed">
            Clique em qualquer <strong>parede</strong>, <strong>muro</strong>, <strong>cômodo</strong> ou{' '}
            <strong>móvel</strong> na planta 2D para editar medidas exatas, adicionar portas com batente/guarnição ou embutir fotos reais em 3D.
          </p>
        </div>
      </div>
    );
  }

  if (selectedWall) {
    const { length, ux, uy } = getWallVector(selectedWall);
    const angleDeg = roundM((Math.atan2(uy, ux) * 180) / Math.PI, 2);

    const resizeWallLength = (newLength: number) => {
      const clamped = Math.max(0.2, newLength);
      const newEnd: Point2D = {
        x: roundM(selectedWall.start.x + ux * clamped, 4),
        y: roundM(selectedWall.start.y + uy * clamped, 4),
      };
      const patch = moveConnectedVertex(
        project,
        selectedWall.end,
        newEnd,
        keepConnected,
        selectedWall.id,
        'end'
      );
      onApplyTopology(patch.walls, patch.zones, true);
    };

    const rotateWallAngle = (targetAngleDeg: number) => {
      const rad = (targetAngleDeg * Math.PI) / 180;
      const newEnd: Point2D = {
        x: roundM(selectedWall.start.x + Math.cos(rad) * length, 4),
        y: roundM(selectedWall.start.y + Math.sin(rad) * length, 4),
      };
      const patch = moveConnectedVertex(
        project,
        selectedWall.end,
        newEnd,
        keepConnected,
        selectedWall.id,
        'end'
      );
      onApplyTopology(patch.walls, patch.zones, true);
    };

    const setEndpointCoord = (endpoint: 'start' | 'end', axis: 'x' | 'y', value: number) => {
      const oldPt = selectedWall[endpoint];
      const newPt = { ...oldPt, [axis]: value };
      const patch = moveConnectedVertex(
        project,
        oldPt,
        newPt,
        keepConnected,
        selectedWall.id,
        endpoint
      );
      onApplyTopology(patch.walls, patch.zones, true);
    };

    const nudgeWall = (dx: number, dy: number) => {
      const patch = moveWallWithConnections(project, selectedWall.id, { x: dx, y: dy }, keepConnected);
      onApplyTopology(patch.walls, patch.zones, true);
    };

    const addOpening = (type: OpeningType) => {
      const defaults: Record<OpeningType, Partial<Opening>> = {
        door: { name: 'Porta Interna', leafWidth: 0.8, height: 2.1, sillHeight: 0, frameThickness: 0.035, trimWidth: 0.06 },
        'sliding-door': { name: 'Porta de Correr', leafWidth: 1.4, height: 2.1, sillHeight: 0, frameThickness: 0.035, trimWidth: 0.06 },
        window: { name: 'Janela', leafWidth: 1.2, height: 1.1, sillHeight: 1.0, frameThickness: 0.035, trimWidth: 0.06 },
        gate: { name: 'Portão', leafWidth: 3.0, height: 2.1, sillHeight: 0, frameThickness: 0.04, trimWidth: 0 },
        archway: { name: 'Vão / Passagem', leafWidth: 1.2, height: 2.2, sillHeight: 0, frameThickness: 0, trimWidth: 0 },
      };
      const d = defaults[type];
      const newOp: Opening = {
        id: uid('op'),
        name: d.name ?? 'Abertura',
        type,
        offset: roundM(length / 2, 2),
        leafWidth: d.leafWidth ?? 0.8,
        height: d.height ?? 2.1,
        sillHeight: d.sillHeight ?? 0,
        frameThickness: d.frameThickness ?? 0.035,
        trimWidth: d.trimWidth ?? 0.06,
        swingSide: 'A',
        hingeSide: 'start',
        openAngleDeg: 90,
      };
      onUpdateWall(selectedWall.id, (w) => ({
        ...w,
        openings: [...w.openings, newOp],
      }));
    };

    return (
      <div className="space-y-4 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-900">Parede / Muro</h3>
          <button
            type="button"
            onClick={() => onDeleteWall(selectedWall.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>

        <label className="block">
          <span className="text-slate-500">Nome</span>
          <input
            type="text"
            value={selectedWall.name}
            onChange={(e) => onUpdateWall(selectedWall.id, (w) => ({ ...w, name: e.target.value }))}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-slate-500">Categoria</span>
            <select
              value={selectedWall.kind}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, (w) => ({ ...w, kind: e.target.value as WallKind }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
            >
              <option value="wall">Parede Interna</option>
              <option value="perimeter">Muro do Terreno</option>
              <option value="half-wall">Mureta / Bancada</option>
            </select>
          </label>
          <label className="block">
            <span className="text-slate-500">Comprimento Eixo (m)</span>
            <input
              type="number"
              step="0.01"
              min="0.2"
              value={roundM(length, 2)}
              onChange={(e) => resizeWallLength(Number(e.target.value) || length)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Espessura (cm)</span>
            <input
              type="number"
              step="1"
              min="5"
              max="60"
              value={Math.round(selectedWall.thickness * 100)}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, (w) => ({
                  ...w,
                  thickness: Math.max(0.05, (Number(e.target.value) || 15) / 100),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Altura (m)</span>
            <input
              type="number"
              step="0.05"
              min="0.3"
              value={selectedWall.height}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, (w) => ({
                  ...w,
                  height: Math.max(0.3, Number(e.target.value) || 2.8),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
        </div>

        {/* Ajuste Fino & Posição */}
        <div className="space-y-2.5 rounded-lg border border-sky-200 bg-sky-50/50 p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-800">Ajuste Fino & Posição</span>
            <span className="text-[10px] font-medium text-sky-800">
              {keepConnected ? 'Quinas Unidas' : 'Ponta Isolada'}
            </span>
          </div>

          <div>
            <div className="mb-1 text-[11px] text-slate-500">Comprimento rápido:</div>
            <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold">
              {[-0.1, -0.01, 0.01, 0.1].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => resizeWallLength(length + delta)}
                  className="rounded border border-slate-300 bg-white py-1 hover:bg-sky-50 tabular-nums"
                >
                  {delta > 0 ? `+${Math.round(delta * 100)}cm` : `${Math.round(delta * 100)}cm`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500">Ângulo (°)</span>
              <input
                type="number"
                step="0.05"
                value={angleDeg}
                onChange={(e) => rotateWallAngle(Number(e.target.value) || 0)}
                className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 text-right tabular-nums"
              />
            </div>
            <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold">
              {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => rotateWallAngle(angleDeg + delta)}
                  className="rounded border border-slate-300 bg-white py-1 hover:bg-sky-50 tabular-nums"
                >
                  {delta > 0 ? `+${delta}°` : `${delta}°`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <label className="block">
              <span className="text-slate-500">Início X (m)</span>
              <input
                type="number"
                step="0.01"
                value={roundM(selectedWall.start.x, 3)}
                onChange={(e) => setEndpointCoord('start', 'x', Number(e.target.value) || 0)}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Início Y (m)</span>
              <input
                type="number"
                step="0.01"
                value={roundM(selectedWall.start.y, 3)}
                onChange={(e) => setEndpointCoord('start', 'y', Number(e.target.value) || 0)}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Fim X (m)</span>
              <input
                type="number"
                step="0.01"
                value={roundM(selectedWall.end.x, 3)}
                onChange={(e) => setEndpointCoord('end', 'x', Number(e.target.value) || 0)}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Fim Y (m)</span>
              <input
                type="number"
                step="0.01"
                value={roundM(selectedWall.end.y, 3)}
                onChange={(e) => setEndpointCoord('end', 'y', Number(e.target.value) || 0)}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
          </div>

          <div>
            <div className="mb-1 text-[11px] text-slate-500">Mover parede inteira (5 cm):</div>
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => nudgeWall(-0.05, 0)}
                className="flex items-center justify-center rounded border border-slate-300 bg-white py-1.5 hover:bg-sky-50"
                title="Esquerda 5cm"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeWall(0, -0.05)}
                className="flex items-center justify-center rounded border border-slate-300 bg-white py-1.5 hover:bg-sky-50"
                title="Cima 5cm"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeWall(0, 0.05)}
                className="flex items-center justify-center rounded border border-slate-300 bg-white py-1.5 hover:bg-sky-50"
                title="Baixo 5cm"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeWall(0.05, 0)}
                className="flex items-center justify-center rounded border border-slate-300 bg-white py-1.5 hover:bg-sky-50"
                title="Direita 5cm"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onWeldCorners}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            <Link2 className="h-3.5 w-3.5" />
            Soldar Quinas Próximas & Gerar Terreno
          </button>
        </div>

        {/* Faces A e B + Foto Real */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="font-semibold text-slate-800">Acabamento e Fotos Reais (3D)</div>
          {(['A', 'B'] as const).map((side) => {
            const face = side === 'A' ? selectedWall.sideA : selectedWall.sideB;
            const hasPhoto = Boolean(face.photoTextureId && mediaMap[face.photoTextureId]);
            return (
              <div key={side} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white p-2">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={face.color}
                    onChange={(e) =>
                      onUpdateWall(selectedWall.id, (w) => ({
                        ...w,
                        [side === 'A' ? 'sideA' : 'sideB']: { ...face, color: e.target.value },
                      }))
                    }
                    className="h-6 w-7 cursor-pointer rounded border border-slate-300"
                  />
                  <div>
                    <div className="font-medium text-slate-800">
                      Face {side} {side === 'A' ? '(Interna)' : '(Externa)'}
                    </div>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <input
                        type="checkbox"
                        checked={face.paintable}
                        onChange={(e) =>
                          onUpdateWall(selectedWall.id, (w) => ({
                            ...w,
                            [side === 'A' ? 'sideA' : 'sideB']: { ...face, paintable: e.target.checked },
                          }))
                        }
                      />
                      Pintável
                    </label>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenPhotoRectifier(selectedWall.id, side)}
                    className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-800"
                  >
                    <Camera className="h-3 w-3" />
                    {hasPhoto ? 'Editar Foto' : 'Foto 3D'}
                  </button>
                  {hasPhoto && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWall(selectedWall.id, (w) => ({
                          ...w,
                          [side === 'A' ? 'sideA' : 'sideB']: {
                            ...face,
                            photoTextureId: undefined,
                            photoRawId: undefined,
                            photoQuad: undefined,
                          },
                        }))
                      }
                      className="rounded border border-slate-300 px-1.5 py-1 text-[11px] text-slate-600 hover:bg-red-50 hover:text-red-600"
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Portas, Janelas e Portões */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-800">Portas, Janelas & Batentes</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => addOpening('door')}
              className="inline-flex items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium hover:bg-slate-50"
            >
              <Plus className="h-3 w-3" /> Porta
            </button>
            <button
              type="button"
              onClick={() => addOpening('window')}
              className="inline-flex items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium hover:bg-slate-50"
            >
              <Plus className="h-3 w-3" /> Janela
            </button>
            <button
              type="button"
              onClick={() => addOpening(selectedWall.kind === 'perimeter' ? 'gate' : 'archway')}
              className="inline-flex items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium hover:bg-slate-50"
            >
              <Plus className="h-3 w-3" /> {selectedWall.kind === 'perimeter' ? 'Portão' : 'Vão'}
            </button>
          </div>

          {selectedWall.openings.map((op) => {
            const metrics = getOpeningMetrics(op);
            const patchOp = (patch: Partial<Opening>) => {
              onUpdateWall(selectedWall.id, (w) => ({
                ...w,
                openings: w.openings.map((o) => (o.id === op.id ? { ...o, ...patch } : o)),
              }));
            };
            return (
              <div key={op.id} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <DoorOpen className="h-3.5 w-3.5 text-sky-700" />
                    <input
                      type="text"
                      value={op.name}
                      onChange={(e) => patchOp({ name: e.target.value })}
                      className="w-36 rounded border border-transparent bg-transparent px-1 font-semibold focus:border-slate-300 focus:bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateWall(selectedWall.id, (w) => ({
                        ...w,
                        openings: w.openings.filter((o) => o.id !== op.id),
                      }))
                    }
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Folha / Vão (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.3"
                      value={op.leafWidth}
                      onChange={(e) => patchOp({ leafWidth: Math.max(0.3, Number(e.target.value) || 0.8) })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Altura (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.3"
                      value={op.height}
                      onChange={(e) => patchOp({ height: Math.max(0.3, Number(e.target.value) || 2.1) })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Distância Início (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.2"
                      max={Math.max(0.2, length - 0.2)}
                      value={op.offset}
                      onChange={(e) =>
                        patchOp({ offset: Math.max(0.2, Math.min(length - 0.2, Number(e.target.value) || 1)) })
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Peitoril (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      value={op.sillHeight}
                      onChange={(e) => patchOp({ sillHeight: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Batente (cm/lado)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={roundM(op.frameThickness * 100, 1)}
                      onChange={(e) => patchOp({ frameThickness: Math.max(0, (Number(e.target.value) || 0) / 100) })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">Guarnição (cm/lado)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={roundM(op.trimWidth * 100, 1)}
                      onChange={(e) => patchOp({ trimWidth: Math.max(0, (Number(e.target.value) || 0) / 100) })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 tabular-nums"
                    />
                  </label>
                </div>

                {(op.type === 'door' || op.type === 'gate') && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => patchOp({ swingSide: op.swingSide === 'A' ? 'B' : 'A' })}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-100"
                    >
                      Lado Giro: {op.swingSide}
                    </button>
                    <button
                      type="button"
                      onClick={() => patchOp({ hingeSide: op.hingeSide === 'start' ? 'end' : 'start' })}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-100"
                    >
                      Dobradiça: {op.hingeSide === 'start' ? 'Início' : 'Fim'}
                    </button>
                  </div>
                )}

                <div className="rounded bg-white px-2 py-1 text-[11px] text-slate-600 tabular-nums">
                  Vão c/ batente: <strong>{metrics.structuralWidth.toFixed(2)} m</strong> | Com guarnição:{' '}
                  <strong>{metrics.trimTotalWidth.toFixed(2)} m</strong>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (selectedZone) {
    const area = polygonArea(selectedZone.points);
    const perim = polygonPerimeter(selectedZone.points);
    return (
      <div className="space-y-4 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-900">Ambiente / Zona</h3>
          <button
            type="button"
            onClick={() => onDeleteZone(selectedZone.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>

        <label className="block">
          <span className="text-slate-500">Nome</span>
          <input
            type="text"
            value={selectedZone.name}
            onChange={(e) => onUpdateZone(selectedZone.id, (z) => ({ ...z, name: e.target.value }))}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 tabular-nums">
          <div>
            <div className="text-slate-500">Área Útil</div>
            <div className="text-sm font-bold text-slate-900">{area.toFixed(2)} m²</div>
          </div>
          <div>
            <div className="text-slate-500">Perímetro</div>
            <div className="text-sm font-bold text-slate-900">{perim.toFixed(2)} m</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-slate-500">Ambiente</span>
            <select
              value={selectedZone.environment}
              onChange={(e) =>
                onUpdateZone(selectedZone.id, (z) => ({
                  ...z,
                  environment: e.target.value as 'internal' | 'external',
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
            >
              <option value="internal">Interno</option>
              <option value="external">Externo</option>
            </select>
          </label>
          <label className="block">
            <span className="text-slate-500">Textura do Piso</span>
            <select
              value={selectedZone.floorTexture}
              onChange={(e) =>
                onUpdateZone(selectedZone.id, (z) => ({
                  ...z,
                  floorTexture: e.target.value as FloorTextureKind,
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
            >
              <option value="ceramic">Cerâmica / Porcelanato</option>
              <option value="wood">Madeira / Laminado</option>
              <option value="concrete">Cimento / Pedra</option>
              <option value="grass">Grama / Quintal</option>
              <option value="soil">Terra / Canteiro</option>
              <option value="deck">Deck</option>
              <option value="solid">Cor Sólida</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 items-end">
          <label className="block">
            <span className="text-slate-500">Cor do Piso</span>
            <input
              type="color"
              value={selectedZone.floorColor}
              onChange={(e) => onUpdateZone(selectedZone.id, (z) => ({ ...z, floorColor: e.target.value }))}
              className="mt-1 h-8 w-full cursor-pointer rounded border border-slate-300"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Pé-Direito Teto (m)</span>
            <input
              type="number"
              step="0.05"
              value={selectedZone.ceilingHeight}
              onChange={(e) =>
                onUpdateZone(selectedZone.id, (z) => ({
                  ...z,
                  ceilingHeight: Math.max(1.5, Number(e.target.value) || 2.8),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selectedZone.hasCeiling}
            onChange={(e) => onUpdateZone(selectedZone.id, (z) => ({ ...z, hasCeiling: e.target.checked }))}
          />
          <span>Tem teto / laje / forro</span>
        </label>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selectedZone.baseboardExcluded}
            onChange={(e) =>
              onUpdateZone(selectedZone.id, (z) => ({ ...z, baseboardExcluded: e.target.checked }))
            }
          />
          <span>Excluir do cálculo de rodapé (ex: banheiro/externo)</span>
        </label>
      </div>
    );
  }

  if (selectedItem) {
    return (
      <div className="space-y-4 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-900">Móvel / Elemento</h3>
          <button
            type="button"
            onClick={() => onDeleteItem(selectedItem.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>

        {/* Painel ao vivo de Folgas & Colisões */}
        {itemClearance && (
          <div
            className={`rounded-lg border p-2.5 ${
              itemClearance.status === 'collision'
                ? 'border-red-300 bg-red-50 text-red-900'
                : itemClearance.status === 'tight'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold">
              {itemClearance.status === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertTriangle
                  className={`h-4 w-4 ${
                    itemClearance.status === 'collision' ? 'text-red-600' : 'text-amber-600'
                  }`}
                />
              )}
              <span>
                {itemClearance.status === 'collision'
                  ? 'Conflito / Colisão Detectada'
                  : itemClearance.status === 'tight'
                    ? 'Passagem Apertada (< 60 cm)'
                    : 'Circulação Livre OK'}
              </span>
            </div>
            {itemClearance.warnings.length > 0 && (
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px]">
                {itemClearance.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            <div className="mt-2 grid grid-cols-2 gap-1 border-t border-black/10 pt-2 text-[11px] tabular-nums">
              {itemClearance.directions.map((d) => (
                <div key={d.direction}>
                  <span className="opacity-75">{d.label}:</span>{' '}
                  <strong>{d.distanceM !== null ? `${d.distanceM.toFixed(2)} m` : 'Livre'}</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        <label className="block">
          <span className="text-slate-500">Nome</span>
          <input
            type="text"
            value={selectedItem.name}
            onChange={(e) => onUpdateItem(selectedItem.id, (it) => ({ ...it, name: e.target.value }))}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="text-slate-500">Largura (m)</span>
            <input
              type="number"
              step="0.01"
              min="0.1"
              value={selectedItem.width}
              onChange={(e) =>
                onUpdateItem(selectedItem.id, (it) => ({
                  ...it,
                  width: Math.max(0.1, Number(e.target.value) || 0.5),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Profund. (m)</span>
            <input
              type="number"
              step="0.01"
              min="0.1"
              value={selectedItem.depth}
              onChange={(e) =>
                onUpdateItem(selectedItem.id, (it) => ({
                  ...it,
                  depth: Math.max(0.1, Number(e.target.value) || 0.5),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Altura (m)</span>
            <input
              type="number"
              step="0.01"
              min="0.1"
              value={selectedItem.height}
              onChange={(e) =>
                onUpdateItem(selectedItem.id, (it) => ({
                  ...it,
                  height: Math.max(0.1, Number(e.target.value) || 0.5),
                }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 tabular-nums"
            />
          </label>
        </div>

        {selectedItem.shape === 'l-shape' && (
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <label className="block">
              <span className="text-[11px] text-slate-500">Prof. Braço (m)</span>
              <input
                type="number"
                step="0.01"
                min="0.25"
                value={selectedItem.lArmDepth ?? 0.9}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, (it) => ({
                    ...it,
                    lArmDepth: Math.max(0.25, Number(e.target.value) || 0.9),
                  }))
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500">Larg. Chaise (m)</span>
              <input
                type="number"
                step="0.01"
                min="0.25"
                value={selectedItem.lSideWidth ?? 0.9}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, (it) => ({
                    ...it,
                    lSideWidth: Math.max(0.25, Number(e.target.value) || 0.9),
                  }))
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500">Canto do L</span>
              <select
                value={selectedItem.lCorner ?? 'tl'}
                onChange={(e) =>
                  onUpdateItem(selectedItem.id, (it) => ({ ...it, lCorner: e.target.value as LCorner }))
                }
                className="mt-1 w-full rounded border border-slate-300 bg-white px-1 py-1"
              >
                <option value="tl">Sup. Esq</option>
                <option value="tr">Sup. Dir</option>
                <option value="bl">Inf. Esq</option>
                <option value="br">Inf. Dir</option>
              </select>
            </label>
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-slate-500">Rotação ({selectedItem.rotationDeg}°)</span>
            <button
              type="button"
              onClick={() =>
                onUpdateItem(selectedItem.id, (it) => ({
                  ...it,
                  rotationDeg: (it.rotationDeg + 90) % 360,
                }))
              }
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-50"
            >
              <RotateCw className="h-3 w-3" /> +90°
            </button>
          </div>
          <input
            type="range"
            min="0"
            max="355"
            step="5"
            value={selectedItem.rotationDeg}
            onChange={(e) =>
              onUpdateItem(selectedItem.id, (it) => ({ ...it, rotationDeg: Number(e.target.value) }))
            }
            className="w-full"
          />
        </div>

        <label className="flex items-center justify-between">
          <span className="text-slate-500">Cor no 2D/3D</span>
          <input
            type="color"
            value={selectedItem.color}
            onChange={(e) => onUpdateItem(selectedItem.id, (it) => ({ ...it, color: e.target.value }))}
            className="h-7 w-12 cursor-pointer rounded border border-slate-300"
          />
        </label>
      </div>
    );
  }

  if (selectedMeasurement) {
    const dist = dist2D(selectedMeasurement.from, selectedMeasurement.to);
    return (
      <div className="space-y-3 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Ruler className="h-4 w-4 text-amber-600" />
            Medição da Trena
          </h3>
          <button
            type="button"
            onClick={() => onDeleteMeasurement(selectedMeasurement.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 tabular-nums">
          <div className="text-[11px] font-medium text-amber-800">Distância Medida</div>
          <div className="text-xl font-bold text-amber-950">
            {dist.toFixed(2)} m <span className="text-xs font-semibold">({Math.round(dist * 100)} cm)</span>
          </div>
        </div>

        <label className="block">
          <span className="text-slate-500">Nome / Descrição do Vão</span>
          <input
            type="text"
            value={selectedMeasurement.label}
            onChange={(e) =>
              onUpdateMeasurement(selectedMeasurement.id, (m) => ({ ...m, label: e.target.value }))
            }
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-slate-500">Observação</span>
          <input
            type="text"
            value={selectedMeasurement.notes ?? ''}
            placeholder="Ex: espaço livre entre bancada e porta"
            onChange={(e) =>
              onUpdateMeasurement(selectedMeasurement.id, (m) => ({ ...m, notes: e.target.value }))
            }
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </label>

        <button
          type="button"
          onClick={() =>
            onUpdateMeasurement(selectedMeasurement.id, (m) => ({ ...m, hidden: !m.hidden }))
          }
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100"
        >
          {selectedMeasurement.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {selectedMeasurement.hidden
            ? 'Mostrar esta medição na planta 2D'
            : 'Ocultar apenas esta medição na planta'}
        </button>

        <p className="text-[11px] text-slate-500">
          Ocultar mantém a medida salva na aba <strong>Consulta Rápida</strong> sem poluir a planta 2D.
        </p>
      </div>
    );
  }

  if (selectedPin) {
    return (
      <div className="space-y-3 p-3.5 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ImageIcon className="h-4 w-4 text-sky-700" />
            Pin de Foto
          </h3>
          <button
            type="button"
            onClick={() => onDeletePin(selectedPin.id)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>
        <div className="font-semibold text-slate-900">{selectedPin.title}</div>
        {mediaMap[selectedPin.mediaId] && (
          <img
            src={mediaMap[selectedPin.mediaId]}
            alt={selectedPin.title}
            className="w-full rounded-lg border border-slate-200 object-cover"
          />
        )}
        {selectedPin.notes && <p className="text-slate-600">{selectedPin.notes}</p>}
      </div>
    );
  }

  return null;
};
