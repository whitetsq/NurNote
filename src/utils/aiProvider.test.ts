import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJsonFromLlmText, resolveAiProviders } from './aiProvider';

test('resolveAiProviders uses DeepSeek V4.1 Flash (deepseek-flash) for both text and native vision', () => {
  const resolved = resolveAiProviders({
    deepseekApiKey: 'sk-ds-only',
    deepseekBaseUrl: 'https://api.deepseek.com/',
  });
  assert.equal(resolved.textProvider, 'deepseek');
  assert.equal(resolved.visionProvider, 'deepseek');
  assert.equal(resolved.ttsProvider, 'browser-only');
  assert.equal(resolved.deepseekBaseUrl, 'https://api.deepseek.com');
  assert.equal(resolved.deepseekModel, 'deepseek-flash');
});

test('resolveAiProviders respects explicit domestic VISION_API_KEY override', () => {
  const resolved = resolveAiProviders({
    deepseekApiKey: 'sk-ds-test',
    visionApiKey: 'sk-qwen-test',
    geminiApiKey: 'gm-test',
  });
  assert.equal(resolved.textProvider, 'deepseek');
  assert.equal(resolved.visionProvider, 'domestic-vision');
  assert.equal(resolved.deepseekModel, 'deepseek-flash');
  assert.equal(resolved.visionModel, 'qwen-vl-max');
});

test('resolveAiProviders falls back cleanly to Gemini when DeepSeek is unset', () => {
  const resolved = resolveAiProviders({ geminiApiKey: 'gm-only' });
  assert.equal(resolved.textProvider, 'gemini');
  assert.equal(resolved.visionProvider, 'gemini');
  assert.equal(resolved.ttsProvider, 'gemini');
});

test('extractJsonFromLlmText parses plain JSON and markdown-fenced JSON', () => {
  const plain = extractJsonFromLlmText<{ ok: boolean }>('{"ok": true}');
  assert.equal(plain.ok, true);

  const fenced = extractJsonFromLlmText<{ title: string }>(
    '```json\n{"title": "洋地黄中毒"}\n```'
  );
  assert.equal(fenced.title, '洋地黄中毒');

  const wrapped = extractJsonFromLlmText<{ items: number[] }>(
    '以下是结果：\n{"items": [1, 2, 3]}\n希望有帮助。'
  );
  assert.deepEqual(wrapped.items, [1, 2, 3]);
});
