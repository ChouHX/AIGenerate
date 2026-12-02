import type {
  ConfigTestResult,
  ConfigUpdatePayload,
  GenerationJob,
  JobFormSnapshot,
  PoolStats,
  PublicConfig,
  SavedImage,
  StoreRecord,
  UploadedRefImage,
} from "../types";

const LOCAL_STORAGE_KEY = "ai_studio_store_records_v1";

function readLocalRecords(): StoreRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalRecords(records: StoreRecord[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records));
  } catch {
    /* ignore */
  }
}

// ─── Admin Auth APIs ───

export async function checkAdminAuth(): Promise<boolean> {
  try {
    const resp = await fetch("/api/admin/auth");
    if (!resp.ok) return false;
    const json = await resp.json();
    return json.authenticated === true;
  } catch {
    return false;
  }
}

export async function loginAdmin(password: string): Promise<void> {
  const resp = await fetch("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || "管理密码错误");
  }
}

export async function logoutAdmin(): Promise<void> {
  await fetch("/api/admin/logout", { method: "POST" }).catch(() => {});
}

// ─── Config APIs ───

export async function fetchConfig(): Promise<PublicConfig | null> {
  try {
    const resp = await fetch("/api/config");
    if (!resp.ok) return null;
    const json = await resp.json();
    return json.config as PublicConfig;
  } catch {
    return null;
  }
}

export async function saveServerConfig(payload: ConfigUpdatePayload): Promise<PublicConfig> {
  const resp = await fetch("/api/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `保存配置失败 (HTTP ${resp.status})`);
  }
  return json.config as PublicConfig;
}

export async function testServerConfig(): Promise<ConfigTestResult> {
  const resp = await fetch("/api/config/test", { method: "POST" });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `测试连接失败 (HTTP ${resp.status})`);
  }
  return json as ConfigTestResult;
}

// ─── Concurrent Generation Jobs APIs ───

export async function fetchJobs(
  storeId?: string,
): Promise<{ jobs: GenerationJob[]; pool: PoolStats }> {
  const qs = storeId ? `?storeId=${encodeURIComponent(storeId)}` : "";
  const resp = await fetch(`/api/jobs${qs}`);
  if (!resp.ok) {
    return { jobs: [], pool: { activeWorkers: 0, queuedWorkers: 0, maxConcurrency: 4 } };
  }
  return await resp.json();
}

export async function createGenerationJob(payload: {
  storeId: string;
  prompt: string;
  size?: string;
  count?: number;
  useAiPrompt?: boolean;
  referenceImages: Array<{
    url: string;
    relativePath: string;
    filename: string;
    role: "product" | "price_tag" | "extra";
  }>;
  formSnapshot: JobFormSnapshot;
}): Promise<{ job: GenerationJob; pool: PoolStats }> {
  const resp = await fetch("/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `提交生图任务失败 (HTTP ${resp.status})`);
  }
  return json;
}

export async function cancelGenerationJob(jobId: string): Promise<void> {
  await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
}

export async function retryGenerationJob(
  jobId: string,
): Promise<{ job: GenerationJob; pool: PoolStats } | null> {
  const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, { method: "POST" });
  if (!resp.ok) return null;
  return await resp.json();
}

export async function deleteGenerationJob(jobId: string): Promise<void> {
  await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

// ─── Upload APIs ───

export async function uploadReferenceImage(
  file: File,
  storeId: string,
  role: "product" | "price_tag" | "extra",
): Promise<UploadedRefImage> {
  const form = new FormData();
  form.append("file", file);
  const resp = await fetch(`/api/upload?storeId=${encodeURIComponent(storeId)}`, {
    method: "POST",
    body: form,
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `上传图片失败 (HTTP ${resp.status})`);
  }
  return {
    relativePath: json.relativePath || json.key,
    url: json.url,
    filename: json.filename || file.name,
    contentType: json.contentType || file.type,
    role,
  };
}

export async function uploadSupplementaryImage(
  file: File,
  storeId: string,
): Promise<SavedImage> {
  const form = new FormData();
  form.append("file", file);
  const resp = await fetch(`/api/upload?storeId=${encodeURIComponent(storeId)}`, {
    method: "POST",
    body: form,
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `上传图片失败 (HTTP ${resp.status})`);
  }
  return {
    id: crypto.randomUUID(),
    url: json.url,
    relativePath: json.relativePath || json.key,
    filename: json.filename || file.name,
    source: "uploaded",
    role: "extra",
    addedAt: Date.now(),
  };
}

// ─── Store Archive Records APIs (Explicit Save Only) ───

export async function loadAllRecords(): Promise<StoreRecord[]> {
  try {
    const resp = await fetch("/api/records", { method: "GET" });
    if (resp.ok) {
      const json = await resp.json();
      const remote: StoreRecord[] = Array.isArray(json.records) ? json.records : [];
      writeLocalRecords(remote);
      return remote;
    }
  } catch {
    /* fallback */
  }
  return readLocalRecords();
}

export async function saveStoreRecord(
  record: StoreRecord,
  sourceJobId?: string,
): Promise<StoreRecord> {
  const resp = await fetch("/api/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...record, sourceJobId }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `保存归档失败 (HTTP ${resp.status})`);
  }
  const saved = (json.record || record) as StoreRecord;
  const local = readLocalRecords();
  writeLocalRecords([saved, ...local.filter((r) => r.id !== saved.id)]);
  return saved;
}

export async function updateStoreRecord(record: StoreRecord): Promise<StoreRecord> {
  const resp = await fetch("/api/records", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(record),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `更新归档失败 (HTTP ${resp.status})`);
  }
  const updated = (json.record || record) as StoreRecord;
  const local = readLocalRecords();
  writeLocalRecords(local.map((r) => (r.id === updated.id ? updated : r)));
  return updated;
}

export async function deleteStoreRecord(storeId: string, id: string): Promise<void> {
  await fetch(
    `/api/records?storeId=${encodeURIComponent(storeId)}&id=${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  const local = readLocalRecords();
  writeLocalRecords(local.filter((r) => r.id !== id));
}

export async function regenerateStoreRecord(
  storeId: string,
  id: string,
): Promise<{ job: GenerationJob; pool: PoolStats }> {
  const resp = await fetch(`/api/records/${encodeURIComponent(id)}/regenerate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storeId }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `重新生成失败 (HTTP ${resp.status})`);
  }
  return json;
}

export async function regenerateRecordCopywriting(
  storeId: string,
  id: string,
): Promise<StoreRecord> {
  const resp = await fetch(`/api/records/${encodeURIComponent(id)}/regenerate-copywriting`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storeId }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || `生成社群文案失败 (HTTP ${resp.status})`);
  }
  const updated = json.record as StoreRecord;
  const local = readLocalRecords();
  writeLocalRecords(local.map((r) => (r.id === updated.id ? updated : r)));
  return updated;
}

// ─── Export Helpers ───

export function splitRecordImages(record: StoreRecord): {
  generatedImages: SavedImage[];
  productImages: SavedImage[];
} {
  if (record.generatedImages || record.productImages) {
    return {
      generatedImages: record.generatedImages || [],
      productImages: record.productImages || [],
    };
  }
  return {
    generatedImages: record.images.filter((i) => i.source === "generated"),
    productImages: record.images.filter((i) => i.source !== "generated"),
  };
}

// ─── Image Download Helper ───

export function downloadImages(images: Array<{ url: string; filename: string }>): void {
  images.forEach((img, idx) => {
    setTimeout(() => {
      const a = document.createElement("a");
      a.href = img.url;
      a.download = img.filename || `poster-${idx + 1}.png`;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }, idx * 180);
  });
}
