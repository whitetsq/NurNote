import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Loader2,
  Pause,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { FeedbackSubmitResult } from '../hooks/useStudyStore';
import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import {
  NURSING_SUBJECTS,
  type ActiveReviewSession,
  type CardKind,
  type ComparisonRow,
  type ContentVerificationStatus,
  type ExternalKnowledgeStore,
  type FsrsRatingKey,
  type NursingSubject,
  type StudyFlashcard,
} from '../types/study';
import { apiFetch } from '../utils/apiClient';
import {
  formatExamAlignmentLabel,
  formatLifecycleStatusLabel,
  formatReleaseStatusLabel,
  formatReviewStatusLabel,
  getExternalSection,
  getExternalUpstreamCardId,
  getRelatedExternalKnowledge,
  isCardRevoked,
  isProductionReleaseBlocked,
} from '../utils/externalKnowledge';
import {
  cardMatchesSubject,
  getDueCards,
  getSchedulingPreview,
} from '../utils/fsrsEngine';
import {
  CARD_KIND_LABELS,
  filterFlashcardsByQuery,
  parseClozeSegments,
} from '../utils/knowledgeSearch';
import { KnowledgeFeedbackModal } from './KnowledgeFeedbackModal';

interface DraftGeneratedCard {
  subject: NursingSubject;
  chapter: string;
  front: string;
  back: string;
  mnemonic: string;
  linkNote: string;
  selected: boolean;
}

interface FlashcardViewProps {
  cards: StudyFlashcard[];
  externalKnowledge?: ExternalKnowledgeStore;
  initialSubject?: NursingSubject | '全部';
  initialDeckMode?: 'due' | 'all' | 'starred' | 'suspended';
  initialSourceFilter?: 'all' | 'external' | 'builtin';
  initialExternalSection?: string;
  initialCandidateId?: string;
  initialSearchQuery?: string;
  activeSession?: ActiveReviewSession | null;
  onPauseSession?: () => void;
  onEndSession?: () => void;
  onOpenKnowledgeEntry?: (entryId: string) => void;
  onOpenExternalCandidate?: (candidateId: string) => void;
  onReview: (cardId: string, rating: FsrsRatingKey) => void;
  onToggleStar: (cardId: string) => void;
  onVerifyCard?: (cardId: string) => void;
  onSetCardSuspended?: (cardId: string, suspended: boolean, reason?: string) => void;
  onSubmitFeedback?: (input: {
    cardId: string;
    category: string;
    comment: string;
    pauseCard: boolean;
  }) => FeedbackSubmitResult;
  onExportFeedbackJson?: (cardIdFilter?: string) => string;
  onUpdateCard: (
    cardId: string,
    patch: Partial<
      Pick<
        StudyFlashcard,
        'front' | 'back' | 'mnemonic' | 'linkNote' | 'clozeText' | 'comparisonPair'
      >
    >
  ) => void;
  onAddCards: (
    cards: Array<{
      subject: NursingSubject;
      chapter: string;
      front: string;
      back: string;
      mnemonic: string;
      linkNote: string;
      source?: 'notes';
      verificationStatus?: ContentVerificationStatus;
    }>
  ) => void;
  onOpenSettings?: () => void;
}

const RATING_BUTTONS: Array<{
  key: FsrsRatingKey;
  label: string;
  tone: string;
}> = [
  {
    key: 'Again',
    label: '忘记',
    tone: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70',
  },
  {
    key: 'Hard',
    label: '困难',
    tone: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70',
  },
  {
    key: 'Good',
    label: '良好',
    tone: 'border-[#B8DCD8] dark:border-[#1E4744] bg-[#EEF5F4] dark:bg-[#132928] text-[#0B5E58] dark:text-[#5EEAD4] hover:bg-[#DEECEA] dark:hover:bg-[#183534]',
  },
  {
    key: 'Easy',
    label: '简单',
    tone: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70',
  },
];

function getProvenanceLabel(card: StudyFlashcard): { text: string; warn: boolean } {
  if (card.verificationStatus === 'external-beta' || card.source === 'external-pack') {
    return { text: '私有试学版 · 待审核', warn: true };
  }
  if (card.verificationStatus === 'ai-unverified') {
    return { text: 'AI生成 · 待核对', warn: true };
  }
  if (card.verificationStatus === 'user-verified') {
    return { text: '已核对', warn: false };
  }
  return { text: '内置参考', warn: false };
}

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  cards,
  externalKnowledge,
  initialSubject = '全部',
  initialDeckMode = 'due',
  initialSourceFilter = 'all',
  initialExternalSection = '全部学科',
  initialCandidateId = '',
  initialSearchQuery = '',
  activeSession = null,
  onPauseSession,
  onEndSession,
  onOpenKnowledgeEntry,
  onOpenExternalCandidate,
  onReview,
  onToggleStar,
  onVerifyCard,
  onSetCardSuspended,
  onSubmitFeedback,
  onExportFeedbackJson,
  onUpdateCard,
  onAddCards,
  onOpenSettings,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<NursingSubject | '全部'>(initialSubject);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'external' | 'builtin'>(
    initialSourceFilter
  );
  const [externalSectionFilter, setExternalSectionFilter] = useState<string>(
    initialExternalSection
  );
  const [candidateIdFilter, setCandidateIdFilter] = useState<string>(initialCandidateId);
  const [cardKindFilter, setCardKindFilter] = useState<CardKind | '全部'>('全部');
  const [deckMode, setDeckMode] = useState<'due' | 'all' | 'starred' | 'suspended'>(
    initialDeckMode
  );
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [revealed, setRevealed] = useState(false);
  const [showPreviousAnswer, setShowPreviousAnswer] = useState(false);
  const [revealedBlanks, setRevealedBlanks] = useState<Record<number, boolean>>({});
  const [browseIndex, setBrowseIndex] = useState(0);
  const [feedbackCard, setFeedbackCard] = useState<StudyFlashcard | null>(null);

  // Full inline card correction / edit state (supports front, back, mnemonic, linkNote, clozeText, comparisonPair)
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editMnemonic, setEditMnemonic] = useState('');
  const [editLinkNote, setEditLinkNote] = useState('');
  const [editClozeText, setEditClozeText] = useState('');
  const [editCompTitleA, setEditCompTitleA] = useState('');
  const [editCompTitleB, setEditCompTitleB] = useState('');
  const [editCompRows, setEditCompRows] = useState<ComparisonRow[]>([]);

  // Import Notes / PDF Handout AI modal state + Review Gate
  const handoutInputRef = useRef<HTMLInputElement | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [notesInput, setNotesInput] = useState('');
  const [notesSubject, setNotesSubject] = useState<NursingSubject>('专业知识');
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [filePrivacyConfirmed, setFilePrivacyConfirmed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [importError, setImportError] = useState('');
  const [needAuthPrompt, setNeedAuthPrompt] = useState(false);
  const [importSuccess, setImportSuccess] = useState('');
  const [draftCards, setDraftCards] = useState<DraftGeneratedCard[]>([]);

  const now = new Date();

  const inMicroSession = Boolean(activeSession && activeSession.cardIds.length > 0);
  const externalCardCount = useMemo(
    () => cards.filter((c) => c.source === 'external-pack').length,
    [cards]
  );
  const suspendedCardCount = useMemo(
    () => cards.filter((c) => c.suspended || isCardRevoked(c)).length,
    [cards]
  );
  const externalSections = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) {
      if (c.source === 'external-pack' && c.externalMeta?.candidatePath?.length) {
        set.add(getExternalSection(c.externalMeta.candidatePath));
      }
    }
    return Array.from(set);
  }, [cards]);

  const activeQueue = useMemo(() => {
    if (inMicroSession && activeSession) {
      const completed = new Set(activeSession.completedIds);
      const cardMap = new Map(cards.map((c) => [c.id, c]));
      return activeSession.cardIds
        .filter((id) => !completed.has(id))
        .map((id) => cardMap.get(id))
        .filter((c): c is StudyFlashcard => c !== undefined && !c.suspended && !isCardRevoked(c));
    }

    let pool = cards;
    if (sourceFilter === 'external') {
      pool = pool.filter((c) => c.source === 'external-pack');
    } else if (sourceFilter === 'builtin') {
      pool = pool.filter((c) => c.source !== 'external-pack');
    }

    if (externalSectionFilter !== '全部学科') {
      pool = pool.filter(
        (c) =>
          c.externalMeta?.candidatePath &&
          getExternalSection(c.externalMeta.candidatePath) === externalSectionFilter
      );
    }

    if (candidateIdFilter) {
      pool = pool.filter((c) => c.externalMeta?.candidateId === candidateIdFilter);
    }

    let list: StudyFlashcard[];
    if (deckMode === 'suspended') {
      list = pool.filter((c) => {
        if (!c.suspended && !isCardRevoked(c)) return false;
        if (!cardMatchesSubject(c, subjectFilter)) return false;
        return true;
      });
    } else if (deckMode === 'due') {
      list = getDueCards(pool, now, subjectFilter);
    } else {
      list = pool.filter((c) => {
        if (c.suspended || isCardRevoked(c)) return false;
        if (!cardMatchesSubject(c, subjectFilter)) return false;
        if (deckMode === 'starred' && !c.starred) return false;
        return true;
      });
    }

    if (cardKindFilter !== '全部') {
      list = list.filter((c) => (c.cardKind ?? 'concept') === cardKindFilter);
    }

    if (searchQuery.trim()) {
      list = filterFlashcardsByQuery(list, searchQuery);
    }

    return list;
  }, [
    activeSession,
    inMicroSession,
    cards,
    sourceFilter,
    externalSectionFilter,
    candidateIdFilter,
    deckMode,
    subjectFilter,
    cardKindFilter,
    searchQuery,
    now,
  ]);

  const currentCard =
    inMicroSession || deckMode === 'due'
      ? activeQueue[0]
      : activeQueue[browseIndex % Math.max(1, activeQueue.length)];

  const currentFact = useMemo(() => {
    const fId = currentCard?.externalMeta?.factId;
    if (!fId || !externalKnowledge) return undefined;
    return externalKnowledge.facts[fId];
  }, [currentCard, externalKnowledge]);

  const currentRelatedExternal = useMemo(() => {
    const fId = currentCard?.externalMeta?.factId;
    if (!fId || !externalKnowledge) return { sameCandidate: [], sameTopic: [] };
    return getRelatedExternalKnowledge(fId, externalKnowledge.facts, cards);
  }, [currentCard, externalKnowledge, cards]);

  const currentKind: CardKind = currentCard?.cardKind ?? 'concept';

  const clozeSegments = useMemo(() => {
    if (!currentCard?.clozeText) return [];
    return parseClozeSegments(currentCard.clozeText);
  }, [currentCard?.clozeText]);

  const schedulePreview = useMemo(() => {
    if (!currentCard) return null;
    return getSchedulingPreview(currentCard, now);
  }, [currentCard, now]);

  const resetCardViewState = () => {
    setRevealed(false);
    setShowPreviousAnswer(false);
    setRevealedBlanks({});
    setEditingCardId(null);
  };

  const handleRate = (rating: FsrsRatingKey) => {
    if (!currentCard) return;
    onReview(currentCard.id, rating);
    resetCardViewState();
    if (!inMicroSession && deckMode !== 'due') {
      setBrowseIndex((idx) => idx + 1);
    }
  };

  const startEditCard = (card: StudyFlashcard) => {
    setEditingCardId(card.id);
    setEditFront(card.front);
    setEditBack(card.back);
    setEditMnemonic(card.mnemonic);
    setEditLinkNote(card.linkNote);
    setEditClozeText(card.clozeText ?? '');
    setEditCompTitleA(card.comparisonPair?.titleA ?? '');
    setEditCompTitleB(card.comparisonPair?.titleB ?? '');
    setEditCompRows(
      card.comparisonPair?.rows?.map((r) => ({ ...r })) ?? [
        { aspect: '对比项', a: '', b: '' },
      ]
    );
  };

  const saveEditCard = () => {
    if (!editingCardId || !currentCard) return;
    const trimmedFront = editFront.trim();
    const trimmedBack = editBack.trim();
    const trimmedMnemonic = editMnemonic.trim();
    if (!trimmedFront || !trimmedBack) return;

    const patch: Partial<
      Pick<
        StudyFlashcard,
        'front' | 'back' | 'mnemonic' | 'linkNote' | 'clozeText' | 'comparisonPair'
      >
    > = {
      front: trimmedFront,
      back: trimmedBack,
      mnemonic: trimmedMnemonic || '请结合教材记忆关键数值',
      linkNote: editLinkNote.trim() || currentCard.linkNote,
    };

    if ((currentCard.cardKind ?? 'concept') === 'cloze') {
      patch.clozeText = editClozeText.trim() || currentCard.clozeText;
    }

    if ((currentCard.cardKind ?? 'concept') === 'comparison') {
      const cleanRows = editCompRows
        .map((r) => ({
          aspect: r.aspect.trim(),
          a: r.a.trim(),
          b: r.b.trim(),
        }))
        .filter((r) => r.aspect || r.a || r.b);
      patch.comparisonPair = {
        titleA: editCompTitleA.trim() || currentCard.comparisonPair?.titleA || '项目 A',
        titleB: editCompTitleB.trim() || currentCard.comparisonPair?.titleB || '项目 B',
        rows:
          cleanRows.length > 0
            ? cleanRows
            : currentCard.comparisonPair?.rows ?? [{ aspect: '核心区别', a: '—', b: '—' }],
      };
    }

    onUpdateCard(editingCardId, patch);
    setEditingCardId(null);
  };

  const speakMnemonic = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  };

  const handleHandoutSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    if (file.size > 10 * 1024 * 1024) {
      setImportError('文件大小请控制在 10MB 以内。');
      return;
    }

    if (file.type === 'text/plain' || file.name.endsWith('.txt') || file.name.endsWith('.md')) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        setNotesInput((prev) => (prev ? `${prev}\n\n${text}` : text));
        setUploadedFile(null);
      };
      reader.readAsText(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx !== -1) {
        setUploadedFile({
          name: file.name,
          mimeType: file.type || 'application/pdf',
          base64: result.slice(commaIdx + 1),
        });
        setFilePrivacyConfirmed(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError('');
    setNeedAuthPrompt(false);
    setImportSuccess('');
    if (!notesInput.trim() && !uploadedFile) {
      setImportError('请先上传讲义截图/文本笔记，或粘贴网课笔记内容。');
      return;
    }
    if (uploadedFile && !filePrivacyConfirmed) {
      setImportError('请先勾选确认上传的讲义图片/PDF 不含真实患者隐私信息。');
      return;
    }
    const privacyCheck = detectPatientPrivacyRisk(
      [notesInput, uploadedFile?.name ?? ''].filter(Boolean).join('\n')
    );
    if (privacyCheck.hasRisk) {
      setImportError(privacyCheck.reason || '检测到疑似真实患者隐私信息，请删除后再提交。');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch('/api/ai/generate-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: notesInput.trim() || undefined,
          fileBase64: uploadedFile?.base64,
          fileMimeType: uploadedFile?.mimeType,
          fileName: uploadedFile?.name,
          subjectHint: notesSubject,
          count: 5,
          privacyConfirmed: uploadedFile ? filePrivacyConfirmed : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'AUTH_REQUIRED') {
          setNeedAuthPrompt(true);
        }
        throw new Error(data.error || '生成闪卡失败，请稍后重试。');
      }
      if (!Array.isArray(data.cards) || data.cards.length === 0) {
        throw new Error('未能从内容中提取出有效考点，请补充更完整的医学描述。');
      }
      if (typeof data.privacyWarning === 'string' && data.privacyWarning.trim()) {
        setImportError(data.privacyWarning);
      }
      setDraftCards(
        data.cards.map((c: Omit<DraftGeneratedCard, 'selected'>) => ({
          ...c,
          selected: true,
        }))
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '生成失败，请稍后再试。');
    } finally {
      setGenerating(false);
    }
  };

  const updateDraftCardField = <K extends keyof DraftGeneratedCard>(
    index: number,
    field: K,
    value: DraftGeneratedCard[K]
  ) => {
    setDraftCards((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const handleConfirmDraftCards = () => {
    setImportError('');
    const selectedEntries = draftCards
      .map((card, idx) => ({ card, idx }))
      .filter(({ card }) => card.selected);
    if (selectedEntries.length === 0) {
      setImportError('请至少保留 1 张已核对的闪卡。');
      return;
    }

    const invalid = selectedEntries.find(
      ({ card }) => !card.front.trim() || !card.back.trim()
    );
    if (invalid) {
      setImportError(`第 ${invalid.idx + 1} 张草稿卡的题干或答案解析不能为空，请补充后再加入。`);
      return;
    }

    onAddCards(
      selectedEntries.map(({ card }) => ({
        subject: card.subject,
        chapter: card.chapter.trim() || '自定义讲义笔记',
        front: card.front.trim(),
        back: card.back.trim(),
        mnemonic: card.mnemonic.trim() || '结合教材与口诀记忆',
        linkNote: card.linkNote.trim() || '建议对照词典与错题巩固',
        source: 'notes' as const,
        verificationStatus: 'user-verified' as const,
      }))
    );
    setImportSuccess(`已核对并加入 ${selectedEntries.length} 张新记忆卡到今日复习队列。`);
    setDraftCards([]);
    setNotesInput('');
    setUploadedFile(null);
    setFilePrivacyConfirmed(false);
    if (handoutInputRef.current) handoutInputRef.current.value = '';
    setDeckMode('due');
    setSubjectFilter('全部');
    resetCardViewState();
  };

  const provenance = currentCard ? getProvenanceLabel(currentCard) : null;

  return (
    <div className="space-y-5">
      {/* Active Timed Micro-Session Banner */}
      {inMicroSession && activeSession && (
        <div
          role="region"
          aria-label="碎片定时复习进度"
          className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] border border-[#CBE0DD] dark:border-[#1E3B40] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-sm">
            <Clock className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              约 {activeSession.durationMin} 分钟碎片复习
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono-num text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]">
              {activeSession.completedIds.length}/{activeSession.cardIds.length}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onPauseSession && (
              <button
                type="button"
                onClick={onPauseSession}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>暂停</span>
              </button>
            )}
            {onEndSession && (
              <button
                type="button"
                onClick={() => {
                  onEndSession();
                  resetCardViewState();
                }}
                className="min-h-[38px] px-3 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap"
              >
                退出定时
              </button>
            )}
          </div>
        </div>
      )}

      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[17px] sm:text-lg font-bold text-slate-900 dark:text-slate-50">
            记忆卡
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            当前队列 {activeQueue.length} 张
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowImport(true);
            setImportError('');
            setNeedAuthPrompt(false);
            setImportSuccess('');
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>导入笔记制卡</span>
        </button>
      </div>

      {/* Filters Row (hidden during focused timed micro-session so user stays in flow) */}
      {!inMicroSession && (
        <div className="space-y-2.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <label htmlFor="memory-search-input" className="sr-only">
                搜索记忆卡
              </label>
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="memory-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setBrowseIndex(0);
                  resetCardViewState();
                }}
                placeholder="搜卡片题干、数值或口诀…"
                className="w-full min-h-[40px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131C21] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空卡片搜索"
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="按卡片形态筛选"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
              >
                {(['全部', 'concept', 'cloze', 'comparison'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      setCardKindFilter(kind);
                      setBrowseIndex(0);
                      resetCardViewState();
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      cardKindFilter === kind
                        ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {kind === '全部' ? '全形态' : CARD_KIND_LABELS[kind]}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="卡片范围筛选"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
              >
                {[
                  { id: 'due', label: '今日到期' },
                  { id: 'all', label: '全部卡片' },
                  { id: 'starred', label: '收藏' },
                  ...(suspendedCardCount > 0 || deckMode === 'suspended'
                    ? [{ id: 'suspended', label: `暂停 / 撤回 (${suspendedCardCount})` }]
                    : []),
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDeckMode(item.id as 'due' | 'all' | 'starred' | 'suspended');
                      setBrowseIndex(0);
                      resetCardViewState();
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      deckMode === item.id
                        ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Source & External Discipline Filter Strip (shown when external knowledge pack is imported) */}
          {externalCardCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="按卡片来源筛选"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
              >
                {[
                  { id: 'all', label: `全部来源 (${cards.length})` },
                  { id: 'external', label: `章节试学库 (${externalCardCount})` },
                  { id: 'builtin', label: `词典与自建 (${cards.length - externalCardCount})` },
                ].map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => {
                      setSourceFilter(src.id as 'all' | 'external' | 'builtin');
                      if (src.id !== 'external') {
                        setExternalSectionFilter('全部学科');
                        setCandidateIdFilter('');
                      }
                      setBrowseIndex(0);
                      resetCardViewState();
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      sourceFilter === src.id
                        ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>

              {sourceFilter === 'external' && externalSections.length > 0 && (
                <div
                  role="group"
                  aria-label="按外置知识库学科筛选"
                  className="flex items-center gap-1.5 overflow-x-auto max-w-full"
                >
                  {['全部学科', ...externalSections].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setExternalSectionFilter(sec);
                        setCandidateIdFilter('');
                        setBrowseIndex(0);
                        resetCardViewState();
                      }}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        externalSectionFilter === sec
                          ? 'bg-[#0E746D] text-white'
                          : 'bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              )}

              {candidateIdFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setCandidateIdFilter('');
                    setBrowseIndex(0);
                    resetCardViewState();
                  }}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#EEF5F4] dark:bg-[#132629] border border-[#CBE0DD] dark:border-[#1E3B40] text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] inline-flex items-center gap-1"
                >
                  <span className="font-mono-num">考点 {candidateIdFilter}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <div
            role="group"
            aria-label="按科目筛选闪卡"
            className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 md:pb-0"
          >
            {(['全部', ...NURSING_SUBJECTS] as const).map((subj) => {
              const active = subjectFilter === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => {
                    setSubjectFilter(subj);
                    setBrowseIndex(0);
                    resetCardViewState();
                  }}
                  className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
        </div>
      )}

      {/* Study Card Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          {currentCard ? (
            <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-7 flex flex-col justify-between min-h-[360px]">
              {/* Card Metadata Top Line (clean unboxed typography, zero-pill) */}
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0 truncate">
                    <span className="font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                      {CARD_KIND_LABELS[currentKind]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {currentCard.externalMeta?.subjectClassificationSource === 'inferred'
                        ? `推断分类 · ${currentCard.subject}`
                        : currentCard.externalMeta?.examSubjects &&
                          currentCard.externalMeta.examSubjects.length > 1
                        ? currentCard.externalMeta.examSubjects.join(' / ')
                        : currentCard.subject}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{currentCard.chapter}</span>
                    {provenance && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            provenance.warn
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : ''
                          }
                        >
                          {provenance.text}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleStar(currentCard.id)}
                    aria-label={currentCard.starred ? '取消收藏该记忆卡' : '收藏该记忆卡'}
                    className={`min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl transition-colors ${
                      currentCard.starred
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <Bookmark
                      className="w-5 h-5"
                      fill={currentCard.starred ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>

                {/* External Knowledge Beta & Governance Strip */}
                {currentCard.source === 'external-pack' && currentCard.externalMeta && (
                  <div className="mt-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span className="font-semibold">私有试学版</span>
                      <span>·</span>
                      <span>{formatReviewStatusLabel(currentCard.externalMeta.reviewStatus)}</span>
                      {isProductionReleaseBlocked(
                        currentCard.externalMeta.productionReleaseStatus
                      ) && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-rose-700 dark:text-rose-300">
                            {formatReleaseStatusLabel(
                              currentCard.externalMeta.productionReleaseStatus
                            )}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span>不用于临床决策</span>
                    </div>
                    <span className="font-mono-num text-amber-800/80 dark:text-amber-300/80 shrink-0">
                      rev.{currentCard.externalMeta.revision} · {currentCard.externalMeta.requirement}
                    </span>
                  </div>
                )}

                {isCardRevoked(currentCard) ? (
                  <div className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-900/70 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                    <strong className="font-semibold">
                      {formatLifecycleStatusLabel(currentCard.externalMeta?.lifecycleStatus)}：
                    </strong>
                    此卡已被上游知识库撤回，不再进入任何 FSRS 复习队列
                    {currentCard.externalMeta?.revokedReason
                      ? `（${currentCard.externalMeta.revokedReason}）`
                      : ''}
                    {currentCard.externalMeta?.supersededBy
                      ? ` · 替代项：${currentCard.externalMeta.supersededBy}`
                      : ''}
                  </div>
                ) : (
                  <>
                    {currentCard.externalMeta?.needsRelearn && (
                      <div className="mt-3 rounded-xl bg-[#EEF5F4] dark:bg-[#132629] border border-[#0E746D]/40 dark:border-[#2DD4BF]/40 px-3 py-2 text-xs text-[#0B5E58] dark:text-[#5EEAD4] flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          答案已实质修订 · 建议重新学习（已保留原复习记录，完成一次复习后解除提醒）
                        </span>
                        {revealed && currentCard.externalMeta.previousBack && (
                          <button
                            type="button"
                            onClick={() => setShowPreviousAnswer((v) => !v)}
                            className="font-semibold underline underline-offset-2 shrink-0"
                          >
                            {showPreviousAnswer ? '隐藏原答案' : '对比修订前答案'}
                          </button>
                        )}
                      </div>
                    )}

                    {currentCard.suspended && (
                      <div className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                        <span>
                          已暂停此卡{currentCard.suspendedReason ? `（${currentCard.suspendedReason}）` : ''}
                        </span>
                        {onSetCardSuspended && (
                          <button
                            type="button"
                            onClick={() => onSetCardSuspended(currentCard.id, false)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-[#131C21] border border-rose-200 dark:border-rose-800 text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] inline-flex items-center gap-1"
                          >
                            <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>恢复学习</span>
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* Front Prompt */}
                <h2 className="mt-4 text-[16px] sm:text-[18px] font-semibold text-slate-900 dark:text-slate-50 leading-relaxed">
                  {currentCard.front}
                </h2>

                {/* Card-Kind Specific Interactive Front Surface */}
                {currentKind === 'cloze' && clozeSegments.length > 0 && (
                  <div className="mt-5 rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] p-4 sm:p-5 text-[15px] leading-loose text-slate-800 dark:text-slate-200">
                    {clozeSegments.map((seg, i) => {
                      if (seg.type === 'text') {
                        return <span key={i}>{seg.value}</span>;
                      }
                      const idx = seg.blankIndex ?? i;
                      const isShown = revealed || Boolean(revealedBlanks[idx]);
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            setRevealedBlanks((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          aria-label={isShown ? `隐藏填空 ${seg.value}` : `点击核对第 ${idx + 1} 个填空`}
                          className={`mx-1 px-2.5 py-0.5 rounded-lg font-semibold align-baseline transition-colors inline-flex items-center ${
                            isShown
                              ? 'bg-[#DFF0EE] dark:bg-[#173332] text-[#0B5E58] dark:text-[#5EEAD4]'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#E7F2F0] dark:hover:bg-[#162B2D]'
                          }`}
                        >
                          {isShown ? seg.value : '点此回忆'}
                        </button>
                      );
                    })}
                    {!revealed && (
                      <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
                        点击空位可逐个查看
                      </p>
                    )}
                  </div>
                )}

                {currentKind === 'comparison' && currentCard.comparisonPair && !revealed && (
                  <div className="mt-5 rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] p-4 sm:p-5 space-y-2.5">
                    <div className="grid grid-cols-2 gap-3 text-center">
                      <div className="rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {currentCard.comparisonPair.titleA}
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {currentCard.comparisonPair.titleB}
                      </div>
                    </div>
                    <p className="text-xs text-center text-slate-500 dark:text-slate-400">
                      对比项：{currentCard.comparisonPair.rows.map((r) => r.aspect).join(' / ')}
                    </p>
                  </div>
                )}

                {/* Back Reveal Area */}
                {revealed ? (
                  <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    {editingCardId === currentCard.id ? (
                      <div className="space-y-3 rounded-2xl bg-slate-50 dark:bg-[#0D1418] p-4 border border-slate-200 dark:border-slate-700">
                        <div>
                          <label
                            htmlFor="edit-card-front"
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            修订题干
                          </label>
                          <input
                            id="edit-card-front"
                            type="text"
                            value={editFront}
                            onChange={(e) => setEditFront(e.target.value)}
                            className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        {currentKind === 'cloze' && (
                          <div>
                            <label
                              htmlFor="edit-card-cloze"
                              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                            >
                              修订填空句（用 {'{{答案}}'} 标记挖空）
                            </label>
                            <textarea
                              id="edit-card-cloze"
                              rows={2}
                              value={editClozeText}
                              onChange={(e) => setEditClozeText(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-sm text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        {currentKind === 'comparison' && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                修订对比表
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditCompRows((prev) => [
                                    ...prev,
                                    { aspect: '', a: '', b: '' },
                                  ])
                                }
                                className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]"
                              >
                                + 加一行
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={editCompTitleA}
                                onChange={(e) => setEditCompTitleA(e.target.value)}
                                placeholder="项目 A 名称"
                                className="min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="text"
                                value={editCompTitleB}
                                onChange={(e) => setEditCompTitleB(e.target.value)}
                                placeholder="项目 B 名称"
                                className="min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div className="space-y-1.5">
                              {editCompRows.map((row, idx) => (
                                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                                  <input
                                    type="text"
                                    value={row.aspect}
                                    onChange={(e) =>
                                      setEditCompRows((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, aspect: e.target.value } : item
                                        )
                                      )
                                    }
                                    placeholder="对比项"
                                    className="col-span-3 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={row.a}
                                    onChange={(e) =>
                                      setEditCompRows((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, a: e.target.value } : item
                                        )
                                      )
                                    }
                                    placeholder="A 特点"
                                    className="col-span-4 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={row.b}
                                    onChange={(e) =>
                                      setEditCompRows((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, b: e.target.value } : item
                                        )
                                      )
                                    }
                                    placeholder="B 特点"
                                    className="col-span-4 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditCompRows((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    aria-label="删除此对比行"
                                    className="col-span-1 min-h-[34px] flex items-center justify-center text-slate-400 hover:text-rose-600"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="edit-card-back"
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            修订考点解析
                          </label>
                          <textarea
                            id="edit-card-back"
                            rows={3}
                            value={editBack}
                            onChange={(e) => setEditBack(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2.5 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit-card-mnemonic"
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            修订记忆口诀
                          </label>
                          <input
                            id="edit-card-mnemonic"
                            type="text"
                            value={editMnemonic}
                            onChange={(e) => setEditMnemonic(e.target.value)}
                            className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit-card-linknote"
                            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            修订延伸提示
                          </label>
                          <input
                            id="edit-card-linknote"
                            type="text"
                            value={editLinkNote}
                            onChange={(e) => setEditLinkNote(e.target.value)}
                            className="mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCardId(null)}
                            className="min-h-[38px] px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={saveEditCard}
                            className="min-h-[38px] px-3.5 rounded-lg bg-[#0E746D] text-white text-xs font-semibold hover:bg-[#0B5E58] inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>保存并标为已核对</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Structured Comparison Table on Comparison Cards */}
                        {currentKind === 'comparison' && currentCard.comparisonPair && (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-800">
                            <table className="w-full text-left text-xs sm:text-sm border-collapse">
                              <thead>
                                <tr className="bg-[#F6F9F9] dark:bg-[#0E171B] text-slate-700 dark:text-slate-200">
                                  <th className="py-2.5 px-3 font-semibold w-[22%]">对比项</th>
                                  <th className="py-2.5 px-3 font-semibold w-[39%]">
                                    {currentCard.comparisonPair.titleA}
                                  </th>
                                  <th className="py-2.5 px-3 font-semibold w-[39%]">
                                    {currentCard.comparisonPair.titleB}
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {currentCard.comparisonPair.rows.map((row, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2.5 px-3 font-medium text-slate-500 dark:text-slate-400 align-top">
                                      {row.aspect}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 align-top leading-relaxed">
                                      {row.a}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 align-top leading-relaxed">
                                      {row.b}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              {currentCard.source === 'external-pack' ? '参考答案' : '精准考点解析'}
                            </p>
                            <p className="mt-1.5 text-[15px] text-slate-800 dark:text-slate-200 leading-relaxed">
                              {currentCard.back}
                            </p>
                            {showPreviousAnswer && currentCard.externalMeta?.previousBack && (
                              <p className="mt-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                <span className="font-semibold text-amber-800 dark:text-amber-300">
                                  修订前答案：
                                </span>
                                <span className="line-through decoration-rose-400/70">
                                  {currentCard.externalMeta.previousBack}
                                </span>
                              </p>
                            )}
                            {currentFact && currentFact.statement !== currentCard.back && (
                              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                原始知识事实：{currentFact.statement}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                            {currentCard.source === 'external-pack' ? (
                              <>
                                {onSubmitFeedback && onExportFeedbackJson && (
                                  <button
                                    type="button"
                                    onClick={() => setFeedbackCard(currentCard)}
                                    aria-label="提交知识纠错或体验反馈"
                                    className="min-h-[36px] px-2.5 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/60 inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>反馈纠错</span>
                                  </button>
                                )}
                                {onSetCardSuspended && !isCardRevoked(currentCard) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextSuspended = !currentCard.suspended;
                                      onSetCardSuspended(
                                        currentCard.id,
                                        nextSuspended,
                                        nextSuspended ? '学习中手动暂停' : undefined
                                      );
                                      if (nextSuspended) resetCardViewState();
                                    }}
                                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-amber-700 dark:text-slate-400 dark:hover:text-amber-300 inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    {currentCard.suspended ? (
                                      <>
                                        <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>恢复</span>
                                      </>
                                    ) : (
                                      <>
                                        <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>暂停</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                {currentCard.verificationStatus === 'ai-unverified' && onVerifyCard && (
                                  <button
                                    type="button"
                                    onClick={() => onVerifyCard(currentCard.id)}
                                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#132629] inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>标为已核对</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startEditCard(currentCard)}
                                  aria-label="纠错编辑此闪卡"
                                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-[#0E746D] dark:text-slate-400 dark:hover:text-[#5EEAD4] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>纠错</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Mnemonic highlight surface (only shown when a genuine mnemonic exists) */}
                        {currentCard.mnemonic.trim().length > 0 && (
                          <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132629] p-4 flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
                                记忆口诀
                              </p>
                              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                                {currentCard.mnemonic}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => speakMnemonic(currentCard.mnemonic)}
                              aria-label="朗读记忆口诀"
                              className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl flex items-center justify-center text-[#0E746D] dark:text-[#5EEAD4] hover:bg-white/70 dark:hover:bg-slate-800/70 transition-colors"
                            >
                              <Volume2 className="w-5 h-5" />
                            </button>
                          </div>
                        )}

                        {/* External Knowledge Evidence Sources & Related Knowledge */}
                        {currentCard.source === 'external-pack' && currentCard.externalMeta && (
                          <div className="space-y-3">
                            {/* Path & Version Info */}
                            <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  考点归属与来源证据
                                </p>
                                {onOpenExternalCandidate && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenExternalCandidate(currentCard.externalMeta!.candidateId)
                                    }
                                    className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] hover:underline inline-flex items-center gap-0.5"
                                  >
                                    <span>在试学库查看考点</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                              <p className="text-xs text-[#0E746D] dark:text-[#5EEAD4] leading-relaxed">
                                {currentCard.externalMeta.candidatePath.join(' / ')}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                考点 {currentCard.externalMeta.candidateId} ·{' '}
                                {formatExamAlignmentLabel(currentCard.externalMeta.examAlignment)} ·
                                卡片 rev.{currentCard.externalMeta.revision} · origin:
                                {currentCard.externalMeta.originRecordSha256.slice(0, 10)}
                              </p>

                              {currentFact && currentFact.evidence_refs.length > 0 && (
                                <div className="pt-1.5 space-y-1.5">
                                  {currentFact.evidence_refs.map((ref) => {
                                    const src = externalKnowledge?.sources[ref.source];
                                    return (
                                      <div
                                        key={ref.id}
                                        className="rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs space-y-0.5"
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
                                              <span>原文出处</span>
                                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                            </a>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                          {ref.locator}
                                          {ref.pages.length > 0
                                            ? ` · 第 ${ref.pages.join(', ')} 页`
                                            : ''}
                                          {src?.license ? ` · ${src.license}` : ''}
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Related Knowledge (Same Candidate Point / Same Topic) */}
                            {(currentRelatedExternal.sameCandidate.length > 0 ||
                              currentRelatedExternal.sameTopic.length > 0) && (
                              <div className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-2.5">
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  相关知识（同考点 / 同章节）
                                </p>
                                <div className="space-y-1.5">
                                  {currentRelatedExternal.sameCandidate.slice(0, 3).map((rel) => (
                                    <div
                                      key={rel.fact.id}
                                      className="rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs"
                                    >
                                      <p className="font-medium text-slate-800 dark:text-slate-100">
                                        {rel.card?.front ?? rel.fact.statement}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                        同考点 · {rel.card?.back ?? rel.fact.statement}
                                      </p>
                                    </div>
                                  ))}
                                  {currentRelatedExternal.sameTopic.slice(0, 2).map((rel) => (
                                    <button
                                      key={rel.fact.id}
                                      type="button"
                                      onClick={() =>
                                        onOpenExternalCandidate?.(rel.fact.candidate_id)
                                      }
                                      className="w-full text-left rounded-xl bg-white dark:bg-[#131C21] border border-slate-200/70 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-2 text-xs transition-colors"
                                    >
                                      <p className="font-medium text-slate-800 dark:text-slate-100">
                                        {rel.fact.candidate_path[3] ?? rel.fact.candidate_path[2]}：
                                        {rel.card?.front ?? rel.fact.statement}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-[#0E746D] dark:text-[#5EEAD4]">
                                        同章节延伸 · 点击查看完整考点 →
                                      </p>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Cross link + Jump back to authoritative Dictionary Entry (for non-external cards) */}
                        {currentCard.source !== 'external-pack' && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                延伸提示
                              </p>
                              <p className="mt-0.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                {currentCard.linkNote}
                              </p>
                            </div>
                            {currentCard.knowledgeEntryId && onOpenKnowledgeEntry && (
                              <button
                                type="button"
                                onClick={() => onOpenKnowledgeEntry(currentCard.knowledgeEntryId!)}
                                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#CBE0DD] dark:border-[#1E3B40] text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#132629] inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
                              >
                                <span>查看完整词条</span>
                                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Action Bar in Thumb Zone */}
              <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80">
                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="w-full min-h-[48px] rounded-2xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    <span>显示答案</span>
                  </button>
                ) : isCardRevoked(currentCard) ? (
                  <p className="text-center text-xs font-medium text-rose-700 dark:text-rose-300 py-2">
                    该卡片已撤回并移出 FSRS 排程，仅保留历史记录供追溯
                  </p>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {RATING_BUTTONS.map((btn) => (
                      <button
                        key={btn.key}
                        type="button"
                        onClick={() => handleRate(btn.key)}
                        className={`min-h-[54px] rounded-2xl border px-2 py-2 flex flex-col items-center justify-center transition-colors ${btn.tone}`}
                      >
                        <span className="text-sm font-semibold">{btn.label}</span>
                        <span className="mt-0.5 font-mono-num text-[11px] opacity-80">
                          {schedulePreview?.[btn.key] ?? ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-8 text-center">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {deckMode === 'due' ? '到期卡片已完成' : '暂无匹配卡片'}
              </h2>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                可切换「全部卡片」继续练习。
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setDeckMode('all');
                    setCardKindFilter('全部');
                    setSearchQuery('');
                    setBrowseIndex(0);
                    resetCardViewState();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] transition-colors inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>浏览全部卡片</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImport(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  导入笔记制卡
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right desktop companion list / mobile below: Quick Card Index */}
        <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {inMicroSession ? '定时队列' : '当前队列'}
            </h3>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              {activeQueue.length} 张
            </span>
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[380px] overflow-y-auto">
            {activeQueue.slice(0, 12).map((card, idx) => {
              const isActive = currentCard?.id === card.id;
              const kindLabel = CARD_KIND_LABELS[card.cardKind ?? 'concept'];
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={inMicroSession}
                  onClick={() => {
                    if (inMicroSession) return;
                    if (deckMode === 'due') {
                      setDeckMode('all');
                      const allFiltered = cards.filter((c) => {
                        if (c.suspended || isCardRevoked(c)) return false;
                        if (!cardMatchesSubject(c, subjectFilter)) return false;
                        if (cardKindFilter !== '全部' && (c.cardKind ?? 'concept') !== cardKindFilter)
                          return false;
                        return true;
                      });
                      const pos = allFiltered.findIndex((c) => c.id === card.id);
                      setBrowseIndex(Math.max(0, pos));
                    } else {
                      setBrowseIndex(idx);
                    }
                    resetCardViewState();
                  }}
                  className={`w-full text-left py-3 px-2 rounded-lg transition-colors disabled:cursor-default ${
                    isActive
                      ? 'bg-[#EEF5F4] dark:bg-[#132629]'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="text-[#0E746D] dark:text-[#5EEAD4] font-medium">
                      {kindLabel}
                    </span>{' '}
                    · {card.subject} · {card.chapter}
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                    {card.front}
                  </p>
                </button>
              );
            })}
            {activeQueue.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">队列已清空</p>
            )}
          </div>
        </aside>
      </div>

      {/* Import Notes -> AI Flashcards Modal (with Explicit Review & Confirm Gate) */}
      {showImport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-notes-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#151F24] border border-slate-200 dark:border-slate-800 p-6 sheet-safe-bottom sm:pb-6 shadow-xl max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                <h2
                  id="import-notes-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {draftCards.length > 0
                    ? `核对 AI 生成的 ${draftCards.length} 张草稿记忆卡`
                    : '粘贴讲义或网课笔记 · 批量制卡'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImport(false);
                  setDraftCards([]);
                }}
                aria-label="关闭导入弹窗"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {draftCards.length > 0 ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  请对照教材逐张核对并直接修改有误的数值、口诀或延伸提示，确认后再写入 FSRS 长期记忆库：
                </p>

                <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
                  {draftCards.map((card, idx) => (
                    <div
                      key={idx}
                      className={`rounded-2xl border p-3.5 space-y-2.5 transition-colors ${
                        card.selected
                          ? 'border-[#0E746D]/60 bg-[#F6F9F9] dark:bg-[#0F1B1F]'
                          : 'border-slate-200 dark:border-slate-800 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={card.selected}
                            onChange={() =>
                              updateDraftCardField(idx, 'selected', !card.selected)
                            }
                            className="h-4 w-4 accent-[#0E746D] shrink-0"
                          />
                          <span>第 {idx + 1} 张草稿卡</span>
                        </label>
                        <span className="text-[11px] text-slate-400">
                          {card.selected ? '将加入记忆库' : '已跳过'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`draft-card-subject-${idx}`}
                            className="block text-[11px] font-medium text-slate-500"
                          >
                            归属科目
                          </label>
                          <select
                            id={`draft-card-subject-${idx}`}
                            value={card.subject}
                            onChange={(e) =>
                              updateDraftCardField(idx, 'subject', e.target.value as NursingSubject)
                            }
                            className="mt-0.5 w-full min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {NURSING_SUBJECTS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor={`draft-card-chapter-${idx}`}
                            className="block text-[11px] font-medium text-slate-500"
                          >
                            所属章节
                          </label>
                          <input
                            id={`draft-card-chapter-${idx}`}
                            type="text"
                            value={card.chapter}
                            onChange={(e) =>
                              updateDraftCardField(idx, 'chapter', e.target.value)
                            }
                            className="mt-0.5 w-full min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-card-front-${idx}`}
                          className="block text-[11px] font-medium text-slate-500"
                        >
                          正面提问（front）
                        </label>
                        <input
                          id={`draft-card-front-${idx}`}
                          type="text"
                          value={card.front}
                          onChange={(e) => updateDraftCardField(idx, 'front', e.target.value)}
                          className="mt-0.5 w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-card-back-${idx}`}
                          className="block text-[11px] font-medium text-slate-500"
                        >
                          背面答案解析（back）
                        </label>
                        <textarea
                          id={`draft-card-back-${idx}`}
                          rows={2}
                          value={card.back}
                          onChange={(e) => updateDraftCardField(idx, 'back', e.target.value)}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] p-2 text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`draft-card-mnemonic-${idx}`}
                            className="block text-[11px] font-medium text-slate-500"
                          >
                            记忆口诀
                          </label>
                          <input
                            id={`draft-card-mnemonic-${idx}`}
                            type="text"
                            value={card.mnemonic}
                            onChange={(e) =>
                              updateDraftCardField(idx, 'mnemonic', e.target.value)
                            }
                            className="mt-0.5 w-full min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`draft-card-linknote-${idx}`}
                            className="block text-[11px] font-medium text-slate-500"
                          >
                            延伸提示 / 四科串联
                          </label>
                          <input
                            id={`draft-card-linknote-${idx}`}
                            type="text"
                            value={card.linkNote}
                            onChange={(e) =>
                              updateDraftCardField(idx, 'linkNote', e.target.value)
                            }
                            className="mt-0.5 w-full min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {importError && (
                  <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                    {importError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDraftCards([])}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    返回修改笔记
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDraftCards}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58]"
                  >
                    我已核对 · 加入记忆库（{draftCards.filter((d) => d.selected).length}）
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleImportSubmit} className="mt-4 space-y-4">
                <div>
                  <input
                    ref={handoutInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,image/*"
                    onChange={handleHandoutSelect}
                    className="sr-only"
                    id="handout-file-input"
                  />
                  {uploadedFile ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#0E746D]/40 bg-[#EEF5F4] dark:bg-[#132629] px-3.5 py-2.5 text-xs">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          已选讲义：{uploadedFile.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedFile(null);
                            setFilePrivacyConfirmed(false);
                            if (handoutInputRef.current) handoutInputRef.current.value = '';
                          }}
                          aria-label="移除已选讲义文件"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-300"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <label className="flex items-start gap-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={filePrivacyConfirmed}
                          onChange={(e) => {
                            setFilePrivacyConfirmed(e.target.checked);
                            setImportError('');
                          }}
                          className="mt-0.5 h-4 w-4 accent-[#0E746D] shrink-0"
                        />
                        <span>
                          我已人工核对所选文件不含真实患者姓名、住院号、床号、身份证号或手机号（文字版 PDF 将在服务端本地提取并预检后再制卡，纯图片扫描 PDF 会被拦截；图片将先做本地 OCR 预检，手写或模糊图请务必人工确认）
                        </span>
                      </label>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handoutInputRef.current?.click()}
                      className="w-full min-h-[48px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0D1418] hover:border-[#0E746D] px-4 py-2.5 flex items-center justify-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <Upload className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                      <span>上传文字版 PDF / 讲义截图 / TXT 笔记（≤10MB）</span>
                    </button>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="notes-subject-select"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    优先归属科目
                  </label>
                  <select
                    id="notes-subject-select"
                    value={notesSubject}
                    onChange={(e) => setNotesSubject(e.target.value as NursingSubject)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {NURSING_SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="notes-textarea"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    或粘贴网课笔记 / 补充重点要求
                  </label>
                  <textarea
                    id="notes-textarea"
                    rows={4}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="例如：粘贴老师总结的“产褥感染体温变化、恶露分期与正常持续时间、前置胎盘与胎盘早剥鉴别”..."
                    className="mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    请勿上传含真实患者姓名、住院号、身份证号或手机号的病历内容。
                  </p>
                </div>

                {importError && (
                  <div role="alert" className="space-y-1.5">
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                      {importError}
                    </p>
                    {needAuthPrompt && onOpenSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowImport(false);
                          onOpenSettings();
                        }}
                        className="text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] underline"
                      >
                        立即打开设置输入邀请码
                      </button>
                    )}
                  </div>
                )}
                {importSuccess && (
                  <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {importSuccess}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowImport(false)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={generating}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] disabled:opacity-60 inline-flex items-center gap-2"
                  >
                    {generating && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{generating ? '正在提炼考点与口诀...' : '生成草稿记忆卡供核对'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      {/* Structured Knowledge Feedback Modal */}
      {feedbackCard && onSubmitFeedback && onExportFeedbackJson && (
        <KnowledgeFeedbackModal
          card={feedbackCard}
          fact={
            feedbackCard.externalMeta?.factId && externalKnowledge
              ? externalKnowledge.facts[feedbackCard.externalMeta.factId]
              : undefined
          }
          feedbackContract={externalKnowledge?.packages[0]?.feedback_contract}
          cardFeedbacks={(externalKnowledge?.feedbacks ?? []).filter(
            (f) =>
              f.card_id === feedbackCard.id ||
              f.card_id === getExternalUpstreamCardId(feedbackCard)
          )}
          totalFeedbackCount={externalKnowledge?.feedbacks.length ?? 0}
          onSubmitFeedback={(input) => {
            const res = onSubmitFeedback(input);
            if (res.ok && res.cardPaused) {
              resetCardViewState();
            }
            return res;
          }}
          onExportFeedbackJson={onExportFeedbackJson}
          onClose={() => setFeedbackCard(null)}
        />
      )}
    </div>
  );
};
