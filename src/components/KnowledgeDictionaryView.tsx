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
import {
  NURSING_SUBJECTS,
  type CardKind,
  type KnowledgeEntry,
  type NursingSubject,
  type StudyFlashcard,
} from '../types/study';
import { apiFetch } from '../utils/apiClient';
import {
  CARD_KIND_LABELS,
  findDuplicateCardForEntry,
  searchKnowledgeEntries,
} from '../utils/knowledgeSearch';

interface DraftedEntryPayload {
  title: string;
  aliases: string[];
  subject: NursingSubject;
  chapter: string;
  summary: string;
  keyPoints: string[];
  mnemonic: string;
  comparisons: Array<{ versus: string; distinction: string }>;
  suggestedCloze?: string;
}

interface KnowledgeDictionaryViewProps {
  entries: KnowledgeEntry[];
  cards: StudyFlashcard[];
  initialQuery?: string;
  initialEntryId?: string | null;
  initialStarredOnly?: boolean;
  currentCourseSubject?: NursingSubject;
  currentCourseChapter?: string;
  onUpdateCourseProgress: (subject: NursingSubject, chapter: string) => void;
  onSelectEntry?: (entryId: string) => void;
  onToggleStar: (entryId: string) => void;
  onUpdateEntry: (
    entryId: string,
    patch: Partial<Pick<KnowledgeEntry, 'title' | 'summary' | 'keyPoints' | 'mnemonic'>>
  ) => void;
  onAddEntry: (
    draft: Omit<KnowledgeEntry, 'id' | 'createdAt' | 'relatedEntryIds'>
  ) => KnowledgeEntry;
  onAddCardFromEntry: (
    entry: KnowledgeEntry,
    kind: CardKind
  ) => { added: boolean; duplicateCardId?: string; createdCard?: StudyFlashcard };
  onJumpToMemory?: (subject?: NursingSubject) => void;
  onOpenSettings?: () => void;
}

const HOT_QUERIES = ['洋地黄', 'COPD', '低钾', '硫酸镁', '产后出血', '输血', 'DKA'];

function getVerificationText(status: KnowledgeEntry['verificationStatus']): {
  label: string;
  warn: boolean;
} {
  if (status === 'ai-unverified') return { label: 'AI 整理 · 待核对', warn: true };
  if (status === 'user-verified') return { label: '本人已核对', warn: false };
  return { label: '教材核对词条', warn: false };
}

export const KnowledgeDictionaryView: React.FC<KnowledgeDictionaryViewProps> = ({
  entries,
  cards,
  initialQuery = '',
  initialEntryId = null,
  initialStarredOnly = false,
  currentCourseSubject = '基础知识',
  currentCourseChapter = '循环系统 · 心力衰竭与用药',
  onUpdateCourseProgress,
  onSelectEntry,
  onToggleStar,
  onUpdateEntry,
  onAddEntry,
  onAddCardFromEntry,
  onJumpToMemory,
  onOpenSettings,
}) => {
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

  // Inline entry editing state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editSummary, setEditSummary] = useState('');
  const [editPointsText, setEditPointsText] = useState('');
  const [editMnemonic, setEditMnemonic] = useState('');

  // Lightweight Course Companion state (陶老师跟学章节)
  const [editingCourse, setEditingCourse] = useState(false);
  const [courseSubjectInput, setCourseSubjectInput] = useState<NursingSubject>(currentCourseSubject);
  const [courseChapterInput, setCourseChapterInput] = useState(currentCourseChapter);

  // Course Note -> AI Draft Knowledge Entry Modal
  const [showDraftModal, setShowDraftModal] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [needAuthPrompt, setNeedAuthPrompt] = useState(false);
  const [draftedEntry, setDraftedEntry] = useState<DraftedEntryPayload | null>(null);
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
    setEditSummary(entry.summary);
    setEditPointsText(entry.keyPoints.join('\n'));
    setEditMnemonic(entry.mnemonic);
  };

  const saveEditEntry = () => {
    if (!editingEntryId || !editSummary.trim()) return;
    const points = editPointsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    onUpdateEntry(editingEntryId, {
      summary: editSummary.trim(),
      keyPoints: points.length > 0 ? points : [editSummary.trim()],
      mnemonic: editMnemonic.trim() || '结合临床红线与口诀记忆',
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
      setDraftedEntry(data as DraftedEntryPayload);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '整理失败，请稍后重试。');
    } finally {
      setDraftLoading(false);
    }
  };

  const handleConfirmDraftEntry = () => {
    if (!draftedEntry) return;
    const created = onAddEntry({
      title: draftedEntry.title,
      aliases: draftedEntry.aliases ?? [],
      subject: draftedEntry.subject,
      chapter: draftedEntry.chapter,
      summary: draftedEntry.summary,
      keyPoints: draftedEntry.keyPoints,
      mnemonic: draftedEntry.mnemonic,
      comparisons: draftedEntry.comparisons ?? [],
      sourceRefs: [`课程笔记整理 · ${currentCourseChapter}`],
      verificationStatus: 'user-verified',
    });
    if (alsoCreateCard) {
      onAddCardFromEntry(created, draftedEntry.suggestedCloze ? 'cloze' : 'concept');
    }
    setSelectedId(created.id);
    setMobileShowDetail(true);
    setShowDraftModal(false);
    setDraftedEntry(null);
    setNoteInput('');
    setQuery('');
    setSubjectFilter('全部');
    setStarredOnly(false);
  };

  const verification = activeEntry ? getVerificationText(activeEntry.verificationStatus) : null;

  return (
    <div className="space-y-5">
      {/* Top Global Dictionary Search + Lightweight Course Companion Header */}
      <section className="rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              随身护理知识词典
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              不选科目直接查 · 收录{' '}
              <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                {entries.length}
              </span>{' '}
              条高频考点 · 支持缩写、药物、症状与口诀反查
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowDraftModal(true);
              setDraftError('');
              setNeedAuthPrompt(false);
              setDraftedEntry(null);
            }}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>整理听课难记点</span>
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
            placeholder="直接查知识点、缩写、药物、症状或口诀（如 COPD、洋地黄、呼十六）…"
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
                词典里暂未找到「{query}」
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                你可以一键让护小记根据这个知识点整理成结构化词条草稿，核对后收录进词典。
              </p>
              <button
                type="button"
                onClick={() => {
                  setNoteInput(query);
                  setShowDraftModal(true);
                  setDraftedEntry(null);
                  setDraftError('');
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58]"
              >
                用「{query}」整理新词条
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
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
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
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                        {activeEntry.subject}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>{activeEntry.chapter}</span>
                      {verification && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span className={verification.warn ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>
                            {verification.label}
                          </span>
                        </>
                      )}
                    </p>
                    <h2 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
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
                /* Inline Correction Editor */
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0D1418] border border-slate-200 dark:border-slate-700 p-4 space-y-3">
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
                      className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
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

                  {/* 4. 容易混淆 */}
                  {activeEntry.comparisons.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        容易混淆
                      </h3>
                      <div className="space-y-2.5">
                        {activeEntry.comparisons.map((comp, idx) => (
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
                        ))}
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

                  {/* Source line */}
                  {activeEntry.sourceRefs.length > 0 && (
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      参考依据：{activeEntry.sourceRefs.join(' · ')}
                    </p>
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

      {/* Course Note -> AI Draft Knowledge Entry Modal (with explicit Review Gate) */}
      {showDraftModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="draft-knowledge-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#151F24] border border-slate-200 dark:border-slate-800 p-6 sheet-safe-bottom sm:pb-6 shadow-xl max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="draft-knowledge-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {draftedEntry ? '核对词条草稿后收录' : '整理听课难记点 → 收录词典'}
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

            {draftedEntry ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  请先对照陶老师讲义或教材核对数值与结论，确认无误后再写入你的随身词典：
                </p>

                <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5 text-xs">
                  <p className="text-slate-500 dark:text-slate-400">
                    {draftedEntry.subject} · {draftedEntry.chapter}
                  </p>
                  <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {draftedEntry.title}
                  </p>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {draftedEntry.summary}
                  </p>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {draftedEntry.keyPoints.map((p, idx) => (
                      <li key={idx}>{p}</li>
                    ))}
                  </ul>
                  <p className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                    口诀：{draftedEntry.mnemonic}
                  </p>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoCreateCard}
                    onChange={(e) => setAlsoCreateCard(e.target.checked)}
                    className="h-4 w-4 accent-[#0E746D]"
                  />
                  <span>同时生成 1 张记忆卡加入今日抗遗忘队列</span>
                </label>

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDraftedEntry(null)}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    返回修改
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDraftEntry}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58]"
                  >
                    我已核对 · 收录到词典
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleDraftSubmit} className="mt-4 space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  当前跟学：{currentCourseSubject} · {currentCourseChapter}。把课上记不住的概念、药物剂量或鉴别点打进来，帮你整理成手机秒查词条。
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
                    placeholder="例如：洋地黄和排钾利尿剂合用为什么容易中毒？或者粘贴一段陶老师讲的难记数值…"
                    className="mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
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
    </div>
  );
};
