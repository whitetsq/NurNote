export interface AiEnvConfig {
  deepseekApiKey?: string;
  deepseekBaseUrl?: string;
  deepseekModel?: string;
  geminiApiKey?: string;
}

export type TextProvider = 'deepseek' | 'gemini' | 'none';
export type VisionProvider = 'deepseek' | 'gemini' | 'none';

export interface ResolvedProviders {
  textProvider: TextProvider;
  visionProvider: VisionProvider;
  ttsProvider: 'gemini' | 'browser-only';
  deepseekBaseUrl: string;
  deepseekModel: string;
}

export function resolveAiProviders(env: AiEnvConfig): ResolvedProviders {
  const hasDeepSeek = Boolean(env.deepseekApiKey?.trim());
  const hasGemini = Boolean(env.geminiApiKey?.trim());

  // DeepSeek V4.1 Flash (deepseek-flash) natively handles both text and image vision with a single key.
  const provider: TextProvider = hasDeepSeek ? 'deepseek' : hasGemini ? 'gemini' : 'none';

  return {
    textProvider: provider,
    visionProvider: provider,
    ttsProvider: hasGemini ? 'gemini' : 'browser-only',
    deepseekBaseUrl: (env.deepseekBaseUrl || 'https://api.deepseek.com').replace(/\/+$/, ''),
    deepseekModel: env.deepseekModel || 'deepseek-flash',
  };
}

export function extractJsonFromLlmText<T = unknown>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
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
