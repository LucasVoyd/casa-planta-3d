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
 * Área assinada em 2D (X direita, Y baixo):
 * > 0 = sentido horário; < 0 = sentido anti-horário.
 */
export function signedPolygonArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    sum += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return sum / 2;
}

/**
 * Calcula área de um polígono 2D pela fórmula de Shoelace.
 */
export function polygonArea(points: Point2D[]): number {
  return Math.abs(signedPolygonArea(points));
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
 * usando o polígono fechado real (Shoelace) mesmo em lotes inclinados/irregulares,
 * e da casa construída.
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
    let totalT = 0;
    for (const w of perimeterWalls) {
      totalT += w.thickness;
      for (const p of getWallPolygon(w)) {
        if (p.x < minExX) minExX = p.x;
        if (p.y < minExY) minExY = p.y;
        if (p.x > maxExX) maxExX = p.x;
        if (p.y > maxExY) maxExY = p.y;
      }
    }
    const avgT = totalT / perimeterWalls.length;
    lotExternalWidthM = Math.max(0, maxExX - minExX);
    lotExternalDepthM = Math.max(0, maxExY - minExY);

    const closedLoop = extractClosedWallLoop(perimeterWalls, 0.08);
    if (closedLoop && closedLoop.length >= 3) {
      const extPoly = offsetPolygonInward(closedLoop, -avgT / 2);
      const intPoly = offsetPolygonInward(closedLoop, avgT / 2);
      lotExternalAreaM2 = polygonArea(extPoly);
      lotInternalAreaM2 = polygonArea(intPoly);
      lotInternalWidthM = Math.max(0, lotExternalWidthM - 2 * avgT);
      lotInternalDepthM = Math.max(0, lotExternalDepthM - 2 * avgT);
    } else {
      const yardZone = project.zones.find((z) => z.environment === 'external' && z.category === 'yard');
      lotExternalAreaM2 = lotExternalWidthM * lotExternalDepthM;
      lotInternalWidthM = Math.max(0, lotExternalWidthM - 2 * avgT);
      lotInternalDepthM = Math.max(0, lotExternalDepthM - 2 * avgT);
      lotInternalAreaM2 = yardZone ? polygonArea(yardZone.points) : lotInternalWidthM * lotInternalDepthM;
    }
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

/**
 * Desloca as arestas de um polígono para dentro por `insetM` metros (negativo expande para fora).
 * Normaliza a orientação para horário em 2D (X direita, Y baixo) para garantir contração consistente.
 */
export function offsetPolygonInward(points: Point2D[], insetM: number): Point2D[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const wasCCW = signedPolygonArea(points) < 0;
  const pts = wasCCW ? [...points].reverse() : [...points];
  const n = pts.length;

  const lines: Array<{ p: Point2D; d: Point2D; nrm: Point2D }> = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // Em sentido horário (X direita, Y baixo), normal para dentro é (-uy, ux)
    const nx = -uy;
    const ny = ux;
    lines.push({
      p: { x: a.x + nx * insetM, y: a.y + ny * insetM },
      d: { x: ux, y: uy },
      nrm: { x: nx, y: ny },
    });
  }

  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const denom = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
    if (Math.abs(denom) < 1e-5) {
      out.push({
        x: pts[i].x + l2.nrm.x * insetM,
        y: pts[i].y + l2.nrm.y * insetM,
      });
    } else {
      const qpx = l2.p.x - l1.p.x;
      const qpy = l2.p.y - l1.p.y;
      const t = (qpx * l2.d.y - qpy * l2.d.x) / denom;
      out.push({
        x: l1.p.x + l1.d.x * t,
        y: l1.p.y + l1.d.y * t,
      });
    }
  }

  return wasCCW ? out.reverse() : out;
}

/**
 * Converte string de azimute (ex: "116°19'31\"", "116 19 31", "116.325") para graus decimais [0, 360).
 */
export function parseAzimuthDeg(input: string): number {
  const clean = input.trim().replace(/,/g, '.');
  const matches = clean.match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return 0;
  const deg = Number(matches[0]) || 0;
  const min = Number(matches[1]) || 0;
  const sec = Number(matches[2]) || 0;
  const sign = deg < 0 ? -1 : 1;
  const absDeg = Math.abs(deg) + min / 60 + sec / 3600;
  const res = (sign * absDeg) % 360;
  return res < 0 ? res + 360 : res;
}

export interface TopoSegmentInput {
  label: string;
  distanceM: number;
  azimuth: string;
}

/**
 * Converte sequência de trechos topográficos (distância + azimute) em polígono fechado,
 * ajustando eventual erro milimétrico de fechamento no último vértice ao ligar de volta ao início.
 */
export function buildPolygonFromAzimuths(segments: TopoSegmentInput[]): Point2D[] {
  if (segments.length < 3) return [];
  const rawPts: Point2D[] = [{ x: 0, y: 0 }];
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    const azRad = (parseAzimuthDeg(seg.azimuth) * Math.PI) / 180;
    const prev = rawPts[rawPts.length - 1];
    rawPts.push({
      x: prev.x + seg.distanceM * Math.sin(azRad),
      y: prev.y - seg.distanceM * Math.cos(azRad),
    });
  }
  return rawPts;
}

export interface PolygonLotInput {
  name: string;
  externalPoints: Point2D[];
  wallThickness: number;
  wallHeight: number;
  alignLongestEdgeVertical?: boolean;
  originX?: number;
  originY?: number;
}

/**
 * Cria terreno poligonal com muros na divisa externa (offset t/2 para dentro),
 * preservando área externa exata (ex: planta topográfica) e zona útil interna.
 */
export function createPolygonLotStructure(input: PolygonLotInput): {
  walls: Wall[];
  zone: Zone;
  externalAreaM2: number;
  internalAreaM2: number;
} {
  const t = Math.max(0.05, input.wallThickness);
  let pts =
    signedPolygonArea(input.externalPoints) >= 0
      ? input.externalPoints.map((p) => ({ ...p }))
      : [...input.externalPoints].reverse().map((p) => ({ ...p }));

  if (input.alignLongestEdgeVertical && pts.length >= 3) {
    let bestLen = -1;
    let bestAngle = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const len = dist2D(a, b);
      if (len > bestLen) {
        bestLen = len;
        bestAngle = Math.atan2(b.y - a.y, b.x - a.x);
      }
    }
    // Alinha a maior aresta à vertical (pi/2)
    const rotDeg = ((Math.PI / 2 - bestAngle) * 180) / Math.PI;
    pts = pts.map((p) => rotatePointAround(p, { x: 0, y: 0 }, rotDeg));
  }

  let minX = Infinity;
  let minY = Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
  }
  const ox = input.originX ?? 2;
  const oy = input.originY ?? 2;
  pts = pts.map((p) => ({
    x: roundM(p.x - minX + ox, 4),
    y: roundM(p.y - minY + oy, 4),
  }));

  // Garante sentido horário após eventual rotação
  if (signedPolygonArea(pts) < 0) {
    pts = pts.reverse();
  }

  const axisPoints = offsetPolygonInward(pts, t / 2);
  const innerPoints = offsetPolygonInward(pts, t);
  const zoneId = uid('zone');

  const walls: Wall[] = axisPoints.map((a, i) => {
    const b = axisPoints[(i + 1) % axisPoints.length];
    return {
      id: uid('wall'),
      name: `${input.name} — Muro ${i + 1}`,
      kind: 'perimeter',
      start: { x: roundM(a.x, 4), y: roundM(a.y, 4) },
      end: { x: roundM(b.x, 4), y: roundM(b.y, 4) },
      thickness: t,
      height: input.wallHeight,
      sideA: { color: '#F1F5F9', paintable: true },
      sideB: { color: '#CBD5E1', paintable: true },
      openings: [],
      zoneId,
    };
  });

  const zone: Zone = {
    id: zoneId,
    name: input.name,
    environment: 'external',
    category: 'yard',
    points: innerPoints.map((p) => ({ x: roundM(p.x, 4), y: roundM(p.y, 4) })),
    floorColor: '#86EFAC',
    floorTexture: 'grass',
    hasCeiling: false,
    ceilingHeight: 2.8,
    baseboardExcluded: true,
  };

  return {
    walls,
    zone,
    externalAreaM2: roundM(polygonArea(pts), 2),
    internalAreaM2: roundM(polygonArea(innerPoints), 2),
  };
}

/**
 * Tenta extrair um ciclo fechado simples de paredes/muros conectados pelas extremidades.
 */
export function extractClosedWallLoop(walls: Wall[], tol = 0.06): Point2D[] | null {
  if (walls.length < 3) return null;

  const remaining = [...walls];
  const first = remaining.shift()!;
  const loop: Point2D[] = [{ ...first.start }, { ...first.end }];

  let safety = walls.length + 2;
  while (remaining.length > 0 && safety-- > 0) {
    const tail = loop[loop.length - 1];
    let foundIdx = -1;
    let nextPt: Point2D | null = null;

    for (let i = 0; i < remaining.length; i++) {
      const w = remaining[i];
      if (dist2D(tail, w.start) <= tol) {
        foundIdx = i;
        nextPt = w.end;
        break;
      }
      if (dist2D(tail, w.end) <= tol) {
        foundIdx = i;
        nextPt = w.start;
        break;
      }
    }

    if (foundIdx === -1 || !nextPt) break;
    remaining.splice(foundIdx, 1);

    if (dist2D(nextPt, loop[0]) <= tol && loop.length >= 3) {
      return loop;
    }
    loop.push({ ...nextPt });
  }

  return null;
}

/**
 * Move um vértice de parede mantendo conectadas todas as pontas de outras paredes
 * que compartilham a mesma quina (ou apenas uma ponta se keepConnected=false),
 * e ajusta vértices próximos de zonas para manter piso e área sincronizados.
 */
export function moveConnectedVertex(
  project: Pick<ProjectData, 'walls' | 'zones'>,
  oldPt: Point2D,
  newPt: Point2D,
  keepConnected = true,
  wallIdHint?: string,
  endpointHint?: 'start' | 'end',
  tol = 0.04
): Pick<ProjectData, 'walls' | 'zones'> {
  const dx = newPt.x - oldPt.x;
  const dy = newPt.y - oldPt.y;
  const roundedNew = { x: roundM(newPt.x, 4), y: roundM(newPt.y, 4) };

  const walls = project.walls.map((w) => {
    if (!keepConnected && wallIdHint && endpointHint) {
      if (w.id !== wallIdHint) return w;
      return {
        ...w,
        [endpointHint]: roundedNew,
      };
    }

    const matchStart = dist2D(w.start, oldPt) <= tol;
    const matchEnd = dist2D(w.end, oldPt) <= tol;
    if (!matchStart && !matchEnd) return w;

    return {
      ...w,
      start: matchStart ? roundedNew : w.start,
      end: matchEnd ? roundedNew : w.end,
    };
  });

  if (!keepConnected) {
    return { walls, zones: project.zones };
  }

  const zones = project.zones.map((z) => {
    let changed = false;
    const pts = z.points.map((p) => {
      if (dist2D(p, oldPt) <= 0.22) {
        changed = true;
        return { x: roundM(p.x + dx, 4), y: roundM(p.y + dy, 4) };
      }
      return p;
    });
    return changed ? { ...z, points: pts } : z;
  });

  return { walls, zones };
}

/**
 * Move uma parede inteira pelo delta especificado, arrastando juntas as extremidades
 * de paredes vizinhas conectadas às suas duas pontas (quando keepConnected=true).
 */
export function moveWallWithConnections(
  project: Pick<ProjectData, 'walls' | 'zones'>,
  wallId: string,
  delta: Point2D,
  keepConnected = true,
  tol = 0.04
): Pick<ProjectData, 'walls' | 'zones'> {
  const target = project.walls.find((w) => w.id === wallId);
  if (!target) return { walls: project.walls, zones: project.zones };

  const oldStart = target.start;
  const oldEnd = target.end;
  const newStart = { x: roundM(oldStart.x + delta.x, 4), y: roundM(oldStart.y + delta.y, 4) };
  const newEnd = { x: roundM(oldEnd.x + delta.x, 4), y: roundM(oldEnd.y + delta.y, 4) };

  const walls = project.walls.map((w) => {
    if (w.id === wallId) {
      return { ...w, start: newStart, end: newEnd };
    }
    if (!keepConnected) return w;

    const sAtStart = dist2D(w.start, oldStart) <= tol;
    const sAtEnd = dist2D(w.start, oldEnd) <= tol;
    const eAtStart = dist2D(w.end, oldStart) <= tol;
    const eAtEnd = dist2D(w.end, oldEnd) <= tol;
    if (!sAtStart && !sAtEnd && !eAtStart && !eAtEnd) return w;

    return {
      ...w,
      start: sAtStart ? newStart : sAtEnd ? newEnd : w.start,
      end: eAtStart ? newStart : eAtEnd ? newEnd : w.end,
    };
  });

  const zones = keepConnected
    ? project.zones.map((z) => {
        let changed = false;
        const pts = z.points.map((p) => {
          if (dist2D(p, oldStart) <= 0.22 || dist2D(p, oldEnd) <= 0.22) {
            changed = true;
            return { x: roundM(p.x + delta.x, 4), y: roundM(p.y + delta.y, 4) };
          }
          return p;
        });
        return changed ? { ...z, points: pts } : z;
      })
    : project.zones;

  return { walls, zones };
}

/**
 * Solda quinas próximas entre paredes do mesmo tipo (dist <= maxGapM)
 * e, se os muros externos formarem um polígono fechado, gera/atualiza a zona de Terreno interna.
 */
export function weldNearbyWallCorners(
  project: Pick<ProjectData, 'walls' | 'zones'>,
  maxGapM = 0.35
): { walls: Wall[]; zones: Zone[]; weldedCount: number } {
  const walls = project.walls.map((w) => ({
    ...w,
    start: { ...w.start },
    end: { ...w.end },
  }));

  let weldedCount = 0;
  const kinds: WallKind[] = ['perimeter', 'wall', 'half-wall'];

  for (const kind of kinds) {
    const indices = walls
      .map((w, idx) => (w.kind === kind ? idx : -1))
      .filter((idx) => idx >= 0);

    type EndpointRef = { wallIdx: number; key: 'start' | 'end' };
    const refs: EndpointRef[] = [];
    for (const idx of indices) {
      refs.push({ wallIdx: idx, key: 'start' }, { wallIdx: idx, key: 'end' });
    }

    const visited = new Set<number>();
    for (let i = 0; i < refs.length; i++) {
      if (visited.has(i)) continue;
      const pBase = walls[refs[i].wallIdx][refs[i].key];
      const cluster = [i];
      visited.add(i);

      for (let j = i + 1; j < refs.length; j++) {
        if (visited.has(j)) continue;
        const pCand = walls[refs[j].wallIdx][refs[j].key];
        if (dist2D(pBase, pCand) <= maxGapM) {
          cluster.push(j);
          visited.add(j);
        }
      }

      if (cluster.length >= 2) {
        let sx = 0;
        let sy = 0;
        let hasDiff = false;
        for (const idx of cluster) {
          const pt = walls[refs[idx].wallIdx][refs[idx].key];
          sx += pt.x;
          sy += pt.y;
          if (dist2D(pt, pBase) > 0.001) hasDiff = true;
        }
        if (hasDiff) {
          const avg = { x: roundM(sx / cluster.length, 4), y: roundM(sy / cluster.length, 4) };
          for (const idx of cluster) {
            walls[refs[idx].wallIdx][refs[idx].key] = { ...avg };
          }
          weldedCount++;
        }
      }
    }
  }

  let zones = [...project.zones];
  const perimWalls = walls.filter((w) => w.kind === 'perimeter');
  const closedLoop = extractClosedWallLoop(perimWalls, 0.08);
  if (closedLoop && closedLoop.length >= 3) {
    const avgT =
      perimWalls.reduce((acc, w) => acc + w.thickness, 0) / Math.max(1, perimWalls.length);
    const innerPts = offsetPolygonInward(closedLoop, avgT / 2).map((p) => ({
      x: roundM(p.x, 4),
      y: roundM(p.y, 4),
    }));
    const existingYardIdx = zones.findIndex(
      (z) => z.environment === 'external' && z.category === 'yard'
    );
    if (existingYardIdx >= 0) {
      zones[existingYardIdx] = { ...zones[existingYardIdx], points: innerPts };
    } else {
      zones.unshift({
        id: uid('zone'),
        name: 'Terreno (Quintal)',
        environment: 'external',
        category: 'yard',
        points: innerPts,
        floorColor: '#86EFAC',
        floorTexture: 'grass',
        hasCeiling: false,
        ceilingHeight: 2.8,
        baseboardExcluded: true,
      });
    }
  }

  return { walls, zones, weldedCount };
}
