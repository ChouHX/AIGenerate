import crypto from "crypto";
import { loadConfig, VALID_STORE_MAP } from "./config.js";
import {
  callVisionAnalyze,
  generatePromptPlan,
  generateSingleImage,
  loadLocalRefFile,
  type LocalRefFile,
} from "./ai-service.js";
import {
  createStoreRecord,
  getTodayFolder,
  persistImagesToStoreFolder,
  saveTempGeneratedImage,
  type GeneratedPreviewItem,
  type SavedImageItem,
} from "./storage.js";
import { compressGeneratedImage } from "./image-compress.js";
import { fileLog } from "./logger.js";

export type JobStatus =
  | "queued"
  | "analyzing"
  | "planning"
  | "generating"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled";

export interface JobRefImage {
  url: string;
  relativePath: string;
  filename: string;
  role: "product" | "price_tag" | "extra";
}

export interface JobFormSnapshot {
  effectiveDate: string;
  effectivePeriod: "上午" | "下午";
  productTypes: string[];
  otherProductType?: string;
  notes?: string;
}

export interface JobSlot {
  index: number;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  prompt?: string;
  image?: GeneratedPreviewItem;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface GenerationJob {
  id: string;
  storeId: string;
  storeName: string;
  prompt: string;
  size: string;
  count: number;
  useAiPrompt: boolean;
  referenceImages: JobRefImage[];
  formSnapshot: JobFormSnapshot;
  brief?: string;
  visionSummary?: string;
  status: JobStatus;
  slots: JobSlot[];
  savedRecordId?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
}

export interface CreateJobInput {
  storeId: string;
  prompt: string;
  size?: string;
  count?: number;
  useAiPrompt?: boolean;
  referenceImages: JobRefImage[];
  formSnapshot: JobFormSnapshot;
}

type Subscriber = (event: { type: string; payload: unknown }) => void;

class ConcurrentWorkerPool {
  private activeCount = 0;
  private waitQueue: Array<() => void> = [];

  getStats() {
    const maxConcurrency = loadConfig().maxConcurrency;
    return {
      activeWorkers: this.activeCount,
      queuedWorkers: this.waitQueue.length,
      maxConcurrency,
    };
  }

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      throw new Error("任务已取消");
    }

    const maxConcurrency = loadConfig().maxConcurrency;
    if (this.activeCount >= maxConcurrency) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          const idx = this.waitQueue.indexOf(wakeup);
          if (idx >= 0) this.waitQueue.splice(idx, 1);
          reject(new Error("任务已取消"));
        };
        const wakeup = () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        this.waitQueue.push(wakeup);
      });
    }

    if (signal?.aborted) {
      throw new Error("任务已取消");
    }

    this.activeCount += 1;
    try {
      return await task();
    } finally {
      this.activeCount -= 1;
      const next = this.waitQueue.shift();
      if (next) next();
    }
  }
}

const pool = new ConcurrentWorkerPool();
const jobs = new Map<string, GenerationJob>();
const controllers = new Map<string, AbortController>();
const subscribers = new Set<Subscriber>();

function emit(type: string, payload: unknown): void {
  for (const sub of subscribers) {
    try {
      sub({ type, payload });
    } catch {
      /* ignore */
    }
  }
}

function emitJobUpdate(job: GenerationJob): void {
  job.updatedAt = Date.now();
  emit("job_update", { job, pool: pool.getStats() });
}

export function subscribeJobs(sub: Subscriber): () => void {
  subscribers.add(sub);
  return () => {
    subscribers.delete(sub);
  };
}

export function getPoolStats() {
  return pool.getStats();
}

export function listJobs(storeId?: string): GenerationJob[] {
  const all = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
  if (!storeId) return all.slice(0, 100);
  return all.filter((j) => j.storeId === storeId).slice(0, 60);
}

export function markJobSaved(jobId: string, recordId: string): GenerationJob | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  job.savedRecordId = recordId;
  emitJobUpdate(job);
  return job;
}

export function deleteJob(jobId: string): boolean {
  const ctrl = controllers.get(jobId);
  if (ctrl) {
    ctrl.abort();
    controllers.delete(jobId);
  }
  const existed = jobs.delete(jobId);
  if (existed) {
    emit("job_deleted", { id: jobId, pool: pool.getStats() });
  }
  return existed;
}

export function cancelJob(jobId: string): GenerationJob | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  const ctrl = controllers.get(jobId);
  if (ctrl) {
    ctrl.abort();
    controllers.delete(jobId);
  }
  job.status = "cancelled";
  job.finishedAt = Date.now();
  for (const slot of job.slots) {
    if (slot.status === "queued" || slot.status === "running") {
      slot.status = "cancelled";
      slot.finishedAt = Date.now();
    }
  }
  emitJobUpdate(job);
  return job;
}

export function submitJob(input: CreateJobInput): GenerationJob {
  const config = loadConfig();
  const storeName = VALID_STORE_MAP.get(input.storeId) || input.storeId;
  const count = Math.max(1, Math.min(4, Math.round(input.count || config.defaultBatchCount || 1)));
  const size = (input.size || config.defaultSize || "720x1280").trim();

  const normalizedRefs: JobRefImage[] = (input.referenceImages || [])
    .filter((r) => r && typeof r.relativePath === "string" && r.relativePath.trim())
    .slice(0, 4);

  const now = Date.now();
  const job: GenerationJob = {
    id: crypto.randomUUID(),
    storeId: input.storeId,
    storeName,
    prompt: input.prompt.trim(),
    size,
    count,
    useAiPrompt: input.useAiPrompt === true,
    referenceImages: normalizedRefs,
    formSnapshot: input.formSnapshot,
    status: "queued",
    slots: Array.from({ length: count }, (_, index) => ({
      index,
      status: "queued",
    })),
    createdAt: now,
    updatedAt: now,
  };

  jobs.set(job.id, job);
  const controller = new AbortController();
  controllers.set(job.id, controller);
  emitJobUpdate(job);

  executeJob(job, controller.signal).finally(() => {
    controllers.delete(job.id);
    if (jobs.size > 120) {
      const oldest = [...jobs.values()]
        .filter((j) => j.finishedAt)
        .sort((a, b) => a.createdAt - b.createdAt);
      for (const old of oldest.slice(0, jobs.size - 120)) {
        jobs.delete(old.id);
      }
    }
  });

  return job;
}

async function executeJob(job: GenerationJob, signal: AbortSignal): Promise<void> {
  const config = loadConfig();
  fileLog("JobStart", job.id, job.storeId, `count=${job.count}`);

  try {
    if (!config.imgBaseUrl || !config.imgApiKey || !config.imgModel) {
      throw new Error("尚未完成后台生图 API 配置，请先点击左侧「后台系统配置」填写 API Key");
    }

    let refFiles: LocalRefFile[] = [];
    let imageDataUris: string[] | undefined;
    if (job.referenceImages.length > 0) {
      refFiles = job.referenceImages.map((r) => loadLocalRefFile(r.relativePath, r.filename));
      imageDataUris = refFiles.map((f) => f.dataUri);
      const canRunVision =
        Boolean(config.imgVisionModel.trim()) &&
        config.imgVisionModel.trim() !== config.imgModel.trim();
      if (canRunVision) {
        job.status = "analyzing";
        emitJobUpdate(job);
        try {
          const summary = await callVisionAnalyze(config, imageDataUris, signal);
          if (summary) job.visionSummary = summary;
        } catch (e) {
          fileLog("VisionWarn", job.id, e instanceof Error ? e.message : String(e));
        }
      }
    }

    if (signal.aborted) return;

    job.status = "planning";
    emitJobUpdate(job);

    const plan = await generatePromptPlan(
      config,
      {
        userPrompt: job.prompt,
        storeName: job.storeName,
        size: job.size,
        count: job.count,
        useAiPrompt: job.useAiPrompt,
        visionSummary: job.visionSummary,
        hasRefImage: Boolean(imageDataUris && imageDataUris.length > 0),
      },
      signal,
    );

    if (signal.aborted) return;

    job.brief = plan.brief;
    job.status = "generating";
    job.slots.forEach((slot, idx) => {
      slot.prompt = plan.prompts[idx] || plan.prompts[0];
    });
    emitJobUpdate(job);

    await Promise.all(
      job.slots.map(async (slot) => {
        try {
          await pool.run(async () => {
            if (signal.aborted) return;
            slot.status = "running";
            slot.startedAt = Date.now();
            emitJobUpdate(job);

            const rawGenerated = await generateSingleImage(
              loadConfig(),
              {
                prompt: slot.prompt || job.prompt,
                size: job.size,
                refFiles,
                imageDataUris,
              },
              signal,
            );

            const compressed = await compressGeneratedImage(
              rawGenerated.buffer,
              rawGenerated.ext,
            );
            if (compressed.compressed) {
              fileLog(
                "ImageCompressed",
                job.id,
                `${(compressed.originalBytes / 1024).toFixed(0)}KB -> ${(compressed.finalBytes / 1024).toFixed(0)}KB (.${compressed.ext} via ${compressed.engine})`,
              );
            }

            // Saved compressed poster to temp preview directory (and auto-archived below)
            const preview = saveTempGeneratedImage({
              storeId: job.storeId,
              buffer: compressed.buffer,
              ext: compressed.ext,
              prompt: job.prompt,
              finalPrompt: slot.prompt,
              size: job.size,
              jobId: job.id,
            });

            slot.image = preview;
            slot.status = "completed";
            slot.finishedAt = Date.now();
            emitJobUpdate(job);
          }, signal);
        } catch (err) {
          if (signal.aborted) {
            slot.status = "cancelled";
          } else {
            slot.status = "failed";
            slot.error = err instanceof Error ? err.message : String(err);
          }
          slot.finishedAt = Date.now();
          emitJobUpdate(job);
        }
      }),
    );

    if (signal.aborted) {
      job.status = "cancelled";
    } else {
      const completedPosters = job.slots
        .map((s) => s.image)
        .filter((img): img is GeneratedPreviewItem => Boolean(img));
      const okCount = completedPosters.length;

      if (okCount === job.slots.length) {
        job.status = "completed";
      } else if (okCount > 0) {
        job.status = "partial";
      } else {
        job.status = "failed";
        job.error = job.slots[0]?.error || "所有图片生成失败";
      }

      // Auto-save archive into the store folder once generation completes!
      if (okCount > 0 && !job.savedRecordId) {
        try {
          const now = Date.now();
          const effectiveDate = job.formSnapshot.effectiveDate || getTodayFolder();
          const rawGenerated: SavedImageItem[] = completedPosters.map((g) => ({
            id: crypto.randomUUID(),
            url: g.url,
            relativePath: g.relativePath,
            filename: g.filename,
            source: "generated",
            role: "generated",
            description: g.size || undefined,
            addedAt: now,
          }));
          const rawProduct: SavedImageItem[] = job.referenceImages.map((r) => ({
            id: crypto.randomUUID(),
            url: r.url,
            relativePath: r.relativePath,
            filename: r.filename,
            source: "uploaded",
            role: r.role,
            addedAt: now,
          }));

          const persistedGenerated = persistImagesToStoreFolder(
            job.storeId,
            effectiveDate,
            rawGenerated,
          );
          const persistedProduct = persistImagesToStoreFolder(
            job.storeId,
            effectiveDate,
            rawProduct,
          );

          const record = createStoreRecord({
            id: crypto.randomUUID(),
            storeId: job.storeId,
            storeName: job.storeName,
            images: [...persistedGenerated, ...persistedProduct],
            generatedImages: persistedGenerated,
            productImages: persistedProduct,
            effectiveDate,
            effectivePeriod: job.formSnapshot.effectivePeriod || "上午",
            productTypes: job.formSnapshot.productTypes || [],
            otherProductType: job.formSnapshot.otherProductType,
            notes: job.formSnapshot.notes,
            createdAt: now,
            updatedAt: now,
          });

          job.savedRecordId = record.id;
          emit("record_saved", { record });
          fileLog("AutoArchived", job.id, job.storeId, "recordId=", record.id);
        } catch (archiveErr) {
          fileLog(
            "AutoArchiveErr",
            job.id,
            archiveErr instanceof Error ? archiveErr.message : String(archiveErr),
          );
        }
      }
    }
    job.finishedAt = Date.now();
    emitJobUpdate(job);
    fileLog("JobDone", job.id, job.status, job.error || "");
  } catch (err) {
    if (!signal.aborted) {
      const msg = err instanceof Error ? err.message : String(err);
      job.status = "failed";
      job.error = msg;
      for (const slot of job.slots) {
        if (slot.status === "queued" || slot.status === "running") {
          slot.status = "failed";
          slot.error = msg;
          slot.finishedAt = Date.now();
        }
      }
      job.finishedAt = Date.now();
      emitJobUpdate(job);
      fileLog("JobError", job.id, msg);
    }
  }
}
