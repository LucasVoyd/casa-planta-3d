export type EnvironmentKind = 'internal' | 'external';

export type WallKind = 'wall' | 'perimeter' | 'half-wall';

export type OpeningType = 'door' | 'sliding-door' | 'window' | 'gate' | 'archway';

export type ZoneCategory =
  | 'bedroom'
  | 'bathroom'
  | 'kitchen-living'
  | 'porch'
  | 'yard'
  | 'walkway'
  | 'garden-bed'
  | 'other';

export type ItemCategory =
  | 'sofa-l'
  | 'sofa'
  | 'counter'
  | 'counter-l'
  | 'bed'
  | 'wardrobe'
  | 'table'
  | 'fridge'
  | 'stove'
  | 'bathroom'
  | 'garden-bed'
  | 'tree'
  | 'bush'
  | 'pillar'
  | 'custom';

export type ItemShape = 'rect' | 'l-shape' | 'circle';

export type LCorner = 'tl' | 'tr' | 'bl' | 'br';

export type FloorTextureKind =
  | 'solid'
  | 'ceramic'
  | 'wood'
  | 'grass'
  | 'concrete'
  | 'soil'
  | 'deck';

export interface Point2D {
  x: number;
  y: number;
}

export interface ProjectDefaults {
  wallThickness: number; // default 0.15 m (15 cm)
  perimeterThickness: number; // default 0.15 m (15 cm)
  wallHeight: number; // default 2.80 m
  perimeterHeight: number; // default 2.20 m
  frameThickness: number; // default 0.035 m (3.5 cm)
  trimWidth: number; // default 0.06 m (6 cm)
}

export interface SatelliteUnderlay {
  mediaId: string | null;
  widthM: number;
  heightM: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  opacity: number;
  locked: boolean;
  showIn3D: boolean;
}

export interface WallFaceStyle {
  color: string;
  paintable: boolean;
  photoTextureId?: string;
  photoRawId?: string;
  photoQuad?: [Point2D, Point2D, Point2D, Point2D]; // normalized [0..1]
}

export interface Opening {
  id: string;
  name: string;
  type: OpeningType;
  offset: number; // center distance from wall start (m)
  leafWidth: number; // usable leaf/passage width (m)
  height: number; // usable leaf/window height (m)
  sillHeight: number; // peitoril (0 for door/gate/archway, >0 for window)
  frameThickness: number; // batente por lado (m), default 0.035
  trimWidth: number; // guarnição/alisar por lado (m), default 0.06
  swingSide: 'A' | 'B';
  hingeSide: 'start' | 'end';
  openAngleDeg: number;
}

export interface Wall {
  id: string;
  name: string;
  kind: WallKind;
  start: Point2D;
  end: Point2D;
  thickness: number; // m (default 0.15)
  height: number; // m
  sideA: WallFaceStyle; // normal left side (u = dir, n = (-uy, ux))
  sideB: WallFaceStyle; // normal right side
  openings: Opening[];
  zoneId?: string;
}

export interface Zone {
  id: string;
  name: string;
  environment: EnvironmentKind;
  category: ZoneCategory;
  points: Point2D[];
  floorColor: string;
  floorTexture: FloorTextureKind;
  hasCeiling: boolean;
  ceilingHeight: number;
  baseboardExcluded: boolean;
  notes?: string;
}

export interface SceneItem {
  id: string;
  name: string;
  environment: EnvironmentKind;
  category: ItemCategory;
  shape: ItemShape;
  x: number; // center X in meters
  y: number; // center Y in meters
  rotationDeg: number;
  width: number; // total bounding width (m)
  depth: number; // total bounding depth (m)
  height: number; // height (m)
  elevation: number; // bottom Y in 3D (m)
  lArmDepth?: number; // depth of main horizontal arm for l-shape (m)
  lSideWidth?: number; // width of vertical/chaise arm for l-shape (m)
  lCorner?: LCorner; // which corner holds the L junction
  color: string;
  notes?: string;
}

export interface SavedMeasurement {
  id: string;
  label: string;
  from: Point2D;
  to: Point2D;
  environment: EnvironmentKind;
  hidden?: boolean;
  notes?: string;
}

export interface PhotoPin {
  id: string;
  title: string;
  x: number;
  y: number;
  elevation: number;
  mediaId: string;
  wallId?: string;
  zoneId?: string;
  notes?: string;
  createdAt: string;
}

export interface MaterialSettings {
  floorWastePct: number; // e.g. 10
  floorBoxAreaM2: number; // e.g. 2.10
  baseboardWastePct: number; // e.g. 10
  baseboardBarLengthM: number; // e.g. 2.40
  paintCoats: number; // e.g. 2
  paintCoverageM2PerLiter: number; // e.g. 10
  paintCanLiters: number; // e.g. 18
  wallPaintCoats: number; // internal walls
  wallPaintCoverageM2PerLiter: number;
  wallPaintCanLiters: number;
  perimeterPaintCoats: number; // external perimeter walls
  perimeterPaintCoverageM2PerLiter: number;
  perimeterPaintCanLiters: number;
}

export interface ProjectData {
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  defaults: ProjectDefaults;
  satellite: SatelliteUnderlay;
  walls: Wall[];
  zones: Zone[];
  items: SceneItem[];
  measurements: SavedMeasurement[];
  photoPins: PhotoPin[];
  materialSettings: MaterialSettings;
}

export interface OpeningMetrics {
  structuralWidth: number;
  structuralHeight: number;
  trimTotalWidth: number;
  wallAreaDeduction: number;
  baseboardDeduction: number;
}

export interface ClearanceDirection {
  direction: 'north' | 'south' | 'east' | 'west';
  label: string;
  distanceM: number | null;
  targetName: string | null;
  from: Point2D;
  to: Point2D;
}

export interface ItemClearanceResult {
  status: 'ok' | 'tight' | 'collision';
  minClearanceM: number | null;
  directions: ClearanceDirection[];
  warnings: string[];
}

export interface BuildingAudit {
  lotExternalAreaM2: number;
  lotInternalAreaM2: number;
  lotExternalWidthM: number;
  lotExternalDepthM: number;
  lotInternalWidthM: number;
  lotInternalDepthM: number;
  houseExternalFootprintWidthM: number;
  houseExternalFootprintDepthM: number;
  houseExternalBoundingAreaM2: number;
  internalRoomsAreaM2: number;
  externalZonesAreaM2: number;
  wallFootprintAreaM2: number;
}

export type SelectionTarget =
  | { type: 'wall'; id: string; openingId?: string }
  | { type: 'zone'; id: string }
  | { type: 'item'; id: string }
  | { type: 'measurement'; id: string }
  | { type: 'pin'; id: string }
  | { type: 'satellite' }
  | null;

export type Tool2D =
  | 'select'
  | 'draw-wall'
  | 'draw-perimeter'
  | 'draw-half-wall'
  | 'measure'
  | 'calibrate-satellite'
  | 'align-satellite'
  | 'add-pin';

export type ActiveTab = '2d' | '3d' | 'lookup' | 'materials';

export const DEFAULT_MATERIAL_SETTINGS: MaterialSettings = {
  floorWastePct: 10,
  floorBoxAreaM2: 2.0,
  baseboardWastePct: 10,
  baseboardBarLengthM: 2.4,
  paintCoats: 2,
  paintCoverageM2PerLiter: 10,
  paintCanLiters: 18,
  wallPaintCoats: 2,
  wallPaintCoverageM2PerLiter: 10,
  wallPaintCanLiters: 18,
  perimeterPaintCoats: 2,
  perimeterPaintCoverageM2PerLiter: 9,
  perimeterPaintCanLiters: 18,
};

export const DEFAULT_PROJECT_DEFAULTS: ProjectDefaults = {
  wallThickness: 0.15,
  perimeterThickness: 0.15,
  wallHeight: 2.8,
  perimeterHeight: 2.2,
  frameThickness: 0.035,
  trimWidth: 0.06,
};

export function createEmptyProject(name = 'Minha Reforma'): ProjectData {
  return {
    version: 1,
    id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
    name,
    updatedAt: new Date().toISOString(),
    defaults: { ...DEFAULT_PROJECT_DEFAULTS },
    satellite: {
      mediaId: null,
      widthM: 30,
      heightM: 20,
      offsetX: 0,
      offsetY: 0,
      rotationDeg: 0,
      opacity: 0.55,
      locked: false,
      showIn3D: false,
    },
    walls: [],
    zones: [],
    items: [],
    measurements: [],
    photoPins: [],
    materialSettings: { ...DEFAULT_MATERIAL_SETTINGS },
  };
}
