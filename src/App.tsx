import { useState, useEffect, useMemo, useCallback, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Folder,
  KeyRound,
  Loader2,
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
  cancelGenerationJob,
  checkAdminAuth,
  deleteGenerationJob,
  deleteStoreRecord,
  fetchConfig,
  fetchJobs,
  loadAllRecords,
  loginAdmin,
  logoutAdmin,
  regenerateRecordCopywriting,
  regenerateStoreRecord,
  retryGenerationJob,
  updateStoreRecord,
} from "./services/recordStorage";
import { StoreSidebar, type SidebarSection } from "./components/StoreSidebar";
import { StoreOverview } from "./components/StoreOverview";
import { FolderGallery } from "./components/FolderGallery";
import { SettingsView } from "./components/SettingsView";
import { SubmitFormPage } from "./components/SubmitFormPage";
import { ImageLightbox } from "./components/ImageLightbox";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Badge } from "./components/ui/badge";
import { Alert } from "./components/ui/alert";

function isAdminPath(pathname: string): boolean {
  return /^\/admin(\/|$)/i.test(pathname);
}

export default function App() {
  const [adminMode, setAdminMode] = useState<boolean>(() =>
    isAdminPath(window.location.pathname),
  );

  useEffect(() => {
    const onPopState = () => {
      setAdminMode(isAdminPath(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  if (!adminMode) {
    return <SubmitFormPage />;
  }

  return <AdminGate />;
}

function AdminGate() {
  const [authState, setAuthState] = useState<"checking" | "locked" | "authenticated">("checking");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    checkAdminAuth().then((ok) => {
      setAuthState(ok ? "authenticated" : "locked");
    });
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setLoginError(null);
    try {
      await loginAdmin(password);
      setPassword("");
      setAuthState("authenticated");
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "密码错误");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setAuthState("locked");
  };

  if (authState === "checking") {
    return (
      <div className="min-h-[100dvh] bg-background flex items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <span>正在验证管理权限...</span>
        </div>
      </div>
    );
  }

  if (authState === "locked") {
    return (
      <div className="min-h-[100dvh] bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-sm p-6 space-y-5 shadow-md">
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-foreground">AI生图工作台 · 管理后台</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                请输入管理员密码进入门店归档与系统配置
              </p>
            </div>
          </div>

          {loginError && (
            <Alert variant="destructive" className="py-2 px-3 text-xs">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{loginError}</span>
            </Alert>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-password-input" className="inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-primary" />
                <span>管理密码</span>
              </Label>
              <Input
                id="admin-password-input"
                type="password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入管理员密码"
                className="font-mono"
              />
            </div>
            <Button
              type="submit"
              size="lg"
              disabled={!password.trim() || submitting}
              className="w-full font-semibold"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{submitting ? "登录中..." : "登录管理后台"}</span>
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  return <AdminDashboard onLogout={handleLogout} />;
}

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const [section, setSection] = useState<SidebarSection>("overview");
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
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
            setRecords((prev) => {
              const exists = prev.some((r) => r.id === savedRec.id);
              return exists
                ? prev.map((r) => (r.id === savedRec.id ? savedRec : r))
                : [savedRec, ...prev];
            });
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
    } else if (nextSection !== "store") {
      setActiveStoreId(null);
    }
  }, []);

  const handleEnterStore = useCallback((storeId: string) => {
    setSection("store");
    setActiveStoreId(storeId);
  }, []);

  const handleUpdateRecord = useCallback(async (record: StoreRecord): Promise<void> => {
    const updated = await updateStoreRecord(record);
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  }, []);

  const handleDeleteRecord = useCallback(async (storeId: string, id: string): Promise<void> => {
    await deleteStoreRecord(storeId, id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleRegenerateRecord = useCallback(
    async (storeId: string, id: string): Promise<void> => {
      const res = await regenerateStoreRecord(storeId, id);
      if (res?.job) {
        upsertJobState(res.job, res.pool);
      }
    },
    [upsertJobState],
  );

  const handleRegenerateCopywriting = useCallback(
    async (storeId: string, id: string): Promise<void> => {
      const updated = await regenerateRecordCopywriting(storeId, id);
      setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    },
    [],
  );

  const handleCancelJob = useCallback(async (jobId: string): Promise<void> => {
    await cancelGenerationJob(jobId);
  }, []);

  const handleRetryJob = useCallback(
    async (jobId: string): Promise<void> => {
      const res = await retryGenerationJob(jobId);
      removeJobState(jobId);
      if (res?.job) {
        upsertJobState(res.job, res.pool);
      }
    },
    [removeJobState, upsertJobState],
  );

  const handleDeleteJob = useCallback(
    async (jobId: string): Promise<void> => {
      removeJobState(jobId);
      await deleteGenerationJob(jobId);
    },
    [removeJobState],
  );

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
        onLogout={onLogout}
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
            <Badge variant="info" className="px-2.5 py-1 text-xs tabular-nums">
              已归档 {activeStoreRecords.length} 条
            </Badge>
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

        {/* Main Content */}
        {section === "overview" && (
          <StoreOverview
            records={records}
            jobs={jobs}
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
          <FolderGallery
            store={activeStore}
            records={activeStoreRecords}
            jobs={activeStoreJobs}
            pool={pool}
            onUpdateRecord={handleUpdateRecord}
            onDeleteRecord={handleDeleteRecord}
            onRegenerateRecord={handleRegenerateRecord}
            onRegenerateCopywriting={handleRegenerateCopywriting}
            onCancelJob={handleCancelJob}
            onRetryJob={handleRetryJob}
            onDeleteJob={handleDeleteJob}
            onPreviewImages={handlePreviewImages}
          />
        )}
      </div>

      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          currentIndex={lightbox.index}
          onClose={() => setLightbox(null)}
          onChangeIndex={(idx) => setLightbox((prev) => (prev ? { ...prev, index: idx } : null))}
        />
      )}
    </div>
  );
}
