import fs from "fs";
import path from "path";
import crypto from "crypto";
import { DATA_DIR, VALID_STORES, VALID_STORE_MAP } from "./config.js";

export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
export const TEMP_DIR = path.join(DATA_DIR, "temp");
export const STORES_DIR = path.join(DATA_DIR, "stores");

export type ImageRole = "product" | "price_tag" | "extra" | "generated";

export interface SavedImageItem {
  id: string;
  url: string;
  relativePath?: string;
  filename: string;
  source: "generated" | "uploaded";
  role?: ImageRole;
  description?: string;
  addedAt: number;
}

export interface StoreRecordItem {
  id: string;
  storeId: string;
  storeName: string;
  images: SavedImageItem[];
  productImages?: SavedImageItem[];
  generatedImages?: SavedImageItem[];
  effectiveDate: string;
  effectivePeriod: "上午" | "下午";
  productTypes: string[];
  otherProductType?: string;
  notes?: string;
  copywriting?: string;
  createdAt: number;
  updatedAt: number;
}

export interface GeneratedPreviewItem {
  id: string;
  storeId: string;
  storeName: string;
  filename: string;
  relativePath: string;
  url: string;
  source: "generated";
  prompt?: string;
  finalPrompt?: string;
  size?: string;
  jobId?: string;
  fileSize: number;
  createdAt: number;
}

export function ensureStorageDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  fs.mkdirSync(STORES_DIR, { recursive: true });
  for (const s of VALID_STORES) {
    fs.mkdirSync(path.join(STORES_DIR, s.id, "saved"), { recursive: true });
  }
}

export function getStoreDir(storeId: string): string {
  const dir = path.join(STORES_DIR, storeId);
  fs.mkdirSync(path.join(dir, "saved"), { recursive: true });
  return dir;
}

export function getTodayFolder(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function safeResolveDataPath(relPath: string): string | null {
  const normalized = relPath.replace(/^\/+/, "").replace(/\\/g, "/");
  const resolved = path.resolve(DATA_DIR, normalized);
  if (!resolved.startsWith(DATA_DIR + path.sep) && resolved !== DATA_DIR) {
    return null;
  }
  return resolved;
}

export function toPublicFileUrl(relPath: string): string {
  const encoded = relPath
    .replace(/\\/g, "/")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/api/files/${encoded}`;
}

// ─── Temporary Generated Image Preview (NOT saved into store folder until user clicks Save) ───

export function saveTempGeneratedImage(params: {
  storeId: string;
  buffer: Buffer;
  ext: string;
  prompt?: string;
  finalPrompt?: string;
  size?: string;
  jobId?: string;
}): GeneratedPreviewItem {
  const storeName = VALID_STORE_MAP.get(params.storeId) || params.storeId;
  const targetDir = path.join(TEMP_DIR, params.storeId);
  fs.mkdirSync(targetDir, { recursive: true });

  const safeExt = params.ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
  const filename = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}.${safeExt}`;
  const fullPath = path.join(targetDir, filename);
  fs.writeFileSync(fullPath, params.buffer);

  const relativePath = path.relative(DATA_DIR, fullPath).replace(/\\/g, "/");
  return {
    id: crypto.randomUUID(),
    storeId: params.storeId,
    storeName,
    filename,
    relativePath,
    url: toPublicFileUrl(relativePath),
    source: "generated",
    prompt: params.prompt,
    finalPrompt: params.finalPrompt,
    size: params.size,
    jobId: params.jobId,
    fileSize: params.buffer.byteLength,
    createdAt: Date.now(),
  };
}

/**
 * 只有用户点击「保存」按钮时，才将临时生成效果图与商品/价签图持久复制到对应门店文件夹
 * `data/stores/<storeId>/saved/<YYYY-MM-DD>/` 下。
 */
export function persistImagesToStoreFolder(
  storeId: string,
  dateFolder: string,
  images: SavedImageItem[],
): SavedImageItem[] {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateFolder) ? dateFolder : getTodayFolder();
  const targetDir = path.join(getStoreDir(storeId), "saved", safeDate);
  fs.mkdirSync(targetDir, { recursive: true });

  const storeSavedPrefix = `stores/${storeId}/saved/`;

  return images.map((img) => {
    const rel = img.relativePath;
    if (!rel || rel.startsWith(storeSavedPrefix)) {
      return img;
    }
    const srcAbs = safeResolveDataPath(rel);
    if (!srcAbs || !fs.existsSync(srcAbs)) {
      return img;
    }
    const ext = path.extname(srcAbs) || ".png";
    const prefix =
      img.role === "price_tag"
        ? "pricetag"
        : img.role === "product"
          ? "product"
          : img.source === "generated"
            ? "poster"
            : "photo";
    const destName = `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}${ext}`;
    const destAbs = path.join(targetDir, destName);
    fs.copyFileSync(srcAbs, destAbs);

    const newRel = path.relative(DATA_DIR, destAbs).replace(/\\/g, "/");
    return {
      ...img,
      filename: img.source === "generated" ? destName : img.filename,
      relativePath: newRel,
      url: toPublicFileUrl(newRel),
    };
  });
}

// ─── Records Persistence (per store folder, written ONLY on explicit Save) ───

function recordsFilePath(storeId: string): string {
  return path.join(getStoreDir(storeId), "records.json");
}

export function readStoreRecords(storeId: string): StoreRecordItem[] {
  if (!VALID_STORE_MAP.has(storeId)) return [];
  const file = recordsFilePath(storeId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoreRecords(storeId: string, records: StoreRecordItem[]): void {
  fs.writeFileSync(recordsFilePath(storeId), JSON.stringify(records, null, 2), "utf-8");
}

export function listAllRecords(storeId?: string): StoreRecordItem[] {
  if (storeId) {
    return readStoreRecords(storeId).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  const all: StoreRecordItem[] = [];
  for (const s of VALID_STORES) {
    all.push(...readStoreRecords(s.id));
  }
  return all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function createStoreRecord(record: StoreRecordItem): StoreRecordItem {
  const existing = readStoreRecords(record.storeId);
  const next = [record, ...existing.filter((r) => r.id !== record.id)];
  writeStoreRecords(record.storeId, next);
  return record;
}

export function updateStoreRecord(
  storeId: string,
  id: string,
  patch: Partial<StoreRecordItem>,
): StoreRecordItem | null {
  const existing = readStoreRecords(storeId);
  const idx = existing.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const updated: StoreRecordItem = {
    ...existing[idx],
    ...patch,
    id: existing[idx].id,
    storeId: existing[idx].storeId,
    updatedAt: Date.now(),
  };
  existing[idx] = updated;
  writeStoreRecords(storeId, existing);
  return updated;
}

export function getStoreRecord(storeId: string, id: string): StoreRecordItem | null {
  const existing = readStoreRecords(storeId);
  return existing.find((r) => r.id === id) || null;
}

export function deleteStoreRecord(storeId: string, id: string): boolean {
  const existing = readStoreRecords(storeId);
  const next = existing.filter((r) => r.id !== id);
  if (next.length === existing.length) return false;
  writeStoreRecords(storeId, next);
  return true;
}
