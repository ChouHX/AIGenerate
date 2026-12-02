import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

type AlertVariant = "default" | "info" | "success" | "warning" | "destructive";

const ALERT_VARIANTS: Record<AlertVariant, string> = {
  default: "bg-card border-border text-foreground",
  info: "bg-blue-50/80 border-blue-200 text-blue-900",
  success: "bg-emerald-50/80 border-emerald-200 text-emerald-800",
  warning: "bg-amber-50/90 border-amber-200 text-amber-900",
  destructive: "bg-rose-50/90 border-rose-200 text-rose-700",
};

export function Alert({
  variant = "default",
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: AlertVariant }) {
  return (
    <div
      role="alert"
      className={cn(
        "w-full rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2",
        ALERT_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
