import { useState, useRef, type ReactNode } from "react";
import { cn } from "../../lib/utils";

interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  align?: "left" | "center" | "right";
  className?: string;
}

export function Tooltip({
  content,
  children,
  side = "bottom",
  align = "right",
  className,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const handleOpen = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const handleClose = () => {
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 80);
  };

  const positionClass =
    side === "top" ? "bottom-full mb-2" : "top-full mt-2";

  const alignClass =
    align === "left"
      ? "left-0"
      : align === "center"
        ? "left-1/2 -translate-x-1/2"
        : "right-0";

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
    >
      {children}
      {open && (
        <div
          role="tooltip"
          onMouseEnter={handleOpen}
          onMouseLeave={handleClose}
          className={cn(
            "absolute z-50 w-72 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-[11px] text-slate-100 shadow-xl leading-relaxed whitespace-pre-line animate-tooltip-in",
            positionClass,
            alignClass,
            className,
          )}
        >
          {content}
        </div>
      )}
    </span>
  );
}
