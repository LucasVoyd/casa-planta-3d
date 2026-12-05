import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../types/plan';
import {
  buildPolygonFromAzimuths,
  computeBuildingAudit,
  computeItemClearances,
  createPolygonLotStructure,
  createRectStructure,
  dist2D,
  extractClosedWallLoop,
  getItemPolygon,
  getOpeningMetrics,
  moveConnectedVertex,
  moveWallWithConnections,
  parseAzimuthDeg,
  polygonArea,
  polygonPerimeter,
  uid,
  weldNearbyWallCorners,
} from '../geometry';
import { applyHomography, computeHomography } from '../homography';
import { computeMaterialsReport } from '../materials';

describe('Matemática Construtiva: Interno vs Externo e Espessura de Muro', () => {
  it('cria cômodo medido por dentro garantindo vão útil exato e dimensão externa +2*espessura', () => {
    const res = createRectStructure({
      name: 'Suíte 1',
      width: 3.5,
      depth: 4.0,
      measuredMode: 'internal',
      wallThickness: 0.15,
      wallHeight: 2.8,
      wallKind: 'wall',
      originX: 0,
      originY: 0,
      environment: 'internal',
      category: 'bedroom',
      floorColor: '#FEF3C7',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    });

    expect(res.internalWidth).toBeCloseTo(3.5, 4);
    expect(res.internalDepth).toBeCloseTo(4.0, 4);
    expect(res.externalWidth).toBeCloseTo(3.8, 4);
    expect(res.externalDepth).toBeCloseTo(4.3, 4);
    expect(polygonArea(res.zone.points)).toBeCloseTo(14.0, 3);
    expect(polygonPerimeter(res.zone.points)).toBeCloseTo(15.0, 3);
  });

  it('cria terreno ~550 m² medido por fora (satélite) descontando muros de 15 cm para dentro', () => {
    const lot = createRectStructure({
      name: 'Terreno 550m²',
      width: 15.0,
      depth: 36.67,
      measuredMode: 'external',
      wallThickness: 0.15,
      wallHeight: 2.2,
      wallKind: 'perimeter',
      originX: 0,
      originY: 0,
      environment: 'external',
      category: 'yard',
      floorColor: '#86EFAC',
      hasCeiling: false,
      ceilingHeight: 2.8,
      baseboardExcluded: true,
    });

    expect(lot.externalWidth).toBeCloseTo(15.0, 4);
    expect(lot.externalDepth).toBeCloseTo(36.67, 4);
    expect(lot.internalWidth).toBeCloseTo(14.7, 4);
    expect(lot.internalDepth).toBeCloseTo(36.37, 4);

    const project = createEmptyProject();
    project.walls = lot.walls;
    project.zones = [lot.zone];

    const audit = computeBuildingAudit(project);
    expect(audit.lotExternalAreaM2).toBeCloseTo(550.05, 1);
    expect(audit.lotInternalAreaM2).toBeCloseTo(14.7 * 36.37, 1);
    expect(audit.lotInternalAreaM2).toBeLessThan(audit.lotExternalAreaM2);
  });
});

describe('Aberturas: Batente, Guarnição e Descontos de Parede/Rodapé', () => {
  it('desconta folha + batente + guarnição no rodapé de porta, mas não em janela com peitoril', () => {
    const doorMetrics = getOpeningMetrics({
      id: 'd1',
      name: 'Porta Sala',
      type: 'door',
      offset: 2,
      leafWidth: 0.8,
      height: 2.1,
      sillHeight: 0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'A',
      hingeSide: 'start',
      openAngleDeg: 90,
    });

    expect(doorMetrics.structuralWidth).toBeCloseTo(0.87, 4);
    expect(doorMetrics.structuralHeight).toBeCloseTo(2.135, 4);
    expect(doorMetrics.trimTotalWidth).toBeCloseTo(0.99, 4);
    expect(doorMetrics.baseboardDeduction).toBeCloseTo(0.99, 4);
    expect(doorMetrics.wallAreaDeduction).toBeCloseTo(0.87 * 2.135, 4);

    const windowMetrics = getOpeningMetrics({
      id: 'w1',
      name: 'Janela Quarto',
      type: 'window',
      offset: 2,
      leafWidth: 1.4,
      height: 1.1,
      sillHeight: 1.0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'A',
      hingeSide: 'start',
      openAngleDeg: 0,
    });

    expect(windowMetrics.structuralWidth).toBeCloseTo(1.47, 4);
    expect(windowMetrics.baseboardDeduction).toBe(0);
    expect(windowMetrics.wallAreaDeduction).toBeCloseTo(1.47 * 1.135, 4);
  });
});

describe('Móveis em L, Colisões e Arco de Porta', () => {
  it('gera polígono exato de 6 vértices para Sofá em L e detecta invasão no arco da porta', () => {
    const room = createRectStructure({
      name: 'Sala',
      width: 4.5,
      depth: 5.0,
      measuredMode: 'internal',
      wallThickness: 0.15,
      wallHeight: 2.8,
      wallKind: 'wall',
      originX: 0,
      originY: 0,
      environment: 'internal',
      category: 'kitchen-living',
      floorColor: '#F1F5F9',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    });

    // Porta na parede Sul (index 2: x 4.575 -> -0.075, y = 5.075; em sentido horário sideA aponta para dentro!)
    room.walls[2].openings.push({
      id: uid('op'),
      name: 'Porta da Frente',
      type: 'door',
      offset: 2.25,
      leafWidth: 1.0,
      height: 2.1,
      sillHeight: 0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'A',
      hingeSide: 'start',
      openAngleDeg: 90,
    });

    const project = createEmptyProject();
    project.walls = room.walls;
    project.zones = [room.zone];

    const sofa = {
      id: 'sofa-1',
      name: 'Sofá em L',
      environment: 'internal' as const,
      category: 'sofa-l' as const,
      shape: 'l-shape' as const,
      x: 2.2,
      y: 4.15, // bem perto da porta frontal para invadir o arco de giro
      rotationDeg: 0,
      width: 2.4,
      depth: 1.6,
      height: 0.85,
      elevation: 0,
      lArmDepth: 0.85,
      lSideWidth: 0.9,
      lCorner: 'tl' as const,
      color: '#64748B',
    };

    const poly = getItemPolygon(sofa);
    expect(poly).toHaveLength(6);

    const clearance = computeItemClearances(sofa, project);
    expect(clearance.status).toBe('collision');
    expect(clearance.warnings.some((w) => w.includes('Porta da Frente'))).toBe(true);
  });
});

describe('Homografia 4 Cantos (Fotos Reais na Parede 3D)', () => {
  it('mapeia exatamente 4 pontos em perspectiva para retângulo plano com erro < 1e-4', () => {
    const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 120, y: 80 },
      { x: 880, y: 140 },
      { x: 920, y: 540 },
      { x: 90, y: 500 },
    ];
    const dst: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 500 },
      { x: 0, y: 500 },
    ];

    const H = computeHomography(src, dst);
    for (let i = 0; i < 4; i++) {
      const mapped = applyHomography(H, src[i]);
      expect(mapped.x).toBeCloseTo(dst[i].x, 4);
      expect(mapped.y).toBeCloseTo(dst[i].y, 4);
    }
  });
});

describe('Calculadora de Materiais (Interno vs Externo)', () => {
  it('calcula piso em caixas, rodapé descontando porta+alisar e faces de muro independentes', () => {
    const room = createRectStructure({
      name: 'Sala',
      width: 4.0,
      depth: 5.0,
      measuredMode: 'internal',
      wallThickness: 0.15,
      wallHeight: 2.8,
      wallKind: 'wall',
      originX: 0,
      originY: 0,
      environment: 'internal',
      category: 'kitchen-living',
      floorColor: '#F1F5F9',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    });
    room.walls[0].openings.push({
      id: 'op1',
      name: 'Porta',
      type: 'door',
      offset: 2.0,
      leafWidth: 0.8,
      height: 2.1,
      sillHeight: 0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'B',
      hingeSide: 'start',
      openAngleDeg: 90,
    });

    const project = createEmptyProject();
    project.walls = room.walls;
    project.zones = [room.zone];

    // Muro externo de 10 m x 2 m pintável apenas na face interna (sideB)
    project.walls.push({
      id: 'm1',
      name: 'Muro Frente',
      kind: 'perimeter',
      start: { x: 0, y: 10 },
      end: { x: 10, y: 10 },
      thickness: 0.15,
      height: 2.0,
      sideA: { color: '#CBD5E1', paintable: false },
      sideB: { color: '#F1F5F9', paintable: true },
      openings: [],
    });

    const report = computeMaterialsReport(project);
    // Piso 20 m² + 10% = 22 m² -> com caixa de 2.0 m² = 11 caixas
    expect(report.totals.internalFloorM2).toBeCloseTo(20.0, 2);
    expect(report.totals.internalFloorBoxes).toBe(11);

    // Rodapé: perímetro 18m - (0.8 + 2*0.035 + 2*0.06 = 0.99m) = 17.01m
    expect(report.totals.baseboardNetM).toBeCloseTo(17.01, 2);

    // Muro externo: apenas 1 face pintável -> 10 * 2 = 20 m²
    expect(report.totals.perimeterPaintM2).toBeCloseTo(20.0, 2);
  });
});

describe('Topografia (Azimutes) e Topologia Conectada de Quinas', () => {
  it('converte azimutes reais e gera lote topográfico de ~507,82 m² com auditoria precisa mesmo inclinado', () => {
    expect(parseAzimuthDeg(`116°19'31"`)).toBeCloseTo(116.32527, 4);

    const pts = buildPolygonFromAzimuths([
      { label: 'M1-M2', distanceM: 12.2, azimuth: `116°19'31"` },
      { label: 'M2-M3', distanceM: 42.5, azimuth: `201°28'13"` },
      { label: 'M3-M4', distanceM: 13.46, azimuth: `310°45'35"` },
      { label: 'M4-M1', distanceM: 39.09, azimuth: `22°16'26"` },
    ]);

    const lot = createPolygonLotStructure({
      name: 'Lote Real',
      externalPoints: pts,
      wallThickness: 0.15,
      wallHeight: 2.2,
      alignLongestEdgeVertical: false,
    });

    expect(lot.externalAreaM2).toBeCloseTo(507.82, 0);
    expect(lot.internalAreaM2).toBeLessThan(lot.externalAreaM2);

    const project = createEmptyProject();
    project.walls = lot.walls;
    project.zones = [lot.zone];

    const audit = computeBuildingAudit(project);
    // Mesmo inclinado a ~22°, a auditoria via Shoelace deve cravar ~507,82 m² (e não o bounding box!)
    expect(audit.lotExternalAreaM2).toBeCloseTo(507.82, 0);
    expect(audit.lotInternalAreaM2).toBeCloseTo(lot.internalAreaM2, 1);
  });

  it('move vértice conectado e parede inteira mantendo todas as quinas unidas', () => {
    const lot = createRectStructure({
      name: 'Terreno',
      width: 10,
      depth: 20,
      measuredMode: 'external',
      wallThickness: 0.15,
      wallHeight: 2.2,
      wallKind: 'perimeter',
      originX: 0,
      originY: 0,
      environment: 'external',
      category: 'yard',
      floorColor: '#86EFAC',
      hasCeiling: false,
      ceilingHeight: 2.8,
      baseboardExcluded: true,
    });

    const project = createEmptyProject();
    project.walls = lot.walls;
    project.zones = [lot.zone];

    // Move quina Norte-Leste (walls[0].end e walls[1].start)
    const oldCorner = { ...project.walls[0].end };
    const newCorner = { x: oldCorner.x + 1.5, y: oldCorner.y - 0.5 };
    const patch1 = moveConnectedVertex(project, oldCorner, newCorner, true, project.walls[0].id, 'end');
    expect(dist2D(patch1.walls[0].end, patch1.walls[1].start)).toBeLessThan(1e-6);

    // Move parede Sul inteira para baixo (+2m em Y)
    const patch2 = moveWallWithConnections(
      { walls: patch1.walls, zones: patch1.zones },
      patch1.walls[2].id,
      { x: 0, y: 2 },
      true
    );
    expect(dist2D(patch2.walls[1].end, patch2.walls[2].start)).toBeLessThan(1e-6);
    expect(dist2D(patch2.walls[2].end, patch2.walls[3].start)).toBeLessThan(1e-6);
  });

  it('solda quinas próximas com pequenas frestas e extrai polígono fechado de muros', () => {
    const project = createEmptyProject();
    project.walls = [
      {
        id: 'w1',
        name: 'M1',
        kind: 'perimeter',
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
        thickness: 0.15,
        height: 2.2,
        sideA: { color: '#fff', paintable: true },
        sideB: { color: '#ccc', paintable: true },
        openings: [],
      },
      {
        id: 'w2',
        name: 'M2',
        kind: 'perimeter',
        start: { x: 10.12, y: 0.08 },
        end: { x: 10, y: 15 },
        thickness: 0.15,
        height: 2.2,
        sideA: { color: '#fff', paintable: true },
        sideB: { color: '#ccc', paintable: true },
        openings: [],
      },
      {
        id: 'w3',
        name: 'M3',
        kind: 'perimeter',
        start: { x: 9.9, y: 15.05 },
        end: { x: 0, y: 15 },
        thickness: 0.15,
        height: 2.2,
        sideA: { color: '#fff', paintable: true },
        sideB: { color: '#ccc', paintable: true },
        openings: [],
      },
      {
        id: 'w4',
        name: 'M4',
        kind: 'perimeter',
        start: { x: 0.05, y: 14.9 },
        end: { x: -0.05, y: 0.05 },
        thickness: 0.15,
        height: 2.2,
        sideA: { color: '#fff', paintable: true },
        sideB: { color: '#ccc', paintable: true },
        openings: [],
      },
    ];

    const welded = weldNearbyWallCorners(project, 0.35);
    expect(welded.weldedCount).toBeGreaterThanOrEqual(4);
    const loop = extractClosedWallLoop(welded.walls, 0.05);
    expect(loop).not.toBeNull();
    expect(loop).toHaveLength(4);
    expect(welded.zones).toHaveLength(1);
  });
});
