import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Calculator,
  Download,
  FilePlus2,
  Grid,
  Redo2,
  Search,
  SlidersHorizontal,
  Undo2,
  Upload,
} from 'lucide-react';
import { FloorPlan2D } from './components/FloorPlan2D';
import { HouseView3D } from './components/HouseView3D';
import { InspectorPanel } from './components/InspectorPanel';
import { MaterialsCalculator } from './components/MaterialsCalculator';
import { PhotoRectifierModal } from './components/PhotoRectifierModal';
import { QuickLookupView } from './components/QuickLookupView';
import { WizardsModal, type WizardMode } from './components/WizardsModal';
import {
  createEmptyProject,
  type ActiveTab,
  type MaterialSettings,
  type PhotoPin,
  type Point2D,
  type ProjectData,
  type SatelliteUnderlay,
  type SavedMeasurement,
  type SelectionTarget,
  type Tool2D,
  type Wall,
  type WallKind,
  type Zone,
} from './types/plan';
import {
  mergeOverlappingWalls,
  moveWallWithConnections,
  offsetPolygonInward,
  roundM,
  uid,
  weldNearbyWallCorners,
} from './utils/geometry';
import { createSampleHouseProject } from './utils/sampleProject';
import {
  clearAllStorage,
  exportProjectBundle,
  loadAllMediaFromDB,
  loadProjectFromDB,
  parseProjectBundle,
  saveMediaToDB,
  saveProjectToDB,
} from './utils/storage';

export default function App() {
  const [project, setProject] = useState<ProjectData>(() => createEmptyProject());
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  const [activeTab, setActiveTab] = useState<ActiveTab>('2d');
  const [tool, setTool] = useState<Tool2D>('select');
  const [keepConnected, setKeepConnected] = useState(true);
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [wizardMode, setWizardMode] = useState<WizardMode>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const [photoModal, setPhotoModal] = useState<{ wallId: string; side: 'A' | 'B' } | null>(null);

  // Undo/Redo history
  const historyPastRef = useRef<ProjectData[]>([]);
  const historyFutureRef = useRef<ProjectData[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Carrega dados salvos do IndexedDB (ou inicia livre se vazio)
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [savedProj, savedMedia] = await Promise.all([
        loadProjectFromDB(),
        loadAllMediaFromDB(),
      ]);
      if (!mounted) return;
      if (savedProj) setProject(savedProj);
      if (savedMedia) setMediaMap(savedMedia);
      setHydrated(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Auto-save em IndexedDB após hidratação
  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      try {
        await saveProjectToDB({ ...project, updatedAt: new Date().toISOString() });
        setSaveStatus('saved');
      } catch {
        setSaveStatus('saved');
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [project, hydrated]);

  const commitProject = useCallback(
    (
      updater: (prev: ProjectData) => ProjectData,
      recordUndo = true,
      explicitSnapshotForUndo?: ProjectData
    ) => {
      setProject((prev) => {
        const next = updater(prev);
        if (next === prev && !explicitSnapshotForUndo) return prev;
        if (recordUndo) {
          historyPastRef.current = [
            ...historyPastRef.current.slice(-29),
            explicitSnapshotForUndo ?? prev,
          ];
          historyFutureRef.current = [];
          setCanUndo(true);
          setCanRedo(false);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    const past = historyPastRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    historyPastRef.current = past.slice(0, -1);
    setProject((curr) => {
      historyFutureRef.current = [curr, ...historyFutureRef.current];
      return previous;
    });
    setCanUndo(historyPastRef.current.length > 0);
    setCanRedo(true);
  }, []);

  const handleRedo = useCallback(() => {
    const future = historyFutureRef.current;
    if (future.length === 0) return;
    const next = future[0];
    historyFutureRef.current = future.slice(1);
    setProject((curr) => {
      historyPastRef.current = [...historyPastRef.current, curr];
      return next;
    });
    setCanUndo(true);
    setCanRedo(historyFutureRef.current.length > 0);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      const isEditingText =
        activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === 'Escape') {
        if (tool !== 'select') {
          setTool('select');
        } else {
          setSelection(null);
        }
        return;
      }

      if (isEditingText) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        if (selection.type === 'wall') {
          e.preventDefault();
          commitProject((p) => ({ ...p, walls: p.walls.filter((w) => w.id !== selection.id) }));
          setSelection(null);
        } else if (selection.type === 'item') {
          e.preventDefault();
          commitProject((p) => ({ ...p, items: p.items.filter((it) => it.id !== selection.id) }));
          setSelection(null);
        } else if (selection.type === 'pin') {
          e.preventDefault();
          commitProject((p) => ({ ...p, photoPins: p.photoPins.filter((pn) => pn.id !== selection.id) }));
          setSelection(null);
        } else if (selection.type === 'measurement') {
          e.preventDefault();
          commitProject((p) => ({
            ...p,
            measurements: p.measurements.filter((m) => m.id !== selection.id),
          }));
          setSelection(null);
        }
        return;
      }

      if (
        selection &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const step = e.shiftKey ? 0.1 : e.altKey ? 0.001 : 0.01;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

        if (selection.type === 'wall') {
          e.preventDefault();
          commitProject((p) => {
            const patch = moveWallWithConnections(p, selection.id, { x: dx, y: dy }, keepConnected);
            return { ...p, walls: patch.walls, zones: patch.zones };
          });
        } else if (selection.type === 'item') {
          e.preventDefault();
          commitProject((p) => ({
            ...p,
            items: p.items.map((it) =>
              it.id === selection.id
                ? { ...it, x: roundM(it.x + dx, 4), y: roundM(it.y + dy, 4) }
                : it
            ),
          }));
        } else if (selection.type === 'satellite' && !project.satellite.locked) {
          e.preventDefault();
          commitProject((p) => ({
            ...p,
            satellite: {
              ...p.satellite,
              offsetX: roundM(p.satellite.offsetX + dx, 4),
              offsetY: roundM(p.satellite.offsetY + dy, 4),
            },
          }));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, tool, selection, keepConnected, project.satellite.locked, commitProject]);

  const saveMedia = useCallback(async (id: string, dataUrl: string) => {
    setMediaMap((prev) => ({ ...prev, [id]: dataUrl }));
    await saveMediaToDB(id, dataUrl).catch(() => {});
  }, []);

  const handleSelect = (sel: SelectionTarget) => {
    setSelection(sel);
    if (sel) setMobileInspectorOpen(true);
  };

  const handleExport = () => {
    const json = exportProjectBundle(project, mediaMap);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'minha-casa'}.casa3d.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { project: importedProj, media } = parseProjectBundle(text);
      for (const [id, dataUrl] of Object.entries(media)) {
        await saveMediaToDB(id, dataUrl);
      }
      setMediaMap((prev) => ({ ...prev, ...media }));
      commitProject(() => importedProj);
      setSelection(null);
      setActiveTab('2d');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao importar projeto.');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetEmpty = async () => {
    if (!window.confirm('Limpar tudo e iniciar um projeto em branco? (Exporte o .json antes se quiser guardar)')) {
      return;
    }
    await clearAllStorage().catch(() => {});
    setMediaMap({});
    historyPastRef.current = [];
    historyFutureRef.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setSelection(null);
    setProject(createEmptyProject());
  };

  // Sugestão de origem X/Y para novos cômodos sem sobrepor o existente
  const suggestedOrigin = (() => {
    const intZones = project.zones.filter((z) => z.environment === 'internal');
    if (intZones.length === 0) {
      return { x: 2, y: 2 };
    }
    let maxX = 0;
    let minY = Infinity;
    for (const z of intZones) {
      for (const p of z.points) {
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
      }
    }
    return { x: roundM(maxX + project.defaults.wallThickness, 2), y: roundM(minY, 2) };
  })();

  const photoModalWall = photoModal
    ? project.walls.find((w) => w.id === photoModal.wallId) ?? null
    : null;
  const photoModalInitialRaw = (() => {
    if (!photoModal || !photoModalWall) return null;
    const face = photoModal.side === 'A' ? photoModalWall.sideA : photoModalWall.sideB;
    const id = face.photoRawId ?? face.photoTextureId;
    return id ? mediaMap[id] ?? null : null;
  })();

  const handleApplyTopology = useCallback(
    (walls: Wall[], zones: Zone[], recordUndo: boolean, snapshotForUndo?: ProjectData) => {
      commitProject((p) => ({ ...p, walls, zones }), recordUndo, snapshotForUndo);
    },
    [commitProject]
  );

  const handleWeldCorners = useCallback(() => {
    commitProject((p) => {
      const res = weldNearbyWallCorners(p, 0.35);
      return { ...p, walls: res.walls, zones: res.zones };
    });
  }, [commitProject]);

  const handleCompleteClosedLoop = useCallback(
    (points: Point2D[], kind: WallKind) => {
      if (points.length < 3) return;
      commitProject((p) => {
        const res = weldNearbyWallCorners(p, 0.08);
        if (kind === 'perimeter') {
          return { ...p, walls: res.walls, zones: res.zones };
        }
        if (kind === 'wall') {
          const innerPts = offsetPolygonInward(points, p.defaults.wallThickness / 2).map((pt) => ({
            x: roundM(pt.x, 4),
            y: roundM(pt.y, 4),
          }));
          const newZone: Zone = {
            id: uid('zone'),
            name: `Cômodo ${p.zones.filter((z) => z.environment === 'internal').length + 1}`,
            environment: 'internal',
            category: 'other',
            points: innerPts,
            floorColor: '#F1F5F9',
            floorTexture: 'ceramic',
            hasCeiling: true,
            ceilingHeight: p.defaults.wallHeight,
            baseboardExcluded: false,
          };
          return { ...p, walls: res.walls, zones: [...res.zones, newZone] };
        }
        return { ...p, walls: res.walls };
      });
    },
    [commitProject]
  );

  const renderInspector = (isMobile: boolean) => (
    <InspectorPanel
      project={project}
      selection={selection}
      mediaMap={mediaMap}
      keepConnected={keepConnected}
      onUpdateWall={(wallId, updater) =>
        commitProject((p) => ({
          ...p,
          walls: p.walls.map((w) => (w.id === wallId ? updater(w) : w)),
        }))
      }
      onApplyTopology={(walls, zones, recordUndo) => handleApplyTopology(walls, zones, recordUndo)}
      onWeldCorners={handleWeldCorners}
      onDeleteWall={(wallId) => {
        commitProject((p) => ({ ...p, walls: p.walls.filter((w) => w.id !== wallId) }));
        setSelection(null);
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onUpdateZone={(zoneId, updater) =>
        commitProject((p) => ({
          ...p,
          zones: p.zones.map((z) => (z.id === zoneId ? updater(z) : z)),
        }))
      }
      onDeleteZone={(zoneId) => {
        commitProject((p) => ({ ...p, zones: p.zones.filter((z) => z.id !== zoneId) }));
        setSelection(null);
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onUpdateItem={(itemId, updater) =>
        commitProject((p) => ({
          ...p,
          items: p.items.map((it) => (it.id === itemId ? updater(it) : it)),
        }))
      }
      onDeleteItem={(itemId) => {
        commitProject((p) => ({ ...p, items: p.items.filter((it) => it.id !== itemId) }));
        setSelection(null);
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onUpdateMeasurement={(id, updater) =>
        commitProject((p) => ({
          ...p,
          measurements: p.measurements.map((m) => (m.id === id ? updater(m) : m)),
        }))
      }
      onDeleteMeasurement={(id) => {
        commitProject((p) => ({
          ...p,
          measurements: p.measurements.filter((m) => m.id !== id),
        }));
        setSelection(null);
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onDeletePin={(pinId) => {
        commitProject((p) => ({ ...p, photoPins: p.photoPins.filter((pn) => pn.id !== pinId) }));
        setSelection(null);
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onUpdateSatellite={async (patch: Partial<SatelliteUnderlay>, newMediaDataUrl?: string) => {
        if (newMediaDataUrl) {
          const mId = uid('sat');
          await saveMedia(mId, newMediaDataUrl);
          commitProject((p) => ({
            ...p,
            satellite: { ...p.satellite, ...patch, mediaId: mId },
          }));
        } else {
          commitProject((p) => ({
            ...p,
            satellite: { ...p.satellite, ...patch },
          }));
        }
      }}
      onStartCalibrateSatellite={() => {
        setTool('calibrate-satellite');
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onStartAlignSatellite={() => {
        setTool('align-satellite');
        if (isMobile) setMobileInspectorOpen(false);
      }}
      onOpenPhotoRectifier={(wallId, side) => setPhotoModal({ wallId, side })}
      onClearSelection={() => {
        if (isMobile) setMobileInspectorOpen(false);
        else setSelection(null);
      }}
    />
  );

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-900">
      <input
        ref={importFileRef}
        type="file"
        accept=".json,.casa3d.json"
        className="hidden"
        onChange={handleImport}
      />

      {/* Topbar */}
      <header className="no-print flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 shadow-2xs">
        <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-initial">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-800 text-xs font-extrabold text-white">
            C3D
          </div>
          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={project.name}
              onChange={(e) => commitProject((p) => ({ ...p, name: e.target.value }), false)}
              className="w-full truncate rounded border border-transparent px-1 text-sm font-bold text-slate-900 hover:border-slate-200 focus:border-sky-500 focus:outline-none sm:w-56"
            />
            <div className="px-1 text-[10px] text-slate-500">
              {saveStatus === 'saving' ? 'Salvando...' : 'Salvo localmente (offline)'}
            </div>
          </div>
        </div>

        {/* Navegação Desktop */}
        <nav className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 md:flex">
          {(
            [
              { id: '2d', label: 'Planta 2D', icon: Grid },
              { id: '3d', label: '3D Casa', icon: Box },
              { id: 'lookup', label: 'Consulta Rápida', icon: Search },
              { id: 'materials', label: 'Materiais', icon: Calculator },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active ? 'bg-white text-sky-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Ações rápidas */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={handleUndo}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
            title="Desfazer (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={handleRedo}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
            title="Refazer (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Exportar projeto + fotos (.json)"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Exportar</span>
          </button>
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Importar projeto (.json)"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Importar</span>
          </button>
          <button
            type="button"
            onClick={handleResetEmpty}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
            title="Novo projeto livre"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Limpar</span>
          </button>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="relative flex flex-1 overflow-hidden">
        {activeTab === '2d' && (
          <>
            <div className="relative flex-1 overflow-hidden">
              <FloorPlan2D
                project={project}
                mediaMap={mediaMap}
                tool={tool}
                selection={selection}
                keepConnected={keepConnected}
                onToggleKeepConnected={() => setKeepConnected((v) => !v)}
                onSelectTool={setTool}
                onSelect={handleSelect}
                onAddWall={(w) => {
                  commitProject((p) => ({ ...p, walls: [...p.walls, w] }));
                  setSelection({ type: 'wall', id: w.id });
                }}
                onCompleteClosedLoop={handleCompleteClosedLoop}
                onApplyTopology={handleApplyTopology}
                onUpdateItem={(itemId, updater, recordUndo = true) =>
                  commitProject(
                    (p) => ({
                      ...p,
                      items: p.items.map((it) => (it.id === itemId ? updater(it) : it)),
                    }),
                    recordUndo
                  )
                }
                onUpdateSatellite={(patch, recordUndo = true) =>
                  commitProject(
                    (p) => ({
                      ...p,
                      satellite: { ...p.satellite, ...patch },
                    }),
                    recordUndo
                  )
                }
                onSaveMeasurement={(m: SavedMeasurement) => {
                  commitProject((p) => ({ ...p, measurements: [...p.measurements, m] }));
                  setTool('select');
                }}
                onAddPhotoPin={async (pin: PhotoPin, dataUrl: string) => {
                  await saveMedia(pin.mediaId, dataUrl);
                  commitProject((p) => ({ ...p, photoPins: [...p.photoPins, pin] }));
                  setSelection({ type: 'pin', id: pin.id });
                }}
                onCalibrateSatellite={(spanWorldM, realMeters) => {
                  if (spanWorldM <= 0 || realMeters <= 0) return;
                  const factor = realMeters / spanWorldM;
                  commitProject((p) => ({
                    ...p,
                    satellite: {
                      ...p.satellite,
                      widthM: roundM(p.satellite.widthM * factor, 2),
                      heightM: roundM(p.satellite.heightM * factor, 2),
                    },
                  }));
                }}
                onAlignSatelliteByAngle={(deltaDeg) => {
                  commitProject((p) => ({
                    ...p,
                    satellite: {
                      ...p.satellite,
                      rotationDeg: roundM(p.satellite.rotationDeg + deltaDeg, 2),
                    },
                  }));
                }}
                onOpenWizard={(m) => setWizardMode(m)}
                onLoadSample={() => {
                  commitProject(() => createSampleHouseProject());
                  setSelection(null);
                }}
              />

              {/* Botão flutuante para abrir Inspetor no Mobile */}
              {selection && !mobileInspectorOpen && (
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen(true)}
                  className="no-print absolute bottom-20 right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-sky-700 px-4 py-2.5 text-xs font-semibold text-white shadow-lg md:hidden"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Editar Selecionado
                </button>
              )}
            </div>

            {/* Sidebar Desktop */}
            <aside className="no-print hidden w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white md:block">
              {renderInspector(false)}
            </aside>

            {/* Bottom Sheet Mobile */}
            {mobileInspectorOpen && (
              <div className="no-print fixed inset-x-0 bottom-16 z-30 max-h-[62vh] overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl md:hidden">
                <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2">
                  <span className="text-xs font-bold text-slate-700">Propriedades</span>
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
                  >
                    Fechar
                  </button>
                </div>
                {renderInspector(true)}
              </div>
            )}
          </>
        )}

        {activeTab === '3d' && <HouseView3D project={project} mediaMap={mediaMap} />}

        {activeTab === 'lookup' && (
          <div className="flex-1 overflow-y-auto">
            <QuickLookupView
              project={project}
              mediaMap={mediaMap}
              onInsertItem={(item) => {
                commitProject((p) => ({ ...p, items: [...p.items, item] }));
                setSelection({ type: 'item', id: item.id });
                setActiveTab('2d');
              }}
              onUpdateMeasurement={(id, updater) =>
                commitProject((p) => ({
                  ...p,
                  measurements: p.measurements.map((m) => (m.id === id ? updater(m) : m)),
                }))
              }
              onDeleteMeasurement={(id) =>
                commitProject((p) => ({
                  ...p,
                  measurements: p.measurements.filter((m) => m.id !== id),
                }))
              }
              onSelectTargetAndSwitch2D={(t) => {
                setSelection(t);
                setActiveTab('2d');
              }}
            />
          </div>
        )}

        {activeTab === 'materials' && (
          <div className="print-only-full flex-1 overflow-y-auto">
            <MaterialsCalculator
              project={project}
              onUpdateSettings={(patch: Partial<MaterialSettings>) =>
                commitProject((p) => ({
                  ...p,
                  materialSettings: { ...p.materialSettings, ...patch },
                }))
              }
              onUpdateWall={(wallId, updater) =>
                commitProject((p) => ({
                  ...p,
                  walls: p.walls.map((w) => (w.id === wallId ? updater(w) : w)),
                }))
              }
            />
          </div>
        )}
      </main>

      {/* Bottom Bar Mobile (alvos >= 44px) */}
      <nav className="no-print grid shrink-0 grid-cols-4 border-t border-slate-200 bg-white md:hidden">
        {(
          [
            { id: '2d', label: 'Planta 2D', icon: Grid },
            { id: '3d', label: '3D Casa', icon: Box },
            { id: 'lookup', label: 'Consulta', icon: Search },
            { id: 'materials', label: 'Materiais', icon: Calculator },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                active ? 'text-sky-800 bg-sky-50/70' : 'text-slate-600'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modais */}
      <WizardsModal
        mode={wizardMode}
        defaultWallThickness={project.defaults.wallThickness}
        defaultPerimeterThickness={project.defaults.perimeterThickness}
        defaultWallHeight={project.defaults.wallHeight}
        defaultPerimeterHeight={project.defaults.perimeterHeight}
        suggestedOriginX={suggestedOrigin.x}
        suggestedOriginY={suggestedOrigin.y}
        onClose={() => setWizardMode(null)}
        onCreateStructure={(res, mergeOverlaps) => {
          commitProject((p) => ({
            ...p,
            walls: mergeOverlaps
              ? mergeOverlappingWalls(p.walls, res.walls)
              : [...p.walls, ...res.walls],
            zones: [...p.zones, res.zone],
          }));
          setSelection({ type: 'zone', id: res.zone.id });
        }}
        onInsertItem={(item) => {
          commitProject((p) => ({ ...p, items: [...p.items, item] }));
          setSelection({ type: 'item', id: item.id });
        }}
      />

      <PhotoRectifierModal
        isOpen={Boolean(photoModal)}
        wall={photoModalWall}
        side={photoModal?.side ?? 'A'}
        initialRawDataUrl={photoModalInitialRaw}
        onClose={() => setPhotoModal(null)}
        onApply={async (rawDataUrl, rectifiedDataUrl, quad: [Point2D, Point2D, Point2D, Point2D]) => {
          if (!photoModal) return;
          const rawId = uid('raw');
          const texId = uid('tex');
          await Promise.all([saveMedia(rawId, rawDataUrl), saveMedia(texId, rectifiedDataUrl)]);
          commitProject((p) => ({
            ...p,
            walls: p.walls.map((w) => {
              if (w.id !== photoModal.wallId) return w;
              const sideKey = photoModal.side === 'A' ? 'sideA' : 'sideB';
              return {
                ...w,
                [sideKey]: {
                  ...w[sideKey],
                  photoRawId: rawId,
                  photoTextureId: texId,
                  photoQuad: quad,
                },
              };
            }),
          }));
        }}
      />
    </div>
  );
}
