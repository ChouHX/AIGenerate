import { useEffect } from "react";
import {
  Cpu,
  Folder,
  LayoutGrid,
  Loader2,
  LogOut,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { STORES } from "../config/stores";
import type { GenerationJob, PoolStats, PublicConfig, StoreRecord } from "../types";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Separator } from "./ui/separator";
import { Sheet } from "./ui/sheet";

export type SidebarSection = "overview" | "settings" | "store";

interface StoreSidebarProps {
  section: SidebarSection;
  activeStoreId: string | null;
  records: StoreRecord[];
  jobs: GenerationJob[];
  pool: PoolStats;
  config: PublicConfig | null;
  onNavigate: (section: SidebarSection, storeId?: string) => void;
  onLogout?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const ACCENT_DOT: Record<string, string> = {
  emerald: "bg-emerald-500",
  teal: "bg-teal-500",
  sky: "bg-sky-500",
  blue: "bg-blue-500",
  indigo: "bg-indigo-500",
  violet: "bg-violet-500",
  purple: "bg-purple-500",
  amber: "bg-amber-500",
  orange: "bg-orange-500",
  rose: "bg-rose-500",
};

export function StoreSidebar({
  section,
  activeStoreId,
  records,
  jobs,
  pool,
  config,
  onNavigate,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: StoreSidebarProps) {
  const countByStore = records.reduce<Record<string, number>>((acc, rec) => {
    acc[rec.storeId] = (acc[rec.storeId] || 0) + 1;
    return acc;
  }, {});

  const runningByStore = jobs.reduce<Record<string, number>>((acc, job) => {
    if (
      job.status === "queued" ||
      job.status === "analyzing" ||
      job.status === "planning" ||
      job.status === "generating"
    ) {
      acc[job.storeId] = (acc[job.storeId] || 0) + 1;
    }
    return acc;
  }, {});

  useEffect(() => {
    if (!mobileOpen) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) onCloseMobile();
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, [mobileOpen, onCloseMobile]);

  const renderContent = (isMobile = false) => (
    <aside className="w-64 shrink-0 bg-card border-r border-border flex flex-col h-full select-none">
      <div className="px-4 py-4 flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            onNavigate("overview");
            onCloseMobile();
          }}
          className="flex-1 h-auto p-1 justify-start hover:bg-transparent group"
        >
          <div className="flex items-center gap-2.5 text-left">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-foreground group-hover:text-primary transition">
                AI生图工作台
              </div>
              <div className="text-[11px] text-muted-foreground font-normal">
                管理后台 · 归档中心
              </div>
            </div>
          </div>
        </Button>
        {isMobile && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onCloseMobile}
            aria-label="关闭菜单"
            className="shrink-0"
          >
            <X className="w-4 h-4" />
          </Button>
        )}
      </div>

      <Separator />

      {/* Primary Navigation */}
      <div className="p-2.5 space-y-1">
        <Button
          variant="ghost"
          onClick={() => {
            onNavigate("overview");
            onCloseMobile();
          }}
          className={cn(
            "w-full justify-between px-3 h-9 text-sm",
            section === "overview"
              ? "bg-accent text-accent-foreground hover:bg-blue-100/70 hover:text-accent-foreground"
              : "text-foreground",
          )}
        >
          <span className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4" />
            <span>全部门店文件夹</span>
          </span>
          <Badge variant="secondary" className="font-normal">
            {STORES.length}
          </Badge>
        </Button>

        <Button
          variant="ghost"
          onClick={() => {
            onNavigate("settings");
            onCloseMobile();
          }}
          className={cn(
            "w-full justify-between px-3 h-9 text-sm",
            section === "settings"
              ? "bg-accent text-accent-foreground hover:bg-blue-100/70 hover:text-accent-foreground"
              : "text-foreground",
          )}
        >
          <span className="flex items-center gap-2">
            <Settings className="w-4 h-4" />
            <span>后台系统配置</span>
          </span>
          <Badge variant={config?.isReady ? "success" : "warning"}>
            {config?.isReady ? "就绪" : "待配置"}
          </Badge>
        </Button>
      </div>

      <Separator />

      {/* Store folders list */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-2.5 py-2 space-y-0.5">
        <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          所属门店 ({STORES.length})
        </div>
        {STORES.map((store) => {
          const isActive = section === "store" && activeStoreId === store.id;
          const count = countByStore[store.id] || 0;
          const running = runningByStore[store.id] || 0;
          return (
            <Button
              key={store.id}
              variant={isActive ? "default" : "ghost"}
              onClick={() => {
                onNavigate("store", store.id);
                onCloseMobile();
              }}
              className={cn(
                "w-full justify-start gap-2 px-2.5 h-9 text-sm",
                !isActive && "text-foreground",
              )}
            >
              <span
                className={cn(
                  "w-2 h-2 rounded-full shrink-0",
                  isActive ? "bg-white" : ACCENT_DOT[store.accent] || "bg-slate-400",
                )}
              />
              <Folder
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  isActive ? "text-white/90" : "text-muted-foreground",
                )}
              />
              <span className="flex-1 truncate text-left font-medium">{store.name}</span>
              {running > 0 && (
                <Loader2
                  className={cn(
                    "w-3.5 h-3.5 animate-spin shrink-0",
                    isActive ? "text-white" : "text-primary",
                  )}
                />
              )}
              <span
                className={cn(
                  "text-xs px-1.5 py-0.5 rounded-md tabular-nums",
                  isActive
                    ? "bg-white/20 text-white"
                    : count > 0
                      ? "bg-accent text-accent-foreground font-medium"
                      : "text-muted-foreground",
                )}
              >
                {count}
              </span>
            </Button>
          );
        })}
      </div>

      <Separator />

      {/* Bottom worker pool status */}
      <div className="px-3.5 py-2.5 bg-slate-50/70 text-[11px] text-muted-foreground flex items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Cpu className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="tabular-nums truncate">
            线程 {pool.activeWorkers}/{pool.maxConcurrency}
            {pool.queuedWorkers > 0 ? ` (排${pool.queuedWorkers})` : ""}
          </span>
        </span>
        {onLogout ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={onLogout}
            title="退出管理后台"
            className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-destructive shrink-0"
          >
            <LogOut className="w-3 h-3" />
            <span>退出</span>
          </Button>
        ) : (
          <span className="tabular-nums shrink-0">归档 {records.length} 条</span>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:flex h-full">{renderContent(false)}</div>

      <Sheet
        open={mobileOpen}
        onOpenChange={(open) => {
          if (!open) onCloseMobile();
        }}
        side="left"
        className="lg:hidden"
      >
        {renderContent(true)}
      </Sheet>
    </>
  );
}
