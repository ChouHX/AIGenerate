import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import type { SavedImage } from "../types";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";

interface ImageLightboxProps {
  images: SavedImage[];
  currentIndex: number;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
}

export function ImageLightbox({
  images,
  currentIndex,
  onClose,
  onChangeIndex,
}: ImageLightboxProps) {
  const current = images[currentIndex];
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && currentIndex > 0) onChangeIndex(currentIndex - 1);
      if (e.key === "ArrowRight" && currentIndex < images.length - 1) {
        onChangeIndex(currentIndex + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentIndex, images.length, onClose, onChangeIndex]);

  if (!current) return null;

  const roleLabel =
    current.source === "generated"
      ? "生成效果图"
      : current.role === "price_tag"
        ? "价签图"
        : current.role === "product"
          ? "商品图"
          : "本地上传";

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/88 flex flex-col items-center justify-between p-3 sm:p-5 animate-dialog-overlay-in"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="w-full max-w-4xl flex items-center justify-between gap-2 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <Badge className="bg-white/15 text-white border-transparent tabular-nums">
            {currentIndex + 1} / {images.length}
          </Badge>
          <Badge className="bg-blue-500/35 text-blue-100 border-transparent">
            {roleLabel}
          </Badge>
          <span className="hidden sm:inline text-xs text-slate-300 truncate">
            {current.filename}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <a
            href={current.url}
            download={current.filename}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-lg bg-primary hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap transition"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>
              <span className="sm:hidden">下载</span>
              <span className="hidden sm:inline">下载图片</span>
            </span>
          </a>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="关闭预览"
            className="h-8 px-2 sm:px-3 bg-white/10 hover:bg-white/20 text-white hover:text-white whitespace-nowrap"
          >
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
            <span className="hidden sm:inline">关闭</span>
          </Button>
        </div>
      </div>

      {/* Center Image Stage (supports swipe left/right on mobile) */}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center max-w-4xl w-full my-3 animate-dialog-content-in"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || images.length <= 1) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const delta = endX - touchStartX.current;
          touchStartX.current = null;
          if (delta > 45 && currentIndex > 0) {
            onChangeIndex(currentIndex - 1);
          } else if (delta < -45 && currentIndex < images.length - 1) {
            onChangeIndex(currentIndex + 1);
          }
        }}
      >
        {images.length > 1 && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onChangeIndex(Math.max(0, currentIndex - 1))}
            disabled={currentIndex === 0}
            className="absolute left-1 sm:left-2 z-10 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-black/55 hover:bg-black/75 text-white hover:text-white"
            aria-label="上一张"
          >
            <ChevronLeft className="w-5 h-5" />
          </Button>
        )}

        <img
          src={current.url}
          alt={current.filename}
          className="max-h-[76dvh] max-w-full object-contain rounded-xl shadow-2xl bg-slate-900 select-none"
        />

        {images.length > 1 && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onChangeIndex(Math.min(images.length - 1, currentIndex + 1))}
            disabled={currentIndex === images.length - 1}
            className="absolute right-1 sm:right-2 z-10 h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-black/55 hover:bg-black/75 text-white hover:text-white"
            aria-label="下一张"
          >
            <ChevronRight className="w-5 h-5" />
          </Button>
        )}
      </div>

      {/* Bottom Meta Bar */}
      <div
        className="w-full max-w-4xl flex items-center justify-center gap-2 text-[11px] text-slate-300 shrink-0 min-h-6"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="sm:hidden truncate max-w-[75vw] text-slate-400">{current.filename}</span>
        {current.description && (
          <span className="bg-white/10 px-2.5 py-0.5 rounded-md font-mono whitespace-nowrap">
            {current.description}
          </span>
        )}
      </div>
    </div>
  );
}
