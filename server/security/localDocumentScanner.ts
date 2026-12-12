import fs from 'fs';
import { checkExtractedTextPrivacy, checkImagePrecheckPrivacy } from './privacyGuard.ts';

const MAX_DECODED_BYTES = 10 * 1024 * 1024; // 10 MB

export class LocalScanError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface LocalImageScanResult {
  ocrText: string;
  metadataText: string;
  ocrStatus: 'passed' | 'low-confidence' | 'unavailable';
  confidence?: number;
  warning?: string;
}

function decodeBase64Payload(raw: string, invalidCode: string, invalidMsg: string): Buffer {
  const cleaned = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const trimmed = cleaned.replace(/\s+/g, '');
  if (!trimmed || !/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new LocalScanError(invalidCode, invalidMsg, 400);
  }
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.length === 0 || buf.length > MAX_DECODED_BYTES) {
    throw new LocalScanError(
      invalidCode,
      buf.length === 0 ? invalidMsg : '上传文件体积超过 10MB 限制，请压缩或裁剪后再试。',
      400
    );
  }
  return buf;
}

function isSupportedImageBuffer(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return true;
  }
  // GIF87a / GIF89a
  if (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return true;
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts embedded text chunks from PNG (tEXt / iTXt) and JPEG (COM) headers locally
 * without any external dependencies or network requests.
 */
export function extractImageMetadataText(buf: Buffer): string {
  const parts: string[] = [];

  // PNG chunks: [4-byte length][4-byte type][data][4-byte CRC]
  if (
    buf.length > 16 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    let offset = 8;
    while (offset + 12 <= buf.length) {
      const len = buf.readUInt32BE(offset);
      const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
      const dataStart = offset + 8;
      const dataEnd = dataStart + len;
      if (dataEnd > buf.length) break;

      if (type === 'tEXt' || type === 'iTXt') {
        const chunkText = buf
          .subarray(dataStart, dataEnd)
          .toString('utf8')
          .replace(/\0+/g, ' ')
          .trim();
        if (chunkText) parts.push(chunkText);
      }
      if (type === 'IEND') break;
      offset = dataEnd + 4;
    }
  }

  // JPEG COM (0xFF 0xFE) comment segments
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= buf.length && buf[offset] === 0xff) {
      const marker = buf[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buf.length) break;
      if (marker === 0xfe) {
        const comment = buf
          .subarray(offset + 4, offset + 2 + segLen)
          .toString('utf8')
          .replace(/\0+/g, ' ')
          .trim();
        if (comment) parts.push(comment);
      }
      offset += 2 + segLen;
    }
  }

  return parts.join('\n').trim();
}

/**
 * Extracts text from a PDF 100% locally via `unpdf` (serverless PDF.js).
 * Never sends raw PDF bytes to any third-party AI service.
 * Fails closed on encrypted, malformed, or image-only scanned PDFs with no text layer.
 */
export async function extractLocalPdfText(pdfBase64: string): Promise<string> {
  const buf = decodeBase64Payload(
    pdfBase64,
    'INVALID_PDF',
    'PDF 文件内容无效或已损坏，本地无法解析，请重新导出后再试。'
  );

  const headerWindow = buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1');
  if (!headerWindow.includes('%PDF-')) {
    throw new LocalScanError(
      'INVALID_PDF',
      '上传的文件不是有效的 PDF 文档，本地无法完成隐私预检。',
      400
    );
  }

  let extracted = '';
  try {
    const { extractText } = await import('unpdf');
    const result = await extractText(new Uint8Array(buf), { mergePages: true });
    if (typeof result.text === 'string') {
      extracted = result.text.trim();
    } else if (Array.isArray(result.text)) {
      extracted = (result.text as string[]).join('\n').trim();
    }
  } catch {
    throw new LocalScanError(
      'INVALID_PDF',
      'PDF 文件已加密或格式不受支持，本地无法完成隐私预检，请换用未加密的文字版讲义 PDF。',
      400
    );
  }

  if (extracted.replace(/\s+/g, '').length < 4) {
    throw new LocalScanError(
      'PDF_NO_TEXT_LAYER',
      '未在该 PDF 中检测到可扫描的文字层（可能为图片扫描件）。为防止误传未脱敏患者资料，已停止上传外部 AI，请改用文字粘贴或裁剪单道脱敏题目图片。',
      400
    );
  }

  // Enforce local privacy check right here so callers cannot bypass it
  const phiCheck = checkExtractedTextPrivacy(extracted);
  if (phiCheck.hasRisk) {
    throw new LocalScanError(
      'PHI_DETECTED',
      phiCheck.reason || '检测到疑似真实患者隐私信息，已在发送给外部 AI 前拦截。',
      400
    );
  }

  return extracted;
}

async function runLocalTesseractOcr(
  imageBuffer: Buffer,
  timeoutMs: number
): Promise<{ text: string; confidence: number }> {
  const cacheDir = process.env.OCR_CACHE_DIR || '/tmp/nurnote-tessdata';
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
  } catch {
    // Ignore directory creation failure; tesseract.js will fall back to memory
  }

  const langs = (process.env.OCR_LANGS || 'chi_sim+eng').trim() || 'eng';
  const { createWorker } = await import('tesseract.js');
  const handle: { worker: Awaited<ReturnType<typeof createWorker>> | null } = { worker: null };
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const runPromise = (async () => {
      const w = await createWorker(langs, 1, {
        cachePath: cacheDir,
        logger: () => undefined,
      });
      handle.worker = w;
      const res = await w.recognize(imageBuffer);
      return {
        text: (res.data.text ?? '').trim(),
        confidence: typeof res.data.confidence === 'number' ? res.data.confidence : 0,
      };
    })();

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('OCR_TIMEOUT')), timeoutMs);
    });

    return await Promise.race([runPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (handle.worker) {
      await handle.worker.terminate().catch(() => undefined);
    }
  }
}

export interface LocalImageScannerOptions {
  ocrRunner?: (imageBuffer: Buffer) => Promise<{ text: string; confidence: number }>;
  strictOcr?: boolean;
  timeoutMs?: number;
}

/**
 * Runs local pre-upload privacy checks on an image BEFORE it is ever sent to an external vision LLM:
 * 1. Validates magic bytes & size.
 * 2. Scans embedded PNG/JPEG metadata text immediately.
 * 3. Runs local WASM OCR (`tesseract.js`) to detect patient identifiers in printed text.
 * 4. Throws `PHI_DETECTED` (HTTP 400) before any external AI call if identifiers are found.
 * 5. Surfaces an explicit risk warning (or fails closed when `IMAGE_OCR_STRICT=true`) if the
 *    image cannot be reliably OCR-scanned (e.g., blurry/handwritten scan).
 */
export async function scanImageLocallyForPrivacy(
  imageBase64: string,
  _imageMimeType?: string,
  options: LocalImageScannerOptions = {}
): Promise<LocalImageScanResult> {
  const buf = decodeBase64Payload(
    imageBase64,
    'INVALID_IMAGE',
    '图片文件内容无效或已损坏，请重新拍照或选择清晰图片。'
  );

  if (!isSupportedImageBuffer(buf)) {
    throw new LocalScanError(
      'INVALID_IMAGE',
      '仅支持常见图片格式（JPG/PNG/WebP/GIF），请检查文件后重试。',
      400
    );
  }

  const metadataText = extractImageMetadataText(buf);
  if (metadataText) {
    const metaRisk = checkImagePrecheckPrivacy(metadataText);
    if (metaRisk.hasRisk) {
      throw new LocalScanError(
        'PHI_DETECTED',
        metaRisk.reason || '图片元数据中检测到疑似真实患者隐私信息，已拦截并未上传外部 AI。',
        400
      );
    }
  }

  const strictOcr = options.strictOcr ?? process.env.IMAGE_OCR_STRICT === 'true';
  const timeoutMs = options.timeoutMs ?? Math.max(2000, Number(process.env.IMAGE_OCR_TIMEOUT_MS || 12_000));
  const runner =
    options.ocrRunner ?? ((imgBuf: Buffer) => runLocalTesseractOcr(imgBuf, timeoutMs));

  let ocrText = '';
  let confidence = 0;
  let ocrUnavailable = false;

  try {
    const ocrResult = await runner(buf);
    ocrText = (ocrResult.text ?? '').trim();
    confidence = typeof ocrResult.confidence === 'number' ? ocrResult.confidence : 0;
  } catch {
    ocrUnavailable = true;
  }

  if (ocrText) {
    const ocrRisk = checkImagePrecheckPrivacy(ocrText);
    if (ocrRisk.hasRisk) {
      throw new LocalScanError(
        'PHI_DETECTED',
        ocrRisk.reason || '图片本地 OCR 预检检测到疑似真实患者隐私信息，已拦截并未上传外部 AI。',
        400
      );
    }
  }

  const unreliable = ocrUnavailable || ocrText.replace(/\s+/g, '').length < 4 || confidence < 45;
  if (unreliable) {
    if (strictOcr) {
      throw new LocalScanError(
        'IMAGE_OCR_UNVERIFIABLE',
        '本地 OCR 未能可靠识别该图片中的全部文字（可能为模糊或手写扫描件）。严格隐私模式下已停止上传外部 AI，请改用文字粘贴。',
        400
      );
    }
    return {
      ocrText,
      metadataText,
      ocrStatus: ocrUnavailable ? 'unavailable' : 'low-confidence',
      confidence,
      warning:
        '本地 OCR 未能可靠识别该图片中的全部文字（如手写、倾斜或模糊扫描件），自动预检无法保证 100% 检出，请务必人工确认图片不含真实患者姓名、住院号、床号或联系方式。',
    };
  }

  return {
    ocrText,
    metadataText,
    ocrStatus: 'passed',
    confidence,
  };
}
