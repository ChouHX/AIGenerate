import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { PRODUCT_TYPE_OPTIONS, TIME_PERIODS } from "../config/stores";
import type {
  GenerationJob,
  PoolStats,
  SavedImage,
  StoreFolderMeta,
  StoreRecord,
  StoreRecordDraft,
} from "../types";
import {
  downloadImages,
  splitRecordImages,
} from "../services/recordStorage";
import { SaveRecordForm } from "./SaveRecordForm";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { Select } from "./ui/select";
import { DatePicker } from "./ui/date-picker";
import { Progress } from "./ui/progress";
import { Alert } from "./ui/alert";
import { ConfirmDialog, Dialog, DialogHeader } from "./ui/dialog";
import { DropdownMenu, type DropdownMenuItemDef } from "./ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

interface FolderGalleryProps {
  store: StoreFolderMeta;
  records: StoreRecord[];
  jobs: GenerationJob[];
  pool: PoolStats;
  onUpdateRecord: (record: StoreRecord) => Promise<void>;
  onDeleteRecord: (storeId: string, id: string) => Promise<void>;
  onRegenerateRecord: (storeId: string, id: string) => Promise<void>;
  onRegenerateCopywriting: (storeId: string, id: string) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
  onRetryJob: (jobId: string) => Promise<void>;
  onDeleteJob: (jobId: string) => Promise<void>;
  onPreviewImages: (images: SavedImage[], index: number) => void;
}

const PERIOD_FILTER_OPTIONS = [
  { value: "all", label: "全部时段（上午 / 下午）" },
  ...TIME_PERIODS.map((p) => ({ value: p, label: p })),
];

const TYPE_FILTER_OPTIONS = [
  { value: "all", label: "全部商品类型" },
  ...PRODUCT_TYPE_OPTIONS.map((t) => ({ value: t, label: t })),
  { value: "__other__", label: "其他自定义类型" },
];

const PAGE_SIZE_OPTIONS = [
  { value: "10", label: "10 条 / 页" },
  { value: "20", label: "20 条 / 页" },
  { value: "50", label: "50 条 / 页" },
];

type TableItem =
  | { kind: "job"; id: string; createdAt: number; job: GenerationJob }
  | { kind: "record"; id: string; createdAt: number; record: StoreRecord };

function isJobActive(status: GenerationJob["status"]): boolean {
  return (
    status === "queued" ||
    status === "analyzing" ||
    status === "planning" ||
    status === "generating"
  );
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${s}s`;
}

function getJobProgressInfo(job: GenerationJob): {
  label: string;
  pct: number;
  isQueued: boolean;
} {
  const completedCount = job.slots.filter((s) => Boolean(s.image)).length;
  const runningCount = job.slots.filter((s) => s.status === "running").length;

  if (
    job.status === "queued" ||
    (job.status === "generating" && runningCount === 0 && completedCount === 0)
  ) {
    return { label: "排队等待中", pct: 12, isQueued: true };
  }
  if (job.status === "analyzing") {
    return { label: "识图读取中", pct: 28, isQueued: false };
  }
  if (job.status === "planning") {
    return { label: "准备生成中", pct: 42, isQueued: false };
  }
  if (job.status === "generating") {
    const pct = Math.min(92, 52 + Math.round((completedCount / Math.max(1, job.count)) * 40));
    const label = job.count > 1 ? `生成中 ${completedCount}/${job.count}` : "正在生成海报";
    return { label, pct, isQueued: false };
  }
  return { label: "处理中", pct: 50, isQueued: false };
}

export function FolderGallery({
  store,
  records,
  jobs,
  pool,
  onUpdateRecord,
  onDeleteRecord,
  onRegenerateRecord,
  onRegenerateCopywriting,
  onCancelJob,
  onRetryJob,
  onDeleteJob,
  onPreviewImages,
}: FolderGalleryProps) {
  const [filterDate, setFilterDate] = useState("");
  const [filterPeriod, setFilterPeriod] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [nowTs, setNowTs] = useState(() => Date.now());

  const [editingRecord, setEditingRecord] = useState<StoreRecord | null>(null);
  const [editDraft, setEditDraft] = useState<StoreRecordDraft | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [deletingTarget, setDeletingTarget] = useState<StoreRecord | null>(null);

  const [viewingCopy, setViewingCopy] = useState<{ title: string; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyLoadingIds, setCopyLoadingIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  const pendingJobs = useMemo(
    () => jobs.filter((j) => !j.savedRecordId),
    [jobs],
  );

  const activeRegenTargetIds = useMemo(() => {
    const set = new Set<string>();
    for (const j of pendingJobs) {
      if (j.targetRecordId) set.add(j.targetRecordId);
    }
    return set;
  }, [pendingJobs]);

  const hasActivePendingJobs = useMemo(
    () => pendingJobs.some((j) => isJobActive(j.status)),
    [pendingJobs],
  );

  useEffect(() => {
    if (!hasActivePendingJobs) return;
    const timer = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasActivePendingJobs]);

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const handleTriggerRegenFull = async (rec: StoreRecord) => {
    setActionError(null);
    try {
      await onRegenerateRecord(rec.storeId, rec.id);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "重新生成失败");
    }
  };

  const handleTriggerRegenCopy = async (rec: StoreRecord) => {
    setActionError(null);
    setCopyLoadingIds((prev) => new Set(prev).add(rec.id));
    try {
      await onRegenerateCopywriting(rec.storeId, rec.id);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "生成社群文案失败");
    } finally {
      setCopyLoadingIds((prev) => {
        const next = new Set(prev);
        next.delete(rec.id);
        return next;
      });
    }
  };

  const filteredItems = useMemo<TableItem[]>(() => {
    const q = keyword.trim().toLowerCase();

    const matchesFilter = (meta: {
      effectiveDate: string;
      effectivePeriod: string;
      productTypes: string[];
      otherProductType?: string;
      notes?: string;
      copywriting?: string;
      filenames: string[];
    }) => {
      if (filterDate && meta.effectiveDate !== filterDate) return false;
      if (filterPeriod !== "all" && meta.effectivePeriod !== filterPeriod) return false;
      if (filterType !== "all") {
        if (filterType === "__other__") {
          if (!meta.otherProductType) return false;
        } else if (!meta.productTypes.includes(filterType)) {
          return false;
        }
      }
      if (q) {
        const hay = [
          meta.notes || "",
          meta.copywriting || "",
          meta.otherProductType || "",
          ...meta.productTypes,
          meta.effectiveDate,
          meta.effectivePeriod,
          ...meta.filenames,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const jobItems: TableItem[] = pendingJobs
      .filter((job) =>
        matchesFilter({
          effectiveDate: job.formSnapshot.effectiveDate || "",
          effectivePeriod: job.formSnapshot.effectivePeriod || "",
          productTypes: job.formSnapshot.productTypes || [],
          otherProductType: job.formSnapshot.otherProductType,
          notes: job.formSnapshot.notes,
          copywriting: job.copywriting,
          filenames: job.referenceImages.map((r) => r.filename),
        }),
      )
      .map((job) => ({
        kind: "job",
        id: `job-${job.id}`,
        createdAt: job.createdAt,
        job,
      }));

    const recordItems: TableItem[] = records
      .filter((rec) => !activeRegenTargetIds.has(rec.id))
      .filter((rec) =>
        matchesFilter({
          effectiveDate: rec.effectiveDate,
          effectivePeriod: rec.effectivePeriod,
          productTypes: rec.productTypes,
          otherProductType: rec.otherProductType,
          notes: rec.notes,
          copywriting: rec.copywriting,
          filenames: rec.images.map((i) => i.filename),
        }),
      )
      .map((record) => ({
        kind: "record",
        id: `rec-${record.id}`,
        createdAt: record.createdAt,
        record,
      }));

    return [...jobItems, ...recordItems];
  }, [pendingJobs, records, activeRegenTargetIds, filterDate, filterPeriod, filterType, keyword]);

  const openEditModal = (rec: StoreRecord) => {
    const { generatedImages, productImages } = splitRecordImages(rec);
    setEditingRecord(rec);
    setEditDraft({
      generatedImages,
      productImages,
      effectiveDate: rec.effectiveDate,
      effectivePeriod: rec.effectivePeriod,
      productTypes: rec.productTypes,
      hasOtherType: Boolean(rec.otherProductType),
      otherProductType: rec.otherProductType || "",
      notes: rec.notes || "",
      copywriting: rec.copywriting || "",
    });
  };

  const handleSaveEdit = async () => {
    if (!editingRecord || !editDraft) return;
    setIsUpdating(true);
    try {
      const combinedImages = [...editDraft.generatedImages, ...editDraft.productImages];
      const updated: StoreRecord = {
        ...editingRecord,
        images: combinedImages,
        generatedImages: editDraft.generatedImages,
        productImages: editDraft.productImages,
        effectiveDate: editDraft.effectiveDate,
        effectivePeriod: editDraft.effectivePeriod,
        productTypes: editDraft.productTypes,
        otherProductType: editDraft.hasOtherType
          ? editDraft.otherProductType.trim()
          : undefined,
        notes: editDraft.notes.trim() || undefined,
        copywriting: editDraft.copywriting.trim() || undefined,
        updatedAt: Date.now(),
      };
      await onUpdateRecord(updated);
      setEditingRecord(null);
      setEditDraft(null);
    } finally {
      setIsUpdating(false);
    }
  };

  const hasFilters = Boolean(
    filterDate || filterPeriod !== "all" || filterType !== "all" || keyword,
  );

  const summaryCounts = useMemo(() => {
    let generated = 0;
    let originals = 0;
    let activeCount = 0;
    for (const item of filteredItems) {
      if (item.kind === "record") {
        const split = splitRecordImages(item.record);
        generated += split.generatedImages.length;
        originals += split.productImages.length;
      } else {
        originals += item.job.referenceImages.length;
        if (isJobActive(item.job.status)) activeCount += 1;
      }
    }
    return { generated, originals, activeCount };
  }, [filteredItems]);

  useEffect(() => {
    setPage(1);
  }, [store.id, filterDate, filterPeriod, filterType, keyword, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const pageNumbers = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4));
    return Array.from({ length: 5 }, (_, i) => start + i);
  }, [safePage, totalPages]);

  const totalUnfiltered =
    pendingJobs.length + records.filter((r) => !activeRegenTargetIds.has(r.id)).length;

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 sm:space-y-4">
        {actionError && (
          <Alert variant="destructive" className="justify-between">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setActionError(null)}
              className="text-rose-600 hover:bg-rose-100/60"
            >
              关闭
            </Button>
          </Alert>
        )}

        {/* Filter Toolbar */}
        <Card className="p-3 sm:p-4 space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-foreground">
                归档与任务列表 ({filteredItems.length}
                {filteredItems.length !== totalUnfiltered ? ` / ${totalUnfiltered}` : ""})
              </span>
              {summaryCounts.activeCount > 0 && (
                <Badge variant="info" className="tabular-nums">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>进行中 {summaryCounts.activeCount}</span>
                </Badge>
              )}
              {hasFilters && (
                <Button
                  variant="link"
                  size="xs"
                  onClick={() => {
                    setFilterDate("");
                    setFilterPeriod("all");
                    setFilterType("all");
                    setKeyword("");
                  }}
                >
                  重置筛选
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="px-2.5 py-1 text-[11px] tabular-nums">
                <Cpu className="w-3 h-3 text-primary" />
                <span>
                  线程 {pool.activeWorkers}/{pool.maxConcurrency}
                  {pool.queuedWorkers > 0 ? ` · 排队 ${pool.queuedWorkers}` : ""}
                </span>
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <DatePicker
              size="sm"
              value={filterDate}
              onChange={setFilterDate}
              placeholder="按有效日期"
              clearable
            />
            <Select
              size="sm"
              value={filterPeriod}
              onValueChange={setFilterPeriod}
              options={PERIOD_FILTER_OPTIONS}
            />
            <Select
              size="sm"
              value={filterType}
              onValueChange={setFilterType}
              options={TYPE_FILTER_OPTIONS}
            />
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索文案 / 备注 / 类型..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
        </Card>

        {/* Excel-style Archive & Live Progress Table */}
        {filteredItems.length === 0 ? (
          <Card className="border-dashed py-10 sm:py-14 px-5 sm:px-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-secondary text-muted-foreground mx-auto mb-3 flex items-center justify-center">
              <FolderOpen className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              {totalUnfiltered === 0
                ? `「${store.name}」文件夹还没有归档或进行中的任务`
                : "没有符合当前筛选条件的记录"}
            </h3>
            <p className="text-xs text-muted-foreground mt-1.5 max-w-md mx-auto">
              前端表单提交「{store.name}」商品素材后，任务将自动进入生图线程池并实时在此表格中展示生成进度、效果图与社群文案。
            </p>
          </Card>
        ) : (
          <Card>
            <div className="rounded-t-2xl overflow-hidden">
              <Table className="min-w-[1040px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent even:bg-transparent">
                    <TableHead className="w-11 text-center">#</TableHead>
                    <TableHead className="w-28">有效日期</TableHead>
                    <TableHead className="w-16 text-center">时段</TableHead>
                    <TableHead className="w-40">生成效果图</TableHead>
                    <TableHead className="min-w-[220px] max-w-[280px]">社群文案</TableHead>
                    <TableHead className="w-36">商品/价签图</TableHead>
                    <TableHead className="min-w-[130px]">商品类型</TableHead>
                    <TableHead className="min-w-[120px] max-w-[180px]">备注说明</TableHead>
                    <TableHead className="w-28">提交/归档时间</TableHead>
                    <TableHead className="w-24 text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((item, rowIdx) => {
                    const globalIdx = (safePage - 1) * pageSize + rowIdx + 1;

                    if (item.kind === "job") {
                      const job = item.job;
                      const active = isJobActive(job.status);
                      const progress = getJobProgressInfo(job);
                      const elapsedSec = Math.max(
                        0,
                        Math.round(((job.finishedAt || nowTs) - job.createdAt) / 1000),
                      );
                      const refImages: SavedImage[] = job.referenceImages.map((r) => ({
                        id: r.relativePath,
                        url: r.url,
                        relativePath: r.relativePath,
                        filename: r.filename,
                        source: "uploaded",
                        role: r.role,
                        addedAt: job.createdAt,
                      }));

                      const jobMenuItems: DropdownMenuItemDef[] = active
                        ? [
                            ...(job.copywriting
                              ? [
                                  {
                                    key: "copy",
                                    label: "复制文案",
                                    icon: <Copy className="w-3.5 h-3.5" />,
                                    onClick: () => handleCopyText(job.id, job.copywriting!),
                                  },
                                ]
                              : []),
                            {
                              key: "cancel",
                              label: "取消任务",
                              icon: <Square className="w-3 h-3 fill-current" />,
                              destructive: true,
                              onClick: () => {
                                void onCancelJob(job.id);
                              },
                            },
                          ]
                        : [
                            {
                              key: "retry",
                              label: "重新生成",
                              icon: <RotateCcw className="w-3.5 h-3.5" />,
                              onClick: () => {
                                void onRetryJob(job.id);
                              },
                            },
                            {
                              key: "delete",
                              label: "移除任务",
                              icon: <Trash2 className="w-3.5 h-3.5" />,
                              destructive: true,
                              dividerBefore: true,
                              onClick: () => {
                                void onDeleteJob(job.id);
                              },
                            },
                          ];

                      return (
                        <TableRow
                          key={item.id}
                          className={
                            active
                              ? "bg-blue-50/35 even:bg-blue-50/35 hover:bg-blue-50/60"
                              : job.status === "failed"
                                ? "bg-rose-50/25 even:bg-rose-50/25 hover:bg-rose-50/45"
                                : undefined
                          }
                        >
                          <TableCell className="text-center font-mono text-[11px] text-muted-foreground tabular-nums">
                            {globalIdx}
                          </TableCell>

                          <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground tabular-nums">
                            {job.formSnapshot.effectiveDate || "—"}
                          </TableCell>

                          <TableCell className="text-center whitespace-nowrap">
                            <Badge
                              variant={
                                job.formSnapshot.effectivePeriod === "上午" ? "info" : "secondary"
                              }
                              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                            >
                              {job.formSnapshot.effectivePeriod || "上午"}
                            </Badge>
                          </TableCell>

                          {/* 生成效果图列：直接展示排队 / 生图进度 / 失败原因 */}
                          <TableCell className="w-40">
                            {active ? (
                              <div className="space-y-1.5 min-w-[136px]">
                                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                                  <span
                                    className={
                                      progress.isQueued
                                        ? "inline-flex items-center gap-1 font-medium text-slate-600"
                                        : "inline-flex items-center gap-1 font-semibold text-primary"
                                    }
                                  >
                                    {progress.isQueued ? (
                                      <Clock className="w-3 h-3 text-amber-500 shrink-0" />
                                    ) : (
                                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                    )}
                                    <span className="whitespace-nowrap">{progress.label}</span>
                                  </span>
                                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                    {formatElapsed(elapsedSec)}
                                  </span>
                                </div>
                                <Progress value={progress.pct} className="h-1.5" />
                              </div>
                            ) : job.status === "failed" ? (
                              <div className="space-y-1 max-w-[152px]">
                                <Badge variant="destructive" className="rounded-md text-[10px]">
                                  <AlertCircle className="w-3 h-3" />
                                  <span>生成失败</span>
                                </Badge>
                                {job.error && (
                                  <div
                                    title={job.error}
                                    className="text-[10px] text-rose-600 truncate"
                                  >
                                    {job.error}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <Badge variant="secondary" className="rounded-md text-[10px]">
                                已取消
                              </Badge>
                            )}
                          </TableCell>

                          {/* 社群文案列 */}
                          <TableCell className="max-w-[280px]">
                            {job.copywriting ? (
                              <div className="space-y-1">
                                <div
                                  onClick={() =>
                                    setViewingCopy({
                                      title: `${store.name} · 社群文案`,
                                      text: job.copywriting!,
                                    })
                                  }
                                  className="text-[11px] text-slate-700 leading-relaxed line-clamp-3 whitespace-pre-line cursor-pointer hover:text-primary transition"
                                >
                                  {job.copywriting}
                                </div>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => handleCopyText(job.id, job.copywriting!)}
                                  className="h-5 px-1.5 text-[10px] text-primary"
                                >
                                  {copiedId === job.id ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-600" />
                                      <span className="text-emerald-600">已复制</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>复制文案</span>
                                    </>
                                  )}
                                </Button>
                              </div>
                            ) : job.copywritingStatus === "generating" ? (
                              <span className="inline-flex items-center gap-1.5 text-[11px] text-primary">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>正在生成文案...</span>
                              </span>
                            ) : job.copywritingStatus === "failed" ? (
                              <span
                                title={job.copywritingError}
                                className="text-[11px] text-rose-500"
                              >
                                文案生成失败
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">等待生成...</span>
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap">
                            {refImages.length > 0 ? (
                              <div className="flex items-center gap-1.5">
                                {refImages.slice(0, 3).map((img, idx) => (
                                  <div
                                    key={img.id}
                                    onClick={() => onPreviewImages(refImages, idx)}
                                    title="点击预览原图"
                                    className="relative w-10 h-10 rounded-md overflow-hidden border border-border bg-slate-100 cursor-pointer hover:border-primary transition shrink-0"
                                  >
                                    <img
                                      src={img.url}
                                      alt={img.filename}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                    <span className="absolute bottom-0 inset-x-0 bg-black/65 text-[8px] text-white text-center leading-tight">
                                      {img.role === "price_tag"
                                        ? "价签"
                                        : img.role === "product"
                                          ? "商品"
                                          : "补充"}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>

                          <TableCell>
                            {(job.formSnapshot.productTypes || []).length === 0 &&
                            !job.formSnapshot.otherProductType ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {(job.formSnapshot.productTypes || []).map((t) => (
                                  <Badge
                                    key={t}
                                    variant="secondary"
                                    className="rounded-md text-[10px] px-1.5 py-0.5 font-normal"
                                  >
                                    {t}
                                  </Badge>
                                ))}
                                {job.formSnapshot.otherProductType && (
                                  <Badge
                                    variant="warning"
                                    className="rounded-md text-[10px] px-1.5 py-0.5 font-normal"
                                  >
                                    {job.formSnapshot.otherProductType}
                                  </Badge>
                                )}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="max-w-[180px]">
                            {job.formSnapshot.notes ? (
                              <span
                                title={job.formSnapshot.notes}
                                className="block truncate text-xs text-slate-600"
                              >
                                {job.formSnapshot.notes}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">
                            {new Date(job.createdAt).toLocaleString("zh-CN", {
                              month: "2-digit",
                              day: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-right">
                            <DropdownMenu
                              items={jobMenuItems}
                              trigger={
                                <Button variant="outline" size="xs" className="h-7 px-2 gap-1">
                                  <span>操作</span>
                                  <ChevronDown className="w-3 h-3 text-muted-foreground" />
                                </Button>
                              }
                            />
                          </TableCell>
                        </TableRow>
                      );
                    }

                    // Archived completed record row
                    const rec = item.record;
                    const { generatedImages, productImages } = splitRecordImages(rec);
                    const allRecImages = [...generatedImages, ...productImages];
                    const downloadableImages =
                      generatedImages.length > 0 ? generatedImages : productImages;
                    const isGeneratingCopy = copyLoadingIds.has(rec.id);

                    const recordMenuItems: DropdownMenuItemDef[] = [
                      {
                        key: "download",
                        label:
                          downloadableImages.length > 1
                            ? `下载图片 (${downloadableImages.length}张)`
                            : "下载图片",
                        icon: <Download className="w-3.5 h-3.5 text-primary" />,
                        disabled: downloadableImages.length === 0,
                        onClick: () => downloadImages(downloadableImages),
                      },
                      ...(rec.copywriting
                        ? [
                            {
                              key: "copy",
                              label: "复制社群文案",
                              icon: <Copy className="w-3.5 h-3.5 text-primary" />,
                              onClick: () => handleCopyText(rec.id, rec.copywriting!),
                            },
                          ]
                        : []),
                      {
                        key: "preview",
                        label: "预览全部图片",
                        icon: <Eye className="w-3.5 h-3.5" />,
                        disabled: allRecImages.length === 0,
                        onClick: () => onPreviewImages(allRecImages, 0),
                      },
                      {
                        key: "regen-full",
                        label: "重新生成 (海报+文案)",
                        icon: <RefreshCw className="w-3.5 h-3.5 text-blue-600" />,
                        disabled: productImages.length === 0,
                        dividerBefore: true,
                        onClick: () => {
                          void handleTriggerRegenFull(rec);
                        },
                      },
                      {
                        key: "regen-copy",
                        label: rec.copywriting ? "重新生成文案" : "生成社群文案",
                        icon: <Sparkles className="w-3.5 h-3.5 text-blue-600" />,
                        disabled: productImages.length === 0 || isGeneratingCopy,
                        onClick: () => {
                          void handleTriggerRegenCopy(rec);
                        },
                      },
                      {
                        key: "edit",
                        label: "编辑记录",
                        icon: <Pencil className="w-3.5 h-3.5" />,
                        dividerBefore: true,
                        onClick: () => openEditModal(rec),
                      },
                      {
                        key: "delete",
                        label: "删除记录",
                        icon: <Trash2 className="w-3.5 h-3.5" />,
                        destructive: true,
                        onClick: () => setDeletingTarget(rec),
                      },
                    ];

                    return (
                      <TableRow key={item.id}>
                        <TableCell className="text-center font-mono text-[11px] text-muted-foreground tabular-nums">
                          {globalIdx}
                        </TableCell>

                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-foreground tabular-nums">
                          {rec.effectiveDate}
                        </TableCell>

                        <TableCell className="text-center whitespace-nowrap">
                          <Badge
                            variant={rec.effectivePeriod === "上午" ? "info" : "secondary"}
                            className="rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                          >
                            {rec.effectivePeriod}
                          </Badge>
                        </TableCell>

                        <TableCell className="whitespace-nowrap">
                          {generatedImages.length > 0 ? (
                            <div className="flex items-center gap-1.5">
                              {generatedImages.slice(0, 2).map((img, idx) => (
                                <div
                                  key={img.id}
                                  onClick={() => onPreviewImages(allRecImages, idx)}
                                  title="点击预览效果图"
                                  className="relative w-9 h-16 rounded-md overflow-hidden border border-blue-200/80 bg-slate-100 cursor-pointer hover:ring-2 hover:ring-primary/40 transition shrink-0"
                                >
                                  <img
                                    src={img.url}
                                    alt={img.filename}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                  />
                                </div>
                              ))}
                              {generatedImages.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => onPreviewImages(allRecImages, 2)}
                                  className="h-7 px-1.5 rounded-md bg-blue-50 text-primary text-[10px] font-semibold hover:bg-blue-100 transition cursor-pointer"
                                >
                                  +{generatedImages.length - 2}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        {/* 社群文案列 */}
                        <TableCell className="max-w-[280px]">
                          {isGeneratingCopy ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-primary">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>正在生成文案...</span>
                            </span>
                          ) : rec.copywriting ? (
                            <div className="space-y-1">
                              <div
                                onClick={() =>
                                  setViewingCopy({
                                    title: `${store.name} · ${rec.effectiveDate} ${rec.effectivePeriod}`,
                                    text: rec.copywriting!,
                                  })
                                }
                                title="点击查看完整文案"
                                className="text-[11px] text-slate-700 leading-relaxed line-clamp-3 whitespace-pre-line cursor-pointer hover:text-primary transition"
                              >
                                {rec.copywriting}
                              </div>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => handleCopyText(rec.id, rec.copywriting!)}
                                  className="h-5 px-1.5 text-[10px] text-primary hover:bg-blue-50"
                                >
                                  {copiedId === rec.id ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-600" />
                                      <span className="text-emerald-600">已复制</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-2.5 h-2.5" />
                                      <span>复制</span>
                                    </>
                                  )}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() =>
                                    setViewingCopy({
                                      title: `${store.name} · ${rec.effectiveDate} ${rec.effectivePeriod}`,
                                      text: rec.copywriting!,
                                    })
                                  }
                                  className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                                >
                                  查看全文
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => void handleTriggerRegenCopy(rec)}
                              disabled={productImages.length === 0}
                              className="h-6 px-2 text-[11px] text-primary hover:bg-blue-50"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>生成文案</span>
                            </Button>
                          )}
                        </TableCell>

                        <TableCell className="whitespace-nowrap">
                          {productImages.length > 0 ? (
                            <div className="flex items-center gap-1.5">
                              {productImages.slice(0, 3).map((img, idx) => (
                                <div
                                  key={img.id}
                                  onClick={() =>
                                    onPreviewImages(allRecImages, generatedImages.length + idx)
                                  }
                                  title={
                                    img.role === "price_tag"
                                      ? "价签图（点击预览）"
                                      : img.role === "product"
                                        ? "商品图（点击预览）"
                                        : "补充图（点击预览）"
                                  }
                                  className="relative w-10 h-10 rounded-md overflow-hidden border border-border bg-slate-100 cursor-pointer hover:border-primary transition shrink-0"
                                >
                                  <img
                                    src={img.url}
                                    alt={img.filename}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                  />
                                  <span className="absolute bottom-0 inset-x-0 bg-black/65 text-[8px] text-white text-center leading-tight">
                                    {img.role === "price_tag"
                                      ? "价签"
                                      : img.role === "product"
                                        ? "商品"
                                        : "补充"}
                                  </span>
                                </div>
                              ))}
                              {productImages.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onPreviewImages(allRecImages, generatedImages.length + 3)
                                  }
                                  className="h-7 px-1.5 rounded-md bg-secondary text-muted-foreground text-[10px] font-semibold hover:text-foreground transition cursor-pointer"
                                >
                                  +{productImages.length - 3}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        <TableCell>
                          {rec.productTypes.length === 0 && !rec.otherProductType ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {rec.productTypes.map((t) => (
                                <Badge
                                  key={t}
                                  variant="secondary"
                                  className="rounded-md text-[10px] px-1.5 py-0.5 font-normal"
                                >
                                  {t}
                                </Badge>
                              ))}
                              {rec.otherProductType && (
                                <Badge
                                  variant="warning"
                                  className="rounded-md text-[10px] px-1.5 py-0.5 font-normal"
                                >
                                  {rec.otherProductType}
                                </Badge>
                              )}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="max-w-[180px]">
                          {rec.notes ? (
                            <span
                              title={rec.notes}
                              className="block truncate text-xs text-slate-600"
                            >
                              {rec.notes}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">
                          {new Date(rec.createdAt).toLocaleString("zh-CN", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </TableCell>

                        <TableCell className="whitespace-nowrap text-right">
                          <DropdownMenu
                            items={recordMenuItems}
                            trigger={
                              <Button variant="outline" size="xs" className="h-7 px-2 gap-1">
                                <MoreHorizontal className="w-3.5 h-3.5" />
                                <span>操作</span>
                                <ChevronDown className="w-3 h-3 text-muted-foreground" />
                              </Button>
                            }
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Pagination & Summary Footer */}
            <div className="px-3 sm:px-4 py-2.5 border-t border-border bg-slate-50/80 rounded-b-2xl flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-muted-foreground tabular-nums">
                <span>
                  共 <strong className="text-foreground">{filteredItems.length}</strong> 条 ·{" "}
                  {summaryCounts.generated} 效果图 / {summaryCounts.originals} 原图
                </span>
                <Select
                  size="sm"
                  side="top"
                  value={String(pageSize)}
                  onValueChange={(v) => setPageSize(Number(v))}
                  options={PAGE_SIZE_OPTIONS}
                  className="w-[104px]"
                />
              </div>

              <div className="flex items-center gap-1 ml-auto">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setPage(Math.max(1, safePage - 1))}
                  disabled={safePage <= 1}
                  className="h-7 px-2"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">上一页</span>
                </Button>

                {pageNumbers.map((num) => (
                  <Button
                    key={num}
                    variant={num === safePage ? "default" : "outline"}
                    size="xs"
                    onClick={() => setPage(num)}
                    className="h-7 min-w-7 px-2 tabular-nums"
                  >
                    {num}
                  </Button>
                ))}

                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                  disabled={safePage >= totalPages}
                  className="h-7 px-2"
                >
                  <span className="hidden sm:inline">下一页</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </Card>
        )}
      </div>

      {/* Full Copywriting Preview Dialog */}
      <Dialog
        open={Boolean(viewingCopy)}
        onOpenChange={(open) => {
          if (!open) setViewingCopy(null);
        }}
        className="max-w-md"
      >
        <DialogHeader
          title={viewingCopy?.title || "社群推广文案"}
          description="可直接复制发布至微信社群"
          onClose={() => setViewingCopy(null)}
        />
        {viewingCopy && (
          <div className="p-5 space-y-4 overflow-y-auto overscroll-contain touch-pan-y">
            <div className="rounded-xl border border-border bg-slate-50/70 p-4 text-sm text-foreground whitespace-pre-wrap leading-relaxed select-all">
              {viewingCopy.text}
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setViewingCopy(null)}>
                关闭
              </Button>
              <Button
                size="sm"
                onClick={() => handleCopyText("dialog-copy", viewingCopy.text)}
              >
                {copiedId === "dialog-copy" ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>已复制文案</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>一键复制文案</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Edit record shadcn Dialog */}
      <Dialog
        open={Boolean(editingRecord && editDraft)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingRecord(null);
            setEditDraft(null);
          }
        }}
      >
        <DialogHeader
          title="编辑归档信息"
          description={`修改「${store.name}」门店该条商品记录的日期、类型、文案或图片`}
          onClose={() => {
            setEditingRecord(null);
            setEditDraft(null);
          }}
        />
        {editingRecord && editDraft && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <SaveRecordForm
              store={store}
              draft={editDraft}
              onChangeDraft={(updater) =>
                setEditDraft((prev) => (prev ? updater(prev) : prev))
              }
              onSubmit={handleSaveEdit}
              isSaving={isUpdating}
              submitLabel="保存修改"
              hideHeader
              onPreviewImage={onPreviewImages}
            />
          </div>
        )}
      </Dialog>

      {/* Delete confirmation shadcn ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deletingTarget)}
        onOpenChange={(open) => {
          if (!open) setDeletingTarget(null);
        }}
        title="确认删除该归档记录？"
        description="删除后将从当前门店文件夹的归档列表中移除，操作无法撤销。"
        confirmLabel="确认删除"
        destructive
        onConfirm={() => {
          if (deletingTarget) {
            onDeleteRecord(deletingTarget.storeId, deletingTarget.id);
          }
        }}
      />
    </div>
  );
}
