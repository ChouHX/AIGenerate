import {
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type DragEvent,
  type ClipboardEvent,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Download,
  HelpCircle,
  ImagePlus,
  Layers,
  Loader2,
  Package,
  Plus,
  Ratio,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Square,
  Store,
  Sun,
  Sunset,
  Tag,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  IMAGE_SIZE_OPTIONS,
  NOTES_CONFIG,
  PRODUCT_TYPE_OPTIONS,
  TIME_PERIODS,
  UPLOAD_IMAGE_CONFIG,
  buildStorePosterPrompt,
  getDefaultPeriod,
  getTodayDateString,
  type TimePeriod,
} from "../config/stores";
import type {
  GeneratedPreviewImage,
  GenerationJob,
  PoolStats,
  PublicConfig,
  SavedImage,
  StoreFolderMeta,
  StoreRecord,
  UploadedRefImage,
} from "../types";
import {
  cancelGenerationJob,
  createGenerationJob,
  deleteGenerationJob,
  downloadImages,
  uploadReferenceImage,
} from "../services/recordStorage";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Badge, type BadgeVariant } from "./ui/badge";
import { Select } from "./ui/select";
import { DatePicker } from "./ui/date-picker";
import { Switch } from "./ui/switch";
import { TabsList, TabsTrigger } from "./ui/tabs";
import { Progress } from "./ui/progress";
import { Alert } from "./ui/alert";
import { Separator } from "./ui/separator";
import { Tooltip } from "./ui/tooltip";

interface AiStudioProps {
  store: StoreFolderMeta;
  config: PublicConfig | null;
  jobs: GenerationJob[];
  pool: PoolStats;
  onJobCreated: (job: GenerationJob, pool?: PoolStats) => void;
  onJobRemoved: (jobId: string) => void;
  onSaveRecord: (record: StoreRecord, sourceJobId?: string) => Promise<void>;
  onGoToRecords: () => void;
  onGoToSettings: () => void;
  onPreviewImages: (images: SavedImage[], index: number) => void;
}

const BATCH_COUNT_OPTIONS = [
  { value: "1", label: "出图 1 张" },
  { value: "2", label: "并发 2 张" },
  { value: "3", label: "并发 3 张" },
  { value: "4", label: "并发 4 张" },
] as const;

const SIZE_SELECT_OPTIONS = IMAGE_SIZE_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label.split(" ")[0],
}));

const STATUS_META: Record<
  GenerationJob["status"],
  { label: string; variant: BadgeVariant; dot: string; spinning?: boolean }
> = {
  queued: { label: "排队等待中", variant: "secondary", dot: "bg-slate-400" },
  analyzing: { label: "识图提取信息", variant: "info", dot: "bg-sky-500", spinning: true },
  planning: { label: "整理海报指令", variant: "info", dot: "bg-blue-500", spinning: true },
  generating: { label: "AI 绘制海报中", variant: "info", dot: "bg-blue-600", spinning: true },
  completed: { label: "生成完成", variant: "success", dot: "bg-emerald-500" },
  partial: { label: "部分完成", variant: "warning", dot: "bg-amber-500" },
  failed: { label: "生成失败", variant: "destructive", dot: "bg-rose-500" },
  cancelled: { label: "已取消", variant: "secondary", dot: "bg-slate-400" },
};

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${s}s`;
}

export function AiStudio({
  store,
  config,
  jobs,
  pool,
  onJobCreated,
  onJobRemoved,
  onSaveRecord,
  onGoToRecords,
  onGoToSettings,
  onPreviewImages,
}: AiStudioProps) {
  const [productImage, setProductImage] = useState<UploadedRefImage | null>(null);
  const [priceTagImage, setPriceTagImage] = useState<UploadedRefImage | null>(null);
  const [extraImages, setExtraImages] = useState<UploadedRefImage[]>([]);

  const [effectiveDate, setEffectiveDate] = useState(getTodayDateString());
  const [effectivePeriod, setEffectivePeriod] = useState<TimePeriod>(getDefaultPeriod());
  const [productTypes, setProductTypes] = useState<string[]>([]);
  const [hasOtherType, setHasOtherType] = useState(false);
  const [otherProductType, setOtherProductType] = useState("");
  const [notes, setNotes] = useState("");

  const [size, setSize] = useState(config?.defaultSize || "720x1280");
  const [count, setCount] = useState(1);
  const [useAiPrompt, setUseAiPrompt] = useState(false);
  const [customPrompt, setCustomPrompt] = useState<string | null>(null);
  const [showPromptEditor, setShowPromptEditor] = useState(false);

  const [uploadingSlot, setUploadingSlot] = useState<"product" | "price_tag" | "extra" | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; type: "success" | "info" } | null>(null);

  const defaultPrompt = buildStorePosterPrompt(store.name);
  const effectivePrompt = customPrompt ?? defaultPrompt;

  useEffect(() => {
    if (config) {
      setSize((prev) => prev || config.defaultSize);
    }
  }, [config]);

  useEffect(() => {
    setProductImage(null);
    setPriceTagImage(null);
    setExtraImages([]);
    setCustomPrompt(null);
    setErrorMsg(null);
  }, [store.id]);

  const showToast = (text: string, type: "success" | "info" = "info") => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const handleUploadForSlot = async (
    file: File,
    role: "product" | "price_tag" | "extra",
  ) => {
    if (!file.type.startsWith("image/")) {
      setErrorMsg("请上传图片文件（PNG / JPG / WEBP / GIF）");
      return;
    }
    setErrorMsg(null);
    setUploadingSlot(role);
    try {
      const uploaded = await uploadReferenceImage(file, store.id, role);
      if (role === "product") {
        setProductImage(uploaded);
      } else if (role === "price_tag") {
        setPriceTagImage(uploaded);
      } else {
        setExtraImages((prev) => [...prev, uploaded].slice(0, 2));
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "上传图片失败");
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleFormPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith("image/"));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    if (!productImage) {
      handleUploadForSlot(file, "product");
    } else if (!priceTagImage) {
      handleUploadForSlot(file, "price_tag");
    } else if (extraImages.length < 2) {
      handleUploadForSlot(file, "extra");
    }
  };

  const toggleProductType = (opt: string) => {
    setProductTypes((prev) =>
      prev.includes(opt) ? prev.filter((t) => t !== opt) : [...prev, opt],
    );
  };

  const resetFormForNextProduct = () => {
    setProductImage(null);
    setPriceTagImage(null);
    setExtraImages([]);
    setProductTypes([]);
    setHasOtherType(false);
    setOtherProductType("");
    setNotes("");
    setErrorMsg(null);
  };

  const handleStartGenerate = async () => {
    if (!productImage || !priceTagImage) {
      setErrorMsg("请先同时上传「商品图」和「价签图」后再开始出图");
      return;
    }
    if (!effectiveDate) {
      setErrorMsg("请选择商品 / 活动有效日期");
      return;
    }
    if (isSubmitting) return;

    setErrorMsg(null);
    setIsSubmitting(true);

    const referenceImages = [productImage, priceTagImage, ...extraImages].map((r) => ({
      url: r.url,
      relativePath: r.relativePath,
      filename: r.filename,
      role: r.role,
    }));

    const noteSuffix = notes.trim() ? `\n补充商品说明：${notes.trim()}` : "";
    const finalPromptText = `${effectivePrompt}${noteSuffix}`;

    try {
      const res = await createGenerationJob({
        storeId: store.id,
        prompt: finalPromptText,
        size,
        count,
        useAiPrompt,
        referenceImages,
        formSnapshot: {
          effectiveDate,
          effectivePeriod,
          productTypes: [...productTypes],
          otherProductType: hasOtherType ? otherProductType.trim() || undefined : undefined,
          notes: notes.trim() || undefined,
        },
      });
      if (res?.job) {
        onJobCreated(res.job, res.pool);
      }
      resetFormForNextProduct();
      showToast(`已开始生成 ${count} 张海报，完成后自动归档`, "info");
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "提交出图任务失败");
    } finally {
      setIsSubmitting(false);
    }
  };

  const canGenerate = Boolean(productImage && priceTagImage && effectiveDate && !isSubmitting);

  return (
    <div
      onPaste={handleFormPaste}
      className="flex-1 flex flex-col lg:flex-row min-h-0 bg-background overflow-y-auto lg:overflow-hidden"
    >
      {/* Toast banner */}
      {toast && (
        <Card className="fixed bottom-4 inset-x-3.5 sm:inset-x-auto sm:bottom-5 sm:right-5 z-40 sm:max-w-sm px-3.5 sm:px-4 py-2.5 sm:py-3 shadow-lg border-blue-200 flex items-center gap-2.5 text-xs sm:text-sm">
          {toast.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-primary shrink-0" />
          )}
          <span className="text-foreground font-medium flex-1">{toast.text}</span>
          {toast.type === "success" && (
            <Button variant="link" size="xs" onClick={onGoToRecords} className="shrink-0">
              <span>查看文件夹</span>
              <ArrowRight className="w-3 h-3" />
            </Button>
          )}
        </Card>
      )}

      {/* LEFT COLUMN: Unified Structured Poster Form */}
      <div className="w-full lg:w-[436px] xl:w-[472px] shrink-0 bg-card border-b lg:border-b-0 lg:border-r border-border flex flex-col lg:h-full">
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-4 h-4 text-primary shrink-0" />
            <span className="text-sm font-bold text-foreground truncate">
              填写表单 · 自动出图
            </span>
          </div>
          <Badge variant="info" className="shrink-0">
            门店：{store.name}
          </Badge>
        </div>

        <div className="flex-1 lg:overflow-y-auto px-3.5 sm:px-5 py-3.5 sm:py-4 space-y-4 sm:space-y-5">
          {config && !config.isReady && (
            <Alert variant="warning" className="justify-between">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>请先配置生图 API Key</span>
              </span>
              <Button
                size="xs"
                onClick={onGoToSettings}
                className="bg-amber-600 hover:bg-amber-500 text-white shrink-0"
              >
                <Settings className="w-3 h-3" />
                <span>去配置</span>
              </Button>
            </Alert>
          )}

          {errorMsg && (
            <Alert variant="destructive" className="justify-between">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setErrorMsg(null)}
                className="text-rose-500 hover:text-rose-700 hover:bg-rose-100/60"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </Alert>
          )}

          {/* 01. Strict Designated Image Slots */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label>
                  01. 上传商品图与价签图 <span className="text-destructive">*</span>
                </Label>
                <Tooltip content={UPLOAD_IMAGE_CONFIG.description} side="bottom" align="left">
                  <span
                    tabIndex={0}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-help focus:outline-none"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>查看要求</span>
                  </span>
                </Tooltip>
              </div>
              <span className="text-[11px] text-muted-foreground">拖拽 / Ctrl+V</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <ImageDropSlot
                title="图 1：商品图"
                subtitle="商品正面或整体陈列"
                required
                icon={<Package className="w-5 h-5" />}
                image={productImage}
                uploading={uploadingSlot === "product"}
                onFile={(f) => handleUploadForSlot(f, "product")}
                onRemove={() => setProductImage(null)}
                onPreview={() =>
                  productImage &&
                  onPreviewImages(
                    [
                      {
                        id: productImage.relativePath,
                        url: productImage.url,
                        filename: productImage.filename,
                        source: "uploaded",
                        role: "product",
                        addedAt: Date.now(),
                      },
                    ],
                    0,
                  )
                }
              />

              <ImageDropSlot
                title="图 2：价签图"
                subtitle="自动提取品名与现价"
                required
                icon={<Tag className="w-5 h-5" />}
                image={priceTagImage}
                uploading={uploadingSlot === "price_tag"}
                onFile={(f) => handleUploadForSlot(f, "price_tag")}
                onRemove={() => setPriceTagImage(null)}
                onPreview={() =>
                  priceTagImage &&
                  onPreviewImages(
                    [
                      {
                        id: priceTagImage.relativePath,
                        url: priceTagImage.url,
                        filename: priceTagImage.filename,
                        source: "uploaded",
                        role: "price_tag",
                        addedAt: Date.now(),
                      },
                    ],
                    0,
                  )
                }
              />
            </div>

            <ExtraImagesRow
              images={extraImages}
              uploading={uploadingSlot === "extra"}
              onAddFile={(f) => handleUploadForSlot(f, "extra")}
              onRemove={(relPath) =>
                setExtraImages((prev) => prev.filter((i) => i.relativePath !== relPath))
              }
              onPreview={(idx) =>
                onPreviewImages(
                  extraImages.map((e) => ({
                    id: e.relativePath,
                    url: e.url,
                    filename: e.filename,
                    source: "uploaded",
                    role: "extra",
                    addedAt: Date.now(),
                  })),
                  idx,
                )
              }
            />
          </div>

          {/* 02. Effective Date & Period */}
          <div className="space-y-1.5">
            <Label>
              02. 商品 / 活动有效时间 <span className="text-destructive">*</span>
            </Label>
            <div className="grid grid-cols-[1fr_auto] sm:grid-cols-2 gap-2">
              <DatePicker
                value={effectiveDate}
                onChange={setEffectiveDate}
                placeholder="请选择日期"
              />
              <TabsList className="grid grid-cols-2 w-[132px] sm:w-full">
                {TIME_PERIODS.map((period) => (
                  <TabsTrigger
                    key={period}
                    active={effectivePeriod === period}
                    onClick={() => setEffectivePeriod(period)}
                    className="w-full"
                  >
                    {period === "上午" ? (
                      <Sun className="w-3.5 h-3.5" />
                    ) : (
                      <Sunset className="w-3.5 h-3.5" />
                    )}
                    <span>{period}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </div>

          {/* 03. Product Types (Multi-select) */}
          <div className="space-y-2">
            <Label>
              03. [多选]商品类型{" "}
              <span className="font-normal text-muted-foreground">(选填)</span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {PRODUCT_TYPE_OPTIONS.map((option) => {
                const checked = productTypes.includes(option);
                return (
                  <Button
                    key={option}
                    variant={checked ? "default" : "outline"}
                    size="xs"
                    onClick={() => toggleProductType(option)}
                    className="h-7.5"
                  >
                    {checked && <Check className="w-3 h-3" />}
                    <span>{option}</span>
                  </Button>
                );
              })}
              <Button
                variant={hasOtherType ? "default" : "outline"}
                size="xs"
                onClick={() => {
                  setHasOtherType((v) => !v);
                  if (hasOtherType) setOtherProductType("");
                }}
                className="h-7.5"
              >
                {hasOtherType && <Check className="w-3 h-3" />}
                <span>其他</span>
              </Button>
            </div>
            {hasOtherType && (
              <Input
                value={otherProductType}
                onChange={(e) => setOtherProductType(e.target.value)}
                placeholder="请输入其他商品类型"
                className="h-8 text-xs border-blue-200 bg-blue-50/30"
              />
            )}
          </div>

          {/* 04. Notes */}
          <div className="space-y-1.5">
            <Label>04. {NOTES_CONFIG.label}</Label>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {NOTES_CONFIG.description}
            </p>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={NOTES_CONFIG.placeholder}
              rows={2}
              className="resize-none"
            />
          </div>

          {/* Generation Options & Collapsible Store-Bound Prompt */}
          <div className="rounded-xl border border-border bg-slate-50/70 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  size="sm"
                  value={String(count)}
                  onValueChange={(v) => setCount(Number(v))}
                  options={BATCH_COUNT_OPTIONS}
                  icon={<Layers className="w-3.5 h-3.5" />}
                  className="w-[116px]"
                />
                <Select
                  size="sm"
                  value={size}
                  onValueChange={setSize}
                  options={SIZE_SELECT_OPTIONS}
                  icon={<Ratio className="w-3.5 h-3.5" />}
                  className="w-[96px]"
                />
                <div className="inline-flex items-center gap-1.5 pl-1">
                  <Switch
                    id="ai-prompt-switch"
                    checked={useAiPrompt}
                    onCheckedChange={setUseAiPrompt}
                  />
                  <Label
                    htmlFor="ai-prompt-switch"
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>AI 整理</span>
                  </Label>
                </div>
              </div>

              <Button
                variant="link"
                size="xs"
                onClick={() => setShowPromptEditor((v) => !v)}
                className="text-[11px]"
              >
                <span>{showPromptEditor ? "收起提示词" : "查看提示词"}</span>
                {showPromptEditor ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </Button>
            </div>

            {showPromptEditor && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>已自动填入当前门店「{store.name}」</span>
                  {customPrompt !== null && (
                    <Button
                      variant="link"
                      size="xs"
                      onClick={() => setCustomPrompt(null)}
                      className="text-[11px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>恢复预设</span>
                    </Button>
                  )}
                </div>
                <Textarea
                  value={effectivePrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  rows={8}
                  className="font-mono text-[11px] leading-relaxed resize-y"
                />
              </div>
            )}
          </div>
        </div>

        {/* Sticky Generate Submit Button */}
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-t border-border bg-slate-50/70 shrink-0">
          <Button
            size="lg"
            onClick={handleStartGenerate}
            disabled={!canGenerate}
            className="w-full font-semibold"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {isSubmitting
                ? "正在提交出图..."
                : `开始生成「${store.name}」海报 (${count} 张)`}
            </span>
          </Button>
        </div>
      </div>

      {/* RIGHT COLUMN: Live Multi-threaded Generation Results & Auto-Archive */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-full">
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 bg-card border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-muted-foreground min-w-0 truncate">
            <span className="font-semibold text-foreground mr-2">实时出图与归档</span>
            <span className="hidden sm:inline">
              生图完成后自动保存表单、商品/价签图与效果图至当前门店文件夹
            </span>
          </div>
          <Badge variant="info" className="px-2 sm:px-2.5 py-0.5 sm:py-1 text-[11px] sm:text-xs tabular-nums shrink-0">
            <Cpu className="w-3.5 h-3.5" />
            <span>
              并发 {pool.activeWorkers}/{pool.maxConcurrency}
            </span>
          </Badge>
        </div>

        <div className="flex-1 lg:overflow-y-auto px-3.5 sm:px-5 py-3.5 sm:py-5">
          {jobs.length === 0 ? (
            <div className="h-full min-h-[220px] sm:min-h-[360px] py-4 sm:py-0 flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 shadow-md text-white flex items-center justify-center mb-3 sm:mb-4">
                <Sparkles className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-foreground">等待提交出图任务</h3>
              <p className="text-xs text-muted-foreground mt-1.5 sm:mt-2 leading-relaxed">
                上传 <strong>商品图</strong> 与 <strong>价签图</strong> 并选择有效时间后，点击「开始生成海报」。系统会自动带入门店名「{store.name}」出图，完成后自动归档保存。
              </p>
              <div className="mt-4 sm:mt-5 grid grid-cols-3 gap-2 sm:gap-2.5 w-full text-[11px] text-muted-foreground">
                <Card className="p-2 sm:p-3 rounded-xl">
                  <div className="font-bold text-primary mb-0.5">1. 填表传图</div>
                  <div>商品图 + 价签图</div>
                </Card>
                <Card className="p-2 sm:p-3 rounded-xl">
                  <div className="font-bold text-primary mb-0.5">2. 并发出图</div>
                  <div>自动填入门店名</div>
                </Card>
                <Card className="p-2 sm:p-3 rounded-xl">
                  <div className="font-bold text-primary mb-0.5">3. 自动归档</div>
                  <div>存至当前文件夹</div>
                </Card>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3 sm:gap-4 max-w-[580px] 2xl:max-w-6xl mx-auto">
              {jobs.map((job) => (
                <ResultJobCard
                  key={job.id}
                  job={job}
                  store={store}
                  onSave={async (selectedPosters) => {
                    const now = Date.now();
                    const generatedImages: SavedImage[] = selectedPosters.map((g) => ({
                      id: crypto.randomUUID(),
                      url: g.url,
                      relativePath: g.relativePath,
                      filename: g.filename,
                      source: "generated",
                      role: "generated",
                      description: g.size || undefined,
                      addedAt: now,
                    }));
                    const productImages: SavedImage[] = job.referenceImages.map((r) => ({
                      id: crypto.randomUUID(),
                      url: r.url,
                      relativePath: r.relativePath,
                      filename: r.filename,
                      source: "uploaded",
                      role: r.role,
                      addedAt: now,
                    }));
                    const record: StoreRecord = {
                      id: crypto.randomUUID(),
                      storeId: store.id,
                      storeName: store.name,
                      images: [...generatedImages, ...productImages],
                      generatedImages,
                      productImages,
                      effectiveDate: job.formSnapshot.effectiveDate || getTodayDateString(),
                      effectivePeriod: job.formSnapshot.effectivePeriod || getDefaultPeriod(),
                      productTypes: job.formSnapshot.productTypes || [],
                      otherProductType: job.formSnapshot.otherProductType,
                      notes: job.formSnapshot.notes,
                      createdAt: now,
                      updatedAt: now,
                    };
                    await onSaveRecord(record, job.id);
                    showToast(`已保存表单、商品/价签图与效果图到「${store.name}」`, "success");
                  }}
                  onGoToRecords={onGoToRecords}
                  onCancel={() => cancelGenerationJob(job.id)}
                  onDelete={async () => {
                    onJobRemoved(job.id);
                    await deleteGenerationJob(job.id);
                  }}
                  onPreview={onPreviewImages}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ImageDropSlot({
  title,
  subtitle,
  required,
  icon,
  image,
  uploading,
  onFile,
  onRemove,
  onPreview,
}: {
  title: string;
  subtitle: string;
  required?: boolean;
  icon: ReactNode;
  image: UploadedRefImage | null;
  uploading: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  onPreview: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith("image/"));
    if (file) onFile(file);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      className={cn(
        "rounded-2xl border-2 border-dashed transition overflow-hidden",
        dragOver
          ? "border-primary bg-accent"
          : image
            ? "border-blue-300 bg-card"
            : "border-border hover:border-blue-400 bg-slate-50/70",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />

      {image ? (
        <div className="relative aspect-[5/4] sm:aspect-square group">
          <img
            src={image.url}
            alt={title}
            onClick={onPreview}
            className="w-full h-full object-cover cursor-pointer"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2 sm:px-2.5 py-1.5 sm:py-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white truncate">{title}</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => inputRef.current?.click()}
              className="h-5 px-1.5 text-[10px] bg-white/25 hover:bg-white/40 text-white hover:text-white shrink-0"
            >
              更换
            </Button>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onRemove}
            title="移除图片"
            className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/60 hover:bg-destructive text-white hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="w-full h-auto aspect-[5/4] sm:aspect-square flex flex-col items-center justify-center p-2 sm:p-3 text-center gap-1 sm:gap-1.5 rounded-none hover:bg-accent/50"
        >
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-card border border-border shadow-2xs flex items-center justify-center text-primary">
            {uploading ? <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" /> : icon}
          </div>
          <div className="text-xs font-bold text-foreground">
            {title}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </div>
          <div className="text-[10px] sm:text-[11px] text-muted-foreground font-normal leading-tight">
            {subtitle}
          </div>
          <span className="text-[10px] text-primary font-medium mt-0.5 hidden sm:inline">
            点击或拖入图片
          </span>
        </Button>
      )}
    </div>
  );
}

function ExtraImagesRow({
  images,
  uploading,
  onAddFile,
  onRemove,
  onPreview,
}: {
  images: UploadedRefImage[];
  uploading: boolean;
  onAddFile: (file: File) => void;
  onRemove: (relPath: string) => void;
  onPreview: (index: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex items-center gap-2 pt-0.5">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onAddFile(f);
          e.target.value = "";
        }}
      />
      <span className="text-[11px] text-muted-foreground shrink-0">补充近景/手持图(选填)：</span>
      <div className="flex items-center gap-1.5 flex-wrap">
        {images.map((img, idx) => (
          <div
            key={img.relativePath}
            className="relative w-10 h-10 rounded-lg overflow-hidden border border-border"
          >
            <img
              src={img.url}
              alt={img.filename}
              onClick={() => onPreview(idx)}
              className="w-full h-full object-cover cursor-pointer"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRemove(img.relativePath)}
              className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-black/70 hover:bg-destructive text-white hover:text-white p-0"
            >
              <X className="w-2.5 h-2.5" />
            </Button>
          </div>
        ))}
        {images.length < 2 && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="border-dashed text-[11px] h-7"
          >
            {uploading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <ImagePlus className="w-3 h-3" />
            )}
            <span>添加 ({images.length}/2)</span>
          </Button>
        )}
      </div>
    </div>
  );
}

function PosterGeneratingSkeleton({
  index,
  status,
  elapsedSec,
  error,
  aspectClass,
}: {
  index: number;
  status: "queued" | "running" | "failed" | "cancelled";
  elapsedSec: number;
  error?: string;
  aspectClass: string;
}) {
  if (status === "failed") {
    return (
      <div
        className={cn(
          aspectClass,
          "rounded-2xl border border-rose-200 bg-rose-50/70 flex flex-col items-center justify-center p-4 text-center gap-2",
        )}
      >
        <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
          <AlertCircle className="w-5 h-5" />
        </div>
        <span className="text-xs font-semibold text-rose-700">生成失败</span>
        <span className="text-[11px] text-rose-600/90 line-clamp-4 leading-relaxed">
          {error || "请检查接口配置后重试"}
        </span>
      </div>
    );
  }

  if (status === "cancelled") {
    return (
      <div
        className={cn(
          aspectClass,
          "rounded-2xl border border-dashed border-border bg-slate-50 flex flex-col items-center justify-center p-4 text-center gap-1.5 text-muted-foreground",
        )}
      >
        <span className="text-xs font-medium">#{index + 1} 已取消</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        aspectClass,
        "rounded-xl sm:rounded-2xl border border-blue-200/80 bg-card shadow-xs overflow-hidden flex flex-col relative",
      )}
    >
      <div className="h-[28%] bg-card px-2.5 sm:px-4 flex flex-col items-center justify-center gap-1.5 sm:gap-2 border-b border-slate-100 poster-shimmer">
        <div className="h-2 sm:h-3 w-2/5 rounded-full bg-blue-100" />
        <div className="h-2.5 sm:h-4 w-3/4 rounded-full bg-blue-200/80" />
        <div className="h-1.5 sm:h-2.5 w-3/5 rounded-full bg-slate-100" />
      </div>

      <div className="flex-1 bg-gradient-to-b from-blue-50/60 via-sky-50/50 to-slate-100/80 relative flex flex-col items-center justify-center p-2 sm:p-4 poster-shimmer">
        <div className="relative z-10 flex flex-col items-center gap-2 sm:gap-3 text-center">
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-card/90 shadow-sm border border-blue-100 flex items-center justify-center">
            <Loader2 className="w-4 h-4 sm:w-6 sm:h-6 text-primary animate-spin" />
          </div>

          <div className="space-y-1">
            <div className="text-[10px] sm:text-xs font-bold text-foreground leading-tight">
              {status === "running" ? "绘制海报中..." : "排队等待..."}
            </div>
            <Badge
              variant="info"
              className="bg-card/90 font-mono tabular-nums shadow-2xs text-[10px] px-1.5 py-0.5"
            >
              <Clock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
              <span>{formatElapsed(elapsedSec)}</span>
            </Badge>
          </div>
        </div>

        <div className="absolute bottom-5 sm:bottom-7 right-2 sm:right-3 h-4 sm:h-6 w-10 sm:w-14 rounded-full bg-amber-200/70 border border-amber-300/50" />
        <div className="absolute bottom-2 inset-x-0 flex justify-center">
          <div className="h-1 sm:h-1.5 w-2/3 rounded-full bg-slate-200/90" />
        </div>
      </div>
    </div>
  );
}

function ResultJobCard({
  job,
  store,
  onSave,
  onGoToRecords,
  onCancel,
  onDelete,
  onPreview,
}: {
  job: GenerationJob;
  store: StoreFolderMeta;
  onSave: (selectedPosters: GeneratedPreviewImage[]) => Promise<void>;
  onGoToRecords: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onPreview: (images: SavedImage[], index: number) => void;
}) {
  const [unselectedIds, setUnselectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());

  const meta = STATUS_META[job.status];
  const isActive =
    job.status === "queued" ||
    job.status === "analyzing" ||
    job.status === "planning" ||
    job.status === "generating";

  useEffect(() => {
    if (!isActive) return;
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isActive]);

  const completedPosters = job.slots
    .map((s) => s.image)
    .filter((img): img is GeneratedPreviewImage => Boolean(img));

  const selectedPosters = completedPosters.filter((img) => !unselectedIds.has(img.id));

  const togglePoster = (id: string) => {
    setUnselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveClick = async () => {
    if (selectedPosters.length === 0 || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      await onSave(selectedPosters);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const elapsedSec = Math.max(
    0,
    Math.round(((job.finishedAt || nowTs) - job.createdAt) / 1000),
  );

  const stageStep =
    job.status === "completed" || job.status === "partial"
      ? 3
      : job.status === "generating"
        ? 2
        : 1;

  const progressPct =
    job.status === "completed" || job.status === "partial"
      ? 100
      : job.status === "queued"
        ? 15
        : job.status === "analyzing"
          ? 32
          : job.status === "planning"
            ? 48
            : job.status === "generating"
              ? Math.min(92, 55 + Math.round((completedPosters.length / Math.max(1, job.count)) * 37))
              : 0;

  const aspectClass = job.size === "720x1280" ? "aspect-[9/16]" : "aspect-[3/4]";
  const isSingleSlot = job.slots.length === 1;

  const refPreviewList: SavedImage[] = job.referenceImages.map((r) => ({
    id: r.relativePath,
    url: r.url,
    relativePath: r.relativePath,
    filename: r.filename,
    source: "uploaded",
    role: r.role,
    addedAt: job.createdAt,
  }));

  const renderSlot = (slot: GenerationJob["slots"][number]) => {
    if (slot.image) {
      const img = slot.image;
      const selected = !unselectedIds.has(img.id);
      const previewList: SavedImage[] = completedPosters.map((p) => ({
        id: p.id,
        url: p.url,
        relativePath: p.relativePath,
        filename: p.filename,
        source: "generated",
        role: "generated",
        description: p.size,
        addedAt: p.createdAt,
      }));
      const idx = completedPosters.findIndex((p) => p.id === img.id);

      return (
        <div
          key={slot.index}
          className={cn(
            "rounded-xl sm:rounded-2xl overflow-hidden border transition flex flex-col bg-card shadow-xs hover:shadow-md",
            selected ? "border-blue-300" : "border-border opacity-75",
          )}
        >
          <div
            onClick={() => onPreview(previewList, Math.max(0, idx))}
            className={cn(aspectClass, "bg-slate-100 relative overflow-hidden cursor-pointer group")}
          >
            <img
              src={img.url}
              alt={img.filename}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300"
              loading="lazy"
            />
            <span className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white">
              效果图{job.slots.length > 1 ? ` #${slot.index + 1}` : ""}
            </span>
            <a
              href={img.url}
              download={img.filename}
              onClick={(e) => e.stopPropagation()}
              title="下载原图"
              className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 p-1 sm:p-1.5 rounded-md sm:rounded-lg bg-slate-900/75 hover:bg-primary text-white transition"
            >
              <Download className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </a>
          </div>

          {!job.savedRecordId && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => togglePoster(img.id)}
              className={cn(
                "w-full rounded-none border-t h-8",
                selected
                  ? "bg-accent border-blue-100 text-accent-foreground hover:bg-blue-100/70"
                  : "bg-card border-slate-100 text-muted-foreground",
              )}
            >
              {selected ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>已选用于保存</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>勾选保存</span>
                </>
              )}
            </Button>
          )}
        </div>
      );
    }

    return (
      <PosterGeneratingSkeleton
        key={slot.index}
        index={slot.index}
        status={slot.status as "queued" | "running" | "failed" | "cancelled"}
        elapsedSec={elapsedSec}
        error={slot.error}
        aspectClass={aspectClass}
      />
    );
  };

  return (
    <Card
      className={cn(
        "overflow-hidden transition flex flex-col",
        isActive && "border-blue-200 shadow-sm ring-1 ring-blue-100",
        !isSingleSlot && "2xl:col-span-2",
      )}
    >
      {/* Top Header */}
      <div className="px-3 sm:px-3.5 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/40">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <Badge variant={meta.variant} className="font-semibold">
            {meta.spinning ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <span className={cn("w-1.5 h-1.5 rounded-full", meta.dot)} />
            )}
            <span>
              {job.status === "generating" && job.count > 1
                ? `绘制中 ${completedPosters.length}/${job.count}`
                : meta.label}
            </span>
          </Badge>

          <Badge variant="secondary" className="rounded-lg text-[11px] font-medium">
            <Calendar className="w-3 h-3 text-primary" />
            <span>
              {job.formSnapshot.effectiveDate} · {job.formSnapshot.effectivePeriod}
            </span>
          </Badge>

          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground tabular-nums">
            <Clock className="w-3 h-3" />
            <span>{formatElapsed(elapsedSec)}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {job.slots.some((s) => s.prompt) && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setShowPrompt((v) => !v)}
              className="text-[11px] h-6 px-2"
            >
              {showPrompt ? "隐藏提示词" : "提示词"}
            </Button>
          )}
          {isActive ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={onCancel}
              className="h-6 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>取消</span>
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onDelete}
              title="移除预览卡片（归档记录已保存在文件夹中）"
              className="h-6 w-6 hover:text-destructive hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Multi-slot top progress strip */}
      {isActive && !isSingleSlot && (
        <div className="px-3 sm:px-4 py-2 bg-gradient-to-r from-blue-50/80 via-sky-50/50 to-blue-50/80 border-b border-blue-100/80 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2.5 sm:gap-3">
              {[
                { step: 1, label: "读取商品/价签图" },
                { step: 2, label: "AI 绘制海报" },
                { step: 3, label: "自动归档保存" },
              ].map((s) => {
                const done = stageStep > s.step;
                const current = stageStep === s.step;
                return (
                  <span
                    key={s.step}
                    className={cn(
                      "inline-flex items-center gap-1 font-medium",
                      done
                        ? "text-emerald-600"
                        : current
                          ? "text-blue-700 font-semibold"
                          : "text-slate-400",
                    )}
                  >
                    <span
                      className={cn(
                        "w-4 h-4 rounded-full text-[10px] flex items-center justify-center",
                        done
                          ? "bg-emerald-500 text-white"
                          : current
                            ? "bg-primary text-primary-foreground"
                            : "bg-slate-200 text-slate-500",
                      )}
                    >
                      {done ? <Check className="w-2.5 h-2.5" /> : s.step}
                    </span>
                    <span className="hidden sm:inline">{s.label}</span>
                  </span>
                );
              })}
            </div>
            <span className="font-mono text-primary font-semibold tabular-nums">
              {progressPct}%
            </span>
          </div>
          <Progress value={progressPct} />
        </div>
      )}

      {showPrompt && (
        <div className="mx-3 sm:mx-3.5 mt-3 bg-slate-900 text-slate-200 rounded-xl p-3 space-y-2 text-[11px] font-mono">
          {job.slots.map((s) =>
            s.prompt ? (
              <div key={s.index} className="whitespace-pre-wrap leading-relaxed">
                <span className="text-sky-400 font-semibold">#{s.index + 1} </span>
                <span>{s.prompt}</span>
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* Main Content */}
      {isSingleSlot ? (
        <div className="p-3 sm:p-3.5 flex flex-row gap-3 sm:gap-3.5 items-stretch">
          <div className="w-[106px] sm:w-[144px] shrink-0">{renderSlot(job.slots[0])}</div>

          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
            <div className="space-y-2.5">
              {/* Live progress block right inside the card when active */}
              {isActive && (
                <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-blue-700">
                      {stageStep === 1 ? "读取商品与价签图" : "AI 正在绘制 9:16 海报"}
                    </span>
                    <span className="font-mono font-bold text-primary tabular-nums">
                      {progressPct}%
                    </span>
                  </div>
                  <Progress value={progressPct} />
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px]">
                    {[
                      { step: 1, label: "读取素材" },
                      { step: 2, label: "绘制海报" },
                      { step: 3, label: "自动归档" },
                    ].map((s) => {
                      const done = stageStep > s.step;
                      const current = stageStep === s.step;
                      return (
                        <span
                          key={s.step}
                          className={cn(
                            "inline-flex items-center gap-1 font-medium",
                            done
                              ? "text-emerald-600"
                              : current
                                ? "text-blue-700 font-semibold"
                                : "text-slate-400",
                          )}
                        >
                          <span
                            className={cn(
                              "w-3.5 h-3.5 rounded-full text-[9px] flex items-center justify-center",
                              done
                                ? "bg-emerald-500 text-white"
                                : current
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-slate-200 text-slate-500",
                            )}
                          >
                            {done ? <Check className="w-2 h-2" /> : s.step}
                          </span>
                          <span>{s.label}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact completion / archive banner */}
              {!isActive && job.savedRecordId && (
                <div className="rounded-xl bg-emerald-50/75 border border-emerald-200/70 px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 min-w-0 truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">已自动归档至「{store.name}」</span>
                  </span>
                  <span className="text-[10px] font-mono text-emerald-700/80 shrink-0">
                    {job.size}
                  </span>
                </div>
              )}

              {/* Reference material comparison */}
              <div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1.5">
                  <span className="font-medium">参考素材 ({job.referenceImages.length} 张)</span>
                  {!job.savedRecordId && (
                    <span className="font-mono text-[10px]">{job.size}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  {job.referenceImages.map((ref, idx) => (
                    <div
                      key={ref.relativePath}
                      onClick={() => onPreview(refPreviewList, idx)}
                      className="group relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg sm:rounded-xl overflow-hidden border border-border hover:border-primary cursor-pointer bg-slate-50 transition shadow-2xs"
                    >
                      <img
                        src={ref.url}
                        alt={ref.filename}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-[8px] sm:text-[9px] font-medium text-white text-center py-0.5">
                        {ref.role === "product" ? "商品图" : ref.role === "price_tag" ? "价签图" : "补充图"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {(job.formSnapshot.productTypes.length > 0 || job.formSnapshot.otherProductType) && (
                <div className="flex flex-wrap gap-1">
                  {job.formSnapshot.productTypes.map((t) => (
                    <Badge key={t} variant="info" className="rounded-md text-[10px] px-1.5 py-0.5">
                      {t}
                    </Badge>
                  ))}
                  {job.formSnapshot.otherProductType && (
                    <Badge variant="warning" className="rounded-md text-[10px] px-1.5 py-0.5">
                      {job.formSnapshot.otherProductType}
                    </Badge>
                  )}
                </div>
              )}

              {job.formSnapshot.notes && (
                <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100 leading-relaxed line-clamp-2">
                  {job.formSnapshot.notes}
                </div>
              )}

              {job.error && completedPosters.length === 0 && (
                <Alert variant="destructive" className="items-start py-2 px-2.5 text-[11px]">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="break-words">{job.error}</span>
                </Alert>
              )}

              {saveError && <div className="text-[11px] text-destructive">{saveError}</div>}
            </div>

            {/* Bottom Action Bar aligned with poster bottom */}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              {completedPosters.length > 0 ? (
                <>
                  <Button
                    size="xs"
                    onClick={() => downloadImages(completedPosters)}
                    className="h-7 px-2.5 font-semibold"
                  >
                    <Download className="w-3 h-3" />
                    <span>下载图片</span>
                  </Button>
                  {job.savedRecordId ? (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={onGoToRecords}
                      className="h-7 px-2.5 text-slate-700"
                    >
                      <span>查看文件夹</span>
                      <ArrowRight className="w-3 h-3" />
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={handleSaveClick}
                      disabled={selectedPosters.length === 0 || saving}
                      className="h-7 px-2.5"
                    >
                      {saving ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Save className="w-3 h-3" />
                      )}
                      <span>{saving ? "保存中..." : "手动归档"}</span>
                    </Button>
                  )}
                </>
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  {isActive ? "完成后将自动归档至门店文件夹" : `所属门店：${store.name}`}
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-2.5 sm:gap-3">
            <div className="flex items-center gap-1.5 shrink-0">
              {job.referenceImages.map((ref, idx) => (
                <div
                  key={ref.relativePath}
                  onClick={() => onPreview(refPreviewList, idx)}
                  className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-lg overflow-hidden border border-border cursor-pointer shrink-0 bg-card"
                >
                  <img src={ref.url} alt={ref.filename} className="w-full h-full object-cover" />
                  <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-[8px] sm:text-[9px] text-white text-center leading-tight py-0.2">
                    {ref.role === "product" ? "商品" : ref.role === "price_tag" ? "价签" : "补充"}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex-1 min-w-0 flex flex-wrap gap-1">
              {job.formSnapshot.productTypes.map((t) => (
                <Badge key={t} variant="outline" className="rounded-md text-[10px]">
                  {t}
                </Badge>
              ))}
              {job.formSnapshot.otherProductType && (
                <Badge variant="warning" className="rounded-md text-[10px]">
                  {job.formSnapshot.otherProductType}
                </Badge>
              )}
              {job.formSnapshot.notes && (
                <span className="text-[11px] text-muted-foreground truncate w-full">
                  {job.formSnapshot.notes}
                </span>
              )}
            </div>
          </div>

          {job.error && completedPosters.length === 0 && (
            <div className="mx-3 sm:mx-4 mt-3">
              <Alert variant="destructive">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{job.error}</span>
              </Alert>
            </div>
          )}

          <div
            className={cn(
              "p-3 sm:p-4 grid gap-2 sm:gap-3",
              job.slots.length === 2
                ? "grid-cols-2 max-w-[260px] sm:max-w-md"
                : "grid-cols-3 sm:grid-cols-4",
            )}
          >
            {job.slots.map((slot) => renderSlot(slot))}
          </div>

          {/* Multi-slot Footer */}
          {completedPosters.length > 0 && (
            <>
              <Separator />
              <div className="px-3 sm:px-4 py-2.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                {saveError && <span className="text-xs text-destructive">{saveError}</span>}

                <div className="flex items-center gap-2">
                  <Button
                    size="xs"
                    onClick={() => downloadImages(completedPosters)}
                    className="h-7 px-2.5 font-semibold"
                  >
                    <Download className="w-3 h-3" />
                    <span>下载全部 ({completedPosters.length} 张)</span>
                  </Button>
                  {job.savedRecordId && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>已自动归档</span>
                    </span>
                  )}
                </div>

                {job.savedRecordId ? (
                  <Button variant="outline" size="xs" onClick={onGoToRecords} className="h-7 px-2.5">
                    <span>查看文件夹</span>
                    <ArrowRight className="w-3 h-3" />
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={handleSaveClick}
                    disabled={selectedPosters.length === 0 || saving}
                    className="h-7 px-2.5"
                  >
                    {saving ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    <span>{saving ? "保存中..." : "保存到归档"}</span>
                  </Button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}
