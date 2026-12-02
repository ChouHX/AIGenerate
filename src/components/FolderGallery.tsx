import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FolderOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { PRODUCT_TYPE_OPTIONS, TIME_PERIODS } from "../config/stores";
import type {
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
import { ConfirmDialog, Dialog, DialogHeader } from "./ui/dialog";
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
  onSwitchToStudio: () => void;
  onUpdateRecord: (record: StoreRecord) => Promise<void>;
  onDeleteRecord: (storeId: string, id: string) => Promise<void>;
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

export function FolderGallery({
  store,
  records,
  onSwitchToStudio,
  onUpdateRecord,
  onDeleteRecord,
  onPreviewImages,
}: FolderGalleryProps) {
  const [filterDate, setFilterDate] = useState("");
  const [filterPeriod, setFilterPeriod] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [editingRecord, setEditingRecord] = useState<StoreRecord | null>(null);
  const [editDraft, setEditDraft] = useState<StoreRecordDraft | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [deletingTarget, setDeletingTarget] = useState<StoreRecord | null>(null);

  const filteredRecords = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return records.filter((rec) => {
      if (filterDate && rec.effectiveDate !== filterDate) return false;
      if (filterPeriod !== "all" && rec.effectivePeriod !== filterPeriod) return false;
      if (filterType !== "all") {
        if (filterType === "__other__") {
          if (!rec.otherProductType) return false;
        } else if (!rec.productTypes.includes(filterType)) {
          return false;
        }
      }
      if (q) {
        const hay = [
          rec.notes || "",
          rec.otherProductType || "",
          ...rec.productTypes,
          rec.effectiveDate,
          rec.effectivePeriod,
          ...rec.images.map((i) => i.filename),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, filterDate, filterPeriod, filterType, keyword]);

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
    for (const rec of filteredRecords) {
      const split = splitRecordImages(rec);
      generated += split.generatedImages.length;
      originals += split.productImages.length;
    }
    return { generated, originals };
  }, [filteredRecords]);

  useEffect(() => {
    setPage(1);
  }, [store.id, filterDate, filterPeriod, filterType, keyword, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safePage, pageSize]);

  const pageNumbers = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4));
    return Array.from({ length: 5 }, (_, i) => start + i);
  }, [safePage, totalPages]);

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 sm:space-y-5">
        {/* Filter & Export Toolbar */}
        <Card className="p-3 sm:p-4 space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-foreground">
                已保存归档 ({filteredRecords.length}
                {filteredRecords.length !== records.length ? ` / ${records.length}` : ""})
              </span>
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
              <Button size="sm" onClick={onSwitchToStudio} className="px-3">
                <Plus className="w-3.5 h-3.5" />
                <span>新建海报</span>
              </Button>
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
                placeholder="搜索备注 / 类型..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
        </Card>

        {/* Saved Records Excel-style Table */}
        {filteredRecords.length === 0 ? (
          <Card className="border-dashed py-10 sm:py-14 px-5 sm:px-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-secondary text-muted-foreground mx-auto mb-3 flex items-center justify-center">
              <FolderOpen className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              {records.length === 0
                ? `「${store.name}」文件夹还没有保存的归档`
                : "没有符合当前筛选条件的记录"}
            </h3>
            <p className="text-xs text-muted-foreground mt-1.5 max-w-md mx-auto">
              在「AI 生图」表单上传商品图与价签图生成海报，完成后系统会自动将表单信息、原图与效果图归档到当前门店文件夹。
            </p>
            <Button onClick={onSwitchToStudio} className="mt-4">
              <span>立即去生图</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Card>
        ) : (
          <Card>
            <div className="rounded-t-2xl overflow-hidden">
              <Table className="min-w-[820px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent even:bg-transparent">
                  <TableHead className="w-11 text-center">#</TableHead>
                  <TableHead className="w-28">有效日期</TableHead>
                  <TableHead className="w-16 text-center">时段</TableHead>
                  <TableHead className="w-28">生成效果图</TableHead>
                  <TableHead className="w-36">商品/价签图</TableHead>
                  <TableHead className="min-w-[140px]">商品类型</TableHead>
                  <TableHead className="min-w-[130px] max-w-[200px]">备注说明</TableHead>
                  <TableHead className="w-28">归档时间</TableHead>
                  <TableHead className="w-36 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedRecords.map((rec, rowIdx) => {
                  const { generatedImages, productImages } = splitRecordImages(rec);
                  const allRecImages = [...generatedImages, ...productImages];
                  const downloadableImages =
                    generatedImages.length > 0 ? generatedImages : productImages;
                  const globalIdx = (safePage - 1) * pageSize + rowIdx + 1;

                  return (
                    <TableRow key={rec.id}>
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

                      <TableCell className="max-w-[200px]">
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
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => downloadImages(downloadableImages)}
                            disabled={downloadableImages.length === 0}
                            className="h-7 px-2 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/70 font-semibold"
                          >
                            <Download className="w-3 h-3" />
                            <span>下载</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => onPreviewImages(allRecImages, 0)}
                            disabled={allRecImages.length === 0}
                            title="预览全部图片"
                            className="h-7 w-7 text-slate-500 hover:text-primary"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => openEditModal(rec)}
                            title="编辑记录"
                            className="h-7 w-7 text-slate-500 hover:text-primary"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => setDeletingTarget(rec)}
                            title="删除记录"
                            className="h-7 w-7 text-slate-400 hover:text-destructive hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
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
                  共 <strong className="text-foreground">{filteredRecords.length}</strong> 条归档 ·{" "}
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
          description={`修改「${store.name}」门店该条商品记录的日期、类型或图片`}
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

      {/* Delete confirmation shadcn ConfirmDialog (replaces window.confirm) */}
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
