import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractImageMetadataText,
  extractLocalPdfText,
  LocalScanError,
  scanImageLocallyForPrivacy,
} from './localDocumentScanner';

/**
 * Generates a valid minimal PDF 1.4 binary containing the given ASCII text lines
 * (or an empty page stream when `text` is empty, simulating an image-only scan).
 */
export function buildMinimalTestPdfBase64(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  const stream = text ? `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET` : '';

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, 'latin1').toString('base64');
}

/**
 * Generates a minimal valid 1x1 PNG buffer with an optional tEXt metadata chunk.
 */
export function buildMinimalTestPngBase64(metaKey?: string, metaValue?: string): string {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4); // zero placeholder sufficient for header/metadata parser
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const ihdrData = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const chunks = [signature, makeChunk('IHDR', ihdrData)];
  if (metaKey && metaValue) {
    chunks.push(makeChunk('tEXt', Buffer.from(`${metaKey}\0${metaValue}`, 'utf8')));
  }
  chunks.push(makeChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks).toString('base64');
}

test('extractLocalPdfText parses real PDF locally, blocks PHI, and fails closed on scanned/empty PDFs', async () => {
  // 1. Clean nursing handout PDF parses locally
  const cleanPdf = buildMinimalTestPdfBase64('Acute pancreatitis serum amylase rises in 6-12 hours');
  const extracted = await extractLocalPdfText(cleanPdf);
  assert.match(extracted, /Acute pancreatitis/i);

  // 2. Real PDF containing patient phone / ID number is blocked locally BEFORE any external AI call
  const phiPdf = buildMinimalTestPdfBase64('Patient phone 138-1234-5678 ID 310101199001011234');
  await assert.rejects(
    () => extractLocalPdfText(phiPdf),
    (err: unknown) => err instanceof LocalScanError && err.code === 'PHI_DETECTED'
  );

  // 3. Empty/image-only scanned PDF fails closed with PDF_NO_TEXT_LAYER
  const emptyPdf = buildMinimalTestPdfBase64('');
  await assert.rejects(
    () => extractLocalPdfText(emptyPdf),
    (err: unknown) => err instanceof LocalScanError && err.code === 'PDF_NO_TEXT_LAYER'
  );

  // 4. Non-PDF garbage bytes rejected with INVALID_PDF
  await assert.rejects(
    () => extractLocalPdfText(Buffer.from('not a pdf document').toString('base64')),
    (err: unknown) => err instanceof LocalScanError && err.code === 'INVALID_PDF'
  );
});

test('scanImageLocallyForPrivacy checks embedded metadata, runs local OCR, and enforces strict/warn modes', async () => {
  // 1. PNG embedded tEXt metadata containing PHI is blocked BEFORE OCR even runs
  const phiMetaPng = buildMinimalTestPngBase64('Comment', '患者姓名：张伟 138-1234-5678');
  assert.match(extractImageMetadataText(Buffer.from(phiMetaPng, 'base64')), /张伟/);

  let ocrCalled = 0;
  await assert.rejects(
    () =>
      scanImageLocallyForPrivacy(phiMetaPng, 'image/png', {
        ocrRunner: async () => {
          ocrCalled += 1;
          return { text: 'clean', confidence: 95 };
        },
      }),
    (err: unknown) => err instanceof LocalScanError && err.code === 'PHI_DETECTED'
  );
  assert.equal(ocrCalled, 0, 'OCR should not run if metadata already tripped PHI check');

  // 2. Clean PNG whose local OCR detects PHI is blocked with PHI_DETECTED
  const cleanPng = buildMinimalTestPngBase64();
  await assert.rejects(
    () =>
      scanImageLocallyForPrivacy(cleanPng, 'image/png', {
        ocrRunner: async () => ({
          text: '住院号：2026041208 急性胰腺炎护理',
          confidence: 88,
        }),
      }),
    (err: unknown) => err instanceof LocalScanError && err.code === 'PHI_DETECTED'
  );

  // 3. Clean PNG with clear clean OCR passes cleanly with no warning
  const passed = await scanImageLocallyForPrivacy(cleanPng, 'image/png', {
    ocrRunner: async () => ({
      text: '急性左心衰典型表现为粉红色泡沫痰，首选端坐位双腿下垂',
      confidence: 92,
    }),
  });
  assert.equal(passed.ocrStatus, 'passed');
  assert.equal(passed.warning, undefined);

  // 4. Unreliable OCR surfaces explicit warning by default, and fails closed when strictOcr=true
  const warned = await scanImageLocallyForPrivacy(cleanPng, 'image/png', {
    ocrRunner: async () => ({ text: '', confidence: 12 }),
    strictOcr: false,
  });
  assert.equal(warned.ocrStatus, 'low-confidence');
  assert.ok(warned.warning && warned.warning.includes('本地 OCR'));

  await assert.rejects(
    () =>
      scanImageLocallyForPrivacy(cleanPng, 'image/png', {
        ocrRunner: async () => ({ text: '', confidence: 12 }),
        strictOcr: true,
      }),
    (err: unknown) => err instanceof LocalScanError && err.code === 'IMAGE_OCR_UNVERIFIABLE'
  );
});
