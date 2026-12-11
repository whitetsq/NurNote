import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  ExternalLink,
  Flag,
  Layers,
  Loader2,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type {
  ExternalPackageImportResult,
  FeedbackSubmitResult,
} from '../hooks/useStudyStore';
import type {
  ExternalKnowledgeStore,
  StudyFlashcard,
} from '../types/study';
import {
  buildExternalTaxonomy,
  formatExamAlignmentLabel,
  formatLifecycleStatusLabel,
  formatReleaseStatusLabel,
  formatReviewStatusLabel,
  getControlledKnowledgePackUrl,
  getExternalUpstreamCardId,
  getRelatedExternalKnowledge,
  isCardRevoked,
  isProductionReleaseBlocked,
  type ExternalCandidatePointGroup,
} from '../utils/externalKnowledge';
import { SHA256_INTEGRITY_DISCLAIMER } from '../utils/canonicalSha256';
import { isCardDue } from '../utils/fsrsEngine';
import {
  formatStorageBytes,
  MAX_EXTERNAL_IMPORT_BYTES,
  type StorageUsageSnapshot,
} from '../utils/studyStorage';
import { KnowledgeFeedbackModal, triggerJsonDownload } from './KnowledgeFeedbackModal';

interface ExternalKnowledgeExplorerProps {
  externalKnowledge: ExternalKnowledgeStore;
  cards: StudyFlashcard[];
  storageUsage?: StorageUsageSnapshot;
  initialCandidateId?: string | null;
  onImportExternalJson: (
    rawText: string
  ) => ExternalPackageImportResult | Promise<ExternalPackageImportResult>;
  onSetCardSuspended: (cardId: string, suspended: boolean, reason?: string) => void;
  onSubmitFeedback: (input: {
    cardId: string;
    category: string;
    comment: string;
    pauseCard: boolean;
  }) => FeedbackSubmitResult;
  onExportFeedbackJson: (cardIdFilter?: string) => string;
  onStartExternalReview: (options?: {
    section?: string;
    candidateId?: string;
    deckMode?: 'due' | 'all' | 'suspended';
  }) => void;
}

export const ExternalKnowledgeExplorer: React.FC<ExternalKnowledgeExplorerProps> = ({
  externalKnowledge,
  cards,
  storageUsage,
  initialCandidateId = null,
  onImportExternalJson,
  onSetCardSuspended,
  onSubmitFeedback,
  onExportFeedbackJson,
  onStartExternalReview,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const controlledPackUrl = getControlledKnowledgePackUrl();
  const [importingSample, setImportingSample] = useState(false);
  const [importBanner, setImportBanner] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [query, setQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<string>('全部学科');
  const [chapterFilter, setChapterFilter] = useState<string>('全部章节');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'due' | 'relearn' | 'suspended' | 'revoked'
  >('all');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(
    initialCandidateId
  );
  const [mobileShowDetail, setMobileShowDetail] = useState(Boolean(initialCandidateId));
  const [feedbackCard, setFeedbackCard] = useState<StudyFlashcard | null>(null);
  const [expandedDiffs, setExpandedDiffs] = useState<Record<string, boolean>>({});

  const now = new Date();
  const externalCards = useMemo(
    () => cards.filter((c) => c.source === 'external-pack'),
    [cards]
  );
  const revokedExternalCards = useMemo(
    () => externalCards.filter((c) => isCardRevoked(c)),
    [externalCards]
  );
  const suspendedExternalCards = useMemo(
    () => externalCards.filter((c) => c.suspended && !isCardRevoked(c)),
    [externalCards]
  );
  const relearnExternalCards = useMemo(
    () =>
      externalCards.filter(
        (c) => !c.suspended && !isCardRevoked(c) && Boolean(c.externalMeta?.needsRelearn)
      ),
    [externalCards]
  );
  const dueExternalCount = useMemo(
    () => externalCards.filter((c) => isCardDue(c, now)).length,
    [externalCards, now]
  );

  const taxonomy = useMemo(
    () => buildExternalTaxonomy(externalKnowledge.facts, externalCards, now),
    [externalKnowledge.facts, externalCards, now]
  );

  const latestPackage = externalKnowledge.packages[0] ?? null;
  const totalFacts = Object.keys(externalKnowledge.facts).length;
  const totalSources = Object.keys(externalKnowledge.sources).length;
  const totalCandidates = useMemo(
    () => taxonomy.reduce((sum, sec) => sum + sec.candidateCount, 0),
    [taxonomy]
  );

  const availableChapters = useMemo(() => {
    if (sectionFilter === '全部学科') {
      return taxonomy.flatMap((s) => s.chapters.map((ch) => ch.chapter));
    }
    const sec = taxonomy.find((s) => s.section === sectionFilter);
    return sec ? sec.chapters.map((ch) => ch.chapter) : [];
  }, [taxonomy, sectionFilter]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: ExternalCandidatePointGroup[] = [];

    for (const sec of taxonomy) {
      if (sectionFilter !== '全部学科' && sec.section !== sectionFilter) continue;
      for (const ch of sec.chapters) {
        if (chapterFilter !== '全部章节' && ch.chapter !== chapterFilter) continue;
        for (const cand of ch.candidates) {
          if (statusFilter === 'due' && cand.dueCount === 0) continue;
          if (statusFilter === 'relearn' && cand.relearnCount === 0) continue;
          if (statusFilter === 'suspended' && cand.suspendedCount === 0) continue;
          if (statusFilter === 'revoked' && cand.revokedCount === 0) continue;

          if (q) {
            const corpus = [
              cand.candidateId,
              cand.section,
              cand.chapter,
              cand.topic,
              cand.aspect,
              cand.requirement,
              ...cand.facts.map((f) => `${f.id} ${f.statement} ${f.evidence_refs.map((r) => `${r.source} ${r.locator}`).join(' ')}`),
              ...cand.cards.map((c) => `${c.id} ${c.front} ${c.back}`),
            ]
              .join(' ')
              .toLowerCase();
            if (!corpus.includes(q)) continue;
          }

          list.push(cand);
        }
      }
    }

    return list;
  }, [taxonomy, sectionFilter, chapterFilter, statusFilter, query]);

  const activeCandidate = useMemo(() => {
    if (selectedCandidateId) {
      for (const sec of taxonomy) {
        for (const ch of sec.chapters) {
          const found = ch.candidates.find((c) => c.candidateId === selectedCandidateId);
          if (found) return found;
        }
      }
    }
    return filteredCandidates[0] ?? null;
  }, [taxonomy, filteredCandidates, selectedCandidateId]);

  const relatedTopicItems = useMemo(() => {
    if (!activeCandidate || activeCandidate.facts.length === 0) return [];
    const firstFactId = activeCandidate.facts[0].id;
    const rel = getRelatedExternalKnowledge(firstFactId, externalKnowledge.facts, externalCards);
    // Group unique candidate points in the same topic
    const seen = new Set<string>([activeCandidate.candidateId]);
    const relatedGroups: Array<{
      candidateId: string;
      topic: string;
      aspect: string;
      statement: string;
      requirement: string;
    }> = [];
    for (const item of rel.sameTopic) {
      if (seen.has(item.fact.candidate_id)) continue;
      seen.add(item.fact.candidate_id);
      relatedGroups.push({
        candidateId: item.fact.candidate_id,
        topic: item.fact.candidate_path[2] ?? item.fact.candidate_path[1] ?? '',
        aspect: item.fact.candidate_path[3] ?? item.fact.candidate_path[item.fact.candidate_path.length - 1] ?? '',
        statement: item.fact.statement,
        requirement: item.fact.requirement,
      });
    }
    return relatedGroups;
  }, [activeCandidate, externalKnowledge.facts, externalCards]);

  const handleImportResult = (res: ExternalPackageImportResult) => {
    if (!res.ok) {
      setImportBanner({ type: 'err', text: res.error });
      return;
    }
    const s = res.summary;
    if (s.idempotent) {
      setImportBanner({
        type: 'ok',
        text: `幂等导入校验通过（${s.packageId} · ${s.schemaVersion} · SHA-256 已验）：内容与本地一致，保留全部 ${s.unchangedCards} 张卡片与 FSRS 学习历史，未重复写入。`,
      });
      return;
    }
    const extras: string[] = [];
    if (s.relearnFlaggedCards > 0) extras.push(`${s.relearnFlaggedCards} 张答案实质修订待重学`);
    if (s.revokedCards > 0) extras.push(`${s.revokedCards} 张已撤回移出队列`);
    const extraText = extras.length > 0 ? `（${extras.join('，')}）` : '';
    const detail = s.isUpdate
      ? `增量更新完成（${s.packageId} · ${s.schemaVersion} · SHA-256 完整性已验）：新增 ${s.addedCards} 张卡、更新 ${s.updatedCards} 张卡、保持 ${s.unchangedCards} 张卡不变${extraText}，原有 FSRS 学习进度与暂停/收藏/反馈状态已完整保留。`
      : `导入完成（${s.packageId} · ${s.schemaVersion} · SHA-256 完整性已验）：已接入 ${s.addedFacts} 条知识事实、${s.addedCards} 张学习卡片、${s.distinctCandidateIds} 个候选考点、${s.totalSources} 个来源证据${extraText}。`;
    setImportBanner({ type: 'ok', text: detail });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportBanner(null);
    if (file.size > MAX_EXTERNAL_IMPORT_BYTES) {
      setImportBanner({
        type: 'err',
        text: `所选文件体积 ${formatStorageBytes(file.size)} 超过单次导入上限（${formatStorageBytes(MAX_EXTERNAL_IMPORT_BYTES)}），请拆分后导入。`,
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = await onImportExternalJson(text);
      handleImportResult(result);
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleLoadControlledPack = async () => {
    if (!controlledPackUrl) return;
    setImportBanner(null);
    setImportingSample(true);
    try {
      const res = await fetch(controlledPackUrl, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`无法读取受控分发知识包（HTTP ${res.status}）`);
      }
      const rawText = await res.text();
      const result = await onImportExternalJson(rawText);
      handleImportResult(result);
    } catch (err) {
      setImportBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '加载受控分发知识包失败，请改用本地 JSON 导入。',
      });
    } finally {
      setImportingSample(false);
    }
  };

  const handleDownloadAllFeedback = () => {
    const json = onExportFeedbackJson();
    const today = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(json, `nurnote-feedback-${today}.json`);
    setImportBanner({
      type: 'ok',
      text: `已导出 ${externalKnowledge.feedbacks.length} 条结构化反馈 JSON（nurnote-feedback-${today}.json）。`,
    });
  };

  return (
    <div className="space-y-5">
      {/* Hidden JSON package file input */}
      <input
        ref={fileInputRef}
        id="external-knowledge-json-input"
        type="file"
        accept=".json,application/json"
        onChange={handleFileChange}
        className="sr-only"
      />

      {/* Private Beta Status, Governance Notice & Import Controls */}
      <section className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
                外部知识库 · 私有试学版
              </h2>
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800 px-2 py-0.5 rounded-md">
                正式发布阻断 (blocked)
              </span>
              <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                不用于临床决策
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {latestPackage
                ? latestPackage.notice
                : '支持导入由上游独立维护的 NurNote JSON 知识库数据包，保留稳定 ID、来源证据、版本哈希与增量更新能力，不覆盖原有用户数据。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>导入 / 增量更新本地 JSON</span>
            </button>
            {controlledPackUrl && (
              <button
                type="button"
                onClick={handleLoadControlledPack}
                disabled={importingSample}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#CBE0DD] dark:border-[#1E3B40] bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] text-xs font-semibold hover:bg-[#E0EFED] dark:hover:bg-[#173135] disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {importingSample ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>从受控分发地址同步</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadAllFeedback}
              disabled={externalKnowledge.feedbacks.length === 0}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>导出反馈 JSON ({externalKnowledge.feedbacks.length})</span>
            </button>
          </div>
        </div>

        {/* Local Storage Capacity Warning / Quiet Meter */}
        {storageUsage && storageUsage.level !== 'ok' && (
          <div
            role="alert"
            className={`rounded-xl px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              storageUsage.level === 'critical'
                ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
            }`}
          >
            <span>{storageUsage.warningMessage}</span>
            <span className="font-mono-num shrink-0">
              {formatStorageBytes(storageUsage.usedBytes)} / {formatStorageBytes(storageUsage.hardLimitBytes)}
            </span>
          </div>
        )}

        {/* Import / Export Status Feedback */}
        {importBanner && (
          <div
            role={importBanner.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 ${
              importBanner.type === 'err'
                ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start gap-2 leading-relaxed">
              {importBanner.type === 'err' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{importBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setImportBanner(null)}
              aria-label="关闭导入提示"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Package Summary Metadata Row */}
        {latestPackage && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
              <span>
                数据包：<strong className="font-mono-num text-slate-900 dark:text-slate-100">{latestPackage.package_id}</strong>
              </span>
              <span>·</span>
              <span className="font-mono-num">{latestPackage.schema_version}</span>
              <span>·</span>
              <span>
                事实 <strong className="font-mono-num text-slate-900 dark:text-slate-100">{totalFacts}</strong> · 卡片{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">{externalCards.length}</strong> · 候选考点{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">{totalCandidates}</strong> · 来源{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">{totalSources}</strong>
              </span>
              {(latestPackage.verified_sha256 || latestPackage.package_sha256) && (
                <>
                  <span>·</span>
                  <span
                    className="font-mono-num text-emerald-700 dark:text-emerald-400"
                    title={latestPackage.integrity_note ?? SHA256_INTEGRITY_DISCLAIMER}
                  >
                    SHA-256 已验:{(latestPackage.verified_sha256 ?? latestPackage.package_sha256 ?? '').slice(0, 10)}
                    （仅完整性校验）
                  </span>
                </>
              )}
              {storageUsage && (
                <>
                  <span>·</span>
                  <span className="font-mono-num text-slate-400">
                    {storageUsage.backend === 'indexeddb' ? 'IndexedDB' : 'LocalStorage'} 已用{' '}
                    {formatStorageBytes(storageUsage.usedBytes)}/{formatStorageBytes(storageUsage.hardLimitBytes)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onStartExternalReview({
                    section: sectionFilter !== '全部学科' ? sectionFilter : undefined,
                    deckMode: dueExternalCount > 0 ? 'due' : 'all',
                  })
                }
                className="min-h-[36px] px-3 rounded-lg bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  去刷外置卡{dueExternalCount > 0 ? ` (${dueExternalCount} 到期)` : ''}
                </span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Empty State when no external package imported yet */}
      {totalFacts === 0 ? (
        <section className="rounded-3xl bg-white dark:bg-[#131C21] border border-dashed border-slate-300 dark:border-slate-700 p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] flex items-center justify-center">
            <Layers className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              尚未导入外部知识库数据包
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              私有试学知识包已与公开代码仓库分离，请通过本地 JSON 文件导入（单包上限 {formatStorageBytes(MAX_EXTERNAL_IMPORT_BYTES)}）。导入前将重算规范化 JSON 的 SHA-256 校验文件完整性，并校验 fact/card revision 与独立命名空间。
            </p>
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              {SHA256_INTEGRITY_DISCLAIMER}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-2"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>从本地选择 JSON 知识包</span>
            </button>
            {controlledPackUrl && (
              <button
                type="button"
                onClick={handleLoadControlledPack}
                disabled={importingSample}
                className="min-h-[44px] px-5 py-2 rounded-xl border border-[#CBE0DD] dark:border-[#1E3B40] text-[#0E746D] dark:text-[#5EEAD4] text-xs font-semibold hover:bg-[#EEF5F4] dark:hover:bg-[#132629] inline-flex items-center gap-2"
              >
                {importingSample ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Database className="w-4 h-4" aria-hidden="true" />
                )}
                <span>从受控分发地址同步</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Taxonomy Filters: Search + Discipline (学科) + Chapter (章节) + Status */}
          <div className="space-y-2.5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-md">
                <label htmlFor="external-kb-search" className="sr-only">
                  搜索外部知识库事实、卡片、考点或来源
                </label>
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="external-kb-search"
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setMobileShowDetail(false);
                  }}
                  placeholder="搜学科、章节、考点、题干或来源编号…"
                  className="w-full min-h-[40px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131C21] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="清空外置库搜索"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Chapter Selector */}
                <label htmlFor="external-chapter-select" className="sr-only">
                  按章节筛选
                </label>
                <select
                  id="external-chapter-select"
                  value={chapterFilter}
                  onChange={(e) => {
                    setChapterFilter(e.target.value);
                    setMobileShowDetail(false);
                  }}
                  className="min-h-[38px] max-w-[230px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131C21] px-3 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="全部章节">全部章节 ({availableChapters.length})</option>
                  {availableChapters.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>

                {/* Status Filter */}
                <div
                  role="group"
                  aria-label="按学习状态筛选外置考点"
                  className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
                >
                  {[
                    { id: 'all', label: '全部' },
                    { id: 'due', label: `待复习 (${dueExternalCount})` },
                    ...(relearnExternalCards.length > 0 || statusFilter === 'relearn'
                      ? [{ id: 'relearn', label: `待重学 (${relearnExternalCards.length})` }]
                      : []),
                    { id: 'suspended', label: `已暂停 (${suspendedExternalCards.length})` },
                    ...(revokedExternalCards.length > 0 || statusFilter === 'revoked'
                      ? [{ id: 'revoked', label: `已撤回 (${revokedExternalCards.length})` }]
                      : []),
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(
                          tab.id as 'all' | 'due' | 'relearn' | 'suspended' | 'revoked'
                        );
                        setMobileShowDetail(false);
                      }}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        statusFilter === tab.id
                          ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Discipline (学科) Filter Chips */}
            <div
              role="group"
              aria-label="按学科浏览外置知识库"
              className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0"
            >
              <button
                type="button"
                onClick={() => {
                  setSectionFilter('全部学科');
                  setChapterFilter('全部章节');
                  setMobileShowDetail(false);
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sectionFilter === '全部学科'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                全部学科 ({totalFacts})
              </button>
              {taxonomy.map((sec) => {
                const active = sectionFilter === sec.section;
                return (
                  <button
                    key={sec.section}
                    type="button"
                    onClick={() => {
                      setSectionFilter(sec.section);
                      setChapterFilter('全部章节');
                      setMobileShowDetail(false);
                    }}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {sec.section} ({sec.factCount})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Master-Detail: Candidate Exam Points List + Detail Pane */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Candidate Points List */}
            <section
              aria-label="外置知识库考点列表"
              className={`lg:col-span-5 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 overflow-hidden ${
                mobileShowDetail && activeCandidate ? 'hidden lg:block' : 'block'
              }`}
            >
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>按学科 / 章节 / 候选考点组织</span>
                <span className="font-mono-num">{filteredCandidates.length} 个考点</span>
              </div>

              {filteredCandidates.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  当前筛选条件下暂无匹配的外部考点。
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[660px] overflow-y-auto">
                  {filteredCandidates.map((cand) => {
                    const isSelected = activeCandidate?.candidateId === cand.candidateId;
                    return (
                      <button
                        key={cand.candidateId}
                        type="button"
                        onClick={() => {
                          setSelectedCandidateId(cand.candidateId);
                          setMobileShowDetail(true);
                        }}
                        className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#EEF5F4] dark:bg-[#132629]'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] text-[#0E746D] dark:text-[#5EEAD4] font-medium truncate">
                            {cand.section} · {cand.chapter}
                          </p>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {cand.topic} — {cand.aspect}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                            <span>大纲要求：{cand.requirement}</span>
                            <span>·</span>
                            <span>{cand.facts.length} 条事实</span>
                            {cand.dueCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-[#0E746D] dark:text-[#5EEAD4]">
                                  {cand.dueCount} 待复习
                                </span>
                              </>
                            )}
                            {cand.relearnCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-amber-700 dark:text-amber-300 font-medium">
                                  {cand.relearnCount} 待重学
                                </span>
                              </>
                            )}
                            {cand.suspendedCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-amber-700 dark:text-amber-400">
                                  {cand.suspendedCount} 已暂停
                                </span>
                              </>
                            )}
                            {cand.revokedCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-rose-700 dark:text-rose-400">
                                  {cand.revokedCount} 已撤回
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                        <ChevronRight
                          className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-1"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right Candidate Point Detail Pane */}
            <section
              aria-label="外置知识考点详情"
              className={`lg:col-span-7 ${
                mobileShowDetail && activeCandidate ? 'block' : 'hidden lg:block'
              }`}
            >
              {activeCandidate ? (
                <article className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-5">
                  {/* Mobile back button */}
                  <div className="flex items-center justify-between gap-2 lg:hidden pb-2 border-b border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setMobileShowDetail(false)}
                      className="min-h-[40px] px-2 -ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]"
                    >
                      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                      <span>返回考点列表</span>
                    </button>
                    <span className="text-xs text-slate-400">{activeCandidate.section}</span>
                  </div>

                  {/* Candidate Header */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[#0E746D] dark:text-[#5EEAD4] font-medium">
                        {activeCandidate.section} / {activeCandidate.chapter}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onStartExternalReview({
                            candidateId: activeCandidate.candidateId,
                            deckMode: 'all',
                          })
                        }
                        className="min-h-[36px] px-3 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>复习此考点卡片 ({activeCandidate.cards.length})</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 leading-snug">
                      {activeCandidate.topic} · {activeCandidate.aspect}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>要求：<strong className="text-slate-800 dark:text-slate-200">{activeCandidate.requirement}</strong></span>
                      <span>·</span>
                      <span className="font-mono-num">{activeCandidate.candidateId}</span>
                      {activeCandidate.facts[0] && (
                        <>
                          <span>·</span>
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            {formatReviewStatusLabel(activeCandidate.facts[0].review_status)} ·{' '}
                            {formatExamAlignmentLabel(activeCandidate.facts[0].exam_alignment)}
                          </span>
                          {isProductionReleaseBlocked(
                            activeCandidate.facts[0].production_release_status
                          ) && (
                            <>
                              <span>·</span>
                              <span className="text-rose-700 dark:text-rose-400 font-medium">
                                {formatReleaseStatusLabel(
                                  activeCandidate.facts[0].production_release_status
                                )}
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Private Beta Reminder */}
                  <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>
                      私有试学内容（只读保护，不擅自改动原始医学结论），不用于临床决策。如发现错误，请点击对应卡片「反馈纠错」并暂停该卡。
                    </span>
                  </div>

                  {/* Facts & Linked Cards */}
                  <div className="space-y-4">
                    {activeCandidate.facts.map((fact) => {
                      const linkedCard = activeCandidate.cards.find(
                        (c) => c.externalMeta?.factId === fact.id
                      );
                      const linkedUpstreamId = linkedCard
                        ? getExternalUpstreamCardId(linkedCard)
                        : '';
                      const cardRevoked = linkedCard ? isCardRevoked(linkedCard) : false;
                      const cardNeedsRelearn = Boolean(
                        linkedCard && !cardRevoked && linkedCard.externalMeta?.needsRelearn
                      );
                      const cardFbCount = linkedCard
                        ? externalKnowledge.feedbacks.filter(
                            (f) => f.card_id === linkedCard.id || f.card_id === linkedUpstreamId
                          ).length
                        : 0;
                      const subjectList = linkedCard?.externalMeta?.examSubjects ?? (linkedCard ? [linkedCard.subject] : []);
                      const isInferredSubject =
                        linkedCard?.externalMeta?.subjectClassificationSource === 'inferred';
                      const showDiff = linkedCard ? Boolean(expandedDiffs[linkedCard.id]) : false;

                      return (
                        <div
                          key={fact.id}
                          className={`rounded-2xl border p-4 space-y-3 ${
                            cardRevoked
                              ? 'border-rose-300 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20 opacity-85'
                              : linkedCard?.suspended
                              ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/40 dark:bg-amber-950/20'
                              : cardNeedsRelearn
                              ? 'border-[#0E746D]/60 dark:border-[#2DD4BF]/50 bg-[#F3FAF9] dark:bg-[#0E1E21]'
                              : 'border-slate-200/80 dark:border-slate-800 bg-[#FAFDFC] dark:bg-[#0E171B]'
                          }`}
                        >
                          {/* Fact header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                            <span>
                              {fact.id} · fact rev.{fact.revision}
                              {linkedCard?.externalMeta
                                ? ` · card rev.${linkedCard.externalMeta.revision}`
                                : ''}
                            </span>
                            <div className="flex flex-wrap items-center gap-2 font-sans">
                              {subjectList.length > 0 && (
                                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {isInferredSubject
                                    ? `推断分类 · ${subjectList.join(' / ')}`
                                    : `考试科目 · ${subjectList.join(' / ')}`}
                                </span>
                              )}
                              <span className="font-mono-num" title={fact.origin_record_sha256}>
                                origin:{fact.origin_record_sha256.slice(0, 10)}
                              </span>
                            </div>
                          </div>

                          {/* Linked Q&A Card */}
                          {linkedCard ? (
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                                  问：{linkedCard.front}
                                </p>
                                <div className="flex items-center gap-1 shrink-0">
                                  {cardRevoked ? (
                                    <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-200 bg-rose-100 dark:bg-rose-950/70 px-2 py-0.5 rounded-md">
                                      {formatLifecycleStatusLabel(
                                        linkedCard.externalMeta?.lifecycleStatus
                                      )}
                                    </span>
                                  ) : linkedCard.suspended ? (
                                    <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 px-2 py-0.5 rounded-md">
                                      已暂停
                                    </span>
                                  ) : null}
                                  {cardNeedsRelearn && (
                                    <span className="text-[11px] font-semibold text-[#0E746D] dark:text-[#5EEAD4] bg-[#DFF0EE] dark:bg-[#173332] px-2 py-0.5 rounded-md">
                                      答案修订 · 待重学
                                    </span>
                                  )}
                                </div>
                              </div>
                              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                                答：{linkedCard.back}
                              </p>
                              {fact.statement !== linkedCard.back && (
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                  原始知识事实：{fact.statement}
                                </p>
                              )}

                              {cardNeedsRelearn && (
                                <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-medium">
                                      答案发生实质性变更，已重新排入待复习队列（保留原学习历史，不直接视为已掌握）
                                    </span>
                                    {linkedCard.externalMeta?.previousBack && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedDiffs((prev) => ({
                                            ...prev,
                                            [linkedCard.id]: !prev[linkedCard.id],
                                          }))
                                        }
                                        className="text-[#0E746D] dark:text-[#5EEAD4] font-semibold hover:underline shrink-0"
                                      >
                                        {showDiff ? '收起原答案' : '对比修订前答案'}
                                      </button>
                                    )}
                                  </div>
                                  {showDiff && linkedCard.externalMeta?.previousBack && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-[#131C21] rounded-lg px-2.5 py-1.5 line-through decoration-rose-400/70">
                                      修订前：{linkedCard.externalMeta.previousBack}
                                    </p>
                                  )}
                                </div>
                              )}

                              {cardRevoked && (
                                <p className="text-xs text-rose-700 dark:text-rose-300">
                                  此卡已被上游撤回，不会进入新的复习队列
                                  {linkedCard.externalMeta?.revokedReason
                                    ? `（${linkedCard.externalMeta.revokedReason}）`
                                    : ''}
                                  {linkedCard.externalMeta?.supersededBy
                                    ? ` · 替代项：${linkedCard.externalMeta.supersededBy}`
                                    : ''}
                                </p>
                              )}

                              {!cardRevoked && linkedCard.suspended && linkedCard.suspendedReason && (
                                <p className="text-xs text-amber-800 dark:text-amber-300">
                                  暂停原因：{linkedCard.suspendedReason}
                                </p>
                              )}

                              {/* Card actions: FSRS status + Pause/Resume + Feedback */}
                              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  FSRS：已复习 {linkedCard.fsrs.reps} 次 · 遗忘 {linkedCard.fsrs.lapses} 次
                                  {cardFbCount > 0 ? ` · 已有 ${cardFbCount} 条反馈` : ''}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {!cardRevoked && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSetCardSuspended(
                                          linkedCard.id,
                                          !linkedCard.suspended,
                                          linkedCard.suspended ? undefined : '用户手动暂停试学卡片'
                                        )
                                      }
                                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                    >
                                      {linkedCard.suspended ? (
                                        <>
                                          <PlayCircle className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                                          <span>恢复学习</span>
                                        </>
                                      ) : (
                                        <>
                                          <PauseCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                          <span>暂停此卡</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setFeedbackCard(linkedCard)}
                                    className="min-h-[34px] px-2.5 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-100/80 dark:hover:bg-amber-950/60 inline-flex items-center gap-1"
                                  >
                                    <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>反馈纠错</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                              {fact.statement}
                            </p>
                          )}

                          {/* Source Evidence Provenance */}
                          <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              来源与证据引用（{fact.evidence_refs.length} 条）
                            </p>
                            <div className="space-y-1.5">
                              {fact.evidence_refs.map((ref) => {
                                const src = externalKnowledge.sources[ref.source];
                                return (
                                  <div
                                    key={ref.id}
                                    className="rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs space-y-1"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                                        {src?.title ?? ref.source}
                                      </span>
                                      {src?.url && (
                                        <a
                                          href={src.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-[11px] font-medium text-[#0E746D] dark:text-[#5EEAD4] hover:underline inline-flex items-center gap-0.5"
                                        >
                                          <span>查看出处</span>
                                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                        </a>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                      定位：{ref.locator}
                                      {ref.pages.length > 0 ? ` · 第 ${ref.pages.join(', ')} 页` : ''}
                                      <span className="mx-1.5 text-slate-400">·</span>
                                      <span className="font-mono-num text-slate-400">
                                        {ref.source} / {ref.id.slice(0, 14)}
                                      </span>
                                    </p>
                                    {(src?.license || src?.attribution) && (
                                      <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
                                        {src.license ? `[${src.license}] ` : ''}
                                        {src.attribution}
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Related Knowledge under Same Topic */}
                  {relatedTopicItems.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        同主题相关考点（{relatedTopicItems.length}）
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {relatedTopicItems.map((item) => (
                          <button
                            key={item.candidateId}
                            type="button"
                            onClick={() => setSelectedCandidateId(item.candidateId)}
                            className="text-left rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] p-3 transition-colors space-y-1"
                          >
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {item.topic} · {item.aspect}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                              {item.statement}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ) : (
                <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
                  请从左侧选择一个候选考点查看详情与证据来源。
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Structured Feedback Modal */}
      {feedbackCard && (
        <KnowledgeFeedbackModal
          card={feedbackCard}
          fact={
            feedbackCard.externalMeta?.factId
              ? externalKnowledge.facts[feedbackCard.externalMeta.factId]
              : undefined
          }
          feedbackContract={latestPackage?.feedback_contract}
          cardFeedbacks={externalKnowledge.feedbacks.filter(
            (f) =>
              f.card_id === feedbackCard.id ||
              f.card_id === getExternalUpstreamCardId(feedbackCard)
          )}
          totalFeedbackCount={externalKnowledge.feedbacks.length}
          onSubmitFeedback={onSubmitFeedback}
          onExportFeedbackJson={onExportFeedbackJson}
          onClose={() => setFeedbackCard(null)}
        />
      )}
    </div>
  );
};
