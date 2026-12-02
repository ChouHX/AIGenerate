import fs from "fs";
import path from "path";

export const DATA_DIR = path.resolve(process.cwd(), "data");
export const CONFIG_FILE = path.join(DATA_DIR, "config.json");

export const VALID_STORES = [
  { id: "irvine-culver", name: "尔湾 Culver" },
  { id: "irvine-walnut", name: "尔湾 Walnut" },
  { id: "rowland-heights", name: "Rowland Heights罗兰岗" },
  { id: "san-gabriel", name: "圣盖博" },
  { id: "de-anza", name: "De Anza" },
  { id: "arcadia", name: "Arcadia 亚凯迪亚" },
  { id: "flushing", name: "Flushing法拉盛" },
  { id: "chino-hills", name: "奇诺岗 ChinoHills" },
  { id: "sd-clairmont", name: "SD Clairmont 店" },
  { id: "hacienda-height", name: "Hacienda Height店" },
] as const;

export const VALID_STORE_MAP = new Map<string, string>(
  VALID_STORES.map((s) => [s.id, s.name]),
);

export type LlmProtocol = "openai" | "anthropic";

export interface AppConfig {
  adminPassword: string;
  imgBaseUrl: string;
  imgApiKey: string;
  imgModel: string;
  imgVisionModel: string;
  llmEnabled: boolean;
  llmProtocol: LlmProtocol;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  maxConcurrency: number;
  defaultSize: string;
  defaultBatchCount: number;
}

export interface PublicConfig
  extends Omit<AppConfig, "adminPassword" | "imgApiKey" | "llmApiKey"> {
  hasAdminPassword: boolean;
  imgApiKeyMasked: string;
  llmApiKeyMasked: string;
  hasImgApiKey: boolean;
  hasLlmApiKey: boolean;
  isReady: boolean;
}

export const DEFAULT_CONFIG: AppConfig = {
  adminPassword: "aipro666",
  imgBaseUrl: "https://apihub.agnes-ai.com/v1",
  imgApiKey: "",
  imgModel: "agnes-image-2.1-flash",
  imgVisionModel: "agnes-2.0-flash",
  llmEnabled: false,
  llmProtocol: "openai",
  llmBaseUrl: "https://apihub.agnes-ai.com/v1",
  llmApiKey: "",
  llmModel: "agnes-2.0-flash",
  maxConcurrency: 4,
  defaultSize: "720x1280",
  defaultBatchCount: 1,
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function loadConfig(): AppConfig {
  ensureDataDir();
  if (!fs.existsSync(CONFIG_FILE)) {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2), "utf-8");
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = fs.readFileSync(CONFIG_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AppConfig> & { serverPort?: number };
    const { serverPort: _ignoredPort, ...cleanParsed } = parsed;
    return {
      ...DEFAULT_CONFIG,
      ...cleanParsed,
      adminPassword:
        typeof cleanParsed.adminPassword === "string" && cleanParsed.adminPassword.trim()
          ? cleanParsed.adminPassword.trim()
          : DEFAULT_CONFIG.adminPassword,
      maxConcurrency: clampInt(cleanParsed.maxConcurrency ?? DEFAULT_CONFIG.maxConcurrency, 1, 10),
      defaultBatchCount: clampInt(cleanParsed.defaultBatchCount ?? DEFAULT_CONFIG.defaultBatchCount, 1, 4),
      llmProtocol: cleanParsed.llmProtocol === "anthropic" ? "anthropic" : "openai",
      llmEnabled: cleanParsed.llmEnabled === true,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    if (!u.pathname || u.pathname === "/") {
      return `${u.origin}/v1`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function saveConfig(patch: Partial<AppConfig>): AppConfig {
  const current = loadConfig();
  const next: AppConfig = {
    ...current,
    ...(typeof patch.imgBaseUrl === "string"
      ? { imgBaseUrl: normalizeBaseUrl(patch.imgBaseUrl) }
      : {}),
    ...(typeof patch.imgModel === "string" ? { imgModel: patch.imgModel.trim() } : {}),
    ...(typeof patch.imgVisionModel === "string"
      ? { imgVisionModel: patch.imgVisionModel.trim() }
      : {}),
    ...(typeof patch.llmEnabled === "boolean" ? { llmEnabled: patch.llmEnabled } : {}),
    ...(patch.llmProtocol === "openai" || patch.llmProtocol === "anthropic"
      ? { llmProtocol: patch.llmProtocol }
      : {}),
    ...(typeof patch.llmBaseUrl === "string"
      ? { llmBaseUrl: normalizeBaseUrl(patch.llmBaseUrl) }
      : {}),
    ...(typeof patch.llmModel === "string" ? { llmModel: patch.llmModel.trim() } : {}),
    ...(typeof patch.defaultSize === "string" && patch.defaultSize.trim()
      ? { defaultSize: patch.defaultSize.trim() }
      : {}),
    ...(patch.maxConcurrency !== undefined
      ? { maxConcurrency: clampInt(Number(patch.maxConcurrency), 1, 10) }
      : {}),
    ...(patch.defaultBatchCount !== undefined
      ? { defaultBatchCount: clampInt(Number(patch.defaultBatchCount), 1, 4) }
      : {}),
  };

  // Only overwrite secrets if explicitly provided as non-masked value
  if (
    typeof patch.adminPassword === "string" &&
    patch.adminPassword.trim() !== "" &&
    !patch.adminPassword.includes("••••")
  ) {
    next.adminPassword = patch.adminPassword.trim();
  }
  if (typeof patch.imgApiKey === "string" && patch.imgApiKey.trim() !== "" && !patch.imgApiKey.includes("••••")) {
    next.imgApiKey = patch.imgApiKey.trim();
  }
  if (typeof patch.llmApiKey === "string" && patch.llmApiKey.trim() !== "" && !patch.llmApiKey.includes("••••")) {
    next.llmApiKey = patch.llmApiKey.trim();
  }
  if ((patch as any).clearImgApiKey === true) {
    next.imgApiKey = "";
  }
  if ((patch as any).clearLlmApiKey === true) {
    next.llmApiKey = "";
  }

  ensureDataDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), "utf-8");
  return next;
}

export function getPublicConfig(cfg = loadConfig()): PublicConfig {
  const { adminPassword, imgApiKey, llmApiKey, ...rest } = cfg;
  return {
    ...rest,
    hasAdminPassword: Boolean(adminPassword.trim()),
    imgApiKeyMasked: maskSecret(imgApiKey),
    llmApiKeyMasked: maskSecret(llmApiKey),
    hasImgApiKey: Boolean(imgApiKey.trim()),
    hasLlmApiKey: Boolean(llmApiKey.trim()),
    isReady: Boolean(cfg.imgBaseUrl.trim() && cfg.imgModel.trim() && imgApiKey.trim()),
  };
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}
