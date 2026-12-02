import { useRef, useState } from "react";
import {
  Check,
  Folder,
  HelpCircle,
  Loader2,
  Plus,
  Sparkles,
  Store,
  Sun,
  Sunset,
  Upload,
  X,
} from "lucide-react";
import {
  NOTES_CONFIG,
  PRODUCT_TYPE_OPTIONS,
  TIME_PERIODS,
  UPLOAD_IMAGE_CONFIG,
} from "../config/stores";
import type { SavedImage, StoreFolderMeta, StoreRecordDraft } from "../types";
import { uploadSupplementaryImage } from "../services/recordStorage";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import { DatePicker } from "./ui/date-picker";
import { TabsList, TabsTrigger } from "./ui/tabs";
import { Tooltip } from "./ui/tooltip";

interface SaveRecordFormProps {
  store: StoreFolderMeta;
  draft: StoreRecordDraft;
  onChangeDraft: (updater: (prev: StoreRecordDraft) => StoreRecordDraft) => void;
  onSubmit: () => Promise<void>;
  isSaving: boolean;
  submitLabel?: string;
  hideHeader?: boolean;
  onPreviewImage?: (images: SavedImage[], index: number) => void;
  highlightPulse?: boolean;
}

export function SaveRecordForm({
  store,
  draft,
  onChangeDraft,
  onSubmit,
  isSaving,
  submitLabel,
  hideHeader,
  onPreviewImage,
  highlightPulse,
}: SaveRecordFormProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const productCount = draft.productImages.length;
  const generatedCount = draft.generatedImages.length;
  const totalCount = productCount + generatedCount;
  const remainingProductSlots = Math.max(0, UPLOAD_IMAGE_CONFIG.maxFiles - productCount);

  const allPreviewImages = [...draft.generatedImages, ...draft.productImages];

  const handleAddProductFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || remainingProductSlots <= 0) return;
    setUploadError(null);
    setUploadingFiles(true);
    try {
      const selected = Array.from(files).slice(0, remainingProductSlots);
      const uploaded: SavedImage[] = [];
      for (const file of selected) {
        if (!file.type.startsWith("image/")) continue;
        const item = await uploadSupplementaryImage(file, store.id);
        uploaded.push(item);
      }
      if (uploaded.length > 0) {
        onChangeDraft((prev) => ({
          ...prev,
          productImages: [...prev.productImages, ...uploaded].slice(
            0,
            UPLOAD_IMAGE_CONFIG.maxFiles,
          ),
        }));
      }
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploadingFiles(false);
    }
  };

  const removeGeneratedImage = (id: string) => {
    onChangeDraft((prev) => ({
      ...prev,
      generatedImages: prev.generatedImages.filter((img) => img.id !== id),
    }));
  };

  const removeProductImage = (id: string) => {
    onChangeDraft((prev) => ({
      ...prev,
      productImages: prev.productImages.filter((img) => img.id !== id),
    }));
  };

  const toggleProductType = (option: string) => {
    onChangeDraft((prev) => {
      const exists = prev.productTypes.includes(option);
      return {
        ...prev,
        productTypes: exists
          ? prev.productTypes.filter((t) => t !== option)
          : [...prev.productTypes, option],
      };
    });
  };

  const canSubmit =
    !isSaving &&
    totalCount > 0 &&
    Boolean(draft.effectiveDate.trim()) &&
    Boolean(draft.effectivePeriod);

  return (
    <div
      className={cn(
        "bg-card flex-1 min-h-0 flex flex-col overflow-hidden transition-shadow",
        highlightPulse && "ring-2 ring-primary",
      )}
    >
      {!hideHeader && (
        <div className="px-4 py-3.5 border-b border-border bg-slate-50/70 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground">归档信息</h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                包含所属门店、商品图片、生成效果图与有效时间
              </p>
            </div>
            <Badge variant="info" className="shrink-0">
              <Folder className="w-3 h-3" />
              <span>{store.name}</span>
            </Badge>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 space-y-5">
        {/* Field 01: 所属门店 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label>
              01. 所属门店 <span className="text-destructive">*</span>
            </Label>
            <span className="text-[11px] text-emerald-600 font-medium">已自动锁定</span>
          </div>
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-border text-sm font-medium text-foreground flex items-center gap-2">
            <Store className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="truncate">{store.name}</span>
          </div>
        </div>

        {/* 生成效果图 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span>生成效果图</span>
              <span className="font-normal text-muted-foreground">({generatedCount}/4 张)</span>
            </Label>
          </div>

          {generatedCount > 0 ? (
            <div className="flex flex-wrap gap-2">
              {draft.generatedImages.map((img, idx) => (
                <div
                  key={img.id}
                  className="group relative w-24 sm:w-28 aspect-[9/16] rounded-xl overflow-hidden border border-blue-200 bg-slate-100 shrink-0"
                >
                  <img
                    src={img.url}
                    alt={img.filename}
                    onClick={() => onPreviewImage?.(allPreviewImages, idx)}
                    className="w-full h-full object-cover cursor-pointer"
                  />
                  <span className="absolute top-1.5 left-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-primary/90 text-white">
                    效果图
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => removeGeneratedImage(img.id)}
                    title="移除此效果图"
                    className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/60 hover:bg-destructive text-white hover:text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-blue-200 bg-accent/40 px-3 py-3 text-center text-[11px] text-accent-foreground">
              暂无生成效果图
            </div>
          )}
        </div>

        {/* Field 02: 商品图片 / 价签图 */}
        <div
          onDragOver={(e) => {
            if (remainingProductSlots <= 0) return;
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (remainingProductSlots <= 0) return;
            handleAddProductFiles(e.dataTransfer.files);
          }}
          className={cn(
            "rounded-xl transition space-y-1.5",
            isDragOver && "ring-2 ring-primary bg-accent/40 p-1.5 -m-1.5",
          )}
        >
          <div className="flex items-center justify-between">
            <Label>
              02. 商品图片 / 价签图
              <span className="ml-1.5 font-normal text-muted-foreground">
                ({productCount}/{UPLOAD_IMAGE_CONFIG.maxFiles} 张)
              </span>
            </Label>
            <Tooltip content={UPLOAD_IMAGE_CONFIG.description} side="bottom" align="right">
              <span
                tabIndex={0}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-help focus:outline-none"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>查看要求</span>
              </span>
            </Tooltip>
          </div>

          {productCount > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {draft.productImages.map((img, idx) => (
                <div
                  key={img.id}
                  className="group relative aspect-square rounded-xl overflow-hidden border border-border bg-slate-100"
                >
                  <img
                    src={img.url}
                    alt={img.filename}
                    onClick={() => onPreviewImage?.(allPreviewImages, generatedCount + idx)}
                    className="w-full h-full object-cover cursor-pointer"
                  />
                  <span className="absolute top-1.5 left-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white">
                    {img.role === "price_tag" ? "价签图" : "商品图"}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => removeProductImage(img.id)}
                    title="移除此图"
                    className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/60 hover:bg-destructive text-white hover:text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
              {remainingProductSlots > 0 && (
                <Button
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingFiles}
                  className="h-auto aspect-square rounded-xl border-2 border-dashed flex-col gap-1 p-2"
                >
                  {uploadingFiles ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Plus className="w-5 h-5" />
                  )}
                  <span className="text-[11px]">
                    {uploadingFiles ? "上传中..." : "补充商品/价签"}
                  </span>
                  <span className="text-[10px] text-muted-foreground font-normal">
                    还可加 {remainingProductSlots} 张
                  </span>
                </Button>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-slate-50/70 p-3.5 text-center space-y-2">
              <div className="text-[11px] text-muted-foreground">
                暂无商品原图，可拖拽或点击补充上传
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingFiles}
              >
                {uploadingFiles ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploadingFiles ? "上传中..." : "上传商品/价签图"}</span>
              </Button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              handleAddProductFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {uploadError && <p className="text-[11px] text-destructive">{uploadError}</p>}
        </div>

        {/* Field 03: 商品 / 活动有效时间 */}
        <div className="space-y-1.5">
          <Label>
            03. 商品 / 活动有效时间 <span className="text-destructive">*</span>
          </Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <DatePicker
              value={draft.effectiveDate}
              onChange={(val) => onChangeDraft((prev) => ({ ...prev, effectiveDate: val }))}
            />
            <TabsList className="grid grid-cols-2 w-full">
              {TIME_PERIODS.map((period) => (
                <TabsTrigger
                  key={period}
                  active={draft.effectivePeriod === period}
                  onClick={() =>
                    onChangeDraft((prev) => ({ ...prev, effectivePeriod: period }))
                  }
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

        {/* Field 04: 商品类型 */}
        <div className="space-y-2">
          <Label>
            04. [多选]商品类型 <span className="font-normal text-muted-foreground">(选填)</span>
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {PRODUCT_TYPE_OPTIONS.map((option) => {
              const checked = draft.productTypes.includes(option);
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
              variant={draft.hasOtherType ? "default" : "outline"}
              size="xs"
              onClick={() =>
                onChangeDraft((prev) => ({
                  ...prev,
                  hasOtherType: !prev.hasOtherType,
                  otherProductType: prev.hasOtherType ? "" : prev.otherProductType,
                }))
              }
              className="h-7.5"
            >
              {draft.hasOtherType && <Check className="w-3 h-3" />}
              <span>其他</span>
            </Button>
          </div>

          {draft.hasOtherType && (
            <Input
              value={draft.otherProductType}
              onChange={(e) =>
                onChangeDraft((prev) => ({ ...prev, otherProductType: e.target.value }))
              }
              placeholder="请输入其他商品类型"
              className="h-8 text-xs border-blue-200 bg-blue-50/30"
            />
          )}
        </div>

        {/* Field 05: 其他备注 */}
        <div className="space-y-1.5">
          <Label>05. {NOTES_CONFIG.label}</Label>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {NOTES_CONFIG.description}
          </p>
          <Textarea
            value={draft.notes}
            onChange={(e) => onChangeDraft((prev) => ({ ...prev, notes: e.target.value }))}
            placeholder={NOTES_CONFIG.placeholder}
            rows={2}
            className="resize-none"
          />
        </div>

        {/* Field 06: 社群推广文案 */}
        <div className="space-y-1.5">
          <Label>06. 社群推广文案 (选填)</Label>
          <Textarea
            value={draft.copywriting}
            onChange={(e) => onChangeDraft((prev) => ({ ...prev, copywriting: e.target.value }))}
            placeholder="AI 自动生成的社群推广文案，可在此手动微调"
            rows={6}
            className="resize-y leading-relaxed"
          />
        </div>
      </div>

      <div className="px-4 py-3.5 border-t border-border bg-slate-50/70 shrink-0">
        <Button size="lg" onClick={onSubmit} disabled={!canSubmit} className="w-full font-semibold">
          {isSaving ? "保存中..." : submitLabel || "保存修改"}
        </Button>
      </div>
    </div>
  );
}
