import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiUrl } from './apiClient';

test('resolveApiUrl keeps relative paths when baseUrl is empty', () => {
  assert.equal(resolveApiUrl('/api/ai/analyze-mistake', ''), '/api/ai/analyze-mistake');
  assert.equal(resolveApiUrl('api/health', undefined), '/api/health');
});

test('resolveApiUrl joins remote server URL cleanly without double slashes', () => {
  assert.equal(
    resolveApiUrl('/api/ai/case-tutor', 'https://nurnote.example.com/'),
    'https://nurnote.example.com/api/ai/case-tutor'
  );
  assert.equal(
    resolveApiUrl('/api/ai/generate-cards', 'http://1.2.3.4:3000///'),
    'http://1.2.3.4:3000/api/ai/generate-cards'
  );
});
