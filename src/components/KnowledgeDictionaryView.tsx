import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ExternalPackageImportResult,
  FeedbackSubmitResult,
} from '../hooks/useStudyStore';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import {
  NURSING_SUBJECTS,
  type CardKind,
  type ComparisonRow,
  type ExternalKnowledgeStore,
  type KnowledgeComparison,
  type KnowledgeEntry,
  type NursingSubject,
  type StudyFlashcard,
} from '../types/study';
import { apiFetch } from '../utils/apiClient';
import {
  CARD_KIND_LABELS,
  findDuplicateCardForEntry,
  normalizeComparisonToPair,
  searchKnowledgeEntries,
} from '../utils/knowledgeSearch';
import { ExternalKnowledgeExplorer } from './ExternalKnowledgeExplorer';
import type { StorageUsageSnapshot } from '../utils/studyStorage';

interface EditableComparisonDraft {
  titleA: string;
  titleB: string;
  rowsText: string;
}

interface DraftedEntryPayload {
  title: string;
  aliases: string[];
  subject: NursingSubject;
  chapter: string;
  summary: string;
  keyPoints: string[];
  clinicalUpdate?: string;
  mnemonic: string;
  comparisons: KnowledgeComparison[];
  suggestedCloze?: string;
}

interface EditableDraftState {
  title: string;
  aliasesText: string;
  subject: NursingSubject;
  chapter: string;
  summary: string;
  keyPointsText: string;
  clinicalUpdate: string;
  mnemonic: string;
  suggestedCloze: string;
  comparisons: EditableComparisonDraft[];
}

interface KnowledgeDictionaryViewProps {
  entries: KnowledgeEntry[];
  cards: StudyFlashcard[];
  externalKnowledge?: ExternalKnowledgeStore;
  storageUsage?: StorageUsageSnapshot;
  initialMode?: 'dictionary' | 'external';
  initialSection?: string | null;
  initialChapter?: string | null;
  initialCandidateId?: string | null;
  initialQuery?: string;
  initialEntryId?: string | null;
  initialStarredOnly?: boolean;
  currentCourseSubject?: NursingSubject;
  currentCourseChapter?: string;
  onUpdateCourseProgress: (subject: NursingSubject, chapter: string) => void;
  onSelectEntry?: (entryId: string) => void;
  onToggleStar: (entryId: string) => void;
  onVerifyEntry?: (entryId: string) => void;
  onUpdateEntry: (
    entryId: string,
    patch: Partial<
      Pick<
        KnowledgeEntry,
        | 'title'
        | 'aliases'
        | 'summary'
        | 'keyPoints'
        | 'mnemonic'
        | 'clinicalUpdate'
        | 'suggestedCloze'
        | 'comparisons'
        | 'sourceRefs'
      >
    >
  ) => void;
  onAddEntry: (
    draft: Omit<KnowledgeEntry, 'id' | 'createdAt' | 'relatedEntryIds'>
  ) => KnowledgeEntry;
  onAddCardFromEntry: (
    entry: KnowledgeEntry,
    kind: CardKind
  ) => { added: boolean; duplicateCardId?: string; createdCard?: StudyFlashcard };
  onImportExternalJson?: (
    rawText: string
  ) => ExternalPackageImportResult | Promise<ExternalPackageImportResult>;
  onSetCardSuspended?: (cardId: string, suspended: boolean, reason?: string) => void;
  onSubmitFeedback?: (input: {
    cardId: string;
    category: string;
    comment: string;
    pauseCard: boolean;
  }) => FeedbackSubmitResult;
  onExportFeedbackJson?: (cardIdFilter?: string) => string;
  onStartExternalReview?: (options?: {
    section?: string;
    candidateId?: string;
    deckMode?: 'due' | 'all' | 'suspended';
  }) => void;
  onJumpToMemory?: (subject?: NursingSubject) => void;
  onOpenSettings?: () => void;
  onOpenAdvancedSettings?: () => void;
}

const HOT_QUERIES = ['洋地黄', 'COPD', '低钾', '硫酸镁', '产后出血', '输血', 'DKA'];

function formatComparisonRows(rows: ComparisonRow[]): string {
  return rows.map((r) => `${r.aspect} | ${r.a} | ${r.b}`).join('\n');
}

function parseComparisonRows(text: string): ComparisonRow[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[|｜]/).map((s) => s.trim());
      if (parts.length >= 3) {
        return {
          aspect: parts[0] || '要点',
          a: parts[1] || '—',
          b: parts.slice(2).join('｜') || '—',
        };
      }
      if (parts.length === 2) {
        return { aspect: '区别', a: parts[0] || '—', b: parts[1] || '—' };
      }
      return { aspect: '鉴别', a: parts[0], b: '注意对照区别' };
    });
}

function toEditableComparisons(
  entryTitle: string,
  comparisons: KnowledgeComparison[]
): EditableComparisonDraft[] {
  return comparisons.map((comp) => {
    const pair = normalizeComparisonToPair(comp, entryTitle);
    return {
      titleA: pair.titleA,
      titleB: pair.titleB,
      rowsText: formatComparisonRows(pair.rows),
    };
  });
}

function fromEditableComparisons(drafts: EditableComparisonDraft[]): KnowledgeComparison[] {
  const result: KnowledgeComparison[] = [];
  for (const d of drafts) {
    const titleA = d.titleA.trim();
    const titleB = d.titleB.trim();
    const rows = parseComparisonRows(d.rowsText);
    if (!titleA && !titleB && rows.length === 0) continue;
    result.push({
      titleA: titleA || '项目 A',
      titleB: titleB || '项目 B',
      rows: rows.length > 0 ? rows : [{ aspect: '鉴别要点', a: '见详情', b: '注意区分' }],
    });
  }
  return result;
}

function parseAliases(text: string): string[] {
  return text
    .split(/[,，/／、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getVerificationText(status: KnowledgeEntry['verificationStatus']): {
  label: string;
  warn: boolean;
} {
  if (status === 'ai-unverified') return { label: 'AI草稿 · 待核对', warn: true };
  if (status === 'user-verified') return { label: '本人已核对', warn: false };
  return { label: '内置参考', warn: false };
}

export const KnowledgeDictionaryView: React.FC<KnowledgeDictionaryViewProps> = ({
  entries,
  cards,
  externalKnowledge,
  storageUsage,
  initialMode = 'dictionary',
  initialSection = null,
  initialChapter = null,
  initialCandidateId = null,
  initialQuery = '',
  initialEntryId = null,
  initialStarredOnly = false,
  currentCourseSubject = '基础知识',
  currentCourseChapter = '循环系统 · 心力衰竭与用药',
  onUpdateCourseProgress,
  onSelectEntry,
  onToggleStar,
  onVerifyEntry,
  onUpdateEntry,
  onAddEntry,
  onAddCardFromEntry,
  onSetCardSuspended,
  onSubmitFeedback,
  onExportFeedbackJson,
  onStartExternalReview,
  onJumpToMemory,
  onOpenSettings,
  onOpenAdvancedSettings,
}) => {
  const [libraryMode, setLibraryMode] = useState<'dictionary' | 'external'>(initialMode);
  const [query, setQuery] = useState(initialQuery);
  const [subjectFilter, setSubjectFilter] = useState<NursingSubject | '全部'>('全部');
  const [starredOnly, setStarredOnly] = useState(initialStarredOnly);
  const [selectedId, setSelectedId] = useState<string | null>(initialEntryId);
  const [mobileShowDetail, setMobileShowDetail] = useState(Boolean(initialEntryId));
  const [selectedCardKind, setSelectedCardKind] = useState<CardKind>('concept');
  const [cardFeedback, setCardFeedback] = useState<{
    entryId: string;
    message: string;
    isDuplicate: boolean;
  } | null>(null);

  // Full inline entry editing state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAliasesText, setEditAliasesText] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editPointsText, setEditPointsText] = useState('');
  const [editClinicalUpdate, setEditClinicalUpdate] = useState('');
  const [editMnemonic, setEditMnemonic] = useState('');
  const [editSuggestedCloze, setEditSuggestedCloze] = useState('');
  const [editSourceRefsText, setEditSourceRefsText] = useState('');
  const [editComparisons, setEditComparisons] = useState<EditableComparisonDraft[]>([]);

  // Lightweight Course Companion state (网课跟学章节)
  const [editingCourse, setEditingCourse] = useState(false);
  const [courseSubjectInput, setCourseSubjectInput] = useState<NursingSubject>(currentCourseSubject);
  const [courseChapterInput, setCourseChapterInput] = useState(currentCourseChapter);

  // Course Note -> AI Draft Knowledge Entry Modal (Full Editable Review Gate)
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [needAuthPrompt, setNeedAuthPrompt] = useState(false);
  const [draftEditor, setDraftEditor] = useState<EditableDraftState | null>(null);
  const [alsoCreateCard, setAlsoCreateCard] = useState(true);

  useEffect(() => {
    if (initialEntryId) {
      setSelectedId(initialEntryId);
      setMobileShowDetail(true);
    }
  }, [initialEntryId]);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const matches = useMemo(
    () =>
      searchKnowledgeEntries(entries, query, {
        subject: subjectFilter,
        starredOnly,
      }),
    [entries, query, subjectFilter, starredOnly]
  );

  const activeEntry = useMemo(() => {
    if (selectedId) {
      const exact = entries.find((e) => e.id === selectedId);
      if (exact) return exact;
    }
    return matches[0]?.entry ?? null;
  }, [entries, matches, selectedId]);

  const relatedEntries = useMemo(() => {
    if (!activeEntry) return [];
    return activeEntry.relatedEntryIds
      .map((id) => entries.find((e) => e.id === id))
      .filter((e): e is KnowledgeEntry => Boolean(e));
  }, [activeEntry, entries]);

  const linkedCards = useMemo(() => {
    if (!activeEntry) return [];
    return cards.filter((c) => c.knowledgeEntryId === activeEntry.id);
  }, [activeEntry, cards]);

  const duplicateForKind = useMemo(() => {
    if (!activeEntry) return undefined;
    return findDuplicateCardForEntry(cards, activeEntry.id, selectedCardKind);
  }, [activeEntry, cards, selectedCardKind]);

  const handleOpenEntry = (entry: KnowledgeEntry) => {
    setSelectedId(entry.id);
    setMobileShowDetail(true);
    setEditingEntryId(null);
    setCardFeedback(null);
    setSelectedCardKind(entry.comparisons.length > 0 ? 'comparison' : 'cloze');
    onSelectEntry?.(entry.id);
  };

  const handleAddToMemoryCards = (entry: KnowledgeEntry) => {
    const res = onAddCardFromEntry(entry, selectedCardKind);
    if (!res.added) {
      setCardFeedback({
        entryId: entry.id,
        message: `该词条的「${CARD_KIND_LABELS[selectedCardKind]}」已在你的记忆卡中，可直接去复习或切换其他卡型。`,
        isDuplicate: true,
      });
      return;
    }
    setCardFeedback({
      entryId: entry.id,
      message: `已生成「${CARD_KIND_LABELS[selectedCardKind]}」并加入今日抗遗忘队列。`,
      isDuplicate: false,
    });
  };

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  };

  const startEditEntry = (entry: KnowledgeEntry) => {
    setEditingEntryId(entry.id);
    setEditTitle(entry.title);
    setEditAliasesText(entry.aliases.join(' / '));
    setEditSummary(entry.summary);
    setEditPointsText(entry.keyPoints.join('\n'));
    setEditClinicalUpdate(entry.clinicalUpdate ?? '');
    setEditMnemonic(entry.mnemonic);
    setEditSuggestedCloze(entry.suggestedCloze ?? '');
    setEditSourceRefsText(entry.sourceRefs.join('\n'));
    setEditComparisons(toEditableComparisons(entry.title, entry.comparisons));
  };

  const saveEditEntry = () => {
    if (!editingEntryId || !editTitle.trim() || !editSummary.trim()) return;
    const points = editPointsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const refs = editSourceRefsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    onUpdateEntry(editingEntryId, {
      title: editTitle.trim(),
      aliases: parseAliases(editAliasesText),
      summary: editSummary.trim(),
      keyPoints: points.length > 0 ? points : [editSummary.trim()],
      clinicalUpdate: editClinicalUpdate.trim() || undefined,
      mnemonic: editMnemonic.trim() || '结合临床红线与口诀记忆',
      suggestedCloze: editSuggestedCloze.trim() || undefined,
      comparisons: fromEditableComparisons(editComparisons),
      sourceRefs: refs,
    });
    setEditingEntryId(null);
  };

  const handleSaveCourseProgress = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateCourseProgress(courseSubjectInput, courseChapterInput);
    setEditingCourse(false);
  };

  const handleDraftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDraftError('');
    setNeedAuthPrompt(false);
    if (noteInput.trim().length < 2) {
      setDraftError('请输入听课时遇到的难记知识点、药物或数字。');
      return;
    }
    const privacyCheck = detectPatientPrivacyRisk(noteInput);
    if (privacyCheck.hasRisk) {
      setDraftError(privacyCheck.reason || '检测到疑似真实患者隐私信息，请删除后再提交。');
      return;
    }

    setDraftLoading(true);
    try {
      const res = await apiFetch('/api/ai/draft-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicOrNote: noteInput.trim(),
          subjectHint: currentCourseSubject,
          chapterHint: currentCourseChapter,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED') {
          setNeedAuthPrompt(true);
        }
        throw new Error(data.error || '整理词条失败，请稍后重试。');
      }
      const payload = data as DraftedEntryPayload;
      setDraftEditor({
        title: payload.title ?? '',
        aliasesText: (payload.aliases ?? []).join(' / '),
        subject: payload.subject ?? currentCourseSubject,
        chapter: payload.chapter ?? currentCourseChapter,
        summary: payload.summary ?? '',
        keyPointsText: (payload.keyPoints ?? []).join('\n'),
        clinicalUpdate: payload.clinicalUpdate ?? '',
        mnemonic: payload.mnemonic ?? '',
        suggestedCloze: payload.suggestedCloze ?? '',
        comparisons: toEditableComparisons(payload.title ?? '', payload.comparisons ?? []),
      });
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '整理失败，请稍后重试。');
    } finally {
      setDraftLoading(false);
    }
  };

  const handleConfirmDraftEntry = () => {
    if (!draftEditor || !draftEditor.title.trim() || !draftEditor.summary.trim()) {
      setDraftError('词条标题与一句话理解不能为空。');
      return;
    }
    const keyPoints = draftEditor.keyPointsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const comparisons = fromEditableComparisons(draftEditor.comparisons);
    const suggestedCloze = draftEditor.suggestedCloze.trim() || undefined;
    const clinicalUpdate = draftEditor.clinicalUpdate.trim() || undefined;
    const today = new Date().toISOString().slice(0, 10);

    const created = onAddEntry({
      title: draftEditor.title.trim(),
      aliases: parseAliases(draftEditor.aliasesText),
      subject: draftEditor.subject,
      chapter: draftEditor.chapter.trim() || currentCourseChapter,
      summary: draftEditor.summary.trim(),
      keyPoints: keyPoints.length > 0 ? keyPoints : [draftEditor.summary.trim()],
      clinicalUpdate,
      mnemonic: draftEditor.mnemonic.trim() || '结合教材与口诀记忆',
      comparisons,
      suggestedCloze,
      // Honest provenance: never fabricate textbook citations for user course notes
      originNote: `用户听课笔记 · ${draftEditor.chapter.trim() || currentCourseChapter}`,
      sourceRefs: [],
      verificationStatus: 'user-verified',
      reviewedAt: today,
    });
    if (alsoCreateCard) {
      const preferredKind: CardKind = suggestedCloze
        ? 'cloze'
        : comparisons.length > 0
          ? 'comparison'
          : 'concept';
      onAddCardFromEntry(created, preferredKind);
    }
    setSelectedId(created.id);
    setMobileShowDetail(true);
    setShowDraftModal(false);
    setDraftEditor(null);
    setNoteInput('');
    setQuery('');
    setSubjectFilter('全部');
    setStarredOnly(false);
  };

  const verification = activeEntry ? getVerificationText(activeEntry.verificationStatus) : null;
  const externalFactCount = externalKnowledge ? Object.keys(externalKnowledge.facts).length : 0;

  return (
    <div className="space-y-5">
      {/* Library Mode Switcher: 章节知识库 (试学内置) vs 高频知识词典 */}
      {externalKnowledge && onSetCardSuspended && onSubmitFeedback && onExportFeedbackJson && (
        <div
          role="tablist"
          aria-label="知识库模式切换"
          className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={libraryMode === 'external'}
            onClick={() => setLibraryMode('external')}
            className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
              libraryMode === 'external'
                ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span>章节知识库 ({externalFactCount})</span>
            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
              · 试学
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={libraryMode === 'dictionary'}
            onClick={() => setLibraryMode('dictionary')}
            className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              libraryMode === 'dictionary'
                ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            高频知识词典 ({entries.length})
          </button>
        </div>
      )}

      {libraryMode === 'external' &&
      externalKnowledge &&
      onSetCardSuspended &&
      onSubmitFeedback &&
      onExportFeedbackJson &&
      onStartExternalReview ? (
        <ExternalKnowledgeExplorer
          externalKnowledge={externalKnowledge}
          cards={cards}
          storageUsage={storageUsage}
          initialSection={initialSection}
          initialChapter={initialChapter}
          initialCandidateId={initialCandidateId}
          onSetCardSuspended={onSetCardSuspended}
          onSubmitFeedback={onSubmitFeedback}
          onExportFeedbackJson={onExportFeedbackJson}
          onStartExternalReview={onStartExternalReview}
          onOpenAdvancedSettings={onOpenAdvancedSettings ?? onOpenSettings}
        />
      ) : (
        <>
          {/* Top Global Dictionary Search + Lightweight Course Companion Header */}
          <section className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <h1 className="text-[17px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
              高频知识词典
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              共 {entries.length} 条 · 支持缩写、药物、症状与口诀检索
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowDraftModal(true);
              setDraftError('');
              setNeedAuthPrompt(false);
              setDraftEditor(null);
            }}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>录入词条</span>
          </button>
        </div>

        {/* Instant Global Search Bar */}
        <div className="relative">
          <label htmlFor="dictionary-global-search" className="sr-only">
            搜索护理知识点、药物、症状、数值或口诀
          </label>
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="dictionary-global-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setMobileShowDetail(false);
            }}
            placeholder="搜知识点、缩写、药物、症状或口诀…"
            className="w-full min-h-[46px] pl-10 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0D1418] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0E746D] dark:focus:border-[#5EEAD4]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索词"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick Search Prompts */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">常查：</span>
          {HOT_QUERIES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => {
                setQuery(term);
                setSubjectFilter('全部');
                setStarredOnly(false);
                setMobileShowDetail(false);
              }}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#F3F6F7] dark:bg-[#0E171B] hover:bg-[#E7F2F0] dark:hover:bg-[#16292D] text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              {term}
            </button>
          ))}
        </div>

        {/* Lightweight Course Companion Strip (陶老师网课配套) */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80">
          {editingCourse ? (
            <form onSubmit={handleSaveCourseProgress} className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="course-subject-select" className="sr-only">
                当前跟学科目
              </label>
              <select
                id="course-subject-select"
                value={courseSubjectInput}
                onChange={(e) => setCourseSubjectInput(e.target.value as NursingSubject)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3 text-xs text-slate-900 dark:text-slate-100"
              >
                {NURSING_SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <label htmlFor="course-chapter-input" className="sr-only">
                当前跟学章节
              </label>
              <input
                id="course-chapter-input"
                type="text"
                value={courseChapterInput}
                onChange={(e) => setCourseChapterInput(e.target.value)}
                placeholder="例如：循环系统 · 心衰与洋地黄"
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="submit"
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0E746D] text-white text-xs font-semibold"
                >
                  保存进度
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCourse(false)}
                  className="min-h-[40px] px-3 rounded-xl text-xs text-slate-500"
                >
                  取消
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 min-w-0">
                <GraduationCap className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  正在跟学：<strong className="font-semibold text-slate-900 dark:text-slate-100">{currentCourseSubject}</strong>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>{currentCourseChapter}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCourseSubjectInput(currentCourseSubject);
                  setCourseChapterInput(currentCourseChapter);
                  setEditingCourse(true);
                }}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] transition-colors whitespace-nowrap"
              >
                改章节
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Subject & Starred Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="按科目浏览知识词典"
          className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0"
        >
          {(['全部', ...NURSING_SUBJECTS] as const).map((subj) => {
            const active = subjectFilter === subj;
            return (
              <button
                key={subj}
                type="button"
                onClick={() => {
                  setSubjectFilter(subj);
                  setMobileShowDetail(false);
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {subj}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setStarredOnly((v) => !v);
            setMobileShowDetail(false);
          }}
          aria-pressed={starredOnly}
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            starredOnly
              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
              : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" fill={starredOnly ? 'currentColor' : 'none'} />
          <span>我的收藏</span>
        </button>
      </div>

      {/* Main Master-Detail Dictionary Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List Pane (hidden on mobile when viewing entry detail) */}
        <section
          aria-label="知识点搜索结果列表"
          className={`lg:col-span-5 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 overflow-hidden ${
            mobileShowDetail && activeEntry ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{query ? `匹配「${query}」的词条` : '全部高频词条'}</span>
            <span className="font-mono-num">{matches.length} 条</span>
          </div>

          {matches.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                未收录「{query}」
              </p>
              <button
                type="button"
                onClick={() => {
                  setNoteInput(query);
                  setShowDraftModal(true);
                  setDraftEditor(null);
                  setDraftError('');
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58]"
              >
                录入「{query}」
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[640px] overflow-y-auto">
              {matches.map(({ entry }) => {
                const isSelected = activeEntry?.id === entry.id;
                const hasLinkedCard = cards.some((c) => c.knowledgeEntryId === entry.id);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleOpenEntry(entry)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-[#EEF5F4] dark:bg-[#132629]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {entry.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {entry.summary}
                      </p>
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        <span>{entry.subject}</span>
                        <span className="mx-1.5">·</span>
                        <span>{entry.chapter}</span>
                        {hasLinkedCard && (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="text-[#0E746D] dark:text-[#5EEAD4]">已有记忆卡</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 mt-0.5">
                      {entry.starred && (
                        <Bookmark className="w-3.5 h-3.5 text-amber-500" fill="currentColor" aria-hidden="true" />
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Pleco-Style Knowledge Entry Detail Pane */}
        <section
          aria-label="知识点词条详情"
          className={`lg:col-span-7 ${
            mobileShowDetail && activeEntry ? 'block' : 'hidden lg:block'
          }`}
        >
          {activeEntry ? (
            <article className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-7 space-y-6">
              {/* Mobile back button */}
              <div className="flex items-center justify-between gap-2 lg:hidden pb-2 border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="min-h-[40px] px-2 -ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>返回词条列表</span>
                </button>
                <span className="text-xs text-slate-400">{activeEntry.subject}</span>
              </div>

              {/* Entry Header: Quiet metadata + Title + Actions */}
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                        {activeEntry.subject}
                      </span>
                      <span>·</span>
                      <span>{activeEntry.chapter}</span>
                      {verification && (
                        <>
                          <span>·</span>
                          <span className={verification.warn ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>
                            {verification.label}
                          </span>
                        </>
                      )}
                      {activeEntry.reviewedAt && (
                        <>
                          <span>·</span>
                          <span className="font-mono-num">核对 {activeEntry.reviewedAt}</span>
                        </>
                      )}
                      {activeEntry.verificationStatus === 'ai-unverified' && onVerifyEntry && (
                        <button
                          type="button"
                          onClick={() => onVerifyEntry(activeEntry.id)}
                          className="ml-1 text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] underline underline-offset-2"
                        >
                          标为已核对
                        </button>
                      )}
                    </p>
                    <h2 className="mt-1.5 text-[17px] sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                      {activeEntry.title}
                    </h2>
                    {activeEntry.aliases.length > 0 && (
                      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                        关键词：{activeEntry.aliases.join(' / ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditEntry(activeEntry)}
                      aria-label="纠错编辑此词条"
                      className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#0E746D] dark:hover:text-[#5EEAD4] transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleStar(activeEntry.id)}
                      aria-label={activeEntry.starred ? '取消收藏此词条' : '收藏此词条'}
                      className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl transition-colors ${
                        activeEntry.starred
                          ? 'text-amber-500'
                          : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      <Bookmark
                        className="w-5 h-5"
                        fill={activeEntry.starred ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {editingEntryId === activeEntry.id ? (
                /* Full Inline Correction Editor */
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0D1418] border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="edit-entry-title"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        词条标题
                      </label>
                      <input
                        id="edit-entry-title"
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-entry-aliases"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        别名 / 缩写（斜杠或逗号分隔）
                      </label>
                      <input
                        id="edit-entry-aliases"
                        type="text"
                        value={editAliasesText}
                        onChange={(e) => setEditAliasesText(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="edit-entry-summary"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      一句话理解
                    </label>
                    <textarea
                      id="edit-entry-summary"
                      rows={2}
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-entry-points"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      考试重点（每行一条）
                    </label>
                    <textarea
                      id="edit-entry-points"
                      rows={4}
                      value={editPointsText}
                      onChange={(e) => setEditPointsText(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-entry-clinical"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      临床更新提醒（选填，区分教材口径与现行临床指南）
                    </label>
                    <textarea
                      id="edit-entry-clinical"
                      rows={2}
                      value={editClinicalUpdate}
                      onChange={(e) => setEditClinicalUpdate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-entry-mnemonic"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      记忆方法 / 口诀
                    </label>
                    <input
                      id="edit-entry-mnemonic"
                      type="text"
                      value={editMnemonic}
                      onChange={(e) => setEditMnemonic(e.target.value)}
                      className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-entry-cloze"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      填空题模板（选填，用 {'{{答案}}'} 标记挖空）
                    </label>
                    <input
                      id="edit-entry-cloze"
                      type="text"
                      value={editSuggestedCloze}
                      onChange={(e) => setEditSuggestedCloze(e.target.value)}
                      placeholder="例如：洋地黄用药前脉率 < {{60}} 次/分应停药"
                      className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Structured Comparisons Editor */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        容易混淆对比表（每行格式：对比项 | A特点 | B特点）
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEditComparisons((prev) => [
                            ...prev,
                            { titleA: editTitle || '项目 A', titleB: '', rowsText: '' },
                          ])
                        }
                        className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]"
                      >
                        + 添加对比组
                      </button>
                    </div>
                    {editComparisons.map((comp, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-3 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={comp.titleA}
                            onChange={(e) =>
                              setEditComparisons((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, titleA: e.target.value } : item
                                )
                              )
                            }
                            placeholder="对比项 A"
                            className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <span className="text-xs text-slate-400">vs</span>
                          <input
                            type="text"
                            value={comp.titleB}
                            onChange={(e) =>
                              setEditComparisons((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, titleB: e.target.value } : item
                                )
                              )
                            }
                            placeholder="对比项 B"
                            className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditComparisons((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="删除此对比组"
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-rose-600"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={comp.rowsText}
                          onChange={(e) =>
                            setEditComparisons((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, rowsText: e.target.value } : item
                              )
                            )
                          }
                          placeholder="例如：疼痛特点 | 餐后痛 | 饥饿痛、夜间痛"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="edit-entry-refs"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                    >
                      参考依据（选填，每行一条真实教材或指南名称）
                    </label>
                    <textarea
                      id="edit-entry-refs"
                      rows={2}
                      value={editSourceRefsText}
                      onChange={(e) => setEditSourceRefsText(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingEntryId(null)}
                      className="min-h-[38px] px-3 text-xs text-slate-500"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={saveEditEntry}
                      className="min-h-[38px] px-4 rounded-xl bg-[#0E746D] text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>保存并标为已核对</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 1. 一句话理解 */}
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      一句话理解
                    </h3>
                    <p className="mt-1.5 text-[15px] font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                      {activeEntry.summary}
                    </p>
                  </div>

                  {/* 2. 考试重点 */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80">
                    <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      考试重点
                    </h3>
                    <ul className="mt-2.5 space-y-2.5">
                      {activeEntry.keyPoints.map((pt, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 leading-relaxed"
                        >
                          <span className="font-mono-num text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] mt-0.5 shrink-0">
                            0{idx + 1}.
                          </span>
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* 2.5 Dual-Layer Clinical Update Notice (when exam phrasing diverges from modern clinical guidelines) */}
                  {activeEntry.clinicalUpdate && (
                    <div
                      role="note"
                      aria-label="临床更新提醒"
                      className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 p-4 space-y-1"
                    >
                      <h3 className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                        临床更新提醒
                      </h3>
                      <p className="text-xs sm:text-sm text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
                        {activeEntry.clinicalUpdate}
                      </p>
                    </div>
                  )}

                  {/* 3. 记忆方法 */}
                  <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] p-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                        记忆方法
                      </h3>
                      <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                        {activeEntry.mnemonic}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakText(activeEntry.mnemonic)}
                      aria-label="朗读记忆方法口诀"
                      className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl flex items-center justify-center text-[#0E746D] dark:text-[#5EEAD4] hover:bg-white/70 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <Volume2 className="w-5 h-5" />
                    </button>
                  </div>

                  {/* 4. 容易混淆 (Structured 3-column table when rows exist, clean fallback otherwise) */}
                  {activeEntry.comparisons.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        容易混淆
                      </h3>
                      <div className="space-y-3">
                        {activeEntry.comparisons.map((comp, idx) =>
                          comp.titleA && comp.titleB && comp.rows && comp.rows.length > 0 ? (
                            <div
                              key={idx}
                              className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-800"
                            >
                              <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                  <tr className="bg-[#F6F9F9] dark:bg-[#0E171B] text-slate-700 dark:text-slate-200">
                                    <th className="py-2 px-3 font-semibold w-[22%]">对比项</th>
                                    <th className="py-2 px-3 font-semibold w-[39%]">
                                      {comp.titleA}
                                    </th>
                                    <th className="py-2 px-3 font-semibold w-[39%]">
                                      {comp.titleB}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                  {comp.rows.map((row, rIdx) => (
                                    <tr key={rIdx}>
                                      <td className="py-2 px-3 font-medium text-slate-500 dark:text-slate-400 align-top">
                                        {row.aspect}
                                      </td>
                                      <td className="py-2 px-3 text-slate-800 dark:text-slate-200 align-top leading-relaxed">
                                        {row.a}
                                      </td>
                                      <td className="py-2 px-3 text-slate-800 dark:text-slate-200 align-top leading-relaxed">
                                        {row.b}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div
                              key={idx}
                              className="rounded-xl bg-[#F8FAFB] dark:bg-[#0E171B] px-3.5 py-3 space-y-1"
                            >
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {comp.versus}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {comp.distinction}
                              </p>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {/* 5. 相关知识 */}
                  {relatedEntries.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        相关知识
                      </h3>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {relatedEntries.map((rel) => (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => handleOpenEntry(rel)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors"
                          >
                            <span>{rel.title}</span>
                            <ArrowRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Honest Provenance & Structured Medical Citations */}
                  {(activeEntry.originNote ||
                    activeEntry.sourceRefs.length > 0 ||
                    (activeEntry.medicalSources && activeEntry.medicalSources.length > 0)) && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {activeEntry.originNote && <p>来源：{activeEntry.originNote}</p>}
                      {activeEntry.medicalSources && activeEntry.medicalSources.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="font-medium text-slate-600 dark:text-slate-300">
                            循证与教材依据
                          </p>
                          <ul className="space-y-1.5">
                            {activeEntry.medicalSources.map((src, sIdx) => {
                              const safeUrl =
                                src.url && src.url.startsWith('https://') ? src.url : undefined;
                              return (
                                <li
                                  key={`${src.organization}-${src.version}-${sIdx}`}
                                  className="rounded-xl bg-[#F8FAFB] dark:bg-[#0E171B] px-3 py-2 space-y-0.5"
                                >
                                  <p className="text-slate-700 dark:text-slate-200 font-medium leading-snug">
                                    {safeUrl ? (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="underline underline-offset-2 hover:text-[#0E746D] dark:hover:text-[#5EEAD4]"
                                      >
                                        {src.title}
                                      </a>
                                    ) : (
                                      src.title
                                    )}
                                  </p>
                                  <p className="text-slate-400 dark:text-slate-500">
                                    {src.organization} · {src.version}
                                    {src.publishedAt ? ` · ${src.publishedAt}` : ''}
                                    {src.doi ? ` · DOI: ${src.doi}` : ''}
                                  </p>
                                  {src.recommendation && (
                                    <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                                      {src.recommendation}
                                    </p>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : (
                        activeEntry.sourceRefs.length > 0 && (
                          <p>参考依据：{activeEntry.sourceRefs.join(' · ')}</p>
                        )
                      )}
                    </div>
                  )}

                  {/* 6. One-Tap Add to Memory Cards (with card kind picker + duplicate guard) */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <BookMarked className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                        <span>加入我的记忆卡</span>
                        {linkedCards.length > 0 && (
                          <span className="text-slate-400 dark:text-slate-500">
                            · 已关联 {linkedCards.length} 张
                          </span>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label="选择生成的记忆卡形态"
                        className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
                      >
                        {(['concept', 'cloze', 'comparison'] as CardKind[]).map((kind) => {
                          const disabled =
                            kind === 'comparison' && activeEntry.comparisons.length === 0;
                          const active = selectedCardKind === kind;
                          return (
                            <button
                              key={kind}
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                setSelectedCardKind(kind);
                                setCardFeedback(null);
                              }}
                              className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                                active
                                  ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {CARD_KIND_LABELS[kind]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      {duplicateForKind ? (
                        <button
                          type="button"
                          onClick={() => onJumpToMemory?.(activeEntry.subject)}
                          className="flex-1 min-h-[46px] px-4 py-2 rounded-2xl bg-[#EEF5F4] dark:bg-[#132928] text-[#0E746D] dark:text-[#5EEAD4] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#DFEEEC] dark:hover:bg-[#183534] transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          <span>已有「{CARD_KIND_LABELS[selectedCardKind]}」· 去记忆库复习</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddToMemoryCards(activeEntry)}
                          className="flex-1 min-h-[46px] px-4 py-2 rounded-2xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>加入我的记忆卡（{CARD_KIND_LABELS[selectedCardKind]}）</span>
                        </button>
                      )}
                    </div>

                    {cardFeedback && cardFeedback.entryId === activeEntry.id && (
                      <p
                        role="status"
                        className={`text-xs font-medium ${
                          cardFeedback.isDuplicate
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {cardFeedback.message}
                      </p>
                    )}
                  </div>
                </>
              )}
            </article>
          ) : (
            <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              从左侧选择一条知识点查看详情。
            </div>
          )}
        </section>
      </div>

      {/* Course Note -> AI Draft Knowledge Entry Modal (Full Editable Review Gate) */}
      {showDraftModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="draft-knowledge-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full max-w-xl rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#151F24] border border-slate-200 dark:border-slate-800 p-6 sheet-safe-bottom sm:pb-6 shadow-xl max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="draft-knowledge-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {draftEditor ? '核对并修订词条草稿' : '录入新词条'}
              </h2>
              <button
                type="button"
                onClick={() => setShowDraftModal(false)}
                aria-label="关闭整理词条弹窗"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {draftEditor ? (
              <div className="mt-4 space-y-3.5">
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  以下所有字段均会在收录前写入词典，请逐项核对数值、鉴别表和挖空内容后再确认：
                </p>

                <div className="space-y-3 rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/80 dark:border-slate-800 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="draft-subject" className="block text-[11px] font-medium text-slate-500">
                        归属科目
                      </label>
                      <select
                        id="draft-subject"
                        value={draftEditor.subject}
                        onChange={(e) =>
                          setDraftEditor((prev) =>
                            prev ? { ...prev, subject: e.target.value as NursingSubject } : prev
                          )
                        }
                        className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {NURSING_SUBJECTS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="draft-chapter" className="block text-[11px] font-medium text-slate-500">
                        所属章节
                      </label>
                      <input
                        id="draft-chapter"
                        type="text"
                        value={draftEditor.chapter}
                        onChange={(e) =>
                          setDraftEditor((prev) => (prev ? { ...prev, chapter: e.target.value } : prev))
                        }
                        className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="draft-title" className="block text-[11px] font-medium text-slate-500">
                        词条标题
                      </label>
                      <input
                        id="draft-title"
                        type="text"
                        value={draftEditor.title}
                        onChange={(e) =>
                          setDraftEditor((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                        }
                        className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="draft-aliases" className="block text-[11px] font-medium text-slate-500">
                        检索别名 / 缩写
                      </label>
                      <input
                        id="draft-aliases"
                        type="text"
                        value={draftEditor.aliasesText}
                        onChange={(e) =>
                          setDraftEditor((prev) =>
                            prev ? { ...prev, aliasesText: e.target.value } : prev
                          )
                        }
                        className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="draft-summary" className="block text-[11px] font-medium text-slate-500">
                      一句话理解
                    </label>
                    <textarea
                      id="draft-summary"
                      rows={2}
                      value={draftEditor.summary}
                      onChange={(e) =>
                        setDraftEditor((prev) => (prev ? { ...prev, summary: e.target.value } : prev))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="draft-keypoints" className="block text-[11px] font-medium text-slate-500">
                      考试重点（每行一条）
                    </label>
                    <textarea
                      id="draft-keypoints"
                      rows={3}
                      value={draftEditor.keyPointsText}
                      onChange={(e) =>
                        setDraftEditor((prev) =>
                          prev ? { ...prev, keyPointsText: e.target.value } : prev
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="draft-clinical" className="block text-[11px] font-medium text-slate-500">
                      临床更新提醒（选填）
                    </label>
                    <textarea
                      id="draft-clinical"
                      rows={2}
                      value={draftEditor.clinicalUpdate}
                      onChange={(e) =>
                        setDraftEditor((prev) =>
                          prev ? { ...prev, clinicalUpdate: e.target.value } : prev
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="draft-mnemonic" className="block text-[11px] font-medium text-slate-500">
                      记忆方法 / 口诀
                    </label>
                    <input
                      id="draft-mnemonic"
                      type="text"
                      value={draftEditor.mnemonic}
                      onChange={(e) =>
                        setDraftEditor((prev) => (prev ? { ...prev, mnemonic: e.target.value } : prev))
                      }
                      className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="draft-cloze" className="block text-[11px] font-medium text-slate-500">
                      填空句模板（选填，用 {'{{答案}}'} 标记挖空）
                    </label>
                    <input
                      id="draft-cloze"
                      type="text"
                      value={draftEditor.suggestedCloze}
                      onChange={(e) =>
                        setDraftEditor((prev) =>
                          prev ? { ...prev, suggestedCloze: e.target.value } : prev
                        )
                      }
                      className="mt-1 w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Structured Comparisons in Review Gate */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-500">
                        容易混淆对比（对比项 | A | B）
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftEditor((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  comparisons: [
                                    ...prev.comparisons,
                                    { titleA: prev.title || '项目 A', titleB: '', rowsText: '' },
                                  ],
                                }
                              : prev
                          )
                        }
                        className="text-[11px] font-semibold text-[#0E746D] dark:text-[#5EEAD4]"
                      >
                        + 添加对比
                      </button>
                    </div>
                    {draftEditor.comparisons.map((comp, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={comp.titleA}
                            onChange={(e) =>
                              setDraftEditor((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      comparisons: prev.comparisons.map((item, i) =>
                                        i === idx ? { ...item, titleA: e.target.value } : item
                                      ),
                                    }
                                  : prev
                              )
                            }
                            placeholder="项目 A"
                            className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-2 text-xs"
                          />
                          <span className="text-[11px] text-slate-400">vs</span>
                          <input
                            type="text"
                            value={comp.titleB}
                            onChange={(e) =>
                              setDraftEditor((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      comparisons: prev.comparisons.map((item, i) =>
                                        i === idx ? { ...item, titleB: e.target.value } : item
                                      ),
                                    }
                                  : prev
                              )
                            }
                            placeholder="项目 B"
                            className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDraftEditor((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      comparisons: prev.comparisons.filter((_, i) => i !== idx),
                                    }
                                  : prev
                              )
                            }
                            aria-label="删除对比组"
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-rose-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={comp.rowsText}
                          onChange={(e) =>
                            setDraftEditor((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    comparisons: prev.comparisons.map((item, i) =>
                                      i === idx ? { ...item, rowsText: e.target.value } : item
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-2 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {draftError && (
                  <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                    {draftError}
                  </p>
                )}

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoCreateCard}
                    onChange={(e) => setAlsoCreateCard(e.target.checked)}
                    className="h-4 w-4 accent-[#0E746D]"
                  />
                  <span>同时加入记忆卡</span>
                </label>

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftEditor(null);
                      setDraftError('');
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    返回重写
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDraftEntry}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58]"
                  >
                    确认已核对并收录
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleDraftSubmit} className="mt-4 space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  当前跟学：{currentCourseSubject} · {currentCourseChapter}
                </p>

                <div>
                  <label
                    htmlFor="course-note-input"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    难记知识点或听课笔记
                  </label>
                  <textarea
                    id="course-note-input"
                    rows={4}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="例如：洋地黄和排钾利尿剂合用为什么容易中毒？或者粘贴一段难记数值…"
                    className="mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
                    请勿输入真实患者姓名、住院号、身份证号或手机号。
                  </p>
                </div>

                {draftError && (
                  <div role="alert" className="space-y-1.5">
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                      {draftError}
                    </p>
                    {needAuthPrompt && onOpenSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowDraftModal(false);
                          onOpenSettings();
                        }}
                        className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] underline"
                      >
                        立即打开设置输入邀请码
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDraftModal(false)}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-600 dark:text-slate-300"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={draftLoading}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] disabled:opacity-60 inline-flex items-center gap-2"
                  >
                    {draftLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{draftLoading ? '正在整理词条…' : '生成词条草稿供核对'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
