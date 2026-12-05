import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Camera,
  DoorOpen,
  Eye,
  EyeOff,
  Home,
  Ruler,
  Sofa,
  Trees,
  X,
} from 'lucide-react';
import type { FloorTextureKind, PhotoPin, ProjectData, SceneItem, Wall } from '../types/plan';
import { getOpeningMetrics, getWallVector } from '../utils/geometry';

interface HouseView3DProps {
  project: ProjectData;
  mediaMap: Record<string, string>;
}

function createProceduralTexture(kind: FloorTextureKind, baseHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  if (kind === 'ceramic') {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  } else if (kind === 'wood' || kind === 'deck') {
    ctx.strokeStyle = 'rgba(69, 26, 3, 0.18)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
  } else if (kind === 'grass') {
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(21, 128, 61, 0.22)' : 'rgba(187, 247, 208, 0.25)';
      ctx.fillRect((i * 53) % 256, (i * 97) % 256, 4, 4);
    }
  } else if (kind === 'concrete' || kind === 'soil') {
    for (let i = 0; i < 360; i++) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
      ctx.fillRect((i * 71) % 256, (i * 43) % 256, 3, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Cria BoxGeometry com mapeamento UV proporcional à parede inteira [0..wallLen] × [0..wallHeight]
 * nas faces +Z (sideA) e -Z (sideB), permitindo que fotos retificadas da parede inteira
 * se encaixem perfeitamente ao redor de portas e janelas.
 */
function createWallSegmentBox(
  uStart: number,
  uEnd: number,
  yBottom: number,
  yTop: number,
  thickness: number,
  wallLen: number,
  wallHeight: number
): THREE.BoxGeometry {
  const segLen = Math.max(0.01, uEnd - uStart);
  const segH = Math.max(0.01, yTop - yBottom);
  const geo = new THREE.BoxGeometry(segLen, segH, thickness);

  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;

  const u0 = uStart / Math.max(0.01, wallLen);
  const u1 = uEnd / Math.max(0.01, wallLen);
  const v0 = yBottom / Math.max(0.01, wallHeight);
  const v1 = yTop / Math.max(0.01, wallHeight);

  for (let i = 0; i < uv.count; i++) {
    const nx = norm.getX(i);
    const nz = norm.getZ(i);
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const tx = (lx + segLen / 2) / segLen;
    const ty = (ly + segH / 2) / segH;

    if (Math.abs(nz) > 0.5) {
      // Face A (+Z) ou Face B (-Z)
      const mappedU = nz > 0 ? u0 + tx * (u1 - u0) : u1 - tx * (u1 - u0);
      const mappedV = v0 + ty * (v1 - v0);
      uv.setXY(i, mappedU, mappedV);
    } else if (Math.abs(nx) > 0.5) {
      uv.setXY(i, 0.5, v0 + ty * (v1 - v0));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export const HouseView3D: React.FC<HouseView3DProps> = ({ project, mediaMap }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sceneCenterRef = useRef<THREE.Vector3>(new THREE.Vector3(7, 0, 15));

  const [showCeiling, setShowCeiling] = useState(false);
  const [showExternal, setShowExternal] = useState(true);
  const [showItems, setShowItems] = useState(true);
  const [doorsOpen, setDoorsOpen] = useState(true);
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<THREE.Vector3[]>([]);
  const [activePin, setActivePin] = useState<PhotoPin | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const measureModeRef = useRef(measureMode);
  measureModeRef.current = measureMode;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    } catch (e) {
      setWebglError(e instanceof Error ? e.message : 'WebGL indisponível neste dispositivo.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E2E8F0');

    // Calcular centro aproximado do projeto
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    project.walls.forEach((w) => {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minZ = Math.min(minZ, w.start.y, w.end.y);
      maxZ = Math.max(maxZ, w.start.y, w.end.y);
    });
    project.zones.forEach((z) =>
      z.points.forEach((p) => {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.y);
        maxZ = Math.max(maxZ, p.y);
      })
    );
    const hasBounds = Number.isFinite(minX);
    const cx = hasBounds ? (minX + maxX) / 2 : 0;
    const cz = hasBounds ? (minZ + maxZ) / 2 : 0;
    const span = hasBounds ? Math.max(10, maxX - minX, maxZ - minZ) : 16;
    sceneCenterRef.current = new THREE.Vector3(cx, 1.0, cz);

    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      300
    );
    camera.position.set(cx + span * 0.75, span * 0.65, cz + span * 0.85);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(cx, 0.8, cz);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controlsRef.current = controls;

    // Luzes
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#94A3B8', 0.85);
    scene.add(hemi);
    const dirLight = new THREE.DirectionalLight('#FFFBEB', 1.15);
    dirLight.position.set(cx + 18, 28, cz + 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 90;
    const d = Math.max(20, span * 0.75);
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);

    const disposables: Array<{ dispose: () => void }> = [];
    const pickableMeshes: THREE.Object3D[] = [];
    const pinMeshes: Array<{ mesh: THREE.Object3D; pin: PhotoPin }> = [];
    const texLoader = new THREE.TextureLoader();

    // Base do solo
    const groundGeo = new THREE.PlaneGeometry(140, 140);
    const groundMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.95 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, -0.02, cz);
    ground.receiveShadow = true;
    scene.add(ground);
    pickableMeshes.push(ground);
    disposables.push(groundGeo, groundMat);

    // Satélite no chão 3D se habilitado
    if (project.satellite.showIn3D && project.satellite.mediaId && mediaMap[project.satellite.mediaId]) {
      const satTex = texLoader.load(mediaMap[project.satellite.mediaId]);
      satTex.colorSpace = THREE.SRGBColorSpace;
      const satGeo = new THREE.PlaneGeometry(project.satellite.widthM, project.satellite.heightM);
      const satMat = new THREE.MeshStandardMaterial({
        map: satTex,
        transparent: true,
        opacity: project.satellite.opacity,
        roughness: 1,
      });
      const satGroup = new THREE.Group();
      satGroup.position.set(
        project.satellite.offsetX + project.satellite.widthM / 2,
        -0.01,
        project.satellite.offsetY + project.satellite.heightM / 2
      );
      satGroup.rotation.y = (-project.satellite.rotationDeg * Math.PI) / 180;
      const satMesh = new THREE.Mesh(satGeo, satMat);
      satMesh.rotation.x = -Math.PI / 2;
      satGroup.add(satMesh);
      scene.add(satGroup);
      disposables.push(satTex, satGeo, satMat);
    }

    // Zonas (Pisos e Tetos)
    project.zones.forEach((zone) => {
      if (zone.environment === 'external' && !showExternal) return;
      if (zone.points.length < 3) return;

      const shape = new THREE.Shape();
      zone.points.forEach((p, idx) => {
        // Em ShapeGeometry antes de rotateX(PI/2): x -> x, y -> z!
        if (idx === 0) shape.moveTo(p.x, p.y);
        else shape.lineTo(p.x, p.y);
      });
      shape.closePath();

      const floorGeo = new THREE.ShapeGeometry(shape);
      floorGeo.rotateX(Math.PI / 2);

      const tex = createProceduralTexture(zone.floorTexture, zone.floorColor);
      tex.repeat.set(0.5, 0.5);
      const floorMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: zone.floorTexture === 'ceramic' ? 0.35 : 0.85,
        side: THREE.DoubleSide,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      const yPos = zone.category === 'yard' ? 0.002 : zone.category === 'garden-bed' ? 0.03 : 0.012;
      floorMesh.position.y = yPos;
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);
      pickableMeshes.push(floorMesh);
      disposables.push(floorGeo, tex, floorMat);

      if (showCeiling && zone.hasCeiling) {
        const ceilGeo = new THREE.ShapeGeometry(shape);
        ceilGeo.rotateX(Math.PI / 2);
        const ceilMat = new THREE.MeshStandardMaterial({
          color: '#F8FAFC',
          roughness: 0.7,
          side: THREE.DoubleSide,
        });
        const ceilMesh = new THREE.Mesh(ceilGeo, ceilMat);
        ceilMesh.position.y = zone.ceilingHeight;
        ceilMesh.castShadow = true;
        scene.add(ceilMesh);
        disposables.push(ceilGeo, ceilMat);
      }
    });

    // Paredes & Muros com sub-segmentos e fotos retificadas
    const buildWall3D = (wall: Wall) => {
      if (wall.kind === 'perimeter' && !showExternal) return;
      const { length, ux, uy } = getWallVector(wall);
      if (length < 0.05) return;

      const group = new THREE.Group();
      const angleY = -Math.atan2(uy, ux);
      group.position.set(wall.start.x, 0, wall.start.y);
      group.rotation.y = angleY;

      // Materiais das 6 faces: [+x, -x, +y, -y, +z (sideA), -z (sideB)]
      const makeFaceMat = (face: Wall['sideA']) => {
        if (face.photoTextureId && mediaMap[face.photoTextureId]) {
          const pTex = texLoader.load(mediaMap[face.photoTextureId]);
          pTex.colorSpace = THREE.SRGBColorSpace;
          disposables.push(pTex);
          return new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.75 });
        }
        return new THREE.MeshStandardMaterial({ color: face.color, roughness: 0.8 });
      };

      const sideMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.85 });
      const matA = makeFaceMat(wall.sideA);
      const matB = makeFaceMat(wall.sideB);
      const boxMats = [sideMat, sideMat, sideMat, sideMat, matA, matB];
      disposables.push(sideMat, matA, matB);

      const frameMat = new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.55 });
      const leafMat = new THREE.MeshStandardMaterial({ color: '#B45309', roughness: 0.5 });
      const glassMat = new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.35,
        roughness: 0.15,
      });
      const gateMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.4, roughness: 0.4 });
      disposables.push(frameMat, leafMat, glassMat, gateMat);

      const sortedOps = [...wall.openings].sort((a, b) => a.offset - b.offset);
      let cursorU = 0;

      for (const op of sortedOps) {
        const m = getOpeningMetrics(op);
        const opStart = Math.max(cursorU, op.offset - m.structuralWidth / 2);
        const opEnd = Math.min(length, op.offset + m.structuralWidth / 2);

        // Trecho sólido antes da abertura
        if (opStart - cursorU > 0.01) {
          const segGeo = createWallSegmentBox(
            cursorU,
            opStart,
            0,
            wall.height,
            wall.thickness,
            length,
            wall.height
          );
          const mesh = new THREE.Mesh(segGeo, boxMats);
          mesh.position.set((cursorU + opStart) / 2, wall.height / 2, 0);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
          pickableMeshes.push(mesh);
          disposables.push(segGeo);
        }

        // Peitoril (abaixo da abertura)
        if (op.sillHeight > 0.01 && opEnd > opStart) {
          const sillGeo = createWallSegmentBox(
            opStart,
            opEnd,
            0,
            op.sillHeight,
            wall.thickness,
            length,
            wall.height
          );
          const sillMesh = new THREE.Mesh(sillGeo, boxMats);
          sillMesh.position.set((opStart + opEnd) / 2, op.sillHeight / 2, 0);
          sillMesh.castShadow = true;
          sillMesh.receiveShadow = true;
          group.add(sillMesh);
          pickableMeshes.push(sillMesh);
          disposables.push(sillGeo);
        }

        // Verga (acima da abertura)
        const topY = op.sillHeight + m.structuralHeight;
        if (wall.height - topY > 0.01 && opEnd > opStart) {
          const lintelGeo = createWallSegmentBox(
            opStart,
            opEnd,
            topY,
            wall.height,
            wall.thickness,
            length,
            wall.height
          );
          const lintelMesh = new THREE.Mesh(lintelGeo, boxMats);
          lintelMesh.position.set((opStart + opEnd) / 2, (topY + wall.height) / 2, 0);
          lintelMesh.castShadow = true;
          lintelMesh.receiveShadow = true;
          group.add(lintelMesh);
          pickableMeshes.push(lintelMesh);
          disposables.push(lintelGeo);
        }

        // Batentes e Guarnições 3D
        const opCenterU = (opStart + opEnd) / 2;
        if (op.frameThickness > 0.005) {
          const fGeoL = new THREE.BoxGeometry(op.frameThickness, m.structuralHeight, wall.thickness + 0.01);
          const fL = new THREE.Mesh(fGeoL, frameMat);
          fL.position.set(opStart + op.frameThickness / 2, op.sillHeight + m.structuralHeight / 2, 0);
          const fR = new THREE.Mesh(fGeoL, frameMat);
          fR.position.set(opEnd - op.frameThickness / 2, op.sillHeight + m.structuralHeight / 2, 0);
          group.add(fL, fR);
          disposables.push(fGeoL);
        }

        if (op.type === 'window') {
          const gGeo = new THREE.BoxGeometry(op.leafWidth, op.height, 0.02);
          const gMesh = new THREE.Mesh(gGeo, glassMat);
          gMesh.position.set(opCenterU, op.sillHeight + op.height / 2, 0);
          group.add(gMesh);
          disposables.push(gGeo);
        } else if (op.type === 'door' || op.type === 'gate') {
          const pivot = new THREE.Group();
          const sideSign = op.swingSide === 'A' ? 1 : -1;
          const hingeU =
            op.hingeSide === 'start'
              ? opCenterU - op.leafWidth / 2
              : opCenterU + op.leafWidth / 2;
          pivot.position.set(hingeU, op.sillHeight + op.height / 2, (sideSign * wall.thickness) / 2);

          const leafGeo = new THREE.BoxGeometry(op.leafWidth, op.height, 0.04);
          const leafMesh = new THREE.Mesh(leafGeo, op.type === 'gate' ? gateMat : leafMat);
          leafMesh.position.x = op.hingeSide === 'start' ? op.leafWidth / 2 : -op.leafWidth / 2;
          leafMesh.castShadow = true;
          pivot.add(leafMesh);

          if (doorsOpen) {
            const rad = ((op.openAngleDeg || 90) * Math.PI) / 180;
            const rotSign = (op.hingeSide === 'start' ? -1 : 1) * sideSign;
            pivot.rotation.y = rotSign * rad;
          }
          group.add(pivot);
          disposables.push(leafGeo);
        }

        cursorU = Math.max(cursorU, opEnd);
      }

      // Trecho final após última abertura
      if (length - cursorU > 0.01) {
        const endGeo = createWallSegmentBox(
          cursorU,
          length,
          0,
          wall.height,
          wall.thickness,
          length,
          wall.height
        );
        const mesh = new THREE.Mesh(endGeo, boxMats);
        mesh.position.set((cursorU + length) / 2, wall.height / 2, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        pickableMeshes.push(mesh);
        disposables.push(endGeo);
      }

      scene.add(group);
    };

    project.walls.forEach(buildWall3D);

    // Móveis e Paisagismo 3D
    const buildItem3D = (it: SceneItem) => {
      if (!showItems) return;
      if (it.environment === 'external' && !showExternal) return;

      const group = new THREE.Group();
      group.position.set(it.x, it.elevation, it.y);
      group.rotation.y = (-it.rotationDeg * Math.PI) / 180;

      if (it.category === 'tree') {
        const trunkGeo = new THREE.CylinderGeometry(0.14, 0.2, it.height * 0.45, 8);
        const trunkMat = new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.9 });
        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = it.height * 0.225;
        trunk.castShadow = true;

        const crownGeo = new THREE.DodecahedronGeometry(it.width * 0.48, 1);
        const crownMat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.85 });
        const crown = new THREE.Mesh(crownGeo, crownMat);
        crown.position.y = it.height * 0.65;
        crown.castShadow = true;
        group.add(trunk, crown);
        disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);
      } else if (it.category === 'bush') {
        const bGeo = new THREE.SphereGeometry(it.width * 0.48, 10, 8);
        const bMat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.9 });
        const bush = new THREE.Mesh(bGeo, bMat);
        bush.position.y = it.height * 0.45;
        bush.scale.y = it.height / Math.max(0.2, it.width);
        bush.castShadow = true;
        group.add(bush);
        disposables.push(bGeo, bMat);
      } else if (it.shape === 'l-shape') {
        const hw = it.width / 2;
        const hd = it.depth / 2;
        const armD = Math.min(it.lArmDepth ?? it.depth * 0.45, it.depth - 0.1);
        const sideW = Math.min(it.lSideWidth ?? it.width * 0.42, it.width - 0.1);
        const corner = it.lCorner ?? 'tl';
        const flipX = corner === 'tr' || corner === 'br' ? -1 : 1;
        const flipY = corner === 'bl' || corner === 'br' ? -1 : 1;

        const pts = [
          new THREE.Vector2(-hw * flipX, -hd * flipY),
          new THREE.Vector2(hw * flipX, -hd * flipY),
          new THREE.Vector2(hw * flipX, (-hd + armD) * flipY),
          new THREE.Vector2((-hw + sideW) * flipX, (-hd + armD) * flipY),
          new THREE.Vector2((-hw + sideW) * flipX, hd * flipY),
          new THREE.Vector2(-hw * flipX, hd * flipY),
        ];
        if (flipX * flipY < 0) pts.reverse();

        const shape = new THREE.Shape(pts);
        const baseH = it.category === 'sofa-l' ? it.height * 0.55 : it.height;
        const extGeo = new THREE.ExtrudeGeometry(shape, { depth: baseH, bevelEnabled: false });
        extGeo.rotateX(Math.PI / 2);
        const mat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.7 });
        const mesh = new THREE.Mesh(extGeo, mat);
        mesh.position.y = baseH;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        pickableMeshes.push(mesh);
        disposables.push(extGeo, mat);
      } else {
        const geo = new THREE.BoxGeometry(it.width, it.height, it.depth);
        const mat = new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.65 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = it.height / 2;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        pickableMeshes.push(mesh);
        disposables.push(geo, mat);
      }

      scene.add(group);
    };

    project.items.forEach(buildItem3D);

    // Pins de Foto no 3D
    project.photoPins.forEach((pin) => {
      const pGeo = new THREE.SphereGeometry(0.18, 12, 12);
      const pMat = new THREE.MeshStandardMaterial({
        color: '#0284C7',
        emissive: '#0369A1',
        emissiveIntensity: 0.35,
      });
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(pin.x, pin.elevation, pin.y);
      scene.add(pMesh);
      pinMeshes.push({ mesh: pMesh, pin });
      disposables.push(pGeo, pMat);
    });

    // Linha de trena 3D
    if (measurePts.length === 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(measurePts);
      const lineMat = new THREE.LineBasicMaterial({ color: '#F59E0B' });
      const line = new THREE.Line(lineGeo, lineMat);
      scene.add(line);
      disposables.push(lineGeo, lineMat);
    }

    // Raycaster para Pins e Trena 3D
    const raycaster = new THREE.Raycaster();
    const pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX;
      pointerDownPos.y = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);

      const pinHits = raycaster.intersectObjects(pinMeshes.map((p) => p.mesh), false);
      if (pinHits.length > 0) {
        const hitObj = pinHits[0].object;
        const found = pinMeshes.find((p) => p.mesh === hitObj);
        if (found) {
          setActivePin(found.pin);
          return;
        }
      }

      if (measureModeRef.current) {
        const hits = raycaster.intersectObjects(pickableMeshes, false);
        if (hits.length > 0) {
          const pt = hits[0].point.clone();
          pt.y += 0.03;
          setMeasurePts((prev) => (prev.length >= 2 ? [pt] : [...prev, pt]));
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [project, mediaMap, showCeiling, showExternal, showItems, doorsOpen, measurePts]);

  const setCameraPreset = (preset: 'iso' | 'top' | 'front') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    const c = sceneCenterRef.current;
    if (!cam || !ctrl) return;
    if (preset === 'top') {
      cam.position.set(c.x, 28, c.z + 0.01);
    } else if (preset === 'front') {
      cam.position.set(c.x, 4.5, c.z + 22);
    } else {
      cam.position.set(c.x + 15, 14, c.z + 18);
    }
    ctrl.target.set(c.x, 0.8, c.z);
    ctrl.update();
  };

  const measure3DDist = measurePts.length === 2 ? measurePts[0].distanceTo(measurePts[1]) : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-200">
      {webglError ? (
        <div className="flex h-full items-center justify-center p-6 text-center text-sm text-red-700">
          Não foi possível iniciar o motor 3D WebGL: {webglError}
        </div>
      ) : (
        <div ref={mountRef} className="h-full w-full" />
      )}

      {/* Barra de controles flutuantes 3D */}
      <div className="no-print absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 text-xs shadow-md backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setCameraPreset('iso')}
            className="rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Isométrica
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('top')}
            className="rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Topo
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('front')}
            className="rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Frente
          </button>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 text-xs shadow-md backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setShowCeiling((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
              showCeiling ? 'bg-sky-700 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {showCeiling ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            Teto
          </button>
          <button
            type="button"
            onClick={() => setShowExternal((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
              showExternal ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Trees className="h-3.5 w-3.5" />
            Externo
          </button>
          <button
            type="button"
            onClick={() => setShowItems((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
              showItems ? 'bg-slate-800 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Sofa className="h-3.5 w-3.5" />
            Móveis
          </button>
          <button
            type="button"
            onClick={() => setDoorsOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
              doorsOpen ? 'bg-amber-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <DoorOpen className="h-3.5 w-3.5" />
            Portas
          </button>
          <button
            type="button"
            onClick={() => {
              setMeasureMode((v) => !v);
              setMeasurePts([]);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium ${
              measureMode ? 'bg-amber-500 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            Trena 3D
          </button>
        </div>
      </div>

      {measureMode && (
        <div className="no-print absolute bottom-20 left-1/2 z-10 -translate-x-1/2 rounded-xl border border-amber-300 bg-white/95 px-4 py-2 text-xs font-semibold text-slate-900 shadow-lg md:bottom-4 tabular-nums">
          {measure3DDist !== null
            ? `Distância 3D: ${measure3DDist.toFixed(2)} m (${Math.round(measure3DDist * 100)} cm)`
            : measurePts.length === 1
              ? 'Clique no 2º ponto no modelo 3D'
              : 'Clique em dois pontos no modelo 3D para medir'}
        </div>
      )}

      {project.walls.length === 0 && project.zones.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="rounded-xl border border-slate-200 bg-white/90 px-4 py-3 text-center text-xs text-slate-600 shadow">
            <Home className="mx-auto mb-1 h-5 w-5 text-slate-400" />
            Adicione seu terreno e cômodos na aba <strong>Planta 2D</strong> para visualizar aqui em 3D.
          </div>
        </div>
      )}

      {/* Lightbox de Pin de Foto */}
      {activePin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="max-w-lg overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Camera className="h-4 w-4 text-sky-700" />
                {activePin.title}
              </div>
              <button type="button" onClick={() => setActivePin(null)} className="rounded p-1 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            {mediaMap[activePin.mediaId] && (
              <img src={mediaMap[activePin.mediaId]} alt={activePin.title} className="max-h-[70vh] w-full object-contain" />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
