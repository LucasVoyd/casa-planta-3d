import type {
  BuildingAudit,
  ClearanceDirection,
  ItemClearanceResult,
  Opening,
  OpeningMetrics,
  Point2D,
  ProjectData,
  SceneItem,
  Wall,
  WallKind,
  Zone,
  ZoneCategory,
} from '../types/plan';

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function roundM(val: number, decimals = 3): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

export function formatM(val: number, decimals = 2): string {
  return `${val.toFixed(decimals).replace('.', ',')} m`;
}

export function formatCmOrM(valM: number): string {
  if (Math.abs(valM) < 1) {
    return `${Math.round(valM * 100)} cm`;
  }
  return `${valM.toFixed(2).replace('.', ',')} m`;
}

export function getWallVector(wall: Wall): {
  length: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
} {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) {
    return { length: 0, ux: 1, uy: 0, nx: 0, ny: 1 };
  }
  const ux = dx / length;
  const uy = dy / length;
  // Normal à esquerda do vetor (start -> end) no plano 2D (x direita, y baixo)
  const nx = -uy;
  const ny = ux;
  return { length, ux, uy, nx, ny };
}

/**
 * Retorna os 4 vértices do retângulo real da parede considerando sua espessura.
 */
export function getWallPolygon(wall: Wall): Point2D[] {
  const { ux, uy, nx, ny, length } = getWallVector(wall);
  if (length < 1e-6) {
    return [wall.start, wall.start, wall.start, wall.start];
  }
  const halfT = wall.thickness / 2;
  // Pequeno estendimento para quinas se encontrarem visualmente sem frestas
  const ext = 0;
  const sx = wall.start.x - ux * ext;
  const sy = wall.start.y - uy * ext;
  const ex = wall.end.x + ux * ext;
  const ey = wall.end.y + uy * ext;

  return [
    { x: sx + nx * halfT, y: sy + ny * halfT },
    { x: ex + nx * halfT, y: ey + ny * halfT },
    { x: ex - nx * halfT, y: ey - ny * halfT },
    { x: sx - nx * halfT, y: sy - ny * halfT },
  ];
}

/**
 * Métricas construtivas reais de uma abertura:
 * - largura estrutural = folha + 2 * batente (exceto passagem/arco sem batente)
 * - altura estrutural = altura útil + batente superior (exceto passagem/portão sem batente superior)
 * - largura total de guarnição = largura estrutural + 2 * alisar
 * - desconto de rodapé = largura com guarnição quando peitoril === 0
 */
export function getOpeningMetrics(opening: Opening): OpeningMetrics {
  const hasFrame = opening.type !== 'archway';
  const hasTopFrame = opening.type !== 'archway' && opening.type !== 'gate';
  const hasTrim = opening.type !== 'archway' && opening.type !== 'gate';

  const frame = hasFrame ? Math.max(0, opening.frameThickness) : 0;
  const trim = hasTrim ? Math.max(0, opening.trimWidth) : 0;

  const structuralWidth = Math.max(0.05, opening.leafWidth + 2 * frame);
  const structuralHeight = Math.max(0.05, opening.height + (hasTopFrame ? frame : 0));
  const trimTotalWidth = structuralWidth + 2 * trim;
  const wallAreaDeduction = structuralWidth * structuralHeight;
  const baseboardDeduction = opening.sillHeight <= 0.01 ? trimTotalWidth : 0;

  return {
    structuralWidth,
    structuralHeight,
    trimTotalWidth,
    wallAreaDeduction,
    baseboardDeduction,
  };
}

/**
 * Calcula polígono 2D aproximando o setor circular do arco de giro de porta/portão.
 */
export function getDoorSwingPolygon(
  wall: Wall,
  opening: Opening,
  steps = 12
): Point2D[] | null {
  if (opening.type !== 'door' && opening.type !== 'gate') return null;
  const { length, ux, uy, nx, ny } = getWallVector(wall);
  if (length < 1e-6) return null;

  const metrics = getOpeningMetrics(opening);
  const halfStruct = metrics.structuralWidth / 2;
  const halfT = wall.thickness / 2;
  const sideSign = opening.swingSide === 'A' ? 1 : -1;

  // Ponto da dobradiça na face da parede correspondente ao lado de abertura
  const hingeAlong =
    opening.hingeSide === 'start'
      ? opening.offset - opening.leafWidth / 2
      : opening.offset + opening.leafWidth / 2;

  const latchDir = opening.hingeSide === 'start' ? 1 : -1;

  const hinge: Point2D = {
    x: wall.start.x + ux * hingeAlong + nx * sideSign * halfT,
    y: wall.start.y + uy * hingeAlong + ny * sideSign * halfT,
  };

  // Ângulo inicial (porta fechada ao longo da parede) e ângulo aberto
  const closedVec: Point2D = { x: ux * latchDir, y: uy * latchDir };
  const openVec: Point2D = { x: nx * sideSign, y: ny * sideSign };
  const maxRad = (Math.min(180, Math.max(15, opening.openAngleDeg || 90)) * Math.PI) / 180;
  const radius = Math.max(0.2, opening.leafWidth);

  const pts: Point2D[] = [hinge];
  for (let i = 0; i <= steps; i++) {
    const theta = (maxRad * i) / steps;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    pts.push({
      x: hinge.x + (closedVec.x * c + openVec.x * s) * radius,
      y: hinge.y + (closedVec.y * c + openVec.y * s) * radius,
    });
  }

  // Garante também cobertura do vão da folha se halfStruct diferir ligeiramente
  void halfStruct;
  return pts;
}

/**
 * Calcula área de um polígono 2D pela fórmula de Shoelace.
 */
export function polygonArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    sum += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

export function polygonPerimeter(points: Point2D[]): number {
  if (points.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    sum += dist2D(points[i], points[j]);
  }
  return sum;
}

export function polygonCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

export function pointInPolygon(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function rotatePointAround(p: Point2D, center: Point2D, angleDeg: number): Point2D {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
  };
}

/**
 * Retorna polígono exato no mundo 2D para qualquer SceneItem:
 * - 'rect': 4 vértices
 * - 'l-shape': 6 vértices exatos respeitando width, depth, lArmDepth, lSideWidth e lCorner
 * - 'circle': polígono de 16 vértices
 */
export function getItemPolygon(item: SceneItem): Point2D[] {
  const hw = item.width / 2;
  const hd = item.depth / 2;
  const cx = item.x;
  const cy = item.y;

  let localPts: Point2D[];

  if (item.shape === 'circle') {
    const rx = hw;
    const ry = hd;
    localPts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      localPts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
    }
  } else if (item.shape === 'l-shape') {
    const armD = Math.min(Math.max(0.25, item.lArmDepth ?? item.depth * 0.45), item.depth - 0.1);
    const sideW = Math.min(Math.max(0.25, item.lSideWidth ?? item.width * 0.42), item.width - 0.1);
    const corner = item.lCorner ?? 'tl';

    // Base canonica: 'tl' -> braço principal no topo (y = -hd .. -hd+armD), chaise na esquerda (x = -hw .. -hw+sideW)
    const basePts: Point2D[] = [
      { x: -hw, y: -hd },
      { x: hw, y: -hd },
      { x: hw, y: -hd + armD },
      { x: -hw + sideW, y: -hd + armD },
      { x: -hw + sideW, y: hd },
      { x: -hw, y: hd },
    ];

    const flipX = corner === 'tr' || corner === 'br' ? -1 : 1;
    const flipY = corner === 'bl' || corner === 'br' ? -1 : 1;
    localPts = basePts.map((pt) => ({ x: pt.x * flipX, y: pt.y * flipY }));
    if (flipX * flipY < 0) {
      localPts.reverse();
    }
  } else {
    localPts = [
      { x: -hw, y: -hd },
      { x: hw, y: -hd },
      { x: hw, y: hd },
      { x: -hw, y: hd },
    ];
  }

  const rad = (item.rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  return localPts.map((p) => ({
    x: cx + p.x * c - p.y * s,
    y: cy + p.x * s + p.y * c,
  }));
}

function segmentsIntersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);

  const d1 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
  const d2 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);
  const d3 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
  const d4 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  void ccw;
  return false;
}

export function polygonsOverlap(polyA: Point2D[], polyB: Point2D[]): boolean {
  for (const p of polyA) {
    if (pointInPolygon(p, polyB)) return true;
  }
  for (const p of polyB) {
    if (pointInPolygon(p, polyA)) return true;
  }
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function raySegmentDistance(
  origin: Point2D,
  dir: Point2D,
  a: Point2D,
  b: Point2D
): number | null {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const denom = dir.x * vy - dir.y * vx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = a.x - origin.x;
  const qpy = a.y - origin.y;
  const t = (qpx * vy - qpy * vx) / denom;
  const u = (qpx * dir.y - qpy * dir.x) / denom;
  if (t >= -1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
    return Math.max(0, t);
  }
  return null;
}

function getBoundingBox(pts: Point2D[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Calcula folgas livres (N, S, L, O) do móvel selecionado até paredes (com espessura real)
 * e outros móveis, além de detectar colisões contra paredes, móveis e arcos de giro de portas.
 */
export function computeItemClearances(
  item: SceneItem,
  project: ProjectData
): ItemClearanceResult {
  const itemPoly = getItemPolygon(item);
  const warnings: string[] = [];
  let hasCollision = false;

  // 1. Verificar colisão com paredes (com espessura real)
  for (const wall of project.walls) {
    const wPoly = getWallPolygon(wall);
    if (polygonsOverlap(itemPoly, wPoly)) {
      hasCollision = true;
      warnings.push(`Encostando/invadindo parede "${wall.name}"`);
    }
    // 2. Verificar invasão no arco de abertura de portas/portões
    for (const op of wall.openings) {
      const swingPoly = getDoorSwingPolygon(wall, op);
      if (swingPoly && polygonsOverlap(itemPoly, swingPoly)) {
        hasCollision = true;
        warnings.push(`Invade arco de giro: "${op.name}"`);
      }
    }
  }

  // 3. Verificar colisão com outros móveis (mesmo ambiente ou interseção direta)
  for (const other of project.items) {
    if (other.id === item.id) continue;
    if (other.category === 'pillar' && item.category === 'pillar') continue;
    const otherPoly = getItemPolygon(other);
    if (polygonsOverlap(itemPoly, otherPoly)) {
      hasCollision = true;
      warnings.push(`Sobreposto a "${other.name}"`);
    }
  }

  // 4. Raycast nas 4 direções globais partindo das bordas do bounding box do item
  const bb = getBoundingBox(itemPoly);
  const cx = (bb.minX + bb.maxX) / 2;
  const cy = (bb.minY + bb.maxY) / 2;

  const raySpecs: Array<{
    direction: 'north' | 'south' | 'east' | 'west';
    label: string;
    origin: Point2D;
    dir: Point2D;
  }> = [
    { direction: 'north', label: 'Cima (N)', origin: { x: cx, y: bb.minY }, dir: { x: 0, y: -1 } },
    { direction: 'south', label: 'Baixo (S)', origin: { x: cx, y: bb.maxY }, dir: { x: 0, y: 1 } },
    { direction: 'west', label: 'Esquerda (O)', origin: { x: bb.minX, y: cy }, dir: { x: -1, y: 0 } },
    { direction: 'east', label: 'Direita (L)', origin: { x: bb.maxX, y: cy }, dir: { x: 1, y: 0 } },
  ];

  // Obstáculos com polígonos e nomes
  const obstacles: Array<{ name: string; poly: Point2D[] }> = [];
  for (const w of project.walls) {
    obstacles.push({ name: w.name, poly: getWallPolygon(w) });
  }
  for (const other of project.items) {
    if (other.id === item.id) continue;
    if (other.environment !== item.environment) continue;
    obstacles.push({ name: other.name, poly: getItemPolygon(other) });
  }

  const directions: ClearanceDirection[] = raySpecs.map((spec) => {
    let bestDist: number | null = null;
    let bestName: string | null = null;

    for (const obs of obstacles) {
      for (let i = 0; i < obs.poly.length; i++) {
        const a = obs.poly[i];
        const b = obs.poly[(i + 1) % obs.poly.length];
        const d = raySegmentDistance(spec.origin, spec.dir, a, b);
        if (d !== null && d <= 20 && (bestDist === null || d < bestDist)) {
          bestDist = d;
          bestName = obs.name;
        }
      }
    }

    const to: Point2D =
      bestDist !== null
        ? {
            x: spec.origin.x + spec.dir.x * bestDist,
            y: spec.origin.y + spec.dir.y * bestDist,
          }
        : spec.origin;

    return {
      direction: spec.direction,
      label: spec.label,
      distanceM: bestDist !== null ? roundM(bestDist, 3) : null,
      targetName: bestName,
      from: spec.origin,
      to,
    };
  });

  const nonNullDists = directions
    .map((d) => ({ d: d.distanceM, target: d.targetName }))
    .filter((v): v is { d: number; target: string | null } => v.d !== null);

  const minClearanceM =
    nonNullDists.length > 0 ? Math.min(...nonNullDists.map((v) => v.d)) : null;

  // Verifica passagem apertada (< 60 cm mas > 2 cm)
  let tightFound = false;
  for (const dir of directions) {
    if (dir.distanceM !== null && dir.distanceM > 0.02 && dir.distanceM < 0.6) {
      tightFound = true;
      warnings.push(
        `Passagem de ${Math.round(dir.distanceM * 100)} cm até "${dir.targetName ?? 'obstáculo'}" (ideal ≥ 60 cm)`
      );
    }
  }

  const status: 'ok' | 'tight' | 'collision' = hasCollision
    ? 'collision'
    : tightFound
      ? 'tight'
      : 'ok';

  return { status, minClearanceM, directions, warnings };
}

export interface RectStructureInput {
  name: string;
  width: number; // m
  depth: number; // m
  measuredMode: 'internal' | 'external';
  wallThickness: number; // m (ex: 0.15)
  wallHeight: number; // m
  wallKind: WallKind;
  originX: number; // top-left corner (internal corner if 'internal', external corner if 'external')
  originY: number;
  environment: 'internal' | 'external';
  category: ZoneCategory;
  floorColor: string;
  hasCeiling: boolean;
  ceilingHeight: number;
  baseboardExcluded: boolean;
}

/**
 * Cria geometria exata de um cômodo ou perímetro retangular.
 * - Se measuredMode === 'internal': o vão útil livre interno tem exatamente width × depth;
 *   os eixos das paredes ficam deslocados t/2 para fora, e a medida externa fica (width + 2t) × (depth + 2t).
 * - Se measuredMode === 'external': a face externa total tem exatamente width × depth;
 *   os eixos das paredes ficam deslocados t/2 para dentro, e a área útil interna fica (width - 2t) × (depth - 2t).
 */
export function createRectStructure(input: RectStructureInput): {
  walls: Wall[];
  zone: Zone;
  internalWidth: number;
  internalDepth: number;
  externalWidth: number;
  externalDepth: number;
} {
  const t = Math.max(0.05, input.wallThickness);
  const halfT = t / 2;

  const internalWidth =
    input.measuredMode === 'internal' ? input.width : Math.max(0.2, input.width - 2 * t);
  const internalDepth =
    input.measuredMode === 'internal' ? input.depth : Math.max(0.2, input.depth - 2 * t);
  const externalWidth =
    input.measuredMode === 'external' ? input.width : input.width + 2 * t;
  const externalDepth =
    input.measuredMode === 'external' ? input.depth : input.depth + 2 * t;

  // Coordenadas das faces internas da zona útil
  const innerX0 =
    input.measuredMode === 'internal' ? input.originX : input.originX + t;
  const innerY0 =
    input.measuredMode === 'internal' ? input.originY : input.originY + t;
  const innerX1 = innerX0 + internalWidth;
  const innerY1 = innerY0 + internalDepth;

  // Eixos das 4 paredes (sentido horário para que sideA seja sempre para fora e sideB para dentro, ou consistente)
  const cx0 = innerX0 - halfT;
  const cy0 = innerY0 - halfT;
  const cx1 = innerX1 + halfT;
  const cy1 = innerY1 + halfT;

  const zoneId = uid('zone');
  const defaultColor = input.wallKind === 'perimeter' ? '#E2E8F0' : '#F8FAFC';

  const makeWall = (suffix: string, start: Point2D, end: Point2D): Wall => ({
    id: uid('wall'),
    name: `${input.name} — ${suffix}`,
    kind: input.wallKind,
    start,
    end,
    thickness: t,
    height: input.wallHeight,
    sideA: { color: defaultColor, paintable: true },
    sideB: { color: defaultColor, paintable: true },
    openings: [],
    zoneId,
  });

  // Sentido horário em 2D (X direita, Y baixo): com n = (-uy, ux), sideA aponta para DENTRO e sideB para FORA!
  const walls: Wall[] = [
    makeWall('Norte (Fundo/Cima)', { x: cx0, y: cy0 }, { x: cx1, y: cy0 }),
    makeWall('Leste (Direita)', { x: cx1, y: cy0 }, { x: cx1, y: cy1 }),
    makeWall('Sul (Frente/Baixo)', { x: cx1, y: cy1 }, { x: cx0, y: cy1 }),
    makeWall('Oeste (Esquerda)', { x: cx0, y: cy1 }, { x: cx0, y: cy0 }),
  ];

  const zone: Zone = {
    id: zoneId,
    name: input.name,
    environment: input.environment,
    category: input.category,
    points: [
      { x: roundM(innerX0), y: roundM(innerY0) },
      { x: roundM(innerX1), y: roundM(innerY0) },
      { x: roundM(innerX1), y: roundM(innerY1) },
      { x: roundM(innerX0), y: roundM(innerY1) },
    ],
    floorColor: input.floorColor,
    floorTexture: input.environment === 'external' ? 'grass' : 'ceramic',
    hasCeiling: input.hasCeiling,
    ceilingHeight: input.ceilingHeight,
    baseboardExcluded: input.baseboardExcluded,
  };

  return {
    walls,
    zone,
    internalWidth: roundM(internalWidth),
    internalDepth: roundM(internalDepth),
    externalWidth: roundM(externalWidth),
    externalDepth: roundM(externalDepth),
  };
}

/**
 * Remove paredes duplicadas exatamente colineares/sobrepostas ao acoplar cômodos,
 * preservando a parede existente (e suas aberturas).
 */
export function mergeOverlappingWalls(existing: Wall[], incoming: Wall[], tol = 0.04): Wall[] {
  const result = [...existing];
  for (const cand of incoming) {
    const duplicate = result.some((w) => {
      const sameDir =
        dist2D(w.start, cand.start) <= tol && dist2D(w.end, cand.end) <= tol;
      const revDir =
        dist2D(w.start, cand.end) <= tol && dist2D(w.end, cand.start) <= tol;
      return sameDir || revDir;
    });
    if (!duplicate) {
      result.push(cand);
    }
  }
  return result;
}

/**
 * Calcula auditoria completa do terreno (externo vs. interno descontando muros)
 * e da casa construída (bounding box externo das paredes internas vs. soma das áreas úteis internas).
 */
export function computeBuildingAudit(project: ProjectData): BuildingAudit {
  const perimeterWalls = project.walls.filter((w) => w.kind === 'perimeter');
  const houseWalls = project.walls.filter((w) => w.kind !== 'perimeter');

  let lotExternalWidthM = 0;
  let lotExternalDepthM = 0;
  let lotInternalWidthM = 0;
  let lotInternalDepthM = 0;
  let lotExternalAreaM2 = 0;
  let lotInternalAreaM2 = 0;

  if (perimeterWalls.length > 0) {
    let minExX = Infinity;
    let minExY = Infinity;
    let maxExX = -Infinity;
    let maxExY = -Infinity;
    let maxT = 0;
    for (const w of perimeterWalls) {
      maxT = Math.max(maxT, w.thickness);
      for (const p of getWallPolygon(w)) {
        if (p.x < minExX) minExX = p.x;
        if (p.y < minExY) minExY = p.y;
        if (p.x > maxExX) maxExX = p.x;
        if (p.y > maxExY) maxExY = p.y;
      }
    }
    lotExternalWidthM = Math.max(0, maxExX - minExX);
    lotExternalDepthM = Math.max(0, maxExY - minExY);
    lotExternalAreaM2 = lotExternalWidthM * lotExternalDepthM;

    lotInternalWidthM = Math.max(0, lotExternalWidthM - 2 * maxT);
    lotInternalDepthM = Math.max(0, lotExternalDepthM - 2 * maxT);
    lotInternalAreaM2 = lotInternalWidthM * lotInternalDepthM;
  }

  let houseExternalFootprintWidthM = 0;
  let houseExternalFootprintDepthM = 0;
  let houseExternalBoundingAreaM2 = 0;

  if (houseWalls.length > 0) {
    let minHX = Infinity;
    let minHY = Infinity;
    let maxHX = -Infinity;
    let maxHY = -Infinity;
    for (const w of houseWalls) {
      for (const p of getWallPolygon(w)) {
        if (p.x < minHX) minHX = p.x;
        if (p.y < minHY) minHY = p.y;
        if (p.x > maxHX) maxHX = p.x;
        if (p.y > maxHY) maxHY = p.y;
      }
    }
    houseExternalFootprintWidthM = Math.max(0, maxHX - minHX);
    houseExternalFootprintDepthM = Math.max(0, maxHY - minHY);
    houseExternalBoundingAreaM2 = houseExternalFootprintWidthM * houseExternalFootprintDepthM;
  }

  let internalRoomsAreaM2 = 0;
  let externalZonesAreaM2 = 0;
  for (const z of project.zones) {
    const area = polygonArea(z.points);
    if (z.environment === 'internal') {
      internalRoomsAreaM2 += area;
    } else if (z.category !== 'yard') {
      externalZonesAreaM2 += area;
    }
  }

  let wallFootprintAreaM2 = 0;
  for (const w of houseWalls) {
    wallFootprintAreaM2 += getWallVector(w).length * w.thickness;
  }

  return {
    lotExternalAreaM2: roundM(lotExternalAreaM2, 2),
    lotInternalAreaM2: roundM(lotInternalAreaM2, 2),
    lotExternalWidthM: roundM(lotExternalWidthM, 2),
    lotExternalDepthM: roundM(lotExternalDepthM, 2),
    lotInternalWidthM: roundM(lotInternalWidthM, 2),
    lotInternalDepthM: roundM(lotInternalDepthM, 2),
    houseExternalFootprintWidthM: roundM(houseExternalFootprintWidthM, 2),
    houseExternalFootprintDepthM: roundM(houseExternalFootprintDepthM, 2),
    houseExternalBoundingAreaM2: roundM(houseExternalBoundingAreaM2, 2),
    internalRoomsAreaM2: roundM(internalRoomsAreaM2, 2),
    externalZonesAreaM2: roundM(externalZonesAreaM2, 2),
    wallFootprintAreaM2: roundM(wallFootprintAreaM2, 2),
  };
}

/**
 * Converte distância de uma abertura em uma parede para referência de face interna ou eixo.
 */
export function snapValue(val: number, step = 0.05): number {
  return Math.round(val / step) * step;
}

/**
 * Retorna pontos importantes para snap de trena e desenho 2D:
 * cantos das paredes (eixo e faces externas/internas), batentes de aberturas e cantos de móveis.
 */
export function collectSnapPoints(project: ProjectData): Point2D[] {
  const pts: Point2D[] = [];
  for (const w of project.walls) {
    pts.push(w.start, w.end);
    for (const p of getWallPolygon(w)) {
      pts.push(p);
    }
    const { ux, uy, nx, ny } = getWallVector(w);
    const halfT = w.thickness / 2;
    for (const op of w.openings) {
      const m = getOpeningMetrics(op);
      const halfTrim = m.trimTotalWidth / 2;
      for (const offset of [op.offset - halfTrim, op.offset + halfTrim]) {
        pts.push({
          x: w.start.x + ux * offset + nx * halfT,
          y: w.start.y + uy * offset + ny * halfT,
        });
        pts.push({
          x: w.start.x + ux * offset - nx * halfT,
          y: w.start.y + uy * offset - ny * halfT,
        });
      }
    }
  }
  for (const item of project.items) {
    for (const p of getItemPolygon(item)) {
      pts.push(p);
    }
  }
  return pts;
}

export function findNearestSnapPoint(
  cursor: Point2D,
  snapPoints: Point2D[],
  maxDistM = 0.25
): Point2D | null {
  let best: Point2D | null = null;
  let bestDist = maxDistM;
  for (const p of snapPoints) {
    const d = dist2D(cursor, p);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/**
 * Calcula distância mínima de um ponto até um segmento AB (para associar paredes a zonas).
 */
export function pointToSegmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return dist2D(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
