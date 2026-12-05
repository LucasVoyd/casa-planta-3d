import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Plus,
  Ruler,
  Search,
  Sofa,
  Trash2,
} from 'lucide-react';
import type { ProjectData, SavedMeasurement, SceneItem } from '../types/plan';
import {
  computeBuildingAudit,
  dist2D,
  getOpeningMetrics,
  polygonArea,
  polygonPerimeter,
  uid,
} from '../utils/geometry';

interface QuickLookupViewProps {
  project: ProjectData;
  mediaMap: Record<string, string>;
  onInsertItem: (item: SceneItem) => void;
  onUpdateMeasurement: (id: string, updater: (m: SavedMeasurement) => SavedMeasurement) => void;
  onDeleteMeasurement: (id: string) => void;
  onSelectTargetAndSwitch2D: (target: { type: 'zone' | 'item' | 'measurement'; id: string }) => void;
}

export const QuickLookupView: React.FC<QuickLookupViewProps> = ({
  project,
  mediaMap,
  onInsertItem,
  onUpdateMeasurement,
  onDeleteMeasurement,
  onSelectTargetAndSwitch2D,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedZoneId, setExpandedZoneId] = useState<string | null>(null);

  // Simulador "Cabe este móvel?"
  const [simShape, setSimShape] = useState<'rect' | 'l-shape'>('l-shape');
  const [simName, setSimName] = useState('Sofá em L da Loja');
  const [simWidth, setSimWidth] = useState(2.4);
  const [simDepth, setSimDepth] = useState(1.75);
  const [simHeight, setSimHeight] = useState(0.85);
  const [simTargetId, setSimTargetId] = useState<string>(
    project.measurements[0]?.id ? `meas:${project.measurements[0].id}` : ''
  );

  const audit = useMemo(() => computeBuildingAudit(project), [project]);

  const targetSpace = useMemo(() => {
    if (simTargetId.startsWith('meas:')) {
      const id = simTargetId.slice(5);
      const m = project.measurements.find((x) => x.id === id);
      if (m) {
        const len = dist2D(m.from, m.to);
        return { label: m.label, maxW: len, maxD: len };
      }
    }
    if (simTargetId.startsWith('zone:')) {
      const id = simTargetId.slice(5);
      const z = project.zones.find((x) => x.id === id);
      if (z && z.points.length >= 3) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of z.points) {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x);
          maxY = Math.max(maxY, p.y);
        }
        return { label: z.name, maxW: maxX - minX, maxD: maxY - minY };
      }
    }
    if (project.measurements[0]) {
      const m = project.measurements[0];
      const len = dist2D(m.from, m.to);
      return { label: m.label, maxW: len, maxD: len };
    }
    return null;
  }, [simTargetId, project]);

  const filteredZones = project.zones.filter((z) =>
    z.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-3 pb-24 md:p-6 md:pb-10">
      {/* Auditoria Terreno vs Casa */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Auditoria Rápida: Terreno × Casa</h2>
            <p className="text-xs text-slate-500">
              Separação automática entre medida externa (satélite/divisa) e vão útil interno descontando espessura de muros e paredes.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Filtrar cômodo ou muro..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium uppercase text-slate-500">Terreno Externo (Satélite)</div>
            <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {audit.lotExternalAreaM2.toFixed(2)} m²
            </div>
            <div className="text-xs text-slate-600 tabular-nums">
              {audit.lotExternalWidthM.toFixed(2)} × {audit.lotExternalDepthM.toFixed(2)} m
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <div className="text-[11px] font-medium uppercase text-emerald-700">Terreno Útil (Sem Muros)</div>
            <div className="mt-1 text-lg font-bold text-emerald-950 tabular-nums">
              {audit.lotInternalAreaM2.toFixed(2)} m²
            </div>
            <div className="text-xs text-emerald-800 tabular-nums">
              {audit.lotInternalWidthM.toFixed(2)} × {audit.lotInternalDepthM.toFixed(2)} m
            </div>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3">
            <div className="text-[11px] font-medium uppercase text-sky-700">Casa (Externa c/ Paredes)</div>
            <div className="mt-1 text-lg font-bold text-sky-950 tabular-nums">
              {audit.houseExternalBoundingAreaM2.toFixed(2)} m²
            </div>
            <div className="text-xs text-sky-800 tabular-nums">
              {audit.houseExternalFootprintWidthM.toFixed(2)} × {audit.houseExternalFootprintDepthM.toFixed(2)} m
            </div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="text-[11px] font-medium uppercase text-amber-800">Piso Interno Útil</div>
            <div className="mt-1 text-lg font-bold text-amber-950 tabular-nums">
              {audit.internalRoomsAreaM2.toFixed(2)} m²
            </div>
            <div className="text-xs text-amber-800 tabular-nums">
              Paredes ocupam {audit.wallFootprintAreaM2.toFixed(2)} m²
            </div>
          </div>
        </div>
      </section>

      {/* Simulador Cabe este Móvel */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <Sofa className="h-5 w-5 text-sky-700" />
          <h2 className="text-base font-bold text-slate-900">Simulador na Loja: "Cabe este móvel?"</h2>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600">Medida / Ambiente Alvo</label>
            <select
              value={simTargetId}
              onChange={(e) => setSimTargetId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Selecione um vão salvo ou cômodo...</option>
              {project.measurements.map((m) => (
                <option key={m.id} value={`meas:${m.id}`}>
                  Vão: {m.label} ({dist2D(m.from, m.to).toFixed(2)} m)
                </option>
              ))}
              {project.zones.map((z) => (
                <option key={z.id} value={`zone:${z.id}`}>
                  Ambiente: {z.name} ({polygonArea(z.points).toFixed(2)} m²)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Formato</label>
            <select
              value={simShape}
              onChange={(e) => setSimShape(e.target.value as 'rect' | 'l-shape')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="l-shape">Sofá / Bancada em L</option>
              <option value="rect">Retangular</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Largura (m)</label>
            <input
              type="number"
              step="0.01"
              value={simWidth}
              onChange={(e) => setSimWidth(Number(e.target.value) || 0.5)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Profund. (m)</label>
            <input
              type="number"
              step="0.01"
              value={simDepth}
              onChange={(e) => setSimDepth(Number(e.target.value) || 0.5)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Altura (m)</label>
            <input
              type="number"
              step="0.01"
              value={simHeight}
              onChange={(e) => setSimHeight(Number(e.target.value) || 0.5)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          {targetSpace ? (
            (() => {
              const remW = targetSpace.maxW - simWidth;
              const remD = targetSpace.maxD - simDepth;
              const fits = remW >= 0 && remD >= 0;
              const tight = fits && (remW < 0.6 || remD < 0.6);
              return (
                <div className="flex items-start gap-2.5">
                  {fits ? (
                    <CheckCircle2 className={`mt-0.5 h-5 w-5 shrink-0 ${tight ? 'text-amber-600' : 'text-emerald-600'}`} />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                  )}
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">
                      {fits
                        ? tight
                          ? `Cabe apertado em "${targetSpace.label}"`
                          : `Cabe com folga em "${targetSpace.label}"`
                        : `NÃO cabe em "${targetSpace.label}"`}
                    </div>
                    <div className="text-slate-600 tabular-nums">
                      Disponível: {targetSpace.maxW.toFixed(2)} × {targetSpace.maxD.toFixed(2)} m | Sobra: {(remW * 100).toFixed(0)} cm na largura e {(remD * 100).toFixed(0)} cm na profundidade.
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <span className="text-xs text-slate-500">
              Salve uma medição na trena 2D ou adicione um cômodo para comparar instantaneamente.
            </span>
          )}

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={simName}
              onChange={(e) => setSimName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                onInsertItem({
                  id: uid('item'),
                  name: simName || 'Móvel Simulado',
                  environment: 'internal',
                  category: simShape === 'l-shape' ? 'sofa-l' : 'custom',
                  shape: simShape,
                  x: 2,
                  y: 2,
                  rotationDeg: 0,
                  width: simWidth,
                  depth: simDepth,
                  height: simHeight,
                  elevation: 0,
                  lArmDepth: simShape === 'l-shape' ? Math.min(0.9, simDepth * 0.5) : undefined,
                  lSideWidth: simShape === 'l-shape' ? Math.min(0.95, simWidth * 0.42) : undefined,
                  lCorner: 'tl',
                  color: '#0F4C81',
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-2 text-xs font-medium text-white hover:bg-sky-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Testar na Planta 2D/3D
            </button>
          </div>
        </div>
      </section>

      {/* Medições Salvas */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <Ruler className="h-5 w-5 text-amber-600" />
          <h2 className="text-base font-bold text-slate-900">Medições Salvas (Vãos Livres)</h2>
        </div>
        {project.measurements.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            Nenhuma medição salva ainda. Use a ferramenta <strong>Trena</strong> na Planta 2D (ou Trena 3D) e clique em "Salvar Medição".
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {project.measurements.map((m) => {
              const d = dist2D(m.from, m.to);
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTargetAndSwitch2D({ type: 'measurement', id: m.id })}
                    className="text-left"
                  >
                    <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                    <div className="text-xs text-slate-500">
                      {m.environment === 'internal' ? 'Interno' : 'Externo'} {m.notes ? `• ${m.notes}` : ''}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-amber-100 px-2.5 py-1 text-sm font-bold text-amber-900 tabular-nums">
                      {d.toFixed(2)} m
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateMeasurement(m.id, (prev) => ({ ...prev, hidden: !prev.hidden }))}
                      className={`rounded p-1.5 ${
                        m.hidden
                          ? 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                          : 'text-amber-700 hover:bg-amber-100'
                      }`}
                      title={m.hidden ? 'Mostrar na Planta 2D' : 'Ocultar na Planta 2D'}
                    >
                      {m.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMeasurement(m.id)}
                      className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Excluir medição"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Fichas de Cômodos e Áreas */}
      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900">Fichas por Ambiente (Interno e Externo)</h2>
        {filteredZones.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            Nenhum ambiente cadastrado ainda. Adicione cômodos ou terreno pela aba Planta 2D.
          </div>
        ) : (
          filteredZones.map((z) => {
            const area = polygonArea(z.points);
            const perim = polygonPerimeter(z.points);
            const expanded = expandedZoneId === z.id;
            const zonePins = project.photoPins.filter((p) => p.zoneId === z.id);
            const zoneWalls = project.walls.filter((w) => w.zoneId === z.id);
            return (
              <div key={z.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
                <button
                  type="button"
                  onClick={() => setExpandedZoneId(expanded ? null : z.id)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        z.environment === 'internal'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {z.environment === 'internal' ? 'Interno' : 'Externo'}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{z.name}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                    <span>
                      <strong>{area.toFixed(2)} m²</strong> • Perím. {perim.toFixed(2)} m
                    </span>
                    {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </div>
                </button>
                {expanded && (
                  <div className="space-y-3 border-t border-slate-200 bg-slate-50 p-4 text-xs">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div>
                        <span className="text-slate-500">Área Útil:</span>{' '}
                        <strong className="tabular-nums">{area.toFixed(2)} m²</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Perímetro:</span>{' '}
                        <strong className="tabular-nums">{perim.toFixed(2)} m</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Teto / Forro:</span>{' '}
                        <strong>{z.hasCeiling ? `${z.ceilingHeight.toFixed(2)} m` : 'Sem cobertura'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Rodapé:</span>{' '}
                        <strong>{z.baseboardExcluded ? 'Não se aplica' : 'Incluído'}</strong>
                      </div>
                    </div>

                    {zoneWalls.length > 0 && (
                      <div>
                        <div className="mb-1 font-semibold text-slate-700">Aberturas neste ambiente:</div>
                        <ul className="list-inside list-disc space-y-0.5 text-slate-600">
                          {zoneWalls.flatMap((w) =>
                            w.openings.map((op) => {
                              const m = getOpeningMetrics(op);
                              return (
                                <li key={op.id}>
                                  {op.name}: folha {op.leafWidth.toFixed(2)} m (vão c/ batente {m.structuralWidth.toFixed(2)} m × {m.structuralHeight.toFixed(2)} m; c/ guarnição {m.trimTotalWidth.toFixed(2)} m)
                                </li>
                              );
                            })
                          )}
                        </ul>
                      </div>
                    )}

                    {zonePins.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {zonePins.map((pin) =>
                          mediaMap[pin.mediaId] ? (
                            <img
                              key={pin.id}
                              src={mediaMap[pin.mediaId]}
                              alt={pin.title}
                              className="h-20 w-28 rounded-lg border border-slate-300 object-cover"
                            />
                          ) : null
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
};
