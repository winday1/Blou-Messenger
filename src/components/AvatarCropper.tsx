import { Camera, Check, ImagePlus, RotateCcw, ZoomIn } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

interface AvatarCropperProps {
  value: string | null;
  onChange: (croppedDataUrl: string | null) => void;
  onSkip: () => void;
}

const PREVIEW_SIZE = 220;
const OUTPUT_SIZE = 512;

export function AvatarCropper({ value, onChange, onSkip }: AvatarCropperProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!sourceUrl) {
      setLoadedImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      setLoadedImg(img);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = sourceUrl;
  }, [sourceUrl]);

  const drawCropPreview = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    const minSide = Math.min(loadedImg.width, loadedImg.height);
    const baseScale = PREVIEW_SIZE / minSide;
    const scale = baseScale * zoom;

    const drawW = loadedImg.width * scale;
    const drawH = loadedImg.height * scale;
    const x = (PREVIEW_SIZE - drawW) / 2 + offset.x;
    const y = (PREVIEW_SIZE - drawH) / 2 + offset.y;

    ctx.save();
    ctx.beginPath();
    ctx.arc(PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(loadedImg, x, y, drawW, drawH);
    ctx.restore();
  }, [loadedImg, zoom, offset]);

  useEffect(() => {
    drawCropPreview();
  }, [drawCropPreview]);

  const exportCroppedDataUrl = useCallback((): string | null => {
    if (!loadedImg) return null;
    const out = document.createElement('canvas');
    out.width = OUTPUT_SIZE;
    out.height = OUTPUT_SIZE;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    const minSide = Math.min(loadedImg.width, loadedImg.height);
    const baseScale = OUTPUT_SIZE / minSide;
    const scale = baseScale * zoom;
    const ratio = OUTPUT_SIZE / PREVIEW_SIZE;

    const drawW = loadedImg.width * scale;
    const drawH = loadedImg.height * scale;
    const x = (OUTPUT_SIZE - drawW) / 2 + offset.x * ratio;
    const y = (OUTPUT_SIZE - drawH) / 2 + offset.y * ratio;

    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
    ctx.drawImage(loadedImg, x, y, drawW, drawH);
    return out.toDataURL('image/jpeg', 0.85);
  }, [loadedImg, zoom, offset]);

  const handleConfirmCrop = () => {
    const cropped = exportCroppedDataUrl();
    if (cropped) {
      onChange(cropped);
      setSourceUrl(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Caméra indisponible sur ce navigateur. Importez une image.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError('Accès caméra refusé. Vous pouvez importer une image depuis votre appareil.');
    }
  };

  const handleCaptureCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const tmp = document.createElement('canvas');
    tmp.width = video.videoWidth;
    tmp.height = video.videoHeight;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;
    ctx.translate(tmp.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, tmp.width, tmp.height);
    const dataUrl = tmp.toDataURL('image/jpeg', 0.92);
    stopCamera();
    setSourceUrl(dataUrl);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, origX: offset.x, origY: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const maxShift = PREVIEW_SIZE * 0.65 * zoom;
    setOffset({
      x: Math.max(-maxShift, Math.min(maxShift, dragStartRef.current.origX + dx)),
      y: Math.max(-maxShift, Math.min(maxShift, dragStartRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {cameraActive ? (
        <div className="flex flex-col items-center space-y-4">
          <div className="relative w-[220px] h-[220px] rounded-full overflow-hidden border-2 border-[#080808] dark:border-white bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCaptureCamera}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold inline-flex items-center gap-2"
            >
              <Camera className="w-4 h-4" />
              <span>Capturer</span>
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium text-[#8A8A8A]"
            >
              Annuler
            </button>
          </div>
        </div>
      ) : sourceUrl && loadedImg ? (
        <div className="flex flex-col items-center space-y-4">
          <div className="relative rounded-full p-1 border border-[#EAEAEA] dark:border-[#242424]">
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="rounded-full touch-none cursor-grab active:cursor-grabbing bg-[#F5F5F5] dark:bg-[#141414]"
            />
          </div>
          <p className="text-xs text-[#8A8A8A]">Glisse l’image pour la centrer et ajuste le zoom</p>
          <div className="w-full max-w-[240px] flex items-center gap-2.5">
            <ZoomIn className="w-4 h-4 text-[#8A8A8A] shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="Zoom"
              className="w-full accent-[#080808] dark:accent-white"
            />
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleConfirmCrop}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Valider le recadrage</span>
            </button>
            <button
              type="button"
              onClick={() => setSourceUrl(null)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium text-[#8A8A8A]"
            >
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center space-y-5">
          <div className="w-36 h-36 rounded-full border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] flex items-center justify-center overflow-hidden">
            {value ? (
              <img src={value} alt="Photo de profil" className="w-full h-full object-cover" />
            ) : (
              <Camera className="w-10 h-10 text-[#8A8A8A]" />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 w-full">
            <button
              type="button"
              onClick={handleStartCamera}
              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] hover:border-[#080808] dark:hover:border-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Camera className="w-4 h-4" />
              <span>Prendre une photo</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] hover:border-[#080808] dark:hover:border-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Importer une image</span>
            </button>
          </div>

          {value && (
            <button
              type="button"
              onClick={() => {
                setSourceUrl(value);
              }}
              className="text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recadrer à nouveau</span>
            </button>
          )}
        </div>
      )}

      {cameraError && (
        <p className="text-xs text-center text-red-600 dark:text-red-400">{cameraError}</p>
      )}

      {!cameraActive && !sourceUrl && (
        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => {
              onChange(null);
              onSkip();
            }}
            className="min-h-[40px] px-4 text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white transition-colors"
          >
            Ignorer cette étape
          </button>
        </div>
      )}
    </div>
  );
}
