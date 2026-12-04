import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { extractJsonFromLlmText, resolveAiProviders } from './src/utils/aiProvider';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const VALID_SUBJECTS = ['基础知识', '相关专业知识', '专业知识', '专业实践能力'] as const;

function getProviders() {
  return resolveAiProviders({
    deepseekApiKey: process.env.DEEPSEEK_API_KEY,
    deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL,
    deepseekModel: process.env.DEEPSEEK_MODEL,
    visionApiKey: process.env.VISION_API_KEY,
    visionBaseUrl: process.env.VISION_BASE_URL,
    visionModel: process.env.VISION_MODEL,
    geminiApiKey: process.env.GEMINI_API_KEY,
  });
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('NO_AI_KEY');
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
    throw new Error('TTS_NOT_CONFIGURED');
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
}): Promise<string> {
  const p = getProviders();
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) throw new Error('NO_AI_KEY');

  const endpoint = `${p.deepseekBaseUrl}/chat/completions`;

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

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: p.deepseekModel,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: userMessageContent },
      ],
      ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek API 请求失败 (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('DeepSeek 未返回有效内容，请稍后重试。');
  }
  return content;
}

async function extractTextFromImageViaDomesticVision(
  imageBase64: string,
  imageMimeType: string,
  instruction: string
): Promise<string> {
  const p = getProviders();
  const apiKey = process.env.VISION_API_KEY?.trim();
  if (!apiKey) throw new Error('VISION_NOT_CONFIGURED');

  const res = await fetch(`${p.visionBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: p.visionModel,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBase64}`,
              },
            },
            {
              type: 'text',
              text: instruction,
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`视觉识图模型请求失败 (${res.status}): ${errText.slice(0, 160)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return (data.choices?.[0]?.message?.content ?? '').trim();
}

async function extractTextFromImageOrPdf(
  fileBase64: string,
  fileMimeType: string,
  instruction: string
): Promise<string> {
  const p = getProviders();
  const isPdf = fileMimeType === 'application/pdf';

  if (!isPdf && p.visionProvider === 'domestic-vision') {
    return extractTextFromImageViaDomesticVision(fileBase64, fileMimeType, instruction);
  }

  if (!isPdf && p.visionProvider === 'deepseek') {
    return callDeepSeekChat({
      systemInstruction: '你是高精度医学考试识图助手，请完整提取图片中的题干、选项、检验数值与考点，不要遗漏数字和单位。',
      userContent: instruction,
      imageBase64: fileBase64,
      imageMimeType: fileMimeType || 'image/jpeg',
      expectJson: false,
    });
  }

  if (p.visionProvider === 'gemini' || (isPdf && process.env.GEMINI_API_KEY)) {
    const ai = getGeminiClient();
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: fileMimeType || 'image/jpeg',
              data: fileBase64,
            },
          },
          { text: instruction },
        ],
      },
    });
    return (res.text ?? '').trim();
  }

  throw new Error(isPdf ? 'PDF_VISION_NOT_CONFIGURED' : 'VISION_NOT_CONFIGURED');
}

function formatAiError(error: unknown): { status: number; message: string } {
  if (error instanceof Error) {
    if (error.message === 'NO_AI_KEY') {
      return {
        status: 503,
        message: '尚未配置 AI 密钥，请在 Settings > Secrets 中填入 DEEPSEEK_API_KEY 后使用。',
      };
    }
    if (error.message === 'VISION_NOT_CONFIGURED') {
      return {
        status: 400,
        message:
          '当前已启用 DeepSeek 纯文本引擎，暂未配置国内视觉识图接口（VISION_API_KEY）。你可以直接用手机相册长按图片复制文字粘贴进来拆解，或在 Secrets 中配置通义千问/豆包视觉接口。',
      };
    }
    if (error.message === 'PDF_VISION_NOT_CONFIGURED') {
      return {
        status: 400,
        message:
          '当前纯 DeepSeek 模式暂不支持直接解析二进制 PDF，请上传 TXT/Markdown 笔记或复制讲义文字粘贴后一键制卡。',
      };
    }
    if (error.message === 'TTS_NOT_CONFIGURED') {
      return {
        status: 400,
        message: '当前未启用云端语音合成服务，请直接点击「离线朗读」使用手机内置语音听学。',
      };
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'AI 请求达到当前配额上限，请稍后再试。',
    };
  }
  if (msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API 密钥无效或无权限，请在 Settings > Secrets 面板核对密钥。',
    };
  }
  return {
    status: 500,
    message: `AI 服务暂时不可用：${msg.slice(0, 180)}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    const p = getProviders();
    res.json({
      ok: true,
      textProvider: p.textProvider,
      visionProvider: p.visionProvider,
      ttsProvider: p.ttsProvider,
      textModel: p.textProvider === 'deepseek' ? p.deepseekModel : p.textProvider === 'gemini' ? 'gemini-4-hydrogen' : 'none',
      hasApiKey: p.textProvider !== 'none',
    });
  });

  // 1. Snap-to-Solve: Analyze any question photo or pasted stem (no need to be a mistake!)
  app.post('/api/ai/analyze-mistake', async (req, res) => {
    try {
      const { text, imageBase64, imageMimeType } = req.body as {
        text?: string;
        imageBase64?: string;
        imageMimeType?: string;
      };

      let cleanedText = (text ?? '').trim();
      if (!cleanedText && !imageBase64) {
        return res.status(400).json({ error: '请先拍一张题目照片，或直接粘贴题干文字。' });
      }

      const p = getProviders();
      if (p.textProvider === 'none') {
        throw new Error('NO_AI_KEY');
      }

      // If an external domestic vision model is explicitly configured, extract text first;
      // if DeepSeek V4.1 Flash handles both text + vision natively, pass the image inline in 1 call!
      const passImageInlineToDeepSeek =
        Boolean(imageBase64) && p.textProvider === 'deepseek' && p.visionProvider === 'deepseek';

      if (imageBase64 && !passImageInlineToDeepSeek && p.textProvider === 'deepseek') {
        const ocrText = await extractTextFromImageOrPdf(
          imageBase64,
          imageMimeType || 'image/jpeg',
          '请完整、准确地识别这张护理考试题目图片中的全部题干文字、选项和检验数值，不要遗漏数字和单位，直接输出纯文本。'
        );
        cleanedText = [ocrText, cleanedText].filter(Boolean).join('\n\n用户补充：');
      }

      const systemInstruction =
        '你是中国卫生专业技术资格考试（初级护师·护理学初级师 203）金牌带教老师。请严格返回合法 JSON 对象，字段必须完整且医学表述严谨，紧扣卫健委最新考纲。';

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

      let parsed: Record<string, unknown>;

      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: jsonPrompt,
          imageBase64: passImageInlineToDeepSeek ? imageBase64 : undefined,
          imageMimeType: passImageInlineToDeepSeek ? imageMimeType : undefined,
          expectJson: true,
        });
        parsed = extractJsonFromLlmText<Record<string, unknown>>(raw);
      } else {
        // Gemini fallback (supports direct multimodal image + prompt)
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
        parsed = extractJsonFromLlmText<Record<string, unknown>>(response.text ?? '{}');
      }

      if (!VALID_SUBJECTS.includes(parsed.subject as (typeof VALID_SUBJECTS)[number])) {
        parsed.subject = '专业知识';
      }
      res.json(parsed);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Import Notes / PDF Handouts -> Batch FSRS Flashcards
  app.post('/api/ai/generate-cards', async (req, res) => {
    try {
      const { notes, fileBase64, fileMimeType, fileName, subjectHint, count } = req.body as {
        notes?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
        subjectHint?: string;
        count?: number;
      };
      let cleanedNotes = (notes ?? '').trim();
      if (!cleanedNotes && !fileBase64) {
        return res.status(400).json({ error: '请先上传讲义文件，或粘贴网课笔记内容。' });
      }
      const targetCount = Math.min(Math.max(Number(count) || 5, 2), 8);
      const p = getProviders();
      if (p.textProvider === 'none') {
        throw new Error('NO_AI_KEY');
      }

      if (fileBase64 && (p.textProvider === 'deepseek' || p.visionProvider === 'domestic-vision')) {
        const extracted = await extractTextFromImageOrPdf(
          fileBase64,
          fileMimeType || 'application/pdf',
          '请提取这份护师备考讲义中的所有核心医学考点、数值、鉴别要点和护理措施，输出清晰的纯文本摘要。'
        );
        cleanedNotes = [extracted, cleanedNotes].filter(Boolean).join('\n\n补充笔记：');
      }

      const systemInstruction =
        '你是初级护师考试制卡专家，擅长将讲义提炼为高留存率的主动回忆闪卡与顺口溜口诀。严格返回合法 JSON 对象。';
      const prompt = `请将以下资料提炼为 ${targetCount} 张初级护师高频闪卡，严格返回如下 JSON 格式：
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

${fileName ? `来源文件：${fileName}\n` : ''}${subjectHint ? `优先科目：${subjectHint}\n` : ''}学习资料：
${cleanedNotes.slice(0, 8000)}`;

      let cardsRaw: Array<Record<string, unknown>> = [];
      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
        });
        const obj = extractJsonFromLlmText<{ cards?: Array<Record<string, unknown>> }>(raw);
        cardsRaw = Array.isArray(obj.cards) ? obj.cards : [];
      } else {
        const ai = getGeminiClient();
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (fileBase64) {
          parts.push({
            inlineData: {
              mimeType: fileMimeType || 'application/pdf',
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
        const obj = extractJsonFromLlmText<{ cards?: Array<Record<string, unknown>> }>(
          response.text ?? '{}'
        );
        cardsRaw = Array.isArray(obj) ? obj : Array.isArray(obj.cards) ? obj.cards : [];
      }

      const normalized = cardsRaw.map((c) => ({
        ...c,
        subject: VALID_SUBJECTS.includes(c.subject as (typeof VALID_SUBJECTS)[number])
          ? c.subject
          : '专业知识',
      }));
      res.json({ cards: normalized });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Socratic A3/A4 Case Study Preceptor (On-demand Bottom Sheet)
  app.post('/api/ai/case-tutor', async (req, res) => {
    try {
      const { caseVignette, questionStem, options, correctOption, selectedOption, userMessage, history } =
        req.body as {
          caseVignette?: string;
          questionStem?: string;
          options?: string[];
          correctOption?: string;
          selectedOption?: string;
          userMessage?: string;
          history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        };

      if (!caseVignette || !userMessage?.trim()) {
        return res.status(400).json({ error: '缺少病例背景或提问内容。' });
      }

      const p = getProviders();
      if (p.textProvider === 'none') throw new Error('NO_AI_KEY');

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
        `【考生提问】${userMessage.trim()}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      if (p.textProvider === 'deepseek') {
        const reply = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: false,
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
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Generate a New A3/A4 Case Vignette
  app.post('/api/ai/generate-case', async (req, res) => {
    try {
      const { topic } = req.body as { topic?: string };
      const cleanedTopic = (topic ?? '').trim();
      if (!cleanedTopic) {
        return res.status(400).json({ error: '请输入想要特训的疾病主题（如：急性心梗、小儿肺炎）。' });
      }

      const p = getProviders();
      if (p.textProvider === 'none') throw new Error('NO_AI_KEY');

      const systemInstruction =
        '你是初级护师命题专家，严格返回合法 JSON 对象，命制高度贴合真实机考风格的 A3/A4 病例串题。';
      const prompt = `围绕「${cleanedTopic}」命制 1 套初级护师 A3/A4 共用题干病例（含 3 道递增单选题），严格按以下 JSON 格式返回：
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

      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
        });
        return res.json(extractJsonFromLlmText(raw));
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `${systemInstruction}\n\n${prompt}`,
        config: { responseMimeType: 'application/json' },
      });
      res.json(extractJsonFromLlmText(response.text ?? '{}'));
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Generate Commute Podcast Script
  app.post('/api/ai/generate-podcast-script', async (req, res) => {
    try {
      const { topic, notes } = req.body as { topic?: string; notes?: string };
      const source = (notes || topic || '').trim();
      if (!source) {
        return res.status(400).json({ error: '请输入考点主题或粘贴讲义片段。' });
      }

      const p = getProviders();
      if (p.textProvider === 'none') throw new Error('NO_AI_KEY');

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

      let script: Record<string, unknown>;
      if (p.textProvider === 'deepseek') {
        const raw = await callDeepSeekChat({
          systemInstruction,
          userContent: prompt,
          expectJson: true,
        });
        script = extractJsonFromLlmText<Record<string, unknown>>(raw);
      } else {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${systemInstruction}\n\n${prompt}`,
          config: { responseMimeType: 'application/json' },
        });
        script = extractJsonFromLlmText<Record<string, unknown>>(response.text ?? '{}');
      }

      if (!VALID_SUBJECTS.includes(script.subject as (typeof VALID_SUBJECTS)[number])) {
        script.subject = '专业知识';
      }
      res.json(script);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Optional Cloud Dual-Speaker Podcast Audio Synthesis (Gemini TTS when available)
  app.post('/api/ai/synthesize-podcast', async (req, res) => {
    try {
      const { lines } = req.body as {
        lines?: Array<{ speaker: string; text: string }>;
      };

      if (!Array.isArray(lines) || lines.length === 0) {
        return res.status(400).json({ error: '播客脚本为空，无法合成语音。' });
      }

      const ttsAi = getTtsClient();
      const parts = lines.slice(0, 12).map((line) => {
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
        return res.status(502).json({ error: '云端语音未返回音频，请先使用离线朗读模式。' });
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    const p = getProviders();
    console.log(
      `护小记 server running at http://localhost:${PORT} (text=${p.textProvider}, vision=${p.visionProvider})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
