import {
  DEFAULT_MATERIAL_SETTINGS,
  DEFAULT_PROJECT_DEFAULTS,
  type ProjectData,
  type Wall,
  type Zone,
} from '../types/plan';
import { createRectStructure, uid } from './geometry';

/**
 * Gera um projeto demonstrativo opcional (NÃO é carregado no boot inicial;
 * o usuário inicia livre e pode clicar em "Carregar Exemplo" se desejar testar).
 * Terreno 15,00 m × 36,67 m (~550 m² externos) com muros de 15 cm, quintal frente e fundo,
 * varanda frontal, duas suítes nas laterais, sala/cozinha no meio com bancada e sofá em L.
 */
export function createSampleHouseProject(): ProjectData {
  const lot = createRectStructure({
    name: 'Terreno (Muros 15 cm)',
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

  // Portão no muro sul (frente, index 2)
  lot.walls[2].openings.push({
    id: uid('op'),
    name: 'Portão Principal',
    type: 'gate',
    offset: 7.5,
    leafWidth: 3.2,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.04,
    trimWidth: 0,
    swingSide: 'A',
    hingeSide: 'start',
    openAngleDeg: 90,
  });
  lot.walls.forEach((w) => {
    // sideA = face interna do terreno, sideB = face externa (rua/vizinho)
    w.sideA = { color: '#F1F5F9', paintable: true };
    w.sideB = { color: '#CBD5E1', paintable: true };
  });

  // Casa central: X = 1.50 .. 13.50 (12.00 m externos), Y = 12.00 .. 21.00 (9.00 m externos)
  // Paredes de 15 cm (0.15 m)
  // Suíte Esquerda: interno 3.40 × 4.60 | Banheiro Esq: 3.40 × 3.95
  // Sala/Cozinha Meio: interno 4.60 × 8.70
  // Suíte Direita: interno 3.40 × 4.60 | Banheiro Dir: 3.40 × 3.95
  const t = 0.15;
  const h = 2.8;

  const xExtL = 1.5;
  const xAxL = xExtL + t / 2; // 1.575
  const xAxDivL = xAxL + 3.4 + t; // 5.125
  const xAxDivR = xAxDivL + 4.6 + t; // 9.875
  const xAxR = xAxDivR + 3.4 + t; // 13.425

  const yExtTop = 12.0;
  const yAxTop = yExtTop + t / 2; // 12.075
  const yAxBath = yAxTop + 3.95 + t; // 16.175
  const yAxBot = yAxTop + 8.7 + t; // 20.925

  const makeIntWall = (
    name: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): Wall => ({
    id: uid('wall'),
    name,
    kind: 'wall',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness: t,
    height: h,
    sideA: { color: '#F8FAFC', paintable: true },
    sideB: { color: '#F8FAFC', paintable: true },
    openings: [],
  });

  const wNorth = makeIntWall('Parede Fundos Casa', xAxL, yAxTop, xAxR, yAxTop);
  wNorth.openings.push({
    id: uid('op'),
    name: 'Porta dos Fundos (Cozinha)',
    type: 'door',
    offset: 5.8,
    leafWidth: 0.9,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.035,
    trimWidth: 0.06,
    swingSide: 'A',
    hingeSide: 'start',
    openAngleDeg: 90,
  });

  const wSouth = makeIntWall('Parede Frente Casa', xAxR, yAxBot, xAxL, yAxBot);
  wSouth.openings.push(
    {
      id: uid('op'),
      name: 'Porta da Frente (Sala)',
      type: 'door',
      offset: 5.9,
      leafWidth: 1.0,
      height: 2.15,
      sillHeight: 0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'A',
      hingeSide: 'start',
      openAngleDeg: 90,
    },
    {
      id: uid('op'),
      name: 'Janela Suíte Direita',
      type: 'window',
      offset: 1.75,
      leafWidth: 1.4,
      height: 1.1,
      sillHeight: 1.0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'B',
      hingeSide: 'start',
      openAngleDeg: 0,
    },
    {
      id: uid('op'),
      name: 'Janela Suíte Esquerda',
      type: 'window',
      offset: 10.1,
      leafWidth: 1.4,
      height: 1.1,
      sillHeight: 1.0,
      frameThickness: 0.035,
      trimWidth: 0.06,
      swingSide: 'B',
      hingeSide: 'start',
      openAngleDeg: 0,
    }
  );

  const wWest = makeIntWall('Parede Lateral Esquerda', xAxL, yAxBot, xAxL, yAxTop);
  const wEast = makeIntWall('Parede Lateral Direita', xAxR, yAxTop, xAxR, yAxBot);

  const wDivL = makeIntWall('Divisória Sala / Suíte Esq', xAxDivL, yAxTop, xAxDivL, yAxBot);
  wDivL.openings.push({
    id: uid('op'),
    name: 'Porta Suíte Esquerda',
    type: 'door',
    offset: 6.5,
    leafWidth: 0.8,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.035,
    trimWidth: 0.06,
    swingSide: 'A',
    hingeSide: 'start',
    openAngleDeg: 90,
  });

  const wDivR = makeIntWall('Divisória Sala / Suíte Dir', xAxDivR, yAxTop, xAxDivR, yAxBot);
  wDivR.openings.push({
    id: uid('op'),
    name: 'Porta Suíte Direita',
    type: 'door',
    offset: 6.5,
    leafWidth: 0.8,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.035,
    trimWidth: 0.06,
    swingSide: 'B',
    hingeSide: 'start',
    openAngleDeg: 90,
  });

  const wBathL = makeIntWall('Divisória Banheiro Esq', xAxL, yAxBath, xAxDivL, yAxBath);
  wBathL.openings.push({
    id: uid('op'),
    name: 'Porta Banheiro Esq',
    type: 'door',
    offset: 2.6,
    leafWidth: 0.7,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.035,
    trimWidth: 0.06,
    swingSide: 'A',
    hingeSide: 'start',
    openAngleDeg: 90,
  });

  const wBathR = makeIntWall('Divisória Banheiro Dir', xAxDivR, yAxBath, xAxR, yAxBath);
  wBathR.openings.push({
    id: uid('op'),
    name: 'Porta Banheiro Dir',
    type: 'door',
    offset: 0.95,
    leafWidth: 0.7,
    height: 2.1,
    sillHeight: 0,
    frameThickness: 0.035,
    trimWidth: 0.06,
    swingSide: 'A',
    hingeSide: 'start',
    openAngleDeg: 90,
  });

  const zones: Zone[] = [
    lot.zone,
    {
      id: uid('zone'),
      name: 'Área / Varanda Frontal',
      environment: 'external',
      category: 'porch',
      points: [
        { x: 1.5, y: 21.0 },
        { x: 13.5, y: 21.0 },
        { x: 13.5, y: 24.0 },
        { x: 1.5, y: 24.0 },
      ],
      floorColor: '#E2E8F0',
      floorTexture: 'concrete',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: true,
    },
    {
      id: uid('zone'),
      name: 'Canteiro Frontal',
      environment: 'external',
      category: 'garden-bed',
      points: [
        { x: 1.5, y: 24.4 },
        { x: 5.5, y: 24.4 },
        { x: 5.5, y: 26.0 },
        { x: 1.5, y: 26.0 },
      ],
      floorColor: '#92400E',
      floorTexture: 'soil',
      hasCeiling: false,
      ceilingHeight: 2.8,
      baseboardExcluded: true,
    },
    {
      id: uid('zone'),
      name: 'Banheiro Suíte Esquerda',
      environment: 'internal',
      category: 'bathroom',
      points: [
        { x: 1.65, y: 12.15 },
        { x: 5.05, y: 12.15 },
        { x: 5.05, y: 16.1 },
        { x: 1.65, y: 16.1 },
      ],
      floorColor: '#E0F2FE',
      floorTexture: 'ceramic',
      hasCeiling: true,
      ceilingHeight: 2.65,
      baseboardExcluded: true,
    },
    {
      id: uid('zone'),
      name: 'Suíte Esquerda',
      environment: 'internal',
      category: 'bedroom',
      points: [
        { x: 1.65, y: 16.25 },
        { x: 5.05, y: 16.25 },
        { x: 5.05, y: 20.85 },
        { x: 1.65, y: 20.85 },
      ],
      floorColor: '#FEF3C7',
      floorTexture: 'wood',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    },
    {
      id: uid('zone'),
      name: 'Sala + Cozinha (Centro)',
      environment: 'internal',
      category: 'kitchen-living',
      points: [
        { x: 5.2, y: 12.15 },
        { x: 9.8, y: 12.15 },
        { x: 9.8, y: 20.85 },
        { x: 5.2, y: 20.85 },
      ],
      floorColor: '#F1F5F9',
      floorTexture: 'ceramic',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    },
    {
      id: uid('zone'),
      name: 'Banheiro Suíte Direita',
      environment: 'internal',
      category: 'bathroom',
      points: [
        { x: 9.95, y: 12.15 },
        { x: 13.35, y: 12.15 },
        { x: 13.35, y: 16.1 },
        { x: 9.95, y: 16.1 },
      ],
      floorColor: '#E0F2FE',
      floorTexture: 'ceramic',
      hasCeiling: true,
      ceilingHeight: 2.65,
      baseboardExcluded: true,
    },
    {
      id: uid('zone'),
      name: 'Suíte Direita',
      environment: 'internal',
      category: 'bedroom',
      points: [
        { x: 9.95, y: 16.25 },
        { x: 13.35, y: 16.25 },
        { x: 13.35, y: 20.85 },
        { x: 9.95, y: 20.85 },
      ],
      floorColor: '#FEF3C7',
      floorTexture: 'wood',
      hasCeiling: true,
      ceilingHeight: 2.8,
      baseboardExcluded: false,
    },
  ];

  return {
    version: 1,
    id: uid('sample'),
    name: 'Exemplo — Casa 2 Suítes + Sala/Cozinha (550 m²)',
    updatedAt: new Date().toISOString(),
    defaults: { ...DEFAULT_PROJECT_DEFAULTS },
    satellite: {
      mediaId: null,
      widthM: 22,
      heightM: 42,
      offsetX: -3.5,
      offsetY: -2.5,
      rotationDeg: 0,
      opacity: 0.5,
      locked: false,
      showIn3D: false,
    },
    walls: [
      ...lot.walls,
      wNorth,
      wSouth,
      wWest,
      wEast,
      wDivL,
      wDivR,
      wBathL,
      wBathR,
    ],
    zones,
    items: [
      {
        id: uid('item'),
        name: 'Bancada da Cozinha',
        environment: 'internal',
        category: 'counter',
        shape: 'rect',
        x: 7.5,
        y: 15.65,
        rotationDeg: 0,
        width: 2.8,
        depth: 0.65,
        height: 0.92,
        elevation: 0,
        color: '#334155',
        notes: 'Ilha/bancada dividindo cozinha e sala',
      },
      {
        id: uid('item'),
        name: 'Sofá em L (Sala)',
        environment: 'internal',
        category: 'sofa-l',
        shape: 'l-shape',
        x: 6.55,
        y: 18.0,
        rotationDeg: 0,
        width: 2.4,
        depth: 1.75,
        height: 0.85,
        elevation: 0,
        lArmDepth: 0.88,
        lSideWidth: 0.92,
        lCorner: 'tl',
        color: '#64748B',
        notes: 'Testando espaço entre bancada e porta da frente',
      },
      {
        id: uid('item'),
        name: 'Cama Queen (Suíte Esq)',
        environment: 'internal',
        category: 'bed',
        shape: 'rect',
        x: 2.75,
        y: 18.5,
        rotationDeg: 90,
        width: 1.98,
        depth: 1.58,
        height: 0.55,
        elevation: 0,
        color: '#CBD5E1',
      },
      {
        id: uid('item'),
        name: 'Cama Queen (Suíte Dir)',
        environment: 'internal',
        category: 'bed',
        shape: 'rect',
        x: 12.25,
        y: 18.5,
        rotationDeg: 90,
        width: 1.98,
        depth: 1.58,
        height: 0.55,
        elevation: 0,
        color: '#CBD5E1',
      },
      {
        id: uid('item'),
        name: 'Árvore Quintal Frente',
        environment: 'external',
        category: 'tree',
        shape: 'circle',
        x: 3.2,
        y: 25.2,
        rotationDeg: 0,
        width: 1.6,
        depth: 1.6,
        height: 3.2,
        elevation: 0,
        color: '#15803D',
      },
      {
        id: uid('item'),
        name: 'Pilar Varanda Esq',
        environment: 'external',
        category: 'pillar',
        shape: 'rect',
        x: 1.65,
        y: 23.85,
        rotationDeg: 0,
        width: 0.25,
        depth: 0.25,
        height: 2.8,
        elevation: 0,
        color: '#CBD5E1',
      },
      {
        id: uid('item'),
        name: 'Pilar Varanda Dir',
        environment: 'external',
        category: 'pillar',
        shape: 'rect',
        x: 13.35,
        y: 23.85,
        rotationDeg: 0,
        width: 0.25,
        depth: 0.25,
        height: 2.8,
        elevation: 0,
        color: '#CBD5E1',
      },
    ],
    measurements: [
      {
        id: uid('meas'),
        label: 'Entre Bancada e Porta da Frente (Sala)',
        from: { x: 7.5, y: 15.975 },
        to: { x: 7.5, y: 20.85 },
        environment: 'internal',
        notes: 'Vão útil livre descontando espessura da parede frontal (15 cm)',
      },
    ],
    photoPins: [],
    materialSettings: { ...DEFAULT_MATERIAL_SETTINGS },
  };
}
