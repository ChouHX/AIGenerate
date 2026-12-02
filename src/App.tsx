import { useState, useEffect, useMemo, useCallback } from "react";
import {
  ArrowLeft,
  Folder,
  FolderOpen,
  Menu,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { STORE_MAP, STORES, getTodayDateString } from "./config/stores";
import type {
  GenerationJob,
  PoolStats,
  PublicConfig,
  SavedImage,
  StoreRecord,
} from "./types";
import {
  deleteStoreRecord,
  fetchConfig,
  fetchJobs,
  loadAllRecords,
  saveStoreRecord,
  updateStoreRecord,
} from "./services/recordStorage";
import { StoreSidebar, type SidebarSection } from "./components/StoreSidebar";
import { StoreOverview } from "./components/StoreOverview";
import { AiStudio } from "./components/AiStudio";
import { FolderGallery } from "./components/FolderGallery";
import { SettingsView } from "./components/SettingsView";
import { ImageLightbox } from "./components/ImageLightbox";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Badge } from "./components/ui/badge";
import { TabsList, TabsTrigger } from "./components/ui/tabs";

export default function App() {
  const [section, setSection] = useState<SidebarSection>("overview");
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [storeTab, setStoreTab] = useState<"studio" | "folder">("studio");
  const [storeSearch, setStoreSearch] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [records, setRecords] = useState<StoreRecord[]>([]);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [pool, setPool] = useState<PoolStats>({
    activeWorkers: 0,
    queuedWorkers: 0,
    maxConcurrency: 4,
  });

  const [lightbox, setLightbox] = useState<{ images: SavedImage[]; index: number } | null>(null);

  useEffect(() => {
    fetchConfig().then((cfg) => {
      if (cfg) {
        setConfig(cfg);
        setPool((prev) => ({ ...prev, maxConcurrency: cfg.maxConcurrency }));
      }
    });
    loadAllRecords().then(setRecords);
    fetchJobs().then(({ jobs: loadedJobs, pool: p }) => {
      setJobs(loadedJobs);
      setPool(p);
    });
  }, []);

  const upsertJobState = useCallback((job: GenerationJob, nextPool?: PoolStats) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === job.id);
      if (idx === -1) return [job, ...prev];
      const next = [...prev];
      next[idx] = job;
      return next;
    });
    if (nextPool) setPool(nextPool);
  }, []);

  const removeJobState = useCallback((id: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== id));
  }, []);

  useEffect(() => {
    const es = new EventSource("/api/jobs/stream");
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as { type: string; payload: any };
        if (parsed.type === "init") {
          if (Array.isArray(parsed.payload?.jobs)) setJobs(parsed.payload.jobs);
          if (parsed.payload?.pool) setPool(parsed.payload.pool);
        } else if (parsed.type === "job_update") {
          const updatedJob = parsed.payload?.job as GenerationJob | undefined;
          if (updatedJob) upsertJobState(updatedJob, parsed.payload?.pool);
        } else if (parsed.type === "job_deleted") {
          const id = parsed.payload?.id;
          if (id) removeJobState(id);
          if (parsed.payload?.pool) setPool(parsed.payload.pool);
        } else if (parsed.type === "record_saved") {
          const savedRec = parsed.payload?.record as StoreRecord | undefined;
          if (savedRec) {
            setRecords((prev) => [savedRec, ...prev.filter((r) => r.id !== savedRec.id)]);
          }
        }
      } catch {
        /* ignore */
      }
    };
    return () => {
      es.close();
    };
  }, [upsertJobState, removeJobState]);

  const hasActiveJobs = useMemo(
    () =>
      jobs.some(
        (j) =>
          j.status === "queued" ||
          j.status === "analyzing" ||
          j.status === "planning" ||
          j.status === "generating",
      ),
    [jobs],
  );

  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = setInterval(() => {
      fetchJobs()
        .then(({ jobs: latest, pool: p }) => {
          setJobs(latest);
          setPool(p);
          if (latest.some((j) => j.savedRecordId)) {
            loadAllRecords().then(setRecords);
          }
        })
        .catch(() => {
          /* ignore */
        });
    }, 1500);
    return () => clearInterval(timer);
  }, [hasActiveJobs]);

  const activeStore =
    section === "store" && activeStoreId ? STORE_MAP[activeStoreId] || null : null;

  const activeStoreRecords = useMemo(() => {
    if (!activeStore) return [];
    return records.filter((r) => r.storeId === activeStore.id);
  }, [records, activeStore]);

  const activeStoreJobs = useMemo(() => {
    if (!activeStore) return [];
    return jobs.filter((j) => j.storeId === activeStore.id);
  }, [jobs, activeStore]);

  const today = getTodayDateString();
  const todayRecordsCount = useMemo(
    () => records.filter((r) => r.effectiveDate === today).length,
    [records, today],
  );
  const totalSavedImages = useMemo(
    () => records.reduce((sum, r) => sum + r.images.length, 0),
    [records],
  );

  const handleNavigate = useCallback((nextSection: SidebarSection, storeId?: string) => {
    setSection(nextSection);
    if (nextSection === "store" && storeId) {
      setActiveStoreId(storeId);
      setStoreTab("studio");
    } else if (nextSection !== "store") {
      setActiveStoreId(null);
    }
  }, []);

  const handleEnterStore = useCallback(
    (storeId: string, initialTab: "studio" | "folder" = "studio") => {
      setSection("store");
      setActiveStoreId(storeId);
      setStoreTab(initialTab);
    },
    [],
  );

  const handleSaveRecord = useCallback(
    async (record: StoreRecord, sourceJobId?: string): Promise<void> => {
      const saved = await saveStoreRecord(record, sourceJobId);
      setRecords((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
    },
    [],
  );

  const handleUpdateRecord = useCallback(async (record: StoreRecord): Promise<void> => {
    const updated = await updateStoreRecord(record);
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  }, []);

  const handleDeleteRecord = useCallback(async (storeId: string, id: string): Promise<void> => {
    await deleteStoreRecord(storeId, id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handlePreviewImages = useCallback((images: SavedImage[], index: number) => {
    setLightbox({ images, index });
  }, []);

  return (
    <div className="flex h-[100dvh] bg-background text-foreground overflow-hidden">
      <StoreSidebar
        section={section}
        activeStoreId={activeStoreId}
        records={records}
        jobs={jobs}
        pool={pool}
        config={config}
        onNavigate={handleNavigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top bar */}
        <header className="px-3 sm:px-6 py-2.5 sm:py-3 bg-card border-b border-border flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Button
              variant="secondary"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden shrink-0 h-8 w-8"
              aria-label="打开门店菜单"
            >
              <Menu className="w-4 h-4" />
            </Button>

            {section === "store" && activeStore && (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleNavigate("overview")}
                  className="shrink-0 px-2 sm:px-3"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">全部门店</span>
                </Button>
                <span className="text-slate-300 hidden sm:inline">/</span>
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <Folder className="w-4 h-4 text-primary shrink-0" />
                  <h1 className="text-sm sm:text-base font-bold text-foreground truncate">
                    {activeStore.name}
                  </h1>
                </div>
              </div>
            )}

            {section === "overview" && (
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder="搜索门店名称（如：尔湾、法拉盛、圣盖博）..."
                  className="pl-9 pr-8 h-8 sm:h-9 bg-slate-50/70 focus-visible:bg-card"
                />
                {storeSearch && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setStoreSearch("")}
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7"
                    aria-label="清空搜索"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            )}

            {section === "settings" && (
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-primary" />
                <h1 className="text-sm sm:text-base font-bold text-foreground">
                  后台系统配置
                </h1>
              </div>
            )}
          </div>

          {section === "store" && activeStore && (
            <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex shrink-0">
              <TabsTrigger active={storeTab === "studio"} onClick={() => setStoreTab("studio")}>
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 生图</span>
              </TabsTrigger>
              <TabsTrigger active={storeTab === "folder"} onClick={() => setStoreTab("folder")}>
                <FolderOpen className="w-3.5 h-3.5" />
                <span>文件夹内容</span>
                <span
                  className={`px-1.5 rounded-full text-[11px] tabular-nums ${
                    storeTab === "folder"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {activeStoreRecords.length}
                </span>
              </TabsTrigger>
            </TabsList>
          )}

          {section === "overview" && (
            <div className="flex items-center gap-2 shrink-0">
              <Badge variant="secondary" className="px-2.5 py-1 text-xs tabular-nums">
                {STORES.length} 门店
              </Badge>
              <Badge variant="info" className="px-2.5 py-1 text-xs tabular-nums">
                {records.length} 已归档
              </Badge>
              <Badge
                variant="success"
                className="hidden sm:inline-flex px-2.5 py-1 text-xs tabular-nums"
              >
                今日 {todayRecordsCount} · {totalSavedImages} 图
              </Badge>
            </div>
          )}
        </header>

        {/* Main body */}
        {section === "overview" && (
          <StoreOverview
            records={records}
            search={storeSearch}
            onEnterStore={handleEnterStore}
          />
        )}

        {section === "settings" && (
          <SettingsView
            config={config}
            onConfigUpdated={(next) => {
              setConfig(next);
              setPool((prev) => ({ ...prev, maxConcurrency: next.maxConcurrency }));
            }}
          />
        )}

        {section === "store" && activeStore && (
          <div className="flex-1 flex min-h-0 relative">
            <div className={`flex-1 flex min-h-0 ${storeTab === "studio" ? "" : "hidden"}`}>
              <AiStudio
                store={activeStore}
                config={config}
                jobs={activeStoreJobs}
                pool={pool}
                onJobCreated={upsertJobState}
                onJobRemoved={removeJobState}
                onSaveRecord={handleSaveRecord}
                onGoToRecords={() => setStoreTab("folder")}
                onGoToSettings={() => handleNavigate("settings")}
                onPreviewImages={handlePreviewImages}
              />
            </div>

            {storeTab === "folder" && (
              <FolderGallery
                store={activeStore}
                records={activeStoreRecords}
                onSwitchToStudio={() => setStoreTab("studio")}
                onUpdateRecord={handleUpdateRecord}
                onDeleteRecord={handleDeleteRecord}
                onPreviewImages={handlePreviewImages}
              />
            )}
          </div>
        )}
      </div>

      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          currentIndex={lightbox.index}
          onClose={() => setLightbox(null)}
          onChangeIndex={(index) =>
            setLightbox((prev) => (prev ? { ...prev, index } : null))
          }
        />
      )}
    </div>
  );
}
