import type { StoreFolderMeta } from "../types";

export const STORES: StoreFolderMeta[] = [
  { id: "irvine-culver", name: "尔湾 Culver", accent: "emerald" },
  { id: "irvine-walnut", name: "尔湾 Walnut", accent: "teal" },
  { id: "rowland-heights", name: "Rowland Heights罗兰岗", accent: "sky" },
  { id: "san-gabriel", name: "圣盖博", accent: "blue" },
  { id: "de-anza", name: "De Anza", accent: "indigo" },
  { id: "arcadia", name: "Arcadia 亚凯迪亚", accent: "violet" },
  { id: "flushing", name: "Flushing法拉盛", accent: "purple" },
  { id: "chino-hills", name: "奇诺岗 ChinoHills", accent: "amber" },
  { id: "sd-clairmont", name: "SD Clairmont 店", accent: "orange" },
  { id: "hacienda-height", name: "Hacienda Height店", accent: "rose" },
];

export const STORE_MAP: Record<string, StoreFolderMeta> = Object.fromEntries(
  STORES.map((s) => [s.id, s]),
);

export const TIME_PERIODS = ["上午", "下午"] as const;
export type TimePeriod = (typeof TIME_PERIODS)[number];

export const PRODUCT_TYPE_OPTIONS = [
  "新品到店",
  "当季 / 特殊鲜品",
  "天气 / 节令推荐",
  "门店重点推荐",
  "优惠 / 特价商品",
  "门店活动商品",
] as const;

export const UPLOAD_IMAGE_CONFIG = {
  minFiles: 2,
  maxFiles: 4,
  label: "请上传你的图片 (必填)",
  description:
    "请上传2-4张清晰图片，至少包括：\n1、商品正面或整体陈列图1张；\n2、对应价格标签或促销牌清晰图1张；\n3、新品、特殊水果蔬菜等可补充近景图或手持图\n\n请确保商品与价格标签对应，每次只提交一款商品，不要使用滤镜或上传模糊图片。",
};

export const NOTES_CONFIG = {
  label: "其他备注 (选填)",
  description:
    "如有限购数量、会员价格、特殊规格、预计补货时间或其他注意事项，请在这里补充;没有可不填写。",
  placeholder: "请输入",
};

export const IMAGE_SIZE_OPTIONS = [
  { value: "720x1280", label: "9:16 竖版海报 (720×1280)" },
  { value: "768x1024", label: "3:4 竖版海报 (768×1024)" },
  { value: "819x1024", label: "4:5 竖版配图 (819×1024)" },
  { value: "768x1152", label: "2:3 竖版构图 (768×1152)" },
  { value: "1024x1024", label: "1:1 方形主图 (1024×1024)" },
  { value: "1024x768", label: "16:9 横版海报 (1024×768)" },
] as const;

export function buildStorePosterPrompt(storeName: string): string {
  return `请严格按照以下结构与版式要求，结合随本次请求附带的参考图，直接生成一张可直接用于社群发布的商超真实感竖版海报（参考图已附带，请直接出图，不要反问或要求再次上传）：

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
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDefaultPeriod(): TimePeriod {
  return new Date().getHours() < 12 ? "上午" : "下午";
}
