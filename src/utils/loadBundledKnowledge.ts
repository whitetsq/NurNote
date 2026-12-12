export async function loadBundledKnowledgeRaw(): Promise<string | null> {
  const { BUNDLED_KNOWLEDGE_PACKAGE_RAW: raw } = await import('virtual:nurnote-bundled-knowledge');
  if (raw === null) return null;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('内置知识库为空');
  return raw;
}
