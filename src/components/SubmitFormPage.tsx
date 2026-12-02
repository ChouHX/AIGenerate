import {
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  HelpCircle,
  ImagePlus,
  Loader2,
  Package,
  Send,
  Sparkles,
  Store,
  Sun,
  Sunset,
  Tag,
  X,
} from "lucide-react";
import {
  NOTES_CONFIG,
  PRODUCT_TYPE_OPTIONS,
  STORES,
  STORE_MAP,
  TIME_PERIODS,
  UPLOAD_IMAGE_CONFIG,
  buildStorePosterPrompt,
  getDefaultPeriod,
  getTodayDateString,
  type TimePeriod,
} from "../config/stores";
import type { SavedImage, UploadedRefImage } from "../types";
import { createGenerationJob, uploadReferenceImage } from "../services/recordStorage";
import { cn } from "../lib/utils";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Select } from "./ui/select";
import { DatePicker } from "./ui/date-picker";
import { TabsList, TabsTrigger } from "./ui/tabs";
import { Alert } from "./ui/alert";
import { Tooltip } from "./ui/tooltip";
import { Badge } from "./ui/badge";
import { ImageLightbox } from "./ImageLightbox";

const STORE_SELECT_OPTIONS = STORES.map((s) => ({
  value: s.id,
  label: s.name,
}));

const LAST_STORE_KEY = "ai_submit_last_store_id";

export function SubmitFormPage() {
  const [storeId, setStoreId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(LAST_STORE_KEY);
      return saved && STORE_MAP[saved] ? saved : "";
    } catch {
      return "";
    }
  });
  const [productImage, setProductImage] = useState<UploadedRefImage | null>(null);
  const [priceTagImage, setPriceTagImage] = useState<UploadedRefImage | null>(null);
  const [extraImages, setExtraImages] = useState<UploadedRefImage[]>([]);

  const [effectiveDate, setEffectiveDate] = useState(getTodayDateString());
  const [effectivePeriod, setEffectivePeriod] = useState<TimePeriod>(getDefaultPeriod());
  const [productTypes, setProductTypes] = useState<string[]>([]);
  const [hasOtherType, setHasOtherType] = useState(false);
  const [otherProductType, setOtherProductType] = useState("");
  const [notes, setNotes] = useState("");

  const [uploadingSlot, setUploadingSlot] = useState<"product" | "price_tag" | "extra" | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState<{
    storeName: string;
    submittedAt: string;
    totalCount: number;
  } | null>(null);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [lightbox, setLightbox] = useState<{ images: SavedImage[]; index: number } | null>(null);

  const selectedStore = storeId ? STORE_MAP[storeId] || null : null;

  const handleStoreChange = (nextId: string) => {
    setStoreId(nextId);
    setErrorMsg(null);
    try {
      localStorage.setItem(LAST_STORE_KEY, nextId);
    } catch {
      /* ignore */
    }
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
      const uploaded = await uploadReferenceImage(file, storeId || "general", role);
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

  const resetProductFields = () => {
    setProductImage(null);
    setPriceTagImage(null);
    setExtraImages([]);
    setProductTypes([]);
    setHasOtherType(false);
    setOtherProductType("");
    setNotes("");
    setErrorMsg(null);
  };

  const handleSubmit = async () => {
    if (!selectedStore) {
      setErrorMsg("请先选择所属门店");
      return;
    }
    if (!productImage || !priceTagImage) {
      setErrorMsg("请同时上传「商品图」和「价签图」后再提交");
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

    const basePrompt = buildStorePosterPrompt(selectedStore.name);
    const noteSuffix = notes.trim() ? `\n补充商品说明：${notes.trim()}` : "";
    const finalPromptText = `${basePrompt}${noteSuffix}`;

    try {
      await createGenerationJob({
        storeId: selectedStore.id,
        prompt: finalPromptText,
        useAiPrompt: false,
        referenceImages,
        formSnapshot: {
          effectiveDate,
          effectivePeriod,
          productTypes: [...productTypes],
          otherProductType: hasOtherType ? otherProductType.trim() || undefined : undefined,
          notes: notes.trim() || undefined,
        },
      });
      const nextCount = submittedCount + 1;
      setSubmittedCount(nextCount);
      setSubmittedNotice({
        storeName: selectedStore.name,
        submittedAt: new Date().toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        totalCount: nextCount,
      });
      resetProductFields();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "提交失败，请稍后重试");
    } finally {
      setIsSubmitting(false);
    }
  };

  const canSubmit = Boolean(
    selectedStore && productImage && priceTagImage && effectiveDate && !isSubmitting,
  );

  return (
    <div
      onPaste={handleFormPaste}
      className="min-h-[100dvh] bg-background text-foreground flex flex-col"
    >
      {/* Simple Top Header */}
      <header className="bg-card border-b border-border px-4 py-3 sticky top-0 z-20">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-foreground truncate">
                商品素材提报表单
              </h1>
              <p className="text-[11px] text-muted-foreground truncate">
                填写商品与价签信息，提交后由后台自动队列出图
              </p>
            </div>
          </div>
          {submittedCount > 0 && (
            <Badge variant="success" className="tabular-nums">
              已提交 {submittedCount} 条
            </Badge>
          )}
        </div>
      </header>

      {/* Main Centered Form */}
      <main className="flex-1 px-3.5 sm:px-6 py-4 sm:py-6">
        <div className="max-w-xl mx-auto space-y-4">
          {submittedNotice && (
            <Alert variant="success" className="justify-between items-start">
              <div className="flex items-start gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <div className="font-semibold text-emerald-800">
                    提交成功（{submittedNotice.submittedAt}）
                  </div>
                  <div className="text-emerald-700/90 leading-relaxed">
                    已排入「{submittedNotice.storeName}」后台自动处理队列，您可继续提交下一款商品。
                  </div>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setSubmittedNotice(null)}
                className="text-emerald-600 hover:text-emerald-800 hover:bg-emerald-100/60 shrink-0"
                aria-label="关闭提示"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </Alert>
          )}

          {errorMsg && (
            <Alert variant="destructive" className="justify-between">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setErrorMsg(null)}
                className="text-rose-500 hover:text-rose-700 hover:bg-rose-100/60 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </Alert>
          )}

          <Card className="overflow-hidden">
            <div className="p-4 sm:p-5 space-y-5">
              {/* 01. Store Selector */}
              <div className="space-y-1.5">
                <Label>
                  01. 所属门店 <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={storeId}
                  onValueChange={handleStoreChange}
                  options={STORE_SELECT_OPTIONS}
                  placeholder="请选择所属门店"
                  icon={<Store className="w-4 h-4 text-primary" />}
                />
              </div>

              {/* 02. Strict Designated Image Slots */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Label>
                      02. 上传商品图与价签图 <span className="text-destructive">*</span>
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
                  <span className="text-[11px] text-muted-foreground hidden sm:inline">
                    拖拽 / Ctrl+V
                  </span>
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
                      setLightbox({
                        images: [
                          {
                            id: productImage.relativePath,
                            url: productImage.url,
                            filename: productImage.filename,
                            source: "uploaded",
                            role: "product",
                            addedAt: Date.now(),
                          },
                        ],
                        index: 0,
                      })
                    }
                  />

                  <ImageDropSlot
                    title="图 2：价签图"
                    subtitle="清晰拍摄品名与现价"
                    required
                    icon={<Tag className="w-5 h-5" />}
                    image={priceTagImage}
                    uploading={uploadingSlot === "price_tag"}
                    onFile={(f) => handleUploadForSlot(f, "price_tag")}
                    onRemove={() => setPriceTagImage(null)}
                    onPreview={() =>
                      priceTagImage &&
                      setLightbox({
                        images: [
                          {
                            id: priceTagImage.relativePath,
                            url: priceTagImage.url,
                            filename: priceTagImage.filename,
                            source: "uploaded",
                            role: "price_tag",
                            addedAt: Date.now(),
                          },
                        ],
                        index: 0,
                      })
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
                    setLightbox({
                      images: extraImages.map((e) => ({
                        id: e.relativePath,
                        url: e.url,
                        filename: e.filename,
                        source: "uploaded",
                        role: "extra",
                        addedAt: Date.now(),
                      })),
                      index: idx,
                    })
                  }
                />
              </div>

              {/* 03. Effective Date & Period */}
              <div className="space-y-1.5">
                <Label>
                  03. 商品 / 活动有效时间 <span className="text-destructive">*</span>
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

              {/* 04. Product Types (Multi-select) */}
              <div className="space-y-2">
                <Label>
                  04. [多选]商品类型{" "}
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

              {/* 05. Notes */}
              <div className="space-y-1.5">
                <Label>05. {NOTES_CONFIG.label}</Label>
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
            </div>

            {/* Submit Footer */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-border bg-slate-50/70">
              <Button
                size="lg"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="w-full font-semibold"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {isSubmitting
                    ? "正在提交..."
                    : selectedStore
                      ? `提交至「${selectedStore.name}」`
                      : "请先选择门店并上传图片"}
                </span>
              </Button>
            </div>
          </Card>
        </div>
      </main>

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
