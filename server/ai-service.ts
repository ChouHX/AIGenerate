import fs from "fs";
import path from "path";
import { normalizeBaseUrl, type AppConfig } from "./config.js";
import { safeResolveDataPath } from "./storage.js";
import { fileLog } from "./logger.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function parseJsonResponse(resp: Response, endpoint: string): Promise<any> {
  const raw = await resp.text();
  try {
    return JSON.parse(raw);
  } catch {
    const preview = raw.trim().slice(0, 140).replace(/\s+/g, " ");
    throw new Error(
      `接口未返回合法 JSON (HTTP ${resp.status}, ${endpoint})，请检查 API Base URL 是否包含 /v1。返回片段: ${preview}`,
    );
  }
}

function inferMimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/png";
}

export interface LocalRefFile {
  buffer: Buffer;
  mime: string;
  filename: string;
  dataUri: string;
}

export function loadLocalRefFile(relativePath: string, fallbackName?: string): LocalRefFile {
  const abs = safeResolveDataPath(relativePath);
  if (!abs || !fs.existsSync(abs)) {
    throw new Error(`参考图文件不存在: ${relativePath}`);
  }
  const buffer = fs.readFileSync(abs);
  const mime = inferMimeFromPath(abs);
  const filename = fallbackName || path.basename(abs);
  const dataUri = `data:${mime};base64,${buffer.toString("base64")}`;
  return { buffer, mime, filename, dataUri };
}

export function localFileToDataUri(relativePath: string): string {
  return loadLocalRefFile(relativePath).dataUri;
}

export async function callVisionAnalyze(
  config: AppConfig,
  imageDataUris: string[],
  signal?: AbortSignal,
): Promise<string> {
  const baseUrl = normalizeBaseUrl(config.imgBaseUrl);
  const visionModel = config.imgVisionModel.trim();
  if (!baseUrl || !config.imgApiKey) {
    throw new Error("未配置生图/识图服务 API");
  }
  if (!visionModel || visionModel === config.imgModel.trim()) {
    return "";
  }
  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const multiHint =
    imageDataUris.length > 1
      ? `用户共上传了 ${imageDataUris.length} 张参考图：第 1 张为【商品图】，第 2 张为【价签图】（如有第 3 张以后为商品近景/手持补充图）。请严格从图 1 提取商品外观与包装形态，从图 2 价签图准确提取简体中文商品名称与现价/单位。`
      : "请仔细分析这张参考图。";
  const visionPrompt = `你是商超海报视觉分析助手。${multiHint}只输出 JSON（不要 markdown 代码块、不要多余文字）：
{
  "product_name": "从图2价签图提取的准确简体中文商品名称",
  "price_and_unit": "从图2价签图提取的现价和单位（如 $3.99/磅 或 $2.99/盒），无则留空",
  "product_appearance": "图1商品的外观、包装、颜色、形态描述（用于保持原貌不变形）",
  "selling_points": ["简短中文卖点 1-2 条（≤16字）"],
  "scene_suggestion": "适合该商品的真实超市货架/生鲜区柔和暖光背景建议"
}`;

  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.imgApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: visionModel,
      temperature: 0.2,
      max_tokens: 900,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: visionPrompt },
            ...imageDataUris.map((url) => ({
              type: "image_url",
              image_url: { url },
            })),
          ],
        },
      ],
    }),
    signal,
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`识图接口 HTTP ${resp.status}: ${detail.slice(0, 200)}`);
  }
  const json: any = await parseJsonResponse(resp, endpoint);
  const content: string | undefined = json?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("识图返回内容为空");
  }
  return content.trim();
}

export interface PromptPlanResult {
  prompts: string[];
  brief: string;
}

function buildDirectPrompts(
  userPrompt: string,
  storeName: string,
  count: number,
  visionSummary: string | undefined,
  hasRefImage: boolean,
): PromptPlanResult {
  const visionBlock = visionSummary ? `\n参考图已识别信息：${visionSummary}` : "";
  const storeHint = `\n当前所属门店名：${storeName}（若参考图中未单独指定门店名，主标题门店名统一使用「${storeName}」）。`;
  const preserveHint = hasRefImage
    ? "\n严格保持参考图商品原始外观、比例、包装与细节不变形。"
    : "";

  const base = `${userPrompt}${storeHint}${visionBlock}${preserveHint}`;
  const prompts = Array.from({ length: count }, (_, idx) =>
    count > 1 ? `${base}\n（版本 ${idx + 1}：保持统一版式与商品原样不变形，微调暖光层次与细节质感）` : base,
  );
  return {
    prompts,
    brief: `按预设要求直接生成 ${count} 张「${storeName}」商超海报${hasRefImage ? "（已结合上传参考图）" : ""}`,
  };
}

export function buildServerPosterPrompt(storeName: string, notes?: string): string {
  const base = `请严格按照以下结构与版式要求，结合随本次请求附带的参考图，直接生成一张可直接用于社群发布的商超真实感竖版海报（参考图已附带，请直接出图，不要反问或要求再次上传）：

【参考图信息提取】
1. 商品图（附带的第1张图片）—— 提取商品主体及手持动作，完整保留商品包装上的所有文字、图案、比例与色彩，严禁拉伸变形或篡改包装细节。
2. 价签图（附带的第2张图片）—— 仅提取“简体中文商品名称”和“现价+单位”（忽略原价、条码、英文及“店长特价”等其余文字）。
3. 门店信息：当前所属门店固定为“${storeName}”。

【画面分区与版式规范（9:16 竖版）】
1. 顶部纯白信息区（占画面上方约 28% 高度）：
   - 纯白色干净背景，与下方实拍场景自然衔接，确保文字零干扰、高对比度。
   - 主标题：居中排版，深蓝色粗体无衬线字体，分两行对齐显示，格式固定为：
     第一行：【${storeName}】
     第二行：｜商品名称｜（使用简体中文，如价签为繁体需自动转为简体）
   - 副标题：位于主标题正下方，黑色常规字体，用一句精炼通顺的短句概括商品核心卖点（控制在 15～20 个汉字以内，最多两行，换行处严禁出现重复字或断句错误）。

2. 中下部实拍商品区（占画面下方约 72% 高度）：
   - 商品主体：将图1中的手持商品（或商品主体）居中放置在画面中下部核心位置，占据主要视觉面积，保持原始透视比例，不裁切、不变形。
   - 场景背景：匹配与该商品品类高度契合的真实亚洲超市对应货架走廊背景（例如酱油对应调味品货架、零食对应休闲食品货架），背景呈现自然景深虚化（浅景深效果）与柔和明亮的商超顶光，还原真实生活购物氛围。

3. 右下角价格贴纸：
   - 在画面右下角（手腕或商品右下方空白处）叠加一枚扁平化明黄色圆角胶囊形/椭圆形贴纸标签（无复杂边框和阴影）。
   - 贴纸内仅显示黑色加粗数字与单位，格式严格为“$X.XX/X”（例如“$0.99/EA”），大号数字突出，单位字号略小。

4. 底部免责小字：
   - 贴近画面最底端居中排版，浅灰色细体小字，单行完整显示固定文案：“库存实时变动，实际以门店现场库存为准”。

【严格质量控制】
- 画面中所有新增排版文字必须为规范中国大陆简体字，字体工整现代、边缘锐利清晰、居中对齐。
- 严禁出现文字错乱、叠字（如“与与”）、错别字、乱码、文字重叠或多余的装饰性英文/标签。
- 成品需具备手机实拍与商业排版结合的真实质感，无需二次修图。`;
  return notes && notes.trim() ? `${base}\n补充商品说明：${notes.trim()}` : base;
}

export async function generateCommunityCopywriting(
  config: AppConfig,
  params: {
    storeName: string;
    posterFile?: LocalRefFile;
    refFiles: LocalRefFile[];
    productTypes?: string[];
    notes?: string;
  },
  signal?: AbortSignal,
): Promise<string> {
  const llmBase = normalizeBaseUrl(config.llmBaseUrl);
  const llmKey = config.llmApiKey.trim();
  const llmModel = config.llmModel.trim();

  if (!llmBase || !llmKey || !llmModel) {
    throw new Error("未配置文案生成模型（请在后台系统配置中填写 LLM Base URL、API Key 与模型名称）");
  }

  const allFiles: LocalRefFile[] = params.posterFile
    ? [params.posterFile, ...params.refFiles.slice(0, 2)]
    : params.refFiles.slice(0, 3);

  const imageInstruction = params.posterFile
    ? "随本次请求附带的图片中：第 1 张为【最终生成的海报效果图】，后续图片为原始商品图与价签图。请严格以第 1 张海报效果图上展示的商品名称、核心卖点方向和价格贴纸为准（并结合价签原图核对准确性），确保文案与该效果图 100% 对应一致，绝不能串商品或写错价格。"
    : "请根据上传的商品图（第 1 张）和价签图（第 2 张）准确提取商品名称与现价。";

  const extraContext = [
    params.productTypes && params.productTypes.length > 0
      ? `商品标签：${params.productTypes.join("、")}`
      : "",
    params.notes && params.notes.trim() ? `补充备注：${params.notes.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = `${imageInstruction}
请结合门店「${params.storeName}」，严格按以下模板生成一段华人超市社群推广文案：

表情➕商品名称

📍${params.storeName}

产品卖点，一句话，结尾带 👍

💰价格

⚠️库存实时变动，实际以门店现场库存为准🛒

要求：
1. 商品名称必须为中国大陆简体中文，与海报效果图/价签图完全一致，前面配一个贴合该商品的单个表情符号；
2. 价格严格与海报右下角价格贴纸/价签图中的现价和单位一致（例如 $4.99/EA 或 $2.99/LB）；
3. 段落之间空一行，间距拉开；
4. 卖点简洁接地气，一句话贴合华人超市社群风格，结尾带 👍；
5. 不要多余解释、不要 Markdown 代码块、不要引号，只输出最终文案！${extraContext ? `\n\n参考补充信息：\n${extraContext}` : ""}`;

  let rawText = "";
  if (config.llmProtocol === "anthropic") {
    const endpoint = llmBase.endsWith("/messages")
      ? llmBase
      : llmBase.endsWith("/v1")
        ? `${llmBase}/messages`
        : `${llmBase}/v1/messages`;

    const contentBlocks: Array<Record<string, unknown>> = [
      { type: "text", text: prompt },
      ...allFiles.map((file) => ({
        type: "image",
        source: {
          type: "base64",
          media_type: file.mime,
          data: file.buffer.toString("base64"),
        },
      })),
    ];

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "x-api-key": llmKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: llmModel,
        max_tokens: 500,
        messages: [{ role: "user", content: contentBlocks }],
      }),
      signal,
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => "");
      throw new Error(`文案模型 HTTP ${resp.status}: ${detail.slice(0, 200)}`);
    }
    const json: any = await parseJsonResponse(resp, endpoint);
    rawText =
      (json?.content || [])
        .filter((b: any) => b.type === "text")
        .map((b: any) => b.text)
        .join("\n") || "";
  } else {
    const endpoint = llmBase.endsWith("/chat/completions")
      ? llmBase
      : `${llmBase}/chat/completions`;

    const contentParts: Array<Record<string, unknown>> = [
      { type: "text", text: prompt },
      ...allFiles.map((file) => ({
        type: "image_url",
        image_url: { url: file.dataUri },
      })),
    ];

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${llmKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: llmModel,
        temperature: 0.4,
        max_tokens: 500,
        messages: [{ role: "user", content: contentParts }],
      }),
      signal,
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => "");
      throw new Error(`文案模型 HTTP ${resp.status}: ${detail.slice(0, 200)}`);
    }
    const json: any = await parseJsonResponse(resp, endpoint);
    rawText = json?.choices?.[0]?.message?.content || "";
  }

  const cleaned = rawText
    .replace(/^```[\w-]*\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) {
    throw new Error("文案模型返回内容为空");
  }
  return cleaned;
}

export async function generatePromptPlan(
  config: AppConfig,
  params: {
    userPrompt: string;
    storeName: string;
    size: string;
    count: number;
    useAiPrompt: boolean;
    visionSummary?: string;
    hasRefImage: boolean;
  },
  signal?: AbortSignal,
): Promise<PromptPlanResult> {
  const canUseLlm =
    params.useAiPrompt &&
    config.llmEnabled &&
    Boolean(config.llmBaseUrl.trim()) &&
    Boolean(config.llmApiKey.trim()) &&
    Boolean(config.llmModel.trim());

  if (!canUseLlm) {
    return buildDirectPrompts(
      params.userPrompt,
      params.storeName,
      params.count,
      params.visionSummary,
      params.hasRefImage,
    );
  }

  const systemMsg = `你是专业商超海报提示词整理专家。
根据用户的明确版式指令、所属门店名和参考图识图结果，生成 ${params.count} 条可直接发送给生图模型的最终提示词。

严格要求：
1. 必须输出严格 JSON（不要 markdown 代码块，不要其他解释），格式：
{
  "brief": "给门店运营的简短中文说明（说明提取到的商品名称、价格、门店名及版式要点）",
  "prompts": ["最终提示词 1", ...]
}
2. prompts 数组长度必须严格等于 ${params.count}。
3. **100% 忠实遵守用户原文中的所有版式、颜色、位置、字样要求**：
   - 若用户要求「所有文字为中文简体字」，最终提示词中的所有画面文字必须用清晰准确的简体中文引号「」标出，不得改成英文；
   - 顶部主标题采用两行居中排版：第一行固定为当前门店「【${params.storeName}】」，第二行换行显示从图2价签图提取的具体商品名称（更醒目，不加“｜”符号），把现价与单位（如 $X.XX/磅）直接填入右下角价格贴纸中，避免占位符残留在画面里；
   - 严格强调：保持商品原比例、原外观、原包装不变形不拉伸；文字清晰工整、无错别字、无重叠、无乱码。
4. 仅在数量 > 1 时，在严格保持固定版式和商品原样的前提下，做轻微的超市背景虚化或光线氛围微调供挑选。`;

  const userMsg = [
    `当前所属门店文件夹：${params.storeName}`,
    `目标画幅：${params.size}`,
    `生成张数：${params.count}`,
    `是否有参考图：${params.hasRefImage ? "是（必须基于参考图保留商品原貌不变形）" : "否"}`,
    `用户完整指令：\n${params.userPrompt}`,
    params.visionSummary ? `参考图识图提取结果：\n${params.visionSummary}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    let rawText = "";
    const llmBase = normalizeBaseUrl(config.llmBaseUrl);
    if (config.llmProtocol === "anthropic") {
      const endpoint = llmBase.endsWith("/messages")
        ? llmBase
        : llmBase.endsWith("/v1")
          ? `${llmBase}/messages`
          : `${llmBase}/v1/messages`;
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "x-api-key": config.llmApiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: config.llmModel,
          max_tokens: 1800,
          system: systemMsg,
          messages: [{ role: "user", content: userMsg }],
        }),
        signal,
      });
      if (!resp.ok) throw new Error(`LLM HTTP ${resp.status}`);
      const json: any = await parseJsonResponse(resp, endpoint);
      rawText =
        (json?.content || [])
          .filter((b: any) => b.type === "text")
          .map((b: any) => b.text)
          .join("\n") || "";
    } else {
      const endpoint = llmBase.endsWith("/chat/completions")
        ? llmBase
        : `${llmBase}/chat/completions`;
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.llmApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: config.llmModel,
          temperature: 0.3,
          max_tokens: 1800,
          messages: [
            { role: "system", content: systemMsg },
            { role: "user", content: userMsg },
          ],
        }),
        signal,
      });
      if (!resp.ok) throw new Error(`LLM HTTP ${resp.status}`);
      const json: any = await parseJsonResponse(resp, endpoint);
      rawText = json?.choices?.[0]?.message?.content || "";
    }

    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const parsed = JSON.parse(cleaned) as { brief?: string; prompts?: string[] };
    const list = Array.isArray(parsed.prompts)
      ? parsed.prompts.map((p) => String(p || "").trim()).filter(Boolean)
      : [];

    if (list.length > 0) {
      const normalized = Array.from(
        { length: params.count },
        (_, idx) => list[idx] || list[list.length - 1],
      );
      return {
        prompts: normalized,
        brief: parsed.brief || `已整理 ${params.count} 组海报出图提示词`,
      };
    }
  } catch {
    // Fallback cleanly to direct prompt
  }

  return buildDirectPrompts(
    params.userPrompt,
    params.storeName,
    params.count,
    params.visionSummary,
    params.hasRefImage,
  );
}

function inferExtFromUrlOrMime(url?: string, contentType?: string | null): string {
  if (contentType) {
    if (contentType.includes("jpeg") || contentType.includes("jpg")) return "jpg";
    if (contentType.includes("webp")) return "webp";
    if (contentType.includes("gif")) return "gif";
    if (contentType.includes("png")) return "png";
  }
  if (url) {
    const clean = url.toLowerCase().split("?")[0];
    if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return "jpg";
    if (clean.endsWith(".webp")) return "webp";
    if (clean.endsWith(".gif")) return "gif";
  }
  return "png";
}

async function extractImageFromApiJson(
  json: any,
  signal?: AbortSignal,
): Promise<{ buffer: Buffer; ext: string }> {
  const first = json?.data?.[0];

  if (first?.b64_json) {
    return { buffer: Buffer.from(first.b64_json, "base64"), ext: "png" };
  }

  let imageUrl: string | undefined = first?.url;

  // Also support chat-completions wrapped markdown image responses if a proxy returns that shape
  if (!imageUrl && typeof json?.choices?.[0]?.message?.content === "string") {
    const content: string = json.choices[0].message.content;
    const dataUriMatch = content.match(/data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+/i);
    if (dataUriMatch) {
      imageUrl = dataUriMatch[0];
    } else {
      const mdUrlMatch = content.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i);
      if (mdUrlMatch) imageUrl = mdUrlMatch[1];
    }
  }

  if (!imageUrl) {
    throw new Error(`生图响应缺少图片数据: ${JSON.stringify(json).slice(0, 260)}`);
  }

  // Handle data:image/...;base64,... directly without fetch
  const dataMatch = imageUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i);
  if (dataMatch) {
    const ext = dataMatch[1].toLowerCase() === "jpeg" ? "jpg" : dataMatch[1].toLowerCase();
    return { buffer: Buffer.from(dataMatch[2], "base64"), ext };
  }

  const dlResp = await fetch(imageUrl, { headers: { "User-Agent": UA }, signal });
  if (!dlResp.ok) {
    throw new Error(`下载生成图片失败 HTTP ${dlResp.status}`);
  }
  const arr = await dlResp.arrayBuffer();
  const ext = inferExtFromUrlOrMime(imageUrl, dlResp.headers.get("content-type"));
  return { buffer: Buffer.from(arr), ext };
}

export async function generateSingleImage(
  config: AppConfig,
  params: {
    prompt: string;
    size: string;
    refFiles?: LocalRefFile[];
    imageDataUris?: string[];
  },
  signal?: AbortSignal,
): Promise<{ buffer: Buffer; ext: string }> {
  const baseUrl = normalizeBaseUrl(config.imgBaseUrl);
  if (!baseUrl || !config.imgApiKey || !config.imgModel) {
    throw new Error("请先在「后台系统配置」中填写生图 API 地址、模型与 API Key");
  }

  const size = params.size || config.defaultSize || "720x1280";
  const refFiles = params.refFiles || [];
  const dataUris =
    params.imageDataUris && params.imageDataUris.length > 0
      ? params.imageDataUris
      : refFiles.map((f) => f.dataUri);
  const isAgnes = baseUrl.toLowerCase().includes("agnes-ai.com");

  // 1) For standard OpenAI / NewAPI gateways with reference images, use multipart POST /v1/images/edits
  if (!isAgnes && refFiles.length > 0 && !baseUrl.endsWith("/images/generations")) {
    const editsEndpoint = baseUrl.endsWith("/images/edits")
      ? baseUrl
      : `${baseUrl}/images/edits`;

    const callEdits = async (fieldName: "image" | "image[]") => {
      const form = new FormData();
      form.append("model", config.imgModel);
      form.append("prompt", params.prompt);
      form.append("size", size);
      form.append("n", "1");
      for (const file of refFiles) {
        const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mime });
        form.append(fieldName, blob, file.filename);
      }
      fileLog("ImgEdits", editsEndpoint, `model=${config.imgModel}`, `field=${fieldName}`, `refs=${refFiles.length}`);
      return await fetch(editsEndpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.imgApiKey}`,
        },
        body: form,
        signal,
      });
    };

    // OpenAI / NewAPI multi-image gpt-image-* uses "image[]" when >1 image, "image" for 1 image
    const primaryField = refFiles.length > 1 ? "image[]" : "image";
    let resp = await callEdits(primaryField);

    // If gateway rejects "image[]" with 400 (expects "image"), retry once with "image"
    if (resp.status === 400 && primaryField === "image[]") {
      const errPreview = await resp.text().catch(() => "");
      fileLog("ImgEditsRetry", "image[] returned 400, retrying with image |", errPreview.slice(0, 160));
      resp = await callEdits("image");
    }

    if (resp.ok) {
      const json = await parseJsonResponse(resp, editsEndpoint);
      return await extractImageFromApiJson(json, signal);
    }

    // Only fall back to /images/generations if /images/edits is unsupported (404/405/501)
    if (resp.status !== 404 && resp.status !== 405 && resp.status !== 501) {
      const detail = await resp.text().catch(() => "");
      throw new Error(`生图 API HTTP ${resp.status}: ${detail.slice(0, 320)}`);
    }
    fileLog("ImgEditsFallback", `HTTP ${resp.status}, falling back to /images/generations`);
  }

  // 2) Standard /images/generations (txt2img or Agnes AI extra_body.image)
  const endpoint = baseUrl.endsWith("/images/generations")
    ? baseUrl
    : `${baseUrl}/images/generations`;

  const bodyPayload: Record<string, unknown> = {
    model: config.imgModel,
    prompt: params.prompt,
    size,
  };

  if (dataUris.length > 0) {
    if (isAgnes) {
      bodyPayload.extra_body = { response_format: "url", image: dataUris };
    } else {
      bodyPayload.image = dataUris;
      bodyPayload.extra_body = { image: dataUris };
    }
  } else if (isAgnes) {
    bodyPayload.extra_body = { response_format: "url" };
  }

  fileLog("ImgGen", endpoint, `model=${config.imgModel}`, `refs=${dataUris.length}`);
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.imgApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(bodyPayload),
    signal,
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`生图 API HTTP ${resp.status}: ${detail.slice(0, 320)}`);
  }

  const json: any = await parseJsonResponse(resp, endpoint);
  return await extractImageFromApiJson(json, signal);
}

export async function testConfigConnection(config: AppConfig): Promise<{
  imageApi: { ok: boolean; latencyMs: number; message: string };
  llmApi: { ok: boolean; latencyMs: number; message: string };
}> {
  const testImage = async () => {
    const start = Date.now();
    const baseUrl = normalizeBaseUrl(config.imgBaseUrl);
    if (!baseUrl || !config.imgApiKey) {
      return { ok: false, latencyMs: 0, message: "未填写生图 API 地址或 Key" };
    }
    try {
      const resp = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${config.imgApiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - start;
      const ctype = resp.headers.get("content-type") || "";
      if (resp.ok && ctype.includes("text/html")) {
        return {
          ok: false,
          latencyMs,
          message: `接口返回了 HTML 网页而非 JSON，请确认 API 地址（应为 ${baseUrl}）`,
        };
      }
      if (resp.ok || resp.status === 404) {
        return {
          ok: true,
          latencyMs,
          message: resp.ok ? `连接成功 (${baseUrl})` : `网关可达 (${baseUrl})`,
        };
      }
      return { ok: false, latencyMs, message: `鉴权或接口错误 (HTTP ${resp.status})` };
    } catch (e) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: e instanceof Error ? e.message : "连接失败",
      };
    }
  };

  const testLlm = async () => {
    const start = Date.now();
    if (!config.llmEnabled) {
      return { ok: true, latencyMs: 0, message: "已关闭 Prompt 优化，跳过检测" };
    }
    const llmBase = normalizeBaseUrl(config.llmBaseUrl);
    if (!llmBase || !config.llmApiKey || !config.llmModel) {
      return { ok: false, latencyMs: 0, message: "未填写完整大模型配置（将直接发送原文提示词）" };
    }
    try {
      let resp: Response;
      if (config.llmProtocol === "anthropic") {
        const endpoint = llmBase.endsWith("/messages")
          ? llmBase
          : llmBase.endsWith("/v1")
            ? `${llmBase}/messages`
            : `${llmBase}/v1/messages`;
        resp = await fetch(endpoint, {
          method: "POST",
          headers: {
            "x-api-key": config.llmApiKey,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: config.llmModel,
            max_tokens: 16,
            messages: [{ role: "user", content: "hi" }],
          }),
          signal: AbortSignal.timeout(10000),
        });
      } else {
        const endpoint = llmBase.endsWith("/chat/completions")
          ? llmBase
          : `${llmBase}/chat/completions`;
        resp = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.llmApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: config.llmModel,
            max_tokens: 16,
            messages: [{ role: "user", content: "hi" }],
          }),
          signal: AbortSignal.timeout(10000),
        });
      }
      const latencyMs = Date.now() - start;
      if (resp.ok) {
        return { ok: true, latencyMs, message: `模型 ${config.llmModel} 响应正常` };
      }
      const text = await resp.text().catch(() => "");
      return { ok: false, latencyMs, message: `HTTP ${resp.status}: ${text.slice(0, 120)}` };
    } catch (e) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: e instanceof Error ? e.message : "连接失败",
      };
    }
  };

  const [imageApi, llmApi] = await Promise.all([testImage(), testLlm()]);
  return { imageApi, llmApi };
}
