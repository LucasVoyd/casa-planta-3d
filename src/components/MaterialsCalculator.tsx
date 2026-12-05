import React, { useMemo, useState } from 'react';
import { Check, Copy, Paintbrush, Printer, Trees } from 'lucide-react';
import type { MaterialSettings, ProjectData, Wall } from '../types/plan';
import { computeMaterialsReport, formatShoppingListText } from '../utils/materials';

interface MaterialsCalculatorProps {
  project: ProjectData;
  onUpdateSettings: (patch: Partial<MaterialSettings>) => void;
  onUpdateWall: (wallId: string, updater: (w: Wall) => Wall) => void;
}

export const MaterialsCalculator: React.FC<MaterialsCalculatorProps> = ({
  project,
  onUpdateSettings,
  onUpdateWall,
}) => {
  const [filter, setFilter] = useState<'all' | 'internal' | 'external'>('all');
  const [copied, setCopied] = useState(false);

  const settings = project.materialSettings;
  const report = useMemo(() => computeMaterialsReport(project, settings), [project, settings]);

  const handleCopy = async () => {
    const txt = formatShoppingListText(project.name, report, settings);
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const t = report.totals;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-3 pb-24 md:p-6 md:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-slate-900">Calculadora de Reforma e Materiais</h2>
          <p className="text-xs text-slate-500">
            Cálculo líquido automático descontando espessura de muros, portas, janelas, batentes e guarnições.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {(
              [
                ['all', 'Tudo'],
                ['internal', 'Interno'],
                ['external', 'Externo & Muros'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-md px-3 py-1.5 font-medium ${
                  filter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-medium text-white hover:bg-sky-800"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copiado!' : 'Copiar p/ WhatsApp'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir / PDF
          </button>
        </div>
      </div>

      {/* Resumo em Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(filter === 'all' || filter === 'internal') && (
          <>
            {/* Piso Interno */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Piso / Porcelanato Interno</h3>
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  Interno
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-sky-900 tabular-nums">
                {t.internalFloorBoxes} caixas
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Líquido: {t.internalFloorM2.toFixed(2)} m² → Com perda: {t.internalFloorWithWasteM2.toFixed(2)} m²
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                <label className="block">
                  <span className="text-slate-500">% Perda (recorte)</span>
                  <input
                    type="number"
                    min="0"
                    max="40"
                    value={settings.floorWastePct}
                    onChange={(e) => onUpdateSettings({ floorWastePct: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">m² por Caixa</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.2"
                    value={settings.floorBoxAreaM2}
                    onChange={(e) => onUpdateSettings({ floorBoxAreaM2: Math.max(0.2, Number(e.target.value) || 2) })}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
              </div>
            </div>

            {/* Rodapé */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Rodapé (c/ desconto de portas)</h3>
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  Interno
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-sky-900 tabular-nums">
                {t.baseboardBars} barras
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Líquido: {t.baseboardNetM.toFixed(2)} m → Com perda: {t.baseboardWithWasteM.toFixed(2)} m
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                <label className="block">
                  <span className="text-slate-500">% Perda</span>
                  <input
                    type="number"
                    min="0"
                    max="40"
                    value={settings.baseboardWastePct}
                    onChange={(e) => onUpdateSettings({ baseboardWastePct: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Comp. Barra (m)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.5"
                    value={settings.baseboardBarLengthM}
                    onChange={(e) =>
                      onUpdateSettings({ baseboardBarLengthM: Math.max(0.5, Number(e.target.value) || 2.4) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
              </div>
            </div>

            {/* Teto e Paredes Internas */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Tinta Paredes Internas & Teto</h3>
                <Paintbrush className="h-4 w-4 text-sky-700" />
              </div>
              <div className="mt-2 flex items-baseline gap-3">
                <div>
                  <span className="text-xl font-bold text-sky-900 tabular-nums">{t.internalWallPaintCans} latas</span>
                  <span className="ml-1 text-xs text-slate-500 tabular-nums">
                    ({t.internalWallPaintLiters.toFixed(1)} L paredes)
                  </span>
                </div>
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Paredes líq.: {t.internalWallPaintM2.toFixed(2)} m² | Teto total: {(t.internalCeilingM2 + t.externalCeilingM2).toFixed(2)} m² ({t.ceilingPaintLiters.toFixed(1)} L)
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                <label className="block">
                  <span className="text-slate-500">Demãos</span>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={settings.wallPaintCoats}
                    onChange={(e) => onUpdateSettings({ wallPaintCoats: Math.max(1, Number(e.target.value) || 2) })}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">m² / Litro</span>
                  <input
                    type="number"
                    min="2"
                    max="25"
                    value={settings.wallPaintCoverageM2PerLiter}
                    onChange={(e) =>
                      onUpdateSettings({ wallPaintCoverageM2PerLiter: Math.max(2, Number(e.target.value) || 10) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Lata (L)</span>
                  <input
                    type="number"
                    step="0.6"
                    min="0.9"
                    value={settings.wallPaintCanLiters}
                    onChange={(e) =>
                      onUpdateSettings({ wallPaintCanLiters: Math.max(0.9, Number(e.target.value) || 18) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
              </div>
            </div>
          </>
        )}

        {(filter === 'all' || filter === 'external') && (
          <>
            {/* Tinta Muros Externos */}
            <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Tinta dos Muros Externos</h3>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  Muros
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-900 tabular-nums">
                {t.perimeterPaintCans} latas ({t.perimeterPaintLiters.toFixed(1)} L)
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Área marcada para pintar: {t.perimeterPaintM2.toFixed(2)} m² (descontando portões)
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                <label className="block">
                  <span className="text-slate-500">Demãos</span>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={settings.perimeterPaintCoats}
                    onChange={(e) =>
                      onUpdateSettings({ perimeterPaintCoats: Math.max(1, Number(e.target.value) || 2) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">m² / Litro</span>
                  <input
                    type="number"
                    min="2"
                    max="25"
                    value={settings.perimeterPaintCoverageM2PerLiter}
                    onChange={(e) =>
                      onUpdateSettings({
                        perimeterPaintCoverageM2PerLiter: Math.max(2, Number(e.target.value) || 9),
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Lata (L)</span>
                  <input
                    type="number"
                    step="0.6"
                    min="0.9"
                    value={settings.perimeterPaintCanLiters}
                    onChange={(e) =>
                      onUpdateSettings({ perimeterPaintCanLiters: Math.max(0.9, Number(e.target.value) || 18) })
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 tabular-nums"
                  />
                </label>
              </div>
            </div>

            {/* Piso Externo Varanda / Calçada */}
            <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Piso Área / Varanda / Calçada</h3>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  Externo
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-900 tabular-nums">
                {t.externalPavedBoxes} caixas
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Área líquida: {t.externalPavedFloorM2.toFixed(2)} m² → Com perda: {t.externalPavedFloorWithWasteM2.toFixed(2)} m²
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                Teto coberto de varanda: {t.externalCeilingM2.toFixed(2)} m²
              </div>
            </div>

            {/* Quintal e Canteiros */}
            <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Quintal & Canteiros</h3>
                <Trees className="h-4 w-4 text-emerald-700" />
              </div>
              <div className="mt-2 text-lg font-bold text-emerald-900 tabular-nums">
                Grama/Quintal: {t.landscapingGrassM2.toFixed(2)} m²
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Canteiros: {t.landscapingGardenBedM2.toFixed(2)} m²
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Use a planta 2D para desenhar novas áreas de calçada, deck ou canteiros e atualizar esta conta.
              </p>
            </div>
          </>
        )}
      </div>

      {/* Tabela por Cômodo / Zona */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Detalhamento por Ambiente (Piso, Teto e Rodapé)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Ambiente</th>
                <th className="px-3 py-2.5 font-semibold">Tipo</th>
                <th className="px-3 py-2.5 font-semibold text-right">Piso Líq.</th>
                <th className="px-3 py-2.5 font-semibold text-right">Caixas</th>
                <th className="px-3 py-2.5 font-semibold text-right">Teto</th>
                <th className="px-3 py-2.5 font-semibold text-right">Perím.</th>
                <th className="px-3 py-2.5 font-semibold text-right">Desc. Portas</th>
                <th className="px-4 py-2.5 font-semibold text-right">Rodapé Líq.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {report.zones
                .filter((z) => filter === 'all' || z.environment === filter)
                .map((z) => (
                  <tr key={z.zoneId} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{z.name}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          z.environment === 'internal'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {z.environment === 'internal' ? 'Interno' : 'Externo'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{z.floorAreaM2.toFixed(2)} m²</td>
                    <td className="px-3 py-2.5 text-right">{z.floorBoxes > 0 ? z.floorBoxes : '—'}</td>
                    <td className="px-3 py-2.5 text-right">
                      {z.ceilingAreaM2 > 0 ? `${z.ceilingAreaM2.toFixed(2)} m²` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">{z.perimeterM.toFixed(2)} m</td>
                    <td className="px-3 py-2.5 text-right text-amber-700">
                      {z.baseboardDeductionM > 0 ? `-${z.baseboardDeductionM.toFixed(2)} m` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold">
                      {z.netBaseboardM > 0 ? `${z.netBaseboardM.toFixed(2)} m` : '—'}
                    </td>
                  </tr>
                ))}
              {report.zones.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    Nenhum ambiente cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabela Interativa de Muros Externos */}
      {(filter === 'all' || filter === 'external') && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-bold text-slate-900">
              Pintura dos Muros do Terreno (marque quais faces serão pintadas)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Trecho do Muro</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Comp. × Alt.</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Desc. Portões</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Área Líq. (1 face)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Face Interna (A)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">Face Externa (B)</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Total a Pintar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {report.perimeterWalls.map((row) => {
                  const wallObj = project.walls.find((w) => w.id === row.wallId);
                  return (
                    <tr key={row.wallId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{row.name}</td>
                      <td className="px-3 py-2.5 text-right">
                        {row.lengthM.toFixed(2)} × {row.heightM.toFixed(2)} m
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700">
                        {row.openingsDeductionM2 > 0 ? `-${row.openingsDeductionM2.toFixed(2)} m²` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right">{row.netSingleFaceM2.toFixed(2)} m²</td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.sideAPaintable}
                          onChange={(e) => {
                            if (!wallObj) return;
                            onUpdateWall(wallObj.id, (w) => ({
                              ...w,
                              sideA: { ...w.sideA, paintable: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.sideBPaintable}
                          onChange={(e) => {
                            if (!wallObj) return;
                            onUpdateWall(wallObj.id, (w) => ({
                              ...w,
                              sideB: { ...w.sideB, paintable: e.target.checked },
                            }));
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-emerald-800">
                        {row.totalPaintableAreaM2.toFixed(2)} m²
                      </td>
                    </tr>
                  );
                })}
                {report.perimeterWalls.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      Nenhum muro externo desenhado ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
