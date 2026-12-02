import { spawn } from "child_process";
import { fileLog } from "./logger.js";

export interface CompressResult {
  buffer: Buffer;
  ext: string;
  compressed: boolean;
  engine: string;
  originalBytes: number;
  finalBytes: number;
}

const JPEG_QUALITY = 82;
const SUBPROCESS_TIMEOUT_MS = 15_000;

const PYTHON_COMPRESS_SCRIPT = `
import sys, io
from PIL import Image

raw = sys.stdin.buffer.read()
img = Image.open(io.BytesIO(raw))
if img.mode in ("RGBA", "LA", "P"):
    bg = Image.new("RGB", img.size, (255, 255, 255))
    if img.mode == "P":
        img = img.convert("RGBA")
    alpha = img.split()[-1] if "A" in img.mode else None
    bg.paste(img, mask=alpha)
    img = bg
elif img.mode != "RGB":
    img = img.convert("RGB")

out = io.BytesIO()
img.save(out, format="JPEG", quality=${JPEG_QUALITY}, optimize=True, progressive=True, subsampling=0)
sys.stdout.buffer.write(out.getvalue())
`.trim();

function isValidJpeg(buf: Buffer | null): buf is Buffer {
  return Boolean(
    buf &&
      buf.byteLength > 1024 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8 &&
      buf[2] === 0xff,
  );
}

function runPipeCommand(command: string, args: string[], input: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    let child;
    try {
      child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    } catch {
      finish(null);
      return;
    }

    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* ignore */
      }
      finish(null);
    }, SUBPROCESS_TIMEOUT_MS);

    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr.on("data", () => {
      /* drain stderr so process never blocks */
    });
    child.on("error", () => finish(null));
    child.stdin.on("error", () => {
      /* ignore EPIPE if binary exits early */
    });

    child.on("close", (code) => {
      if (code === 0 && chunks.length > 0) {
        finish(Buffer.concat(chunks));
      } else {
        finish(null);
      }
    });

    try {
      child.stdin.end(input);
    } catch {
      finish(null);
    }
  });
}

async function compressWithSharp(buffer: Buffer): Promise<Buffer | null> {
  try {
    const modName = "sharp";
    const mod: any = await import(modName);
    const sharpFn = mod?.default || mod;
    if (typeof sharpFn !== "function") return null;
    const out: Buffer = await sharpFn(buffer)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({
        quality: JPEG_QUALITY,
        mozjpeg: true,
        progressive: true,
        chromaSubsampling: "4:4:4",
      })
      .toBuffer();
    return isValidJpeg(out) ? out : null;
  } catch {
    return null;
  }
}

async function compressWithPythonPillow(buffer: Buffer): Promise<Buffer | null> {
  const out = await runPipeCommand("python3", ["-c", PYTHON_COMPRESS_SCRIPT], buffer);
  return isValidJpeg(out) ? out : null;
}

async function compressWithMagick(bin: "magick" | "convert", buffer: Buffer): Promise<Buffer | null> {
  const args = [
    "-",
    "-background",
    "white",
    "-alpha",
    "remove",
    "-alpha",
    "off",
    "-strip",
    "-interlace",
    "Plane",
    "-sampling-factor",
    "4:4:4",
    "-quality",
    String(JPEG_QUALITY),
    "jpg:-",
  ];
  const out = await runPipeCommand(bin, args, buffer);
  return isValidJpeg(out) ? out : null;
}

async function compressWithFfmpeg(buffer: Buffer): Promise<Buffer | null> {
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    "pipe:0",
    "-frames:v",
    "1",
    "-c:v",
    "mjpeg",
    "-q:v",
    "4",
    "-f",
    "image2pipe",
    "pipe:1",
  ];
  const out = await runPipeCommand("ffmpeg", args, buffer);
  return isValidJpeg(out) ? out : null;
}

type EngineName = "sharp" | "python3-pillow" | "magick" | "convert" | "ffmpeg";

const ENGINES: Array<{ name: EngineName; run: (buf: Buffer) => Promise<Buffer | null> }> = [
  { name: "sharp", run: compressWithSharp },
  { name: "python3-pillow", run: compressWithPythonPillow },
  { name: "magick", run: (buf) => compressWithMagick("magick", buf) },
  { name: "convert", run: (buf) => compressWithMagick("convert", buf) },
  { name: "ffmpeg", run: compressWithFfmpeg },
];

let preferredEngine: EngineName | null = null;

/**
 * 将 AI 返回的高体积 PNG/原图压缩为高清小体积渐进式 JPEG（4:4:4 保留文字锐度），
 * 典型 720×1280 2MB 海报可压缩至 ~180KB-300KB。
 * 若压缩失败或未变小，自动安全回退原图。
 */
export async function compressGeneratedImage(
  buffer: Buffer,
  originalExt: string,
): Promise<CompressResult> {
  const originalBytes = buffer.byteLength;
  const safeExt = originalExt.replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";

  // Already a small JPEG (< 350KB) — skip re-encoding to avoid unnecessary quality loss
  if ((safeExt === "jpg" || safeExt === "jpeg") && originalBytes <= 350 * 1024) {
    return {
      buffer,
      ext: "jpg",
      compressed: false,
      engine: "passthrough",
      originalBytes,
      finalBytes: originalBytes,
    };
  }

  const ordered = preferredEngine
    ? [
        ...ENGINES.filter((e) => e.name === preferredEngine),
        ...ENGINES.filter((e) => e.name !== preferredEngine),
      ]
    : ENGINES;

  for (const engine of ordered) {
    const out = await engine.run(buffer);
    if (out && out.byteLength < originalBytes) {
      preferredEngine = engine.name;
      return {
        buffer: out,
        ext: "jpg",
        compressed: true,
        engine: engine.name,
        originalBytes,
        finalBytes: out.byteLength,
      };
    }
  }

  fileLog(
    "CompressWarn",
    `未能压缩图片 (${(originalBytes / 1024).toFixed(0)}KB .${safeExt})，请安装 sharp / Pillow / ImageMagick / ffmpeg 后自动启用压缩`,
  );

  return {
    buffer,
    ext: safeExt,
    compressed: false,
    engine: "none",
    originalBytes,
    finalBytes: originalBytes,
  };
}
