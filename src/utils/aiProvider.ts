export interface AiEnvConfig {
  deepseekApiKey?: string;
  deepseekBaseUrl?: string;
  deepseekModel?: string;
  visionApiKey?: string;
  visionBaseUrl?: string;
  visionModel?: string;
  geminiApiKey?: string;
}

export type TextProvider = 'deepseek' | 'gemini' | 'none';
export type VisionProvider = 'deepseek' | 'domestic-vision' | 'gemini' | 'none';

export interface ResolvedProviders {
  textProvider: TextProvider;
  visionProvider: VisionProvider;
  ttsProvider: 'gemini' | 'browser-only';
  deepseekBaseUrl: string;
  deepseekModel: string;
  visionBaseUrl: string;
  visionModel: string;
}

export function resolveAiProviders(env: AiEnvConfig): ResolvedProviders {
  const hasDeepSeek = Boolean(env.deepseekApiKey?.trim());
  const hasVision = Boolean(env.visionApiKey?.trim());
  const hasGemini = Boolean(env.geminiApiKey?.trim());

  const textProvider: TextProvider = hasDeepSeek
    ? 'deepseek'
    : hasGemini
    ? 'gemini'
    : 'none';

  // DeepSeek V4.1 Flash (deepseek-flash) natively supports multimodal image_url input.
  // If an explicit domestic VISION_API_KEY is configured, use it; otherwise use DeepSeek Flash directly.
  const visionProvider: VisionProvider = hasVision
    ? 'domestic-vision'
    : hasDeepSeek
    ? 'deepseek'
    : hasGemini
    ? 'gemini'
    : 'none';

  return {
    textProvider,
    visionProvider,
    ttsProvider: hasGemini ? 'gemini' : 'browser-only',
    deepseekBaseUrl: (env.deepseekBaseUrl || 'https://api.deepseek.com').replace(/\/+$/, ''),
    deepseekModel: env.deepseekModel || 'deepseek-flash',
    visionBaseUrl: (
      env.visionBaseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1'
    ).replace(/\/+$/, ''),
    visionModel: env.visionModel || 'qwen-vl-max',
  };
}

export function extractJsonFromLlmText<T = unknown>(raw: string): T {
  const trimmed = raw.trim();
  // Strip optional markdown code fences ```json ... ```
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Fallback: locate first { ... } or [ ... ] block
    const firstObj = candidate.indexOf('{');
    const firstArr = candidate.indexOf('[');
    const start =
      firstObj === -1
        ? firstArr
        : firstArr === -1
        ? firstObj
        : Math.min(firstObj, firstArr);
    if (start === -1) {
      throw new Error('模型返回内容不是有效 JSON 格式');
    }
    const endChar = candidate[start] === '[' ? ']' : '}';
    const end = candidate.lastIndexOf(endChar);
    if (end <= start) {
      throw new Error('模型返回 JSON 不完整');
    }
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  }
}
