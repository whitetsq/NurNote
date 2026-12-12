import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  isAuthEnabled,
  issueAccessToken,
  verifyAccessToken,
  verifyInviteCode,
  type AuthConfig,
} from './server/security/auth.ts';
import {
  extractLocalPdfText,
  LocalScanError,
  scanImageLocallyForPrivacy,
  type LocalImageScanResult,
} from './server/security/localDocumentScanner.ts';
import {
  checkAnalyzeMistakeOutputPrivacy,
  checkAnalyzeMistakePrivacy,
  checkCaseTutorPrivacy,
  checkDraftKnowledgePrivacy,
  checkExtractedTextPrivacy,
  checkGenerateCardsPrivacy,
  checkGenerateCasePrivacy,
  checkGeneratedCardsOutputPrivacy,
  checkPodcastScriptPrivacy,
  checkSynthesizePodcastPrivacy,
} from './server/security/privacyGuard.ts';
import { AiQuotaGuard } from './server/security/rateLimit.ts';
import {
  AnalyzeMistakeRequestSchema,
  AnalyzeMistakeResponseSchema,
  CaseTutorRequestSchema,
  DraftKnowledgeEntryRequestSchema,
  DraftKnowledgeEntryResponseSchema,
  GenerateCardsRequestSchema,
  GenerateCardsResponseSchema,
  GenerateCaseRequestSchema,
  GenerateCaseResponseSchema,
  GeneratePodcastRequestSchema,
  GeneratePodcastResponseSchema,
} from './src/schemas/aiSchemas.ts';
import { extractJsonFromLlmText, resolveAiProviders } from './src/utils/aiProvider.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getProviders() {
  return resolveAiProviders({
    deepseekApiKey: process.env.DEEPSEEK_API_KEY,
    deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL,
    deepseekModel: process.env.DEEPSEEK_MODEL,
    geminiApiKey: process.env.GEMINI_API_KEY,
  });
}

function getAuthConfig(): AuthConfig {
  return {
    inviteCodesRaw: process.env.APP_INVITE_CODES,
    tokenSecret: process.env.APP_TOKEN_SECRET,
  };
}

const aiQuotaGuard = new AiQuotaGuard({
  maxPerMinutePerUser: Math.max(1, Number(process.env.AI_MAX_PER_MINUTE || 8)),
  maxConcurrentPerUser: Math.max(1, Number(process.env.AI_MAX_CONCURRENT || 2)),
  maxDailyPerUser: Math.max(1, Number(process.env.DAILY_USER_AI_LIMIT || 40)),
  maxDailyGlobal: Math.max(1, Number(process.env.DAILY_GLOBAL_AI_LIMIT || 120)),
  persistFilePath: process.env.QUOTA_STORE_PATH || '/tmp/nurnote-quota.json',
});

// Separate light throttle for invite code redemption attempts (prevents brute-force guessing)
const redeemAttempts = new Map<string, number[]>();
function checkRedeemThrottle(ip: string): boolean {
  const now = Date.now();
  const recent = (redeemAttempts.get(ip) ?? []).filter((ts) => now - ts < 60_000);
  if (recent.length >= 10) return false;
  recent.push(now);
  redeemAttempts.set(ip, recent);
  return true;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

class StructuredAiError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  constructor(code: string, message: string, httpStatus = 500) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new StructuredAiError('NO_AI_KEY', '尚未配置 AI 密钥。', 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsAi: GoogleGenAI | null = null;
function getTtsClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new StructuredAiError(
      'TTS_NOT_CONFIGURED',
      '当前未启用云端语音合成服务，请直接点击「离线朗读」使用手机内置语音听学。',
      400
    );
  }
  if (!cachedTtsAi) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

async function callDeepSeekChat(params: {
  systemInstruction: string;
  userContent: string;
  imageBase64?: string;
  imageMimeType?: string;
  expectJson?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const p = getProviders();
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new StructuredAiError(
      'NO_AI_KEY',
      '尚未配置 DeepSeek 密钥，请在服务端环境变量中填入 DEEPSEEK_API_KEY。',
      503
    );
  }

  const endpoint = `${p.deepseekBaseUrl}/chat/completions`;
  const timeoutMs = params.timeoutMs ?? (params.imageBase64 ? 65_000 : 45_000);
  const maxTokens = Math.min(Math.max(params.maxTokens ?? 2048, 32), 3072);

  const userMessageContent = params.imageBase64
    ? [
        { type: 'text', text: params.userContent },
        {
          type: 'image_url',
          image_url: {
            url: `data:${params.imageMimeType || 'image/jpeg'};base64,${params.imageBase64}`,
          },
        },
      ]
    : params.userContent;

  const body = JSON.stringify({
    model: p.deepseekModel,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: userMessageContent },
    ],
    ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
  });

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    if (params.signal) {
      if (params.signal.aborted) {
        clearTimeout(timer);
        throw new StructuredAiError('REQUEST_ABORTED', '请求已取消。', 499);
      }
      params.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        // Retry once on transient 502/503/504 gateway errors
        if (attempt < maxAttempts && [502, 503, 504].includes(res.status)) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (res.status === 401 || res.status === 403) {
          throw new StructuredAiError(
            'UPSTREAM_AUTH_ERROR',
            'DeepSeek API 密钥无效或无权限，请核对服务端环境变量。',
            502
          );
        }
        if (res.status === 429) {
          throw new StructuredAiError(
            'UPSTREAM_RATE_LIMIT',
            'DeepSeek 上游配额或频率受限，请稍后再试。',
            429
          );
        }
        throw new StructuredAiError(
          'UPSTREAM_ERROR',
          `DeepSeek API 请求失败 (${res.status})：${errText.slice(0, 140)}`,
          502
        );
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new StructuredAiError('UPSTREAM_EMPTY', 'DeepSeek 未返回有效内容，请稍后重试。', 502);
      }
      return content;
    } catch (err) {
      if (err instanceof StructuredAiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new StructuredAiError(
          'AI_TIMEOUT',
          'AI 响应超时，请稍后重试（图片较大时可先裁剪题干区域）。',
          504
        );
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      throw new StructuredAiError(
        'UPSTREAM_NETWORK_ERROR',
        '连接 DeepSeek 服务失败，请稍后重试。',
        502
      );
    } finally {
      clearTimeout(timer);
      if (params.signal) {
        params.signal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  throw new StructuredAiError('UPSTREAM_ERROR', 'AI 请求未完成，请稍后重试。', 502);
}

function formatAiError(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof StructuredAiError || error instanceof LocalScanError) {
    return {
      status: error.httpStatus,
      code: error.code,
      message: error.message,
    };
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'UPSTREAM_RATE_LIMIT',
      message: 'AI 请求达到当前配额上限，请稍后再试。',
    };
  }
  if (msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 502,
      code: 'UPSTREAM_AUTH_ERROR',
      message: 'API 密钥无效或无权限，请在服务端环境变量核对密钥。',
    };
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: `AI 服务暂时不可用：${msg.slice(0, 160)}`,
  };
}

function attachRequestAbort(req: express.Request): AbortController {
  const controller = new AbortController();
  req.on('close', () => {
    if (!req.readableEnded) {
      controller.abort();
    }
  });
  return controller;
}

export interface ServerAppDeps {
  getProviders?: () => ReturnType<typeof resolveAiProviders>;
  extractPdfText?: (pdfBase64: string) => Promise<string>;
  scanImageLocally?: (
    imageBase64: string,
    imageMimeType?: string
  ) => Promise<LocalImageScanResult>;
  callTextLlm?: typeof callDeepSeekChat;
}

export function createApp(deps: ServerAppDeps = {}) {
  const resolveProviders = deps.getProviders ?? getProviders;
  const extractPdfText = deps.extractPdfText ?? extractLocalPdfText;
  const scanImageLocally = deps.scanImageLocally ?? scanImageLocallyForPrivacy;
  const invokeTextLlm = deps.callTextLlm ?? callDeepSeekChat;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Explicit CORS allowlist (never wildcard '*') for Capacitor Android origins + configured CORS_ORIGIN
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const configuredList = (process.env.CORS_ORIGIN ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== '*');
    const defaultAllowed = new Set([
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
      'ionic://localhost',
    ]);

    if (origin && (defaultAllowed.has(origin) || configuredList.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Liveness & configuration check ONLY (does NOT claim upstream AI key is live-verified)
  app.get('/api/health', (_req, res) => {
    const p = resolveProviders();
    const authEnabled = isAuthEnabled(getAuthConfig());
    res.json({
      ok: true,
      status: 'alive',
      authEnabled,
      keyConfigured: p.textProvider !== 'none',
      hasApiKey: p.textProvider !== 'none',
      textProvider: p.textProvider,
      visionProvider: p.visionProvider,
      ttsProvider: p.ttsProvider,
      textModel:
        p.textProvider === 'deepseek'
          ? p.deepseekModel
          : p.textProvider === 'gemini'
          ? 'gemini-4-hydrogen'
          : 'none',
      note: 'liveness-only; use authenticated POST /api/ai/diagnose to test live AI connectivity',
    });
  });

  // Public cached latest official GitHub Release check for Android APK updates (non-blocking, 10m cache)
  let releaseCache: { fetchedAt: number; payload: Record<string, unknown> } | null = null;
  app.get('/api/app/latest-release', async (_req, res) => {
    const now = Date.now();
    if (releaseCache && now - releaseCache.fetchedAt < 10 * 60 * 1000) {
      return res.json(releaseCache.payload);
    }

    const repoRaw = (process.env.GITHUB_RELEASE_REPO || 'whitetsq/NurNote').trim();
    const repo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repoRaw) ? repoRaw : 'whitetsq/NurNote';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'NurNote-App-Update-Checker',
        },
        signal: controller.signal,
      });

      if (!ghRes.ok) {
        return res.json({
          ok: false,
          error: '暂时无法获取最新版本信息',
        });
      }

      const data = (await ghRes.json()) as {
        tag_name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };

      if (data.draft || data.prerelease || !data.tag_name) {
        return res.json({ ok: false, error: '暂无可升级的正式版本' });
      }

      const tagName = String(data.tag_name).trim();
      const latestVersion = tagName.replace(/^v/i, '').split('-')[0];
      const safeReleaseUrl =
        typeof data.html_url === 'string' && data.html_url.startsWith('https://github.com/')
          ? data.html_url
          : `https://github.com/${repo}/releases/latest`;
      const apkAsset = Array.isArray(data.assets)
        ? data.assets.find(
            (a) =>
              typeof a.name === 'string' &&
              a.name.endsWith('.apk') &&
              typeof a.browser_download_url === 'string' &&
              a.browser_download_url.startsWith('https://github.com/')
          )
        : undefined;

      const payload = {
        ok: true,
        tagName,
        latestVersion,
        releaseNotes: typeof data.body === 'string' ? data.body.trim().slice(0, 1200) : '',
        releaseUrl: safeReleaseUrl,
        apkDownloadUrl: apkAsset?.browser_download_url ?? safeReleaseUrl,
        publishedAt: data.published_at ?? undefined,
      };
      releaseCache = { fetchedAt: now, payload };
      return res.json(payload);
    } catch {
      return res.json({
        ok: false,
        error: '检查更新超时或网络不可用',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // Auth status endpoint (safe public check)
  app.get('/api/auth/status', (req, res) => {
    const cfg = getAuthConfig();
    const enabled = isAuthEnabled(cfg);
    if (!enabled) {
      const ip = getClientIp(req);
      return res.json({
        authEnabled: false,
        authenticated: true,
        userSub: 'local-preview',
        quota: aiQuotaGuard.getUsageSnapshot(`ip:${ip}`),
      });
    }
    const token = extractBearerToken(req);
    const session = token ? verifyAccessToken(token, cfg) : null;
    return res.json({
      authEnabled: true,
      authenticated: Boolean(session),
      userSub: session?.sub ?? null,
      quota: session ? aiQuotaGuard.getUsageSnapshot(session.sub) : null,
    });
  });

  // Redeem an invite code for a signed Bearer access token
  app.post('/api/auth/redeem', (req, res) => {
    const ip = getClientIp(req);
    if (!checkRedeemThrottle(ip)) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: '尝试次数过多，请 1 分钟后再试。',
      });
    }
    const cfg = getAuthConfig();
    if (!isAuthEnabled(cfg)) {
      return res.json({
        authEnabled: false,
        token: null,
        userSub: 'local-preview',
        message: '当前环境未启用邀请码限制。',
      });
    }

    const inviteCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode : '';
    const memberSub = verifyInviteCode(inviteCode, cfg);
    if (!memberSub) {
      return res.status(401).json({
        code: 'INVALID_INVITE_CODE',
        error: '邀请码不正确，请核对后重试。',
      });
    }

    const issued = issueAccessToken(memberSub, cfg);
    return res.json({
      authEnabled: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      userSub: memberSub,
      quota: aiQuotaGuard.getUsageSnapshot(memberSub),
    });
  });

  // Auth + Quota + Concurrency guard for ALL /api/ai/* routes
  app.use('/api/ai', (req, res, next) => {
    const cfg = getAuthConfig();
    let userKey = `ip:${getClientIp(req)}`;

    if (isAuthEnabled(cfg)) {
      const token = extractBearerToken(req);
      const session = token ? verifyAccessToken(token, cfg) : null;
      if (!session) {
        return res.status(401).json({
          code: 'AUTH_REQUIRED',
          error: '请先点右上角「设置」输入邀请码解锁 AI 功能。',
        });
      }
      userKey = session.sub;
    }

    const quota = aiQuotaGuard.acquire(userKey);
    if (!quota.allowed) {
      if (quota.retryAfterSec) {
        res.setHeader('Retry-After', String(quota.retryAfterSec));
      }
      return res.status(429).json({
        code: quota.code,
        error: quota.message,
      });
    }

    let released = false;
    const releaseOnce = () => {
      if (!released) {
        released = true;
        aiQuotaGuard.release(userKey);
      }
    };
    res.on('finish', releaseOnce);
    res.on('close', releaseOnce);

    next();
  });

  // Protected live AI connectivity diagnostic (actually pings the configured LLM)
  app.post('/api/ai/diagnose', async (req, res) => {
    const started = Date.now();
    const abortCtrl = attachRequestAbort(req);
    try {
      const p = getProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 AI 密钥。', 503);
      }

      if (p.textProvider === 'deepseek') {
        const reply = await callDeepSeekChat({
          systemInstruction: 'Return JSON {"pong": true}',
          userContent: 'ping',
          expectJson: true,
          maxTokens: 32,
          timeoutMs: 15_000,
          signal: abortCtrl.signal,
        });
        extractJsonFromLlmText(reply);
      } else {
        const ai = getGeminiClient();
        await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: 'Reply with OK',
        });
      }

      res.json({
        ok: true,
        verified: true,
        provider: p.textProvider,
        model: p.textProvider === 'deepseek' ? p.deepseekModel : 'gemini-4-hydrogen',
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({
        ok: false,
        verified: false,
        code: formatted.code,
        error: formatted.message,
        latencyMs: Date.now() - started,
      });
    }
  });

  // 1. Snap-to-Solve: Analyze any question photo or pasted stem
  app.post('/api/ai/analyze-mistake', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = AnalyzeMistakeRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        const missingPrivacyConfirm = reqCheck.error.issues.some((i) =>
          i.path.includes('privacyConfirmed')
        );
        return res.status(400).json({
          code: missingPrivacyConfirm ? 'PRIVACY_CONFIRMATION_REQUIRED' : 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '请先拍一张题目照片，或直接粘贴题干文字。',
        });
      }

      const { text, imageBase64, imageMimeType } = reqCheck.data;
      const cleanedText = (text ?? '').trim();
      const phiCheck = checkAnalyzeMistakePrivacy({ text: cleanedText });
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      let privacyWarning: string | undefined;
      if (imageBase64) {
        const imageScan = await scanImageLocally(imageBase64, imageMimeType);
        privacyWarning = imageScan.warning;
      }

      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const passImageInlineToDeepSeek = Boolean(imageBase64) && p.textProvider === 'deepseek';

      const systemInstruction =
        '你是中国卫生专业技术资格考试（初级护师·护理学初级师 203）带教老师。请严格返回合法 JSON 对象，医学表述严谨、遵循卫健委最新考试大纲；若题目信息不完整或存在争议，必须在 trapAnalysis 中明确提示核对教材原文。';

      const jsonPrompt = `请针对下面这道初级护师题目${passImageInlineToDeepSeek ? '（见附图与补充文字）' : ''}，完成极简清晰拆解，并串联四科考点，严格按以下 JSON 结构输出（不要输出多余解释）：
{
  "title": "8-16字简明考点标题",
  "subject": "基础知识 / 相关专业知识 / 专业知识 / 专业实践能力 之一",
  "chapter": "所属系统章节，如 循环系统·心力衰竭",
  "questionExtract": "整理后的精炼题干摘要",
  "correctAnswer": "一句话明确标准答案与核心判断依据",
  "trapAnalysis": "最容易混淆的点与快速排除干扰项技巧（2-3句，简洁易读）",
  "fourSubjectLink": {
    "basic": "基础知识：病因或发病机制",
    "related": "相关专业知识：首选检查或用药原则",
    "professional": "专业知识：典型表现与护理措施",
    "practice": "专业实践能力：病房实操规范与禁忌红线"
  },
  "mnemonic": "1-2句朗朗上口的顺口溜记忆口诀",
  "flashcardFront": "适合主动回忆的自测正面问题",
  "flashcardBack": "适合快速核对的背面精准答案"
}

${cleanedText ? `题目文字/补充：\n${cleanedText}` : '请直接根据图片中的完整题干与选项进行解析。'}`;

      let rawParsed: unknown;
      if (p.textProvider === 'deepseek') {
        const raw = await invokeTextLlm({
          systemInstruction,
          userContent: jsonPrompt,
          imageBase64: passImageInlineToDeepSeek ? imageBase64 : undefined,
          imageMimeType: passImageInlineToDeepSeek ? imageMimeType : undefined,
          expectJson: true,
          maxTokens: 2048,
          signal: abortCtrl.signal,
        });
        rawParsed = extractJsonFromLlmText(raw);
      } else {
        const ai = getGeminiClient();
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (imageBase64) {
          parts.push({
            inlineData: {
              mimeType: imageMimeType || 'image/jpeg',
              data: imageBase64,
            },
          });
        }
        parts.push({ text: `${systemInstruction}\n\n${jsonPrompt}` });
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subject: { type: Type.STRING },
                chapter: { type: Type.STRING },
                questionExtract: { type: Type.STRING },
                correctAnswer: { type: Type.STRING },
                trapAnalysis: { type: Type.STRING },
                fourSubjectLink: {
                  type: Type.OBJECT,
                  properties: {
                    basic: { type: Type.STRING },
                    related: { type: Type.STRING },
                    professional: { type: Type.STRING },
                    practice: { type: Type.STRING },
                  },
                  required: ['basic', 'related', 'professional', 'practice'],
                },
                mnemonic: { type: Type.STRING },
                flashcardFront: { type: Type.STRING },
                flashcardBack: { type: Type.STRING },
              },
              required: [
                'title',
                'subject',
                'chapter',
                'questionExtract',
                'correctAnswer',
                'trapAnalysis',
                'fourSubjectLink',
                'mnemonic',
                'flashcardFront',
                'flashcardBack',
              ],
            },
          },
        });
        rawParsed = extractJsonFromLlmText(response.text ?? '{}');
      }

      const validated = AnalyzeMistakeResponseSchema.safeParse(rawParsed);
      if (!validated.success) {
        throw new StructuredAiError(
          'AI_SCHEMA_INVALID',
          'AI 返回的解析字段不完整，已拦截防止写入学习记录，请重试一次。',
          502
        );
      }

      const outputPhiCheck = checkAnalyzeMistakeOutputPrivacy(validated.data);
      if (outputPhiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: outputPhiCheck.reason,
        });
      }

      res.json({
        ...validated.data,
        verificationStatus: 'ai-unverified',
        ...(privacyWarning ? { privacyWarning } : {}),
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 2. Import Notes / Handout Images -> Batch FSRS Flashcards
  app.post('/api/ai/generate-cards', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = GenerateCardsRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        const missingPrivacyConfirm = reqCheck.error.issues.some((i) =>
          i.path.includes('privacyConfirmed')
        );
        return res.status(400).json({
          code: missingPrivacyConfirm ? 'PRIVACY_CONFIRMATION_REQUIRED' : 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '请先上传讲义文件，或粘贴网课笔记内容。',
        });
      }

      const { notes, fileBase64, fileMimeType, fileName, subjectHint, count } = reqCheck.data;
      let cleanedNotes = (notes ?? '').trim();
      const phiCheck = checkGenerateCardsPrivacy({ notes: cleanedNotes, fileName });
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      const isPdf =
        fileMimeType === 'application/pdf' ||
        Boolean(fileName && fileName.toLowerCase().endsWith('.pdf'));

      let privacyWarning: string | undefined;
      if (fileBase64 && isPdf) {
        // 100% local PDF text extraction & PHI scan BEFORE any external LLM call (both DeepSeek & Gemini)
        const extracted = await extractPdfText(fileBase64);
        const extractedPhiCheck = checkExtractedTextPrivacy(extracted);
        if (extractedPhiCheck.hasRisk) {
          return res.status(400).json({
            code: 'PHI_DETECTED',
            error: extractedPhiCheck.reason,
          });
        }
        cleanedNotes = [extracted, cleanedNotes].filter(Boolean).join('\n\n补充笔记：');
      } else if (fileBase64) {
        // Local image metadata + OCR pre-check BEFORE any external LLM call
        const imageScan = await scanImageLocally(fileBase64, fileMimeType);
        privacyWarning = imageScan.warning;
      }

      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const passImageInline = Boolean(fileBase64) && !isPdf;
      const passImageInlineToDeepSeek = passImageInline && p.textProvider === 'deepseek';

      const systemInstruction =
        '你是初级护师考试制卡专家，擅长将讲义提炼为高留存率的主动回忆闪卡与顺口溜口诀。严格返回合法 JSON 对象，数值与用药红线必须准确。';
      const prompt = `请将以下资料${passImageInline ? '（见附图讲义与补充文字）' : ''}提炼为 ${count} 张初级护师高频闪卡，严格返回如下 JSON 格式：
{
  "cards": [
    {
      "subject": "基础知识 / 相关专业知识 / 专业知识 / 专业实践能力 之一",
      "chapter": "所属章节",
      "front": "闪卡正面提问",
      "back": "闪卡背面精准答案与依据",
      "mnemonic": "记忆口诀",
      "linkNote": "四科串联一句话提示"
    }
  ]
}

${fileName ? `来源文件：${fileName}\n` : ''}${subjectHint ? `优先科目：${subjectHint}\n` : ''}${cleanedNotes ? `学习资料：\n${cleanedNotes.slice(0, 8000)}` : '请直接根据附图中的讲义/笔记内容提炼高频闪卡。'}`;

      let rawObj: unknown;
      if (p.textProvider === 'deepseek') {
        const raw = await invokeTextLlm({
          systemInstruction,
          userContent: prompt,
          imageBase64: passImageInlineToDeepSeek ? fileBase64 : undefined,
          imageMimeType: passImageInlineToDeepSeek ? fileMimeType : undefined,
          expectJson: true,
          maxTokens: 2560,
          signal: abortCtrl.signal,
        });
        rawObj = extractJsonFromLlmText(raw);
      } else {
        const ai = getGeminiClient();
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        // Never forward raw PDF bytes to Gemini; PDF text has already been locally extracted & scanned into cleanedNotes
        if (passImageInline && fileBase64) {
          parts.push({
            inlineData: {
              mimeType: fileMimeType || 'image/jpeg',
              data: fileBase64,
            },
          });
        }
        parts.push({ text: `${systemInstruction}\n\n${prompt}` });
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: { responseMimeType: 'application/json' },
        });
        rawObj = extractJsonFromLlmText(response.text ?? '{}');
      }

      const candidateObj = Array.isArray(rawObj) ? { cards: rawObj } : rawObj;
      const validated = GenerateCardsResponseSchema.safeParse(candidateObj);
      if (!validated.success) {
        throw new StructuredAiError(
          'AI_SCHEMA_INVALID',
          'AI 生成的闪卡结构不完整，已自动拦截，请重新生成一次。',
          502
        );
      }

      const outputPhiCheck = checkGeneratedCardsOutputPrivacy(validated.data.cards);
      if (outputPhiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: outputPhiCheck.reason,
        });
      }

      res.json({
        cards: validated.data.cards.map((c) => ({
          ...c,
          verificationStatus: 'ai-unverified',
        })),
        ...(privacyWarning ? { privacyWarning } : {}),
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 3. Socratic A3/A4 Case Study Preceptor
  app.post('/api/ai/case-tutor', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = CaseTutorRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        return res.status(400).json({
          code: 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '缺少病例背景或提问内容。',
        });
      }

      const phiCheck = checkCaseTutorPrivacy(reqCheck.data);
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      const { caseVignette, questionStem, options, correctOption, selectedOption, userMessage, history } =
        reqCheck.data;

      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const systemInstruction =
        '你是初级护师临床带教老师，采用简短的苏格拉底追问法帮助在职护士攻克 A3/A4 病例题。要求：1）控制在 100-160 字内，适合手机抽屉阅读；2）先点出 1-2 个最关键的异常指标或题眼，再用 1 个小问题引导思考；3）如果考生要求直接讲透，就给出清晰结论、排除干扰项理由和一句口诀。';

      const historyText = (history ?? [])
        .slice(-6)
        .map((m) => `${m.role === 'user' ? '考生' : '带教'}：${m.content}`)
        .join('\n');

      const prompt = [
        `【病例】${caseVignette}`,
        questionStem ? `【小题】${questionStem}` : '',
        options?.length ? `【选项】\n${options.join('\n')}` : '',
        selectedOption ? `【考生选了】${selectedOption}（正确为 ${correctOption ?? '未知'}）` : '',
        historyText ? `【此前对话】\n${historyText}` : '',
        `【考生提问】${userMessage}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (p.textProvider === 'deepseek') {
        const reply = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: false,
          maxTokens: 600,
          signal: abortCtrl.signal,
        });
        return res.json({ reply });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: { systemInstruction },
      });
      res.json({ reply: (response.text ?? '').trim() });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 4. Generate a New A3/A4 Case Vignette
  app.post('/api/ai/generate-case', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = GenerateCaseRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        return res.status(400).json({
          code: 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '请输入想专项练习的疾病主题。',
        });
      }

      const phiCheck = checkGenerateCasePrivacy(reqCheck.data);
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const systemInstruction =
        '你是初级护师命题专家，严格返回合法 JSON 对象，命制高度贴合真实机考风格的 A3/A4 病例串题。每题必须包含 4 个选项且 correctIndex 严格在 0-3 范围内。';
      const prompt = `围绕「${reqCheck.data.topic}」命制 1 套初级护师 A3/A4 共用题干病例（含 3 道递增单选题），严格按以下 JSON 格式返回：
{
  "title": "简明病例标题",
  "department": "科室，如 心内科病房",
  "subject": "专业知识 或 专业实践能力",
  "vignette": "100-160字临床病例描述",
  "vitals": [
    { "label": "指标名", "value": "数值含单位", "abnormal": true }
  ],
  "keyClues": ["题眼1", "题眼2", "题眼3"],
  "questions": [
    {
      "stem": "1. 问题题干？",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctIndex": 0,
      "socraticHint": "不剧透的题眼引导",
      "explanation": "精炼解析",
      "mnemonic": "记忆口诀"
    }
  ]
}`;

      let rawObj: unknown;
      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
          maxTokens: 2560,
          signal: abortCtrl.signal,
        });
        rawObj = extractJsonFromLlmText(raw);
      } else {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${systemInstruction}\n\n${prompt}`,
          config: { responseMimeType: 'application/json' },
        });
        rawObj = extractJsonFromLlmText(response.text ?? '{}');
      }

      const validated = GenerateCaseResponseSchema.safeParse(rawObj);
      if (!validated.success) {
        throw new StructuredAiError(
          'AI_SCHEMA_INVALID',
          'AI 命制的病例选项或答案索引校验未通过，已拦截，请重试一次。',
          502
        );
      }

      res.json(validated.data);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 5. Generate Commute Podcast Script
  app.post('/api/ai/generate-podcast-script', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = GeneratePodcastRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        return res.status(400).json({
          code: 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '请输入考点主题或粘贴讲义片段。',
        });
      }

      const phiCheck = checkPodcastScriptPrivacy(reqCheck.data);
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      const source = (reqCheck.data.notes || reqCheck.data.topic || '').trim();
      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const systemInstruction =
        '你是护理职称音频课程编剧，严格返回合法 JSON 对象，创作自然口语化的双人串讲播客（主播：林姐[带教护士长] 与 小周[备考护师]）。';
      const prompt = `请根据主题「${source.slice(0, 3000)}」创作 6-8 轮对话的 2 分钟耳边串讲播客，严格按以下 JSON 返回：
{
  "title": "播客标题",
  "subject": "基础知识 / 相关专业知识 / 专业知识 / 专业实践能力 之一",
  "durationLabel": "约2分10秒",
  "summary": "一句话核心收获",
  "keyTakeaways": ["必背要点1", "必背要点2", "必背要点3"],
  "lines": [
    { "speaker": "林姐", "text": "对话内容" },
    { "speaker": "小周", "text": "对话内容" }
  ]
}`;

      let rawObj: unknown;
      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
          maxTokens: 2048,
          signal: abortCtrl.signal,
        });
        rawObj = extractJsonFromLlmText(raw);
      } else {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${systemInstruction}\n\n${prompt}`,
          config: { responseMimeType: 'application/json' },
        });
        rawObj = extractJsonFromLlmText(response.text ?? '{}');
      }

      const validated = GeneratePodcastResponseSchema.safeParse(rawObj);
      if (!validated.success) {
        throw new StructuredAiError(
          'AI_SCHEMA_INVALID',
          'AI 生成的串讲脚本结构不完整，已拦截，请重试一次。',
          502
        );
      }

      res.json(validated.data);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 5b. Lightweight Course Companion: Draft a Structured KnowledgeEntry from Lesson Notes
  app.post('/api/ai/draft-knowledge', async (req, res) => {
    const abortCtrl = attachRequestAbort(req);
    try {
      const reqCheck = DraftKnowledgeEntryRequestSchema.safeParse(req.body);
      if (!reqCheck.success) {
        return res.status(400).json({
          code: 'INVALID_INPUT',
          error: reqCheck.error.issues[0]?.message || '请输入想整理的知识点或听课笔记。',
        });
      }

      const { topicOrNote, subjectHint, chapterHint } = reqCheck.data;
      const phiCheck = checkDraftKnowledgePrivacy({ topicOrNote, chapterHint });
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }
      const p = resolveProviders();
      if (p.textProvider === 'none') {
        throw new StructuredAiError('NO_AI_KEY', '尚未配置 DeepSeek 密钥。', 503);
      }

      const systemInstruction =
        '你是初级护师知识词典编委，负责把学员听课难记内容整理成简洁、准确、适合手机查阅与记忆的结构化词条草稿。严格返回合法 JSON 对象；若考试传统教材口径与现行临床指南存在差异，必须在 clinicalUpdate 中说明。';
      const prompt = `请将下面这条初级护师笔记或难记知识点整理为 1 条结构化词典草稿，严格返回以下 JSON：
{
  "title": "6-20字清晰词条名",
  "aliases": ["常用简称/药物/高频搜索词1", "关键词2"],
  "subject": "基础知识 / 相关专业知识 / 专业知识 / 专业实践能力 之一",
  "chapter": "系统 · 章节名",
  "summary": "1-2句核心理解（直接说清机制或红线）",
  "keyPoints": ["考试重点1（含准确数值或条件）", "考试重点2", "考试重点3"],
  "clinicalUpdate": "若现行临床指南与考试传统教材有差异则简述（无差异可省略）",
  "mnemonic": "1句顺口溜口诀",
  "comparisons": [
    {
      "versus": "概念A vs 概念B",
      "distinction": "一句话总结差异",
      "titleA": "概念A名称",
      "titleB": "概念B名称",
      "rows": [
        { "aspect": "比较维度1", "a": "A的具体表现/标准", "b": "B的具体表现/标准" },
        { "aspect": "比较维度2", "a": "A的处置/特点", "b": "B的处置/特点" }
      ]
    }
  ],
  "suggestedCloze": "把最易考的1-3个数值或关键词用 {{...}} 挖空的一句填空题"
}

${subjectHint ? `当前跟学科目：${subjectHint}\n` : ''}${chapterHint ? `当前跟学章节：${chapterHint}\n` : ''}学员记录内容：
${topicOrNote}`;

      let rawObj: unknown;
      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
          maxTokens: 1600,
          signal: abortCtrl.signal,
        });
        rawObj = extractJsonFromLlmText(raw);
      } else {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${systemInstruction}\n\n${prompt}`,
          config: { responseMimeType: 'application/json' },
        });
        rawObj = extractJsonFromLlmText(response.text ?? '{}');
      }

      const validated = DraftKnowledgeEntryResponseSchema.safeParse(rawObj);
      if (!validated.success) {
        throw new StructuredAiError(
          'AI_SCHEMA_INVALID',
          'AI 整理的词条结构不完整，已自动拦截，请补充关键描述后再试。',
          502
        );
      }

      res.json({
        ...validated.data,
        verificationStatus: 'ai-unverified',
      });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  // 6. Optional Cloud Dual-Speaker Podcast Audio Synthesis
  app.post('/api/ai/synthesize-podcast', async (req, res) => {
    try {
      const { lines } = req.body as {
        lines?: Array<{ speaker?: unknown; text?: unknown }>;
      };

      if (!Array.isArray(lines) || lines.length === 0) {
        return res.status(400).json({ code: 'INVALID_INPUT', error: '播客脚本为空，无法合成语音。' });
      }

      const normalizedLines = lines
        .filter(
          (line): line is { speaker: string; text: string } =>
            Boolean(line) &&
            typeof line.speaker === 'string' &&
            typeof line.text === 'string' &&
            Boolean(line.text.trim())
        )
        .slice(0, 12);

      if (normalizedLines.length === 0) {
        return res.status(400).json({ code: 'INVALID_INPUT', error: '播客脚本内容无效，无法合成语音。' });
      }

      const phiCheck = checkSynthesizePodcastPrivacy(normalizedLines);
      if (phiCheck.hasRisk) {
        return res.status(400).json({
          code: 'PHI_DETECTED',
          error: phiCheck.reason,
        });
      }

      const ttsAi = getTtsClient();
      const parts = normalizedLines.map((line) => {
        const isSenior = line.speaker.includes('林');
        const speakerKey = isSenior ? 'LinJie' : 'XiaoZhou';
        return {
          text: `${speakerKey}: ${line.text}`,
          speechMetadata: {
            speaker: speakerKey,
            style: isSenior
              ? 'Warm, reassuring senior head nurse speaking clear natural Mandarin Chinese'
              : 'Curious, relatable young nurse speaking natural conversational Mandarin Chinese',
          },
        };
      });

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [{ role: 'user', parts }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                { speaker: 'LinJie', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
                { speaker: 'XiaoZhou', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
              ],
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({
          code: 'UPSTREAM_EMPTY',
          error: '云端语音未返回音频，请先使用离线朗读模式。',
        });
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ code: formatted.code, error: formatted.message });
    }
  });

  return app;
}

export async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: !disableHmr,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const p = getProviders();
    const authEnabled = isAuthEnabled(getAuthConfig());
    console.log(
      `护小记 server running at http://localhost:${PORT} (text=${p.textProvider}, auth=${authEnabled ? 'invite-code' : 'open-dev'})`
    );
  });
}

const isDirectExecution =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
