import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Upload, X } from 'lucide-react';
import type { Point2D, Wall } from '../types/plan';
import { getWallVector } from '../utils/geometry';
import { rectifyImageOnCanvas } from '../utils/homography';
import { compressImageFile } from '../utils/storage';

interface PhotoRectifierModalProps {
  isOpen: boolean;
  wall: Wall | null;
  side: 'A' | 'B';
  initialRawDataUrl: string | null;
  onClose: () => void;
  onApply: (rawDataUrl: string, rectifiedDataUrl: string, quad: [Point2D, Point2D, Point2D, Point2D]) => void;
}

const DEFAULT_QUAD: [Point2D, Point2D, Point2D, Point2D] = [
  { x: 0.12, y: 0.12 },
  { x: 0.88, y: 0.12 },
  { x: 0.88, y: 0.88 },
  { x: 0.12, y: 0.88 },
];

export const PhotoRectifierModal: React.FC<PhotoRectifierModalProps> = ({
  isOpen,
  wall,
  side,
  initialRawDataUrl,
  onClose,
  onApply,
}) => {
  const [rawDataUrl, setRawDataUrl] = useState<string | null>(initialRawDataUrl);
  const [quad, setQuad] = useState<[Point2D, Point2D, Point2D, Point2D]>(DEFAULT_QUAD);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen || !wall) return;
    setRawDataUrl(initialRawDataUrl);
    const savedQuad = side === 'A' ? wall.sideA.photoQuad : wall.sideB.photoQuad;
    setQuad(savedQuad ? [...savedQuad] as [Point2D, Point2D, Point2D, Point2D] : [...DEFAULT_QUAD] as [Point2D, Point2D, Point2D, Point2D]);
    setPreviewUrl(null);
    setError(null);
  }, [isOpen, wall, side, initialRawDataUrl]);

  useEffect(() => {
    if (!rawDataUrl || !wall) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      try {
        const { length } = getWallVector(wall);
        const ratio = Math.max(0.4, Math.min(4, length / Math.max(0.5, wall.height)));
        const outW = ratio >= 1 ? 768 : Math.round(512 * ratio);
        const outH = ratio >= 1 ? Math.round(768 / ratio) : 512;
        const rectified = rectifyImageOnCanvas(img, quad, Math.max(128, outW), Math.max(128, outH));
        setPreviewUrl(rectified);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Erro ao retificar perspectiva.');
      }
    };
    img.src = rawDataUrl;
  }, [rawDataUrl, quad, wall]);

  if (!isOpen || !wall) return null;

  const { length } = getWallVector(wall);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    try {
      const { dataUrl } = await compressImageFile(file, 1400, 0.85);
      setRawDataUrl(dataUrl);
      setQuad([...DEFAULT_QUAD] as [Point2D, Point2D, Point2D, Point2D]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar imagem.');
    } finally {
      setProcessing(false);
    }
  };

  const updatePointFromClient = (clientX: number, clientY: number, idx: number) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || box.width < 10 || box.height < 10) return;
    const nx = Math.max(0.01, Math.min(0.99, (clientX - box.left) / box.width));
    const ny = Math.max(0.01, Math.min(0.99, (clientY - box.top) / box.height));
    setQuad((prev) => {
      const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
      next[idx] = { x: nx, y: ny };
      return next;
    });
  };

  const handleConfirm = () => {
    if (!rawDataUrl || !imgRef.current) return;
    setProcessing(true);
    try {
      const ratio = Math.max(0.4, Math.min(4, length / Math.max(0.5, wall.height)));
      const outW = ratio >= 1 ? 1024 : Math.round(768 * ratio);
      const outH = ratio >= 1 ? Math.round(1024 / ratio) : 768;
      const hiRes = rectifyImageOnCanvas(imgRef.current, quad, Math.max(256, outW), Math.max(256, outH));
      onApply(rawDataUrl, hiRes, quad);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar textura 3D.');
    } finally {
      setProcessing(false);
    }
  };

  const cornerLabels = ['1. Sup. Esq', '2. Sup. Dir', '3. Inf. Dir', '4. Inf. Esq'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Embutir Foto Real na Parede 3D — {wall.name} (Face {side})
            </h2>
            <p className="text-xs text-slate-500">
              Dimensão real da face: {length.toFixed(2)} m × {wall.height.toFixed(2)} m. Arraste os 4 cantos sobre os cantos reais da parede na foto.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Foto Original (marque os 4 cantos)
              </span>
              <div className="flex gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  {rawDataUrl ? 'Trocar Foto' : 'Enviar Foto'}
                  <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                </label>
                {rawDataUrl && (
                  <button
                    type="button"
                    onClick={() => setQuad([...DEFAULT_QUAD] as [Point2D, Point2D, Point2D, Point2D])}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Resetar
                  </button>
                )}
              </div>
            </div>

            {!rawDataUrl ? (
              <label className="flex min-h-[260px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-sky-500 hover:bg-sky-50/40">
                <Upload className="mb-2 h-8 w-8 text-slate-400" />
                <span className="text-sm font-medium text-slate-700">
                  Clique para escolher ou tirar foto da parede/muro
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  A foto será desentortada e encaixada exatamente ao redor das portas e janelas no 3D.
                </span>
                <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              </label>
            ) : (
              <div
                ref={containerRef}
                className="relative select-none overflow-hidden rounded-lg border border-slate-300 bg-slate-900 touch-none"
                onPointerMove={(e) => {
                  if (draggingIdx !== null) {
                    updatePointFromClient(e.clientX, e.clientY, draggingIdx);
                  }
                }}
                onPointerUp={() => setDraggingIdx(null)}
                onPointerLeave={() => setDraggingIdx(null)}
              >
                <img
                  src={rawDataUrl}
                  alt="Foto original da parede"
                  className="block w-full h-auto max-h-[380px] object-contain pointer-events-none"
                />
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <polygon
                    points={quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                    fill="rgba(14, 165, 233, 0.16)"
                    stroke="#0EA5E9"
                    strokeWidth="0.6"
                  />
                </svg>
                {quad.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                      setDraggingIdx(idx);
                    }}
                    style={{
                      left: `${p.x * 100}%`,
                      top: `${p.y * 100}%`,
                    }}
                    title={cornerLabels[idx]}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 cursor-grab items-center justify-center rounded-full border-2 border-white bg-sky-600 text-[11px] font-bold text-white shadow-md active:cursor-grabbing"
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Prévia Retificada para o 3D ({length.toFixed(2)} m × {wall.height.toFixed(2)} m)
            </span>
            <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 p-2">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Prévia retificada"
                  className="max-h-[340px] w-auto rounded border border-slate-300 shadow-xs"
                />
              ) : (
                <span className="text-xs text-slate-500">
                  Envie uma foto ao lado para visualizar a retificação em perspectiva.
                </span>
              )}
            </div>
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!previewUrl || processing}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            {processing ? 'Aplicando...' : 'Aplicar na Parede 3D'}
          </button>
        </div>
      </div>
    </div>
  );
};
