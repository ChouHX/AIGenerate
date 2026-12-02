import { useState, useEffect } from "react";
import {
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  PlugZap,
  Save,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { IMAGE_SIZE_OPTIONS } from "../config/stores";
import type { ConfigTestResult, LlmProtocol, PublicConfig } from "../types";
import { saveServerConfig, testServerConfig } from "../services/recordStorage";
import { cn } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select } from "./ui/select";
import { Switch } from "./ui/switch";
import { Alert } from "./ui/alert";
import { Separator } from "./ui/separator";

interface SettingsViewProps {
  config: PublicConfig | null;
  onConfigUpdated: (next: PublicConfig) => void;
}

const PROTOCOL_OPTIONS = [
  { value: "openai", label: "OpenAI 兼容 (/chat/completions)" },
  { value: "anthropic", label: "Anthropic 兼容 (/v1/messages)" },
] as const;

const DEFAULT_COUNT_OPTIONS = [
  { value: "1", label: "1 张（默认）" },
  { value: "2", label: "2 张（并发）" },
  { value: "3", label: "3 张（并发）" },
  { value: "4", label: "4 张（并发）" },
] as const;

export function SettingsView({ config, onConfigUpdated }: SettingsViewProps) {
  const [adminPassword, setAdminPassword] = useState("");
  const [imgBaseUrl, setImgBaseUrl] = useState("https://apihub.agnes-ai.com/v1");
  const [imgApiKey, setImgApiKey] = useState("");
  const [imgModel, setImgModel] = useState("agnes-image-2.1-flash");
  const [imgVisionModel, setImgVisionModel] = useState("agnes-2.0-flash");

  const [llmEnabled, setLlmEnabled] = useState(false);
  const [llmProtocol, setLlmProtocol] = useState<LlmProtocol>("openai");
  const [llmBaseUrl, setLlmBaseUrl] = useState("https://apihub.agnes-ai.com/v1");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [llmModel, setLlmModel] = useState("agnes-2.0-flash");

  const [maxConcurrency, setMaxConcurrency] = useState(4);
  const [defaultSize, setDefaultSize] = useState("720x1280");
  const [defaultBatchCount, setDefaultBatchCount] = useState(1);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [testResult, setTestResult] = useState<ConfigTestResult | null>(null);

  useEffect(() => {
    if (!config) return;
    setImgBaseUrl(config.imgBaseUrl);
    setImgModel(config.imgModel);
    setImgVisionModel(config.imgVisionModel);
    setLlmEnabled(config.llmEnabled);
    setLlmProtocol(config.llmProtocol);
    setLlmBaseUrl(config.llmBaseUrl);
    setLlmModel(config.llmModel);
    setMaxConcurrency(config.maxConcurrency);
    setDefaultSize(config.defaultSize);
    setDefaultBatchCount(config.defaultBatchCount);
  }, [config]);

  const buildPayload = () => ({
    ...(adminPassword.trim() ? { adminPassword: adminPassword.trim() } : {}),
    imgBaseUrl,
    ...(imgApiKey.trim() ? { imgApiKey: imgApiKey.trim() } : {}),
    imgModel,
    imgVisionModel,
    llmEnabled,
    llmProtocol,
    llmBaseUrl,
    ...(llmApiKey.trim() ? { llmApiKey: llmApiKey.trim() } : {}),
    llmModel,
    maxConcurrency,
    defaultSize,
    defaultBatchCount,
  });

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const updated = await saveServerConfig(buildPayload());
      onConfigUpdated(updated);
      setAdminPassword("");
      setImgApiKey("");
      setLlmApiKey("");
      setMessage({
        ok: true,
        text: "配置已保存到服务器 data/config.json 并即时生效",
      });
    } catch (e) {
      setMessage({
        ok: false,
        text: e instanceof Error ? e.message : "保存失败，请检查后端服务是否运行",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setMessage(null);
    try {
      if (imgApiKey.trim() || llmApiKey.trim()) {
        const updated = await saveServerConfig(buildPayload());
        onConfigUpdated(updated);
        setImgApiKey("");
        setLlmApiKey("");
      }
      const res = await testServerConfig();
      setTestResult(res);
    } catch (e) {
      setMessage({
        ok: false,
        text: e instanceof Error ? e.message : "连接测试失败",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-6 space-y-5">
        {/* Status summary */}
        <Card className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "w-10 h-10 rounded-xl flex items-center justify-center",
                config?.isReady
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-amber-50 text-amber-600",
              )}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-foreground">
                后台系统配置（无需环境变量）
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                所有 API 密钥、并发线程数与模型参数持久化保存在服务器{" "}
                <code className="px-1.5 py-0.5 rounded bg-secondary text-foreground font-mono text-[11px]">
                  data/config.json
                </code>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleTest} disabled={testing || saving}>
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <PlugZap className="w-3.5 h-3.5" />
              )}
              <span>测试连接</span>
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>保存配置</span>
            </Button>
          </div>
        </Card>

        {message && (
          <Alert variant={message.ok ? "success" : "destructive"} className="font-medium">
            {message.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{message.text}</span>
          </Alert>
        )}

        {testResult && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Alert
              variant={testResult.imageApi.ok ? "success" : "destructive"}
              className="flex-col items-stretch gap-1"
            >
              <div className="font-semibold flex items-center justify-between">
                <span>生图 API 检测</span>
                <span className="font-mono text-[11px]">{testResult.imageApi.latencyMs} ms</span>
              </div>
              <div>{testResult.imageApi.message}</div>
            </Alert>
            <Alert
              variant={testResult.llmApi.ok ? "success" : "warning"}
              className="flex-col items-stretch gap-1"
            >
              <div className="font-semibold flex items-center justify-between">
                <span>Prompt 优化模型检测</span>
                <span className="font-mono text-[11px]">{testResult.llmApi.latencyMs} ms</span>
              </div>
              <div>{testResult.llmApi.message}</div>
            </Alert>
          </div>
        )}

        {/* Section 1: Image Generation API */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-primary" />
              <span>生图与识图服务（必填）</span>
            </CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <Label>API Base URL（支持直接填域名或带 /v1，也可直接粘贴 NewAPI 连接 JSON）</Label>
              <Input
                value={imgBaseUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.trim().startsWith("{") && val.trim().endsWith("}")) {
                    try {
                      const parsed = JSON.parse(val);
                      if (parsed.url) setImgBaseUrl(String(parsed.url));
                      if (parsed.key) setImgApiKey(String(parsed.key));
                      return;
                    } catch {
                      /* normal input */
                    }
                  }
                  setImgBaseUrl(val);
                }}
                placeholder="https://new.orbitix.site/v1"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>API Key</Label>
                {config?.hasImgApiKey && (
                  <span className="text-[11px] text-emerald-600 font-mono">
                    已配置：{config.imgApiKeyMasked}（留空则保持不变）
                  </span>
                )}
              </div>
              <Input
                type="password"
                value={imgApiKey}
                onChange={(e) => setImgApiKey(e.target.value)}
                placeholder={
                  config?.hasImgApiKey
                    ? "如需更换请输入新的 API Key"
                    : "请输入生图服务 API Key (sk-...)"
                }
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label>生图模型（Image Model）</Label>
              <Input
                value={imgModel}
                onChange={(e) => setImgModel(e.target.value)}
                placeholder="gpt-image-2.5-sunburst"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label>识图模型（选填，留空或与生图模型同名则跳过识图）</Label>
              <Input
                value={imgVisionModel}
                onChange={(e) => setImgVisionModel(e.target.value)}
                placeholder="如 gpt-4o-mini / agnes-2.0-flash（勿填纯生图模型）"
                className="font-mono"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Copywriting & Prompt LLM */}
        <Card>
          <CardHeader className="pb-3 flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <span>社群文案与提示词大模型配置</span>
            </CardTitle>
            <div className="inline-flex items-center gap-2">
              <Switch
                id="settings-llm-switch"
                checked={llmEnabled}
                onCheckedChange={setLlmEnabled}
              />
              <Label htmlFor="settings-llm-switch" className="font-medium cursor-pointer text-xs">
                同时用于改写生图提示词
              </Label>
            </div>
          </CardHeader>
          <Separator />
          <CardContent className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 text-[11px] text-muted-foreground">
              配置后将自动根据商品图与价签图生成社群推广文案并保存至归档表格（建议选用支持识图的多模态模型）。
            </div>
            <div className="space-y-1.5">
              <Label>接口协议</Label>
              <Select
                value={llmProtocol}
                onValueChange={(v) => setLlmProtocol(v as LlmProtocol)}
                options={PROTOCOL_OPTIONS}
              />
            </div>

            <div className="space-y-1.5">
              <Label>模型名称</Label>
              <Input
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                placeholder="deepseek-chat / agnes-2.0-flash"
                className="font-mono"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <Label>LLM Base URL</Label>
              <Input
                value={llmBaseUrl}
                onChange={(e) => setLlmBaseUrl(e.target.value)}
                placeholder="https://apihub.agnes-ai.com/v1"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>LLM API Key</Label>
                {config?.hasLlmApiKey && (
                  <span className="text-[11px] text-emerald-600 font-mono">
                    已配置：{config.llmApiKeyMasked}（留空则保持不变）
                  </span>
                )}
              </div>
              <Input
                type="password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder={
                  config?.hasLlmApiKey
                    ? "如需更换请输入新的 API Key"
                    : "请输入大模型 API Key"
                }
                className="font-mono"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Concurrency & Generation Defaults */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-primary" />
              <span>多线程并发与默认出图配置</span>
            </CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>最大并发线程数 (1-10)</Label>
              <Input
                type="number"
                min={1}
                max={10}
                value={maxConcurrency}
                onChange={(e) => setMaxConcurrency(Number(e.target.value) || 1)}
                className="tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">超出上限的表单任务自动排队</p>
            </div>

            <div className="space-y-1.5">
              <Label>默认单次生图张数</Label>
              <Select
                value={String(defaultBatchCount)}
                onValueChange={(v) => setDefaultBatchCount(Number(v))}
                options={DEFAULT_COUNT_OPTIONS}
              />
            </div>

            <div className="space-y-1.5">
              <Label>默认画幅尺寸</Label>
              <Select
                value={defaultSize}
                onValueChange={setDefaultSize}
                options={IMAGE_SIZE_OPTIONS}
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 4: Admin Security Password */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              <span>管理后台访问密码（/admin）</span>
            </CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="pt-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>修改管理密码</Label>
              <span className="text-[11px] text-emerald-600">
                已启用保护（默认 aipro666，留空则保持不变）
              </span>
            </div>
            <Input
              type="password"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="如需修改 /admin 登录密码，请在此输入新密码"
              className="max-w-md font-mono"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
