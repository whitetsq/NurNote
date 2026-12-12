/**
 * Loads the build-time private bundled knowledge pack via Vite's virtual module.
 * Public builds (and Node unit tests outside Vite) cleanly resolve to `null`.
 */
export async function loadBundledKnowledgeRaw(): Promise<string | null> {
  try {
    const mod = await import('virtual:nurnote-bundled-knowledge');
    return typeof mod.BUNDLED_KNOWLEDGE_PACKAGE_RAW === 'string' &&
      mod.BUNDLED_KNOWLEDGE_PACKAGE_RAW.trim().length > 0
      ? mod.BUNDLED_KNOWLEDGE_PACKAGE_RAW
      : null;
  } catch {
    return null;
  }
}
