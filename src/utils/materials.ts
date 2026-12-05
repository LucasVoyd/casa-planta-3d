import type { MaterialSettings, ProjectData, Wall, Zone } from '../types/plan';
import {
  getOpeningMetrics,
  getWallVector,
  pointToSegmentDistance,
  polygonArea,
  polygonPerimeter,
  roundM,
} from './geometry';

export interface ZoneMaterialRow {
  zoneId: string;
  name: string;
  environment: 'internal' | 'external';
  category: string;
  floorAreaM2: number;
  floorAreaWithWasteM2: number;
  floorBoxes: number;
  ceilingAreaM2: number;
  perimeterM: number;
  baseboardDeductionM: number;
  netBaseboardM: number;
  baseboardWithWasteM: number;
  baseboardBars: number;
}

export interface WallMaterialRow {
  wallId: string;
  name: string;
  kind: Wall['kind'];
  lengthM: number;
  heightM: number;
  grossSingleFaceM2: number;
  openingsDeductionM2: number;
  netSingleFaceM2: number;
  sideAPaintable: boolean;
  sideBPaintable: boolean;
  totalPaintableAreaM2: number;
}

export interface MaterialsReport {
  zones: ZoneMaterialRow[];
  internalWalls: WallMaterialRow[];
  perimeterWalls: WallMaterialRow[];
  totals: {
    internalFloorM2: number;
    internalFloorWithWasteM2: number;
    internalFloorBoxes: number;
    externalPavedFloorM2: number;
    externalPavedFloorWithWasteM2: number;
    externalPavedBoxes: number;
    internalCeilingM2: number;
    externalCeilingM2: number;
    ceilingPaintLiters: number;
    ceilingPaintCans: number;
    baseboardNetM: number;
    baseboardWithWasteM: number;
    baseboardBars: number;
    internalWallPaintM2: number;
    internalWallPaintLiters: number;
    internalWallPaintCans: number;
    perimeterPaintM2: number;
    perimeterPaintLiters: number;
    perimeterPaintCans: number;
    landscapingGrassM2: number;
    landscapingGardenBedM2: number;
  };
}

/**
 * Calcula quantas aberturas com peitoril <= 1 cm encostam no contorno de uma zona
 * para descontar corretamente o rodapé (batente + guarnição incluídos).
 */
function computeZoneBaseboardDeduction(zone: Zone, walls: Wall[]): number {
  if (zone.baseboardExcluded || zone.points.length < 3) return 0;

  let deduction = 0;
  for (const wall of walls) {
    if (wall.kind === 'perimeter' || wall.openings.length === 0) continue;
    const { length, ux, uy, nx, ny } = getWallVector(wall);
    if (length < 1e-4) continue;

    for (const op of wall.openings) {
      const m = getOpeningMetrics(op);
      if (m.baseboardDeduction <= 0) continue;

      const centerOnAxis = {
        x: wall.start.x + ux * op.offset,
        y: wall.start.y + uy * op.offset,
      };
      // Verifica se uma das faces da abertura (offset ± thickness/2) está próxima a alguma aresta da zona
      const faceA = {
        x: centerOnAxis.x + nx * (wall.thickness / 2),
        y: centerOnAxis.y + ny * (wall.thickness / 2),
      };
      const faceB = {
        x: centerOnAxis.x - nx * (wall.thickness / 2),
        y: centerOnAxis.y - ny * (wall.thickness / 2),
      };

      let minDist = Infinity;
      for (let i = 0; i < zone.points.length; i++) {
        const a = zone.points[i];
        const b = zone.points[(i + 1) % zone.points.length];
        minDist = Math.min(
          minDist,
          pointToSegmentDistance(faceA, a, b),
          pointToSegmentDistance(faceB, a, b),
          pointToSegmentDistance(centerOnAxis, a, b)
        );
      }

      if (minDist <= wall.thickness + 0.12) {
        deduction += m.baseboardDeduction;
      }
    }
  }
  return deduction;
}

export function computeWallMaterialRow(wall: Wall): WallMaterialRow {
  const { length } = getWallVector(wall);
  const grossSingleFaceM2 = length * wall.height;

  let openingsDeductionM2 = 0;
  for (const op of wall.openings) {
    const m = getOpeningMetrics(op);
    openingsDeductionM2 += m.wallAreaDeduction;
  }

  const netSingleFaceM2 = Math.max(0, grossSingleFaceM2 - openingsDeductionM2);
  const faces = (wall.sideA.paintable ? 1 : 0) + (wall.sideB.paintable ? 1 : 0);
  const totalPaintableAreaM2 = netSingleFaceM2 * faces;

  return {
    wallId: wall.id,
    name: wall.name,
    kind: wall.kind,
    lengthM: roundM(length, 2),
    heightM: roundM(wall.height, 2),
    grossSingleFaceM2: roundM(grossSingleFaceM2, 2),
    openingsDeductionM2: roundM(openingsDeductionM2, 2),
    netSingleFaceM2: roundM(netSingleFaceM2, 2),
    sideAPaintable: wall.sideA.paintable,
    sideBPaintable: wall.sideB.paintable,
    totalPaintableAreaM2: roundM(totalPaintableAreaM2, 2),
  };
}

export function computeMaterialsReport(
  project: ProjectData,
  settings: MaterialSettings = project.materialSettings
): MaterialsReport {
  const wasteFloorFactor = 1 + Math.max(0, settings.floorWastePct) / 100;
  const wasteBaseboardFactor = 1 + Math.max(0, settings.baseboardWastePct) / 100;
  const boxArea = Math.max(0.1, settings.floorBoxAreaM2);
  const barLen = Math.max(0.2, settings.baseboardBarLengthM);

  const zones: ZoneMaterialRow[] = project.zones.map((z) => {
    const floorAreaM2 = polygonArea(z.points);
    const isPavedExternal =
      z.environment === 'external' && (z.category === 'porch' || z.category === 'walkway');
    const countsFloor = z.environment === 'internal' || isPavedExternal;
    const floorAreaWithWasteM2 = countsFloor ? floorAreaM2 * wasteFloorFactor : 0;
    const floorBoxes = countsFloor ? Math.ceil(floorAreaWithWasteM2 / boxArea) : 0;

    const perimeterM = polygonPerimeter(z.points);
    const baseboardDeductionM = computeZoneBaseboardDeduction(z, project.walls);
    const netBaseboardM =
      z.environment === 'internal' && !z.baseboardExcluded
        ? Math.max(0, perimeterM - baseboardDeductionM)
        : 0;
    const baseboardWithWasteM = netBaseboardM * wasteBaseboardFactor;
    const baseboardBars = netBaseboardM > 0 ? Math.ceil(baseboardWithWasteM / barLen) : 0;

    return {
      zoneId: z.id,
      name: z.name,
      environment: z.environment,
      category: z.category,
      floorAreaM2: roundM(floorAreaM2, 2),
      floorAreaWithWasteM2: roundM(floorAreaWithWasteM2, 2),
      floorBoxes,
      ceilingAreaM2: z.hasCeiling ? roundM(floorAreaM2, 2) : 0,
      perimeterM: roundM(perimeterM, 2),
      baseboardDeductionM: roundM(baseboardDeductionM, 2),
      netBaseboardM: roundM(netBaseboardM, 2),
      baseboardWithWasteM: roundM(baseboardWithWasteM, 2),
      baseboardBars,
    };
  });

  const internalWalls: WallMaterialRow[] = [];
  const perimeterWalls: WallMaterialRow[] = [];

  for (const w of project.walls) {
    const row = computeWallMaterialRow(w);
    if (w.kind === 'perimeter') {
      perimeterWalls.push(row);
    } else {
      internalWalls.push(row);
    }
  }

  let internalFloorM2 = 0;
  let internalFloorWithWasteM2 = 0;
  let externalPavedFloorM2 = 0;
  let externalPavedFloorWithWasteM2 = 0;
  let internalCeilingM2 = 0;
  let externalCeilingM2 = 0;
  let baseboardNetM = 0;
  let baseboardWithWasteM = 0;
  let landscapingGrassM2 = 0;
  let landscapingGardenBedM2 = 0;

  for (const r of zones) {
    if (r.environment === 'internal') {
      internalFloorM2 += r.floorAreaM2;
      internalFloorWithWasteM2 += r.floorAreaWithWasteM2;
      internalCeilingM2 += r.ceilingAreaM2;
      baseboardNetM += r.netBaseboardM;
      baseboardWithWasteM += r.baseboardWithWasteM;
    } else {
      if (r.category === 'porch' || r.category === 'walkway') {
        externalPavedFloorM2 += r.floorAreaM2;
        externalPavedFloorWithWasteM2 += r.floorAreaWithWasteM2;
      }
      if (r.category === 'yard') {
        landscapingGrassM2 += r.floorAreaM2;
      }
      if (r.category === 'garden-bed') {
        landscapingGardenBedM2 += r.floorAreaM2;
      }
      externalCeilingM2 += r.ceilingAreaM2;
    }
  }

  const internalFloorBoxes =
    internalFloorWithWasteM2 > 0 ? Math.ceil(internalFloorWithWasteM2 / boxArea) : 0;
  const externalPavedBoxes =
    externalPavedFloorWithWasteM2 > 0 ? Math.ceil(externalPavedFloorWithWasteM2 / boxArea) : 0;
  const baseboardBars = baseboardWithWasteM > 0 ? Math.ceil(baseboardWithWasteM / barLen) : 0;

  const totalCeilingM2 = internalCeilingM2 + externalCeilingM2;
  const ceilingPaintLiters =
    (totalCeilingM2 * Math.max(1, settings.paintCoats)) /
    Math.max(1, settings.paintCoverageM2PerLiter);
  const ceilingPaintCans =
    ceilingPaintLiters > 0 ? Math.ceil(ceilingPaintLiters / Math.max(0.5, settings.paintCanLiters)) : 0;

  const internalWallPaintM2 = internalWalls.reduce((acc, w) => acc + w.totalPaintableAreaM2, 0);
  const internalWallPaintLiters =
    (internalWallPaintM2 * Math.max(1, settings.wallPaintCoats)) /
    Math.max(1, settings.wallPaintCoverageM2PerLiter);
  const internalWallPaintCans =
    internalWallPaintLiters > 0
      ? Math.ceil(internalWallPaintLiters / Math.max(0.5, settings.wallPaintCanLiters))
      : 0;

  const perimeterPaintM2 = perimeterWalls.reduce((acc, w) => acc + w.totalPaintableAreaM2, 0);
  const perimeterPaintLiters =
    (perimeterPaintM2 * Math.max(1, settings.perimeterPaintCoats)) /
    Math.max(1, settings.perimeterPaintCoverageM2PerLiter);
  const perimeterPaintCans =
    perimeterPaintLiters > 0
      ? Math.ceil(perimeterPaintLiters / Math.max(0.5, settings.perimeterPaintCanLiters))
      : 0;

  return {
    zones,
    internalWalls,
    perimeterWalls,
    totals: {
      internalFloorM2: roundM(internalFloorM2, 2),
      internalFloorWithWasteM2: roundM(internalFloorWithWasteM2, 2),
      internalFloorBoxes,
      externalPavedFloorM2: roundM(externalPavedFloorM2, 2),
      externalPavedFloorWithWasteM2: roundM(externalPavedFloorWithWasteM2, 2),
      externalPavedBoxes,
      internalCeilingM2: roundM(internalCeilingM2, 2),
      externalCeilingM2: roundM(externalCeilingM2, 2),
      ceilingPaintLiters: roundM(ceilingPaintLiters, 1),
      ceilingPaintCans,
      baseboardNetM: roundM(baseboardNetM, 2),
      baseboardWithWasteM: roundM(baseboardWithWasteM, 2),
      baseboardBars,
      internalWallPaintM2: roundM(internalWallPaintM2, 2),
      internalWallPaintLiters: roundM(internalWallPaintLiters, 1),
      internalWallPaintCans,
      perimeterPaintM2: roundM(perimeterPaintM2, 2),
      perimeterPaintLiters: roundM(perimeterPaintLiters, 1),
      perimeterPaintCans,
      landscapingGrassM2: roundM(landscapingGrassM2, 2),
      landscapingGardenBedM2: roundM(landscapingGardenBedM2, 2),
    },
  };
}

export function formatShoppingListText(
  projectName: string,
  report: MaterialsReport,
  settings: MaterialSettings
): string {
  const t = report.totals;
  const lines = [
    `*Lista de Reforma — ${projectName}*`,
    ``,
    `*Piso Interno:* ${t.internalFloorM2.toFixed(2)} m² líquidos → ${t.internalFloorWithWasteM2.toFixed(2)} m² (+${settings.floorWastePct}% perda) = *${t.internalFloorBoxes} caixas* (${settings.floorBoxAreaM2} m²/cx)`,
    `*Piso Externo (Varanda/Calçada):* ${t.externalPavedFloorM2.toFixed(2)} m² → *${t.externalPavedBoxes} caixas*`,
    `*Rodapé Interno (descontando portas+alisar):* ${t.baseboardNetM.toFixed(2)} m → ${t.baseboardWithWasteM.toFixed(2)} m (+${settings.baseboardWastePct}%) = *${t.baseboardBars} barras* de ${settings.baseboardBarLengthM} m`,
    `*Teto / Forro:* ${t.internalCeilingM2.toFixed(2)} m² interno + ${t.externalCeilingM2.toFixed(2)} m² varanda → *${t.ceilingPaintLiters.toFixed(1)} L* (${t.ceilingPaintCans} latas de ${settings.paintCanLiters} L)`,
    `*Tinta Paredes Internas (descontando vãos):* ${t.internalWallPaintM2.toFixed(2)} m² → *${t.internalWallPaintLiters.toFixed(1)} L* (${t.internalWallPaintCans} latas de ${settings.wallPaintCanLiters} L, ${settings.wallPaintCoats} demãos)`,
    `*Tinta Muros Externos (faces marcadas):* ${t.perimeterPaintM2.toFixed(2)} m² → *${t.perimeterPaintLiters.toFixed(1)} L* (${t.perimeterPaintCans} latas de ${settings.perimeterPaintCanLiters} L, ${settings.perimeterPaintCoats} demãos)`,
  ];
  return lines.join('\n');
}
