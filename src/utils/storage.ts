import type { ProjectData } from '../types/plan';

const DB_NAME = 'casa-planta-3d-db';
const DB_VERSION = 1;
const STORE_PROJECT = 'project';
const STORE_MEDIA = 'media';
const PROJECT_KEY = 'current';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECT)) {
        db.createObjectStore(STORE_PROJECT);
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro ao abrir IndexedDB.'));
  });
}

export async function saveProjectToDB(project: ProjectData): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECT, 'readwrite');
    tx.objectStore(STORE_PROJECT).put(project, PROJECT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erro ao salvar projeto.'));
  });
}

export async function loadProjectFromDB(): Promise<ProjectData | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECT, 'readonly');
      const req = tx.objectStore(STORE_PROJECT).get(PROJECT_KEY);
      req.onsuccess = () => resolve((req.result as ProjectData) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveMediaToDB(id: string, dataUrl: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    tx.objectStore(STORE_MEDIA).put(dataUrl, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadMediaFromDB(id: string): Promise<string | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).get(id);
      req.onsuccess = () => resolve((req.result as string) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function loadAllMediaFromDB(): Promise<Record<string, string>> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      tx.oncomplete = () => {
        const out: Record<string, string> = {};
        const keys = keysReq.result as string[];
        const vals = valsReq.result as string[];
        for (let i = 0; i < keys.length; i++) {
          out[keys[i]] = vals[i];
        }
        resolve(out);
      };
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    return {};
  }
}

export async function deleteMediaFromDB(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    tx.objectStore(STORE_MEDIA).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllStorage(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECT, STORE_MEDIA], 'readwrite');
    tx.objectStore(STORE_PROJECT).clear();
    tx.objectStore(STORE_MEDIA).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Redimensiona e comprime imagem carregada pelo usuário mantendo proporção.
 */
export function compressImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.85
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida ou corrompida.'));
      img.onload = () => {
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (w > maxDimension || h > maxDimension) {
          const ratio = Math.min(maxDimension / w, maxDimension / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D indisponível.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', quality),
          width: w,
          height: h,
        });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export interface ProjectBundle {
  format: 'casa-planta-3d-bundle';
  exportedAt: string;
  project: ProjectData;
  media: Record<string, string>;
}

export function collectReferencedMediaIds(project: ProjectData): string[] {
  const ids = new Set<string>();
  if (project.satellite.mediaId) ids.add(project.satellite.mediaId);
  for (const w of project.walls) {
    if (w.sideA.photoTextureId) ids.add(w.sideA.photoTextureId);
    if (w.sideA.photoRawId) ids.add(w.sideA.photoRawId);
    if (w.sideB.photoTextureId) ids.add(w.sideB.photoTextureId);
    if (w.sideB.photoRawId) ids.add(w.sideB.photoRawId);
  }
  for (const p of project.photoPins) {
    if (p.mediaId) ids.add(p.mediaId);
  }
  return Array.from(ids);
}

export function exportProjectBundle(
  project: ProjectData,
  mediaMap: Record<string, string>
): string {
  const referenced = collectReferencedMediaIds(project);
  const media: Record<string, string> = {};
  for (const id of referenced) {
    if (mediaMap[id]) media[id] = mediaMap[id];
  }
  const bundle: ProjectBundle = {
    format: 'casa-planta-3d-bundle',
    exportedAt: new Date().toISOString(),
    project,
    media,
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseProjectBundle(jsonText: string): {
  project: ProjectData;
  media: Record<string, string>;
} {
  const parsed = JSON.parse(jsonText) as Partial<ProjectBundle> & Partial<ProjectData>;
  if (parsed.format === 'casa-planta-3d-bundle' && parsed.project) {
    return {
      project: parsed.project,
      media: parsed.media ?? {},
    };
  }
  if (parsed.version === 1 && Array.isArray(parsed.walls)) {
    return {
      project: parsed as ProjectData,
      media: {},
    };
  }
  throw new Error('Arquivo JSON não reconhecido como projeto CasaPlanta 3D.');
}
