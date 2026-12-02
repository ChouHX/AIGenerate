import type { TimePeriod } from "./config/stores";

export interface StoreFolderMeta {
  id: string;
  name: string;
  accent: string;
}

export type ImageRole = "product" | "price_tag" | "extra" | "generated";

export interface SavedImage {
  id: string;
  url: string;
  relativePath?: string;
  filename: string;
  source: "generated" | "uploaded";
  role?: ImageRole;
  description?: string;
  addedAt: number;
}

export interface StoreRecord {
  id: string;
  storeId: string;
  storeName: string;
  images: SavedImage[];
  productImages?: SavedImage[];
  generatedImages?: SavedImage[];
  effectiveDate: string; // YYYY-MM-DD
  effectivePeriod: TimePeriod;
  productTypes: string[];
  otherProductType?: string;
  notes?: string;
  copywriting?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoreRecordDraft {
  productImages: SavedImage[];
  generatedImages: SavedImage[];
  effectiveDate: string;
  effectivePeriod: TimePeriod;
  productTypes: string[];
  hasOtherType: boolean;
  otherProductType: string;
  notes: string;
  copywriting: string;
}

export interface GeneratedPreviewImage {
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

export interface UploadedRefImage {
  relativePath: string;
  url: string;
  filename: string;
  contentType: string;
  role: "product" | "price_tag" | "extra";
}

export interface JobFormSnapshot {
  effectiveDate: string;
  effectivePeriod: TimePeriod;
  productTypes: string[];
  otherProductType?: string;
  notes?: string;
}

export type JobStatus =
  | "queued"
  | "analyzing"
  | "planning"
  | "generating"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled";

export interface JobSlot {
  index: number;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  prompt?: string;
  image?: GeneratedPreviewImage;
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
  referenceImages: Array<{
    url: string;
    relativePath: string;
    filename: string;
    role: "product" | "price_tag" | "extra";
  }>;
  formSnapshot: JobFormSnapshot;
  brief?: string;
  visionSummary?: string;
  status: JobStatus;
  slots: JobSlot[];
  copywriting?: string;
  copywritingStatus?: "pending" | "generating" | "completed" | "failed";
  copywritingError?: string;
  targetRecordId?: string;
  savedRecordId?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
}

export interface PoolStats {
  activeWorkers: number;
  queuedWorkers: number;
  maxConcurrency: number;
}

export type LlmProtocol = "openai" | "anthropic";

export interface PublicConfig {
  hasAdminPassword: boolean;
  imgBaseUrl: string;
  imgApiKeyMasked: string;
  hasImgApiKey: boolean;
  imgModel: string;
  imgVisionModel: string;
  llmEnabled: boolean;
  llmProtocol: LlmProtocol;
  llmBaseUrl: string;
  llmApiKeyMasked: string;
  hasLlmApiKey: boolean;
  llmModel: string;
  maxConcurrency: number;
  defaultSize: string;
  defaultBatchCount: number;
  isReady: boolean;
}

export interface ConfigUpdatePayload {
  adminPassword?: string;
  imgBaseUrl?: string;
  imgApiKey?: string;
  clearImgApiKey?: boolean;
  imgModel?: string;
  imgVisionModel?: string;
  llmEnabled?: boolean;
  llmProtocol?: LlmProtocol;
  llmBaseUrl?: string;
  llmApiKey?: string;
  clearLlmApiKey?: boolean;
  llmModel?: string;
  maxConcurrency?: number;
  defaultSize?: string;
  defaultBatchCount?: number;
}

export interface ConfigTestResult {
  imageApi: { ok: boolean; latencyMs: number; message: string };
  llmApi: { ok: boolean; latencyMs: number; message: string };
}
