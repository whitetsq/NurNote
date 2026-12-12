import {
  comparePackageVersionOrder,
  derivePackageSeries,
  mergeExternalKnowledgePackage,
  parseExternalKnowledgePackage,
  type ExternalPackageMergeSummary,
} from './externalKnowledge';
import type { PersistedState } from './studyMigration';

export type BundledKnowledgeBootstrapStatus =
  | 'none'
  | 'initialized'
  | 'upgraded'
  | 'up-to-date'
  | 'newer-installed'
  | 'error';

export interface BundledKnowledgeBootstrapResult {
  changed: boolean;
  status: BundledKnowledgeBootstrapStatus;
  nextState: PersistedState;
  summary?: ExternalPackageMergeSummary;
  error?: string;
}

/**
 * Pure, deterministic bootstrapper for the built-in private trial knowledge pack.
 *
 * Reuses the exact same canonical SHA-256 verification, Zod schema validation,
 * revision monotonicity check, and incremental merge pipeline as manual JSON imports:
 * - First launch: auto-initializes all built-in facts, cards, and sources.
 * - Subsequent launches with the same pack: idempotent no-op (`up-to-date`).
 * - App upgrade with a newer built-in pack: incrementally merges new/revised cards while
 *   strictly preserving user FSRS history, stars, pauses, and submitted feedback.
 * - User already manually imported a newer pack in Advanced Settings: silently skips
 *   (`newer-installed`) and never downgrades or overwrites user data.
 */
export function applyBundledKnowledgePackage(
  currentState: PersistedState,
  rawPackJson: string | null | undefined,
  now: Date = new Date()
): BundledKnowledgeBootstrapResult {
  if (!rawPackJson || !rawPackJson.trim()) {
    return {
      changed: false,
      status: 'none',
      nextState: currentState,
    };
  }

  const parsed = parseExternalKnowledgePackage(rawPackJson);
  if (!parsed.ok) {
    return {
      changed: false,
      status: 'error',
      nextState: currentState,
      error: parsed.error,
    };
  }

  const hadExistingPackages = (currentState.externalKnowledge?.packages?.length ?? 0) > 0;
  const merged = mergeExternalKnowledgePackage(
    currentState.cards,
    currentState.externalKnowledge,
    parsed.data,
    now,
    {
      verifiedSha256: parsed.computedSha256,
      integrityNote: parsed.integrityNote,
      activeSession: currentState.activeSession ?? null,
      installedFrom: 'bundled',
    }
  );

  if (!merged.ok) {
    const incoming = parsed.data;
    const series = derivePackageSeries(incoming.package_id, incoming.package_series, incoming.package_family);
    const latest = currentState.externalKnowledge?.packages.find(p =>
      derivePackageSeries(p.package_id, p.package_series, p.package_family) === series);
    if (merged.code === 'VERSION_DOWNGRADE' && latest &&
        comparePackageVersionOrder(incoming, latest, parsed.computedSha256) < 0) {
      return {
        changed: false,
        status: 'newer-installed',
        nextState: currentState,
      };
    }
    return {
      changed: false,
      status: 'error',
      nextState: currentState,
      error: merged.error,
    };
  }

  if (merged.summary.idempotent) {
    return {
      changed: false,
      status: 'up-to-date',
      nextState: currentState,
      summary: merged.summary,
    };
  }

  return {
    changed: true,
    status: hadExistingPackages ? 'upgraded' : 'initialized',
    nextState: {
      ...currentState,
      cards: merged.nextCards,
      externalKnowledge: merged.nextExternalKnowledge,
      activeSession: merged.nextActiveSession,
    },
    summary: merged.summary,
  };
}
