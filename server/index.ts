import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import {
  DATA_DIR,
  VALID_STORE_MAP,
  getPublicConfig,
  loadConfig,
  saveConfig,
} from "./config.js";
import {
  UPLOADS_DIR,
  createStoreRecord,
  deleteStoreRecord,
  ensureStorageDirs,
  getStoreRecord,
  listAllRecords,
  persistImagesToStoreFolder,
  safeResolveDataPath,
  toPublicFileUrl,
  updateStoreRecord,
} from "./storage.js";
import {
  buildServerPosterPrompt,
  generateCommunityCopywriting,
  loadLocalRefFile,
  testConfigConnection,
} from "./ai-service.js";
import {
  clearAdminSessionCookie,
  isAdminAuthenticated,
  requireAdmin,
  setAdminSessionCookie,
  verifyAdminPassword,
} from "./auth.js";
import {
  cancelJob,
  deleteJob,
  getPoolStats,
  listJobs,
  markJobSaved,
  retryJob,
  submitJob,
  subscribeJobs,
} from "./job-runner.js";
import { fileLog } from "./logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
ensureStorageDirs();

const app = express();
app.use(express.json({ limit: "10mb" }));

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const rawStore = String(req.query.storeId || req.headers["x-store-id"] || "general").trim();
    const storeFolder = VALID_STORE_MAP.has(rawStore) ? rawStore : "general";
    const dest = path.join(UPLOADS_DIR, storeFolder);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".png";
    const safeExt = [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext) ? ext : ".png";
    cb(null, `${Date.now()}-${crypto.randomBytes(3).toString("hex")}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext) || file.mimetype.startsWith("image/"));
  },
});

// ─── Health ───
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    pool: getPoolStats(),
    configReady: getPublicConfig().isReady,
  });
});

// ─── Admin Auth ───
app.get("/api/admin/auth", (req, res) => {
  res.json({ authenticated: isAdminAuthenticated(req) });
});

app.post("/api/admin/login", (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password.trim() || !verifyAdminPassword(password)) {
    res.status(401).json({ error: "管理密码错误，请重试" });
    return;
  }
  setAdminSessionCookie(res, loadConfig().adminPassword);
  res.json({ ok: true, authenticated: true });
});

app.post("/api/admin/logout", (_req, res) => {
  clearAdminSessionCookie(res);
  res.json({ ok: true });
});

// ─── Admin Config (No env vars, persisted in data/config.json) ───
app.get("/api/config", requireAdmin, (_req, res) => {
  res.json({ config: getPublicConfig() });
});

app.put("/api/config", requireAdmin, (req, res) => {
  try {
    const prevPassword = loadConfig().adminPassword;
    const updated = saveConfig(req.body || {});
    if (updated.adminPassword !== prevPassword) {
      setAdminSessionCookie(res, updated.adminPassword);
    }
    fileLog("Config", "Updated config | maxConcurrency=", updated.maxConcurrency);
    res.json({ config: getPublicConfig(updated) });
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : "保存配置失败" });
  }
});

app.post("/api/config/test", requireAdmin, async (_req, res) => {
  const result = await testConfigConnection(loadConfig());
  res.json(result);
});

// ─── File Upload & Safe File Serving ───
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "未收到有效图片文件" });
    return;
  }
  const relPath = path.relative(DATA_DIR, req.file.path).replace(/\\/g, "/");
  const url = toPublicFileUrl(relPath);

  res.json({
    key: relPath,
    relativePath: relPath,
    url,
    filename: req.file.originalname,
    contentType: req.file.mimetype,
    size: req.file.size,
  });
});

app.use("/api/files", (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  const rawRel = req.path.replace(/^\/+/, "");
  const decoded = rawRel
    .split("/")
    .map((s) => decodeURIComponent(s))
    .join("/");
  const abs = safeResolveDataPath(decoded);
  if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
    res.status(404).json({ error: "文件不存在" });
    return;
  }
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.sendFile(abs);
});

// ─── Concurrent Multi-Task Image Generation Jobs ───
app.get("/api/jobs", requireAdmin, (req, res) => {
  const storeId = typeof req.query.storeId === "string" ? req.query.storeId : undefined;
  res.json({ jobs: listJobs(storeId), pool: getPoolStats() });
});

app.post("/api/jobs", (req, res) => {
  const body = req.body || {};
  const storeId = typeof body.storeId === "string" ? body.storeId.trim() : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const referenceImages = Array.isArray(body.referenceImages) ? body.referenceImages : [];
  const formSnapshot = body.formSnapshot || {};

  if (!storeId || !VALID_STORE_MAP.has(storeId)) {
    res.status(400).json({ error: "无效的所属门店 ID" });
    return;
  }
  if (!prompt) {
    res.status(400).json({ error: "生图提示词不能为空" });
    return;
  }
  const hasProduct = referenceImages.some((r: any) => r?.role === "product");
  const hasPriceTag = referenceImages.some((r: any) => r?.role === "price_tag");
  if (!hasProduct || !hasPriceTag) {
    res.status(400).json({ error: "请同时上传「商品图」和「价签图」后再出图" });
    return;
  }

  const job = submitJob({
    storeId,
    prompt,
    size: typeof body.size === "string" ? body.size : undefined,
    count: typeof body.count === "number" ? body.count : Number(body.count) || undefined,
    useAiPrompt: body.useAiPrompt === true,
    referenceImages,
    formSnapshot: {
      effectiveDate: String(formSnapshot.effectiveDate || ""),
      effectivePeriod: formSnapshot.effectivePeriod === "下午" ? "下午" : "上午",
      productTypes: Array.isArray(formSnapshot.productTypes) ? formSnapshot.productTypes : [],
      otherProductType:
        typeof formSnapshot.otherProductType === "string"
          ? formSnapshot.otherProductType.trim()
          : undefined,
      notes: typeof formSnapshot.notes === "string" ? formSnapshot.notes.trim() : undefined,
    },
  });

  res.status(202).json({ job, pool: getPoolStats() });
});

app.post("/api/jobs/:id/cancel", requireAdmin, (req, res) => {
  const job = cancelJob(String(req.params.id || ""));
  if (!job) {
    res.status(404).json({ error: "任务不存在" });
    return;
  }
  res.json({ job, pool: getPoolStats() });
});

app.post("/api/jobs/:id/retry", requireAdmin, (req, res) => {
  const job = retryJob(String(req.params.id || ""));
  if (!job) {
    res.status(404).json({ error: "任务不存在或无法重试" });
    return;
  }
  res.status(202).json({ job, pool: getPoolStats() });
});

app.delete("/api/jobs/:id", requireAdmin, (req, res) => {
  const ok = deleteJob(String(req.params.id || ""));
  res.json({ deleted: ok, pool: getPoolStats() });
});

app.get("/api/jobs/stream", requireAdmin, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event: { type: string; payload: unknown }) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  send({ type: "init", payload: { jobs: listJobs(), pool: getPoolStats() } });

  const unsubscribe = subscribeJobs(send);
  const heartbeat = setInterval(() => {
    res.write(`data: ${JSON.stringify({ type: "ping", payload: { ts: Date.now() } })}\n\n`);
  }, 15_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

// ─── Store Archive Records (Admin Protected) ───
app.get("/api/records", requireAdmin, (req, res) => {
  const storeId = typeof req.query.storeId === "string" && req.query.storeId
    ? req.query.storeId
    : undefined;
  if (storeId && !VALID_STORE_MAP.has(storeId)) {
    res.status(400).json({ error: "无效门店 ID" });
    return;
  }
  res.json({ records: listAllRecords(storeId) });
});

app.post("/api/records", requireAdmin, (req, res) => {
  const body = req.body || {};
  const storeId = typeof body.storeId === "string" ? body.storeId.trim() : "";
  const storeName =
    (typeof body.storeName === "string" && body.storeName.trim()) ||
    VALID_STORE_MAP.get(storeId) ||
    "";
  const effectiveDate = typeof body.effectiveDate === "string" ? body.effectiveDate.trim() : "";
  const effectivePeriod =
    body.effectivePeriod === "上午" || body.effectivePeriod === "下午"
      ? body.effectivePeriod
      : null;

  const rawProductImages = Array.isArray(body.productImages) ? body.productImages.slice(0, 4) : [];
  const rawGeneratedImages = Array.isArray(body.generatedImages)
    ? body.generatedImages.slice(0, 4)
    : [];

  if (!storeId || !VALID_STORE_MAP.has(storeId) || !storeName) {
    res.status(400).json({ error: "所属门店参数无效" });
    return;
  }
  if (!effectiveDate || !effectivePeriod) {
    res.status(400).json({ error: "商品/活动有效日期与时段必填" });
    return;
  }
  if (rawProductImages.length === 0 && rawGeneratedImages.length === 0) {
    res.status(400).json({ error: "至少需要 1 张图片才能保存" });
    return;
  }

  // Persist chosen images permanently into data/stores/<storeId>/saved/<YYYY-MM-DD>/
  const persistedGenerated = persistImagesToStoreFolder(
    storeId,
    effectiveDate,
    rawGeneratedImages,
  );
  const persistedProduct = persistImagesToStoreFolder(
    storeId,
    effectiveDate,
    rawProductImages,
  );
  const combinedImages = [...persistedGenerated, ...persistedProduct];

  const now = Date.now();
  const record = createStoreRecord({
    id: typeof body.id === "string" && body.id ? body.id : crypto.randomUUID(),
    storeId,
    storeName,
    images: combinedImages,
    productImages: persistedProduct,
    generatedImages: persistedGenerated,
    effectiveDate,
    effectivePeriod,
    productTypes: Array.isArray(body.productTypes) ? body.productTypes : [],
    otherProductType:
      typeof body.otherProductType === "string" ? body.otherProductType.trim() : undefined,
    notes: typeof body.notes === "string" ? body.notes.trim() : undefined,
    copywriting: typeof body.copywriting === "string" ? body.copywriting.trim() : undefined,
    createdAt: typeof body.createdAt === "number" ? body.createdAt : now,
    updatedAt: now,
  });

  if (typeof body.sourceJobId === "string" && body.sourceJobId) {
    markJobSaved(body.sourceJobId, record.id);
  }

  res.status(201).json({ record });
});

app.put("/api/records", requireAdmin, (req, res) => {
  const body = req.body || {};
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const storeId = typeof body.storeId === "string" ? body.storeId.trim() : "";
  if (!id || !storeId || !VALID_STORE_MAP.has(storeId)) {
    res.status(400).json({ error: "缺少有效 id 或 storeId" });
    return;
  }
  const updated = updateStoreRecord(storeId, id, {
    ...(body.effectiveDate ? { effectiveDate: body.effectiveDate } : {}),
    ...(body.effectivePeriod === "上午" || body.effectivePeriod === "下午"
      ? { effectivePeriod: body.effectivePeriod }
      : {}),
    ...(Array.isArray(body.productTypes) ? { productTypes: body.productTypes } : {}),
    ...(body.otherProductType !== undefined
      ? { otherProductType: String(body.otherProductType || "").trim() }
      : {}),
    ...(body.notes !== undefined ? { notes: String(body.notes || "").trim() } : {}),
    ...(body.copywriting !== undefined
      ? { copywriting: String(body.copywriting || "").trim() }
      : {}),
    ...(Array.isArray(body.productImages)
      ? { productImages: body.productImages.slice(0, 4) }
      : {}),
    ...(Array.isArray(body.generatedImages)
      ? { generatedImages: body.generatedImages.slice(0, 4) }
      : {}),
    ...(Array.isArray(body.images) && body.images.length > 0
      ? { images: body.images.slice(0, 8) }
      : {}),
  });
  if (!updated) {
    res.status(404).json({ error: "记录不存在" });
    return;
  }
  res.json({ record: updated });
});

app.delete("/api/records", requireAdmin, (req, res) => {
  const storeId = String(req.query.storeId || "");
  const id = String(req.query.id || "");
  if (!storeId || !VALID_STORE_MAP.has(storeId) || !id) {
    res.status(400).json({ error: "缺少有效 storeId 或 id" });
    return;
  }
  const deleted = deleteStoreRecord(storeId, id);
  res.json({ deleted, id });
});

// ─── Regenerate Archived Record (Full Poster + Copywriting / Copywriting Only) ───
app.post("/api/records/:id/regenerate", requireAdmin, (req, res) => {
  const id = String(req.params.id || "").trim();
  const storeId = typeof req.body?.storeId === "string" ? req.body.storeId.trim() : "";
  if (!id || !storeId || !VALID_STORE_MAP.has(storeId)) {
    res.status(400).json({ error: "缺少有效 storeId 或记录 id" });
    return;
  }
  const rec = getStoreRecord(storeId, id);
  if (!rec) {
    res.status(404).json({ error: "归档记录不存在" });
    return;
  }
  const prodImgs =
    rec.productImages && rec.productImages.length > 0
      ? rec.productImages
      : rec.images.filter((i) => i.source !== "generated");

  const refImages = prodImgs
    .filter((i) => Boolean(i.relativePath))
    .map((i, idx) => ({
      url: i.url,
      relativePath: i.relativePath as string,
      filename: i.filename,
      role: (
        i.role === "product" || i.role === "price_tag" || i.role === "extra"
          ? i.role
          : idx === 0
            ? "product"
            : idx === 1
              ? "price_tag"
              : "extra"
      ) as "product" | "price_tag" | "extra",
    }));

  if (refImages.length === 0) {
    res.status(400).json({ error: "该记录缺少商品/价签原图，无法重新生成" });
    return;
  }

  const job = submitJob({
    storeId: rec.storeId,
    prompt: buildServerPosterPrompt(rec.storeName, rec.notes),
    useAiPrompt: false,
    referenceImages: refImages,
    formSnapshot: {
      effectiveDate: rec.effectiveDate,
      effectivePeriod: rec.effectivePeriod,
      productTypes: rec.productTypes || [],
      otherProductType: rec.otherProductType,
      notes: rec.notes,
    },
    targetRecordId: rec.id,
  });

  res.status(202).json({ job, pool: getPoolStats() });
});

app.post("/api/records/:id/regenerate-copywriting", requireAdmin, async (req, res) => {
  const id = String(req.params.id || "").trim();
  const storeId = typeof req.body?.storeId === "string" ? req.body.storeId.trim() : "";
  if (!id || !storeId || !VALID_STORE_MAP.has(storeId)) {
    res.status(400).json({ error: "缺少有效 storeId 或记录 id" });
    return;
  }
  const rec = getStoreRecord(storeId, id);
  if (!rec) {
    res.status(404).json({ error: "归档记录不存在" });
    return;
  }
  const prodImgs =
    rec.productImages && rec.productImages.length > 0
      ? rec.productImages
      : rec.images.filter((i) => i.source !== "generated");
  const genImgs =
    rec.generatedImages && rec.generatedImages.length > 0
      ? rec.generatedImages
      : rec.images.filter((i) => i.source === "generated");

  try {
    const posterFile =
      genImgs[0]?.relativePath
        ? loadLocalRefFile(genImgs[0].relativePath, genImgs[0].filename)
        : undefined;
    const refFiles = prodImgs
      .filter((i) => Boolean(i.relativePath))
      .map((i) => loadLocalRefFile(i.relativePath as string, i.filename));

    if (!posterFile && refFiles.length === 0) {
      res.status(400).json({ error: "该记录缺少效果图与原图，无法识别生成文案" });
      return;
    }

    const copywriting = await generateCommunityCopywriting(loadConfig(), {
      storeName: rec.storeName,
      posterFile,
      refFiles,
      productTypes: [
        ...(rec.productTypes || []),
        ...(rec.otherProductType ? [rec.otherProductType] : []),
      ],
      notes: rec.notes,
    });

    const updated = updateStoreRecord(storeId, id, { copywriting });
    res.json({ record: updated });
  } catch (e) {
    res.status(500).json({
      error: e instanceof Error ? e.message : "生成社群文案失败",
    });
  }
});

// ─── Static Frontend (Production Build) ───
const distPath = path.resolve(__dirname, "..", "dist");
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(distPath, "index.html"));
  });
}

const config = loadConfig();
const PORT = Number(process.env.PORT) || 3006;
app.listen(PORT, "0.0.0.0", () => {
  const msg = `AI生图工作台服务已启动: http://0.0.0.0:${PORT} (并发线程上限: ${config.maxConcurrency})`;
  console.log(msg);
  fileLog("Server", msg);
});
