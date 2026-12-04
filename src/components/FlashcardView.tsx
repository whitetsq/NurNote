import React, { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  NURSING_SUBJECTS,
  type ContentVerificationStatus,
  type FsrsRatingKey,
  type NursingSubject,
  type StudyFlashcard,
} from '../types/study';
import { apiFetch } from '../utils/apiClient';
import { getDueCards, getSchedulingPreview } from '../utils/fsrsEngine';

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
  initialSubject?: NursingSubject | '全部';
  onReview: (cardId: string, rating: FsrsRatingKey) => void;
  onToggleStar: (cardId: string) => void;
  onUpdateCard: (
    cardId: string,
    patch: Partial<Pick<StudyFlashcard, 'front' | 'back' | 'mnemonic' | 'linkNote'>>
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
  if (card.verificationStatus === 'ai-unverified') {
    return { text: 'AI 生成 · 待核对', warn: true };
  }
  if (card.verificationStatus === 'user-verified') {
    return { text: '已核对', warn: false };
  }
  return { text: '内置高频', warn: false };
}

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  cards,
  initialSubject = '全部',
  onReview,
  onToggleStar,
  onUpdateCard,
  onAddCards,
  onOpenSettings,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<NursingSubject | '全部'>(initialSubject);
  const [deckMode, setDeckMode] = useState<'due' | 'all' | 'starred'>('due');
  const [revealed, setRevealed] = useState(false);
  const [browseIndex, setBrowseIndex] = useState(0);

  // Inline card correction / edit state
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editBack, setEditBack] = useState('');
  const [editMnemonic, setEditMnemonic] = useState('');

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
  const [generating, setGenerating] = useState(false);
  const [importError, setImportError] = useState('');
  const [needAuthPrompt, setNeedAuthPrompt] = useState(false);
  const [importSuccess, setImportSuccess] = useState('');
  const [draftCards, setDraftCards] = useState<DraftGeneratedCard[]>([]);

  const now = new Date();

  const activeQueue = useMemo(() => {
    if (deckMode === 'due') {
      return getDueCards(cards, now, subjectFilter);
    }
    return cards.filter((c) => {
      if (subjectFilter !== '全部' && c.subject !== subjectFilter) return false;
      if (deckMode === 'starred' && !c.starred) return false;
      return true;
    });
  }, [cards, deckMode, subjectFilter, now]);

  const currentCard =
    deckMode === 'due'
      ? activeQueue[0]
      : activeQueue[browseIndex % Math.max(1, activeQueue.length)];

  const schedulePreview = useMemo(() => {
    if (!currentCard) return null;
    return getSchedulingPreview(currentCard, now);
  }, [currentCard, now]);

  const handleRate = (rating: FsrsRatingKey) => {
    if (!currentCard) return;
    onReview(currentCard.id, rating);
    setRevealed(false);
    setEditingCardId(null);
    if (deckMode !== 'due') {
      setBrowseIndex((idx) => idx + 1);
    }
  };

  const startEditCard = (card: StudyFlashcard) => {
    setEditingCardId(card.id);
    setEditBack(card.back);
    setEditMnemonic(card.mnemonic);
  };

  const saveEditCard = () => {
    if (!editingCardId) return;
    const trimmedBack = editBack.trim();
    const trimmedMnemonic = editMnemonic.trim();
    if (!trimmedBack) return;
    onUpdateCard(editingCardId, {
      back: trimmedBack,
      mnemonic: trimmedMnemonic || '请结合教材记忆关键数值',
    });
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

  const handleConfirmDraftCards = () => {
    const selected = draftCards.filter((d) => d.selected);
    if (selected.length === 0) {
      setImportError('请至少保留 1 张已核对的闪卡。');
      return;
    }
    onAddCards(
      selected.map(({ selected: _sel, ...rest }) => ({
        ...rest,
        source: 'notes' as const,
        verificationStatus: 'user-verified' as const,
      }))
    );
    setImportSuccess(`已核对并加入 ${selected.length} 张新闪卡到今日复习队列。`);
    setDraftCards([]);
    setNotesInput('');
    setUploadedFile(null);
    if (handoutInputRef.current) handoutInputRef.current.value = '';
    setDeckMode('due');
    setSubjectFilter('全部');
    setRevealed(false);
  };

  const provenance = currentCard ? getProvenanceLabel(currentCard) : null;

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50">
            FSRS 抗遗忘口诀闪卡
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            当前队列{' '}
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {activeQueue.length}
            </span>{' '}
            张 · 根据记忆曲线自动安排下次出现时间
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
          <span>导入笔记 AI 制卡</span>
        </button>
      </div>

      {/* Filters Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0 max-w-full">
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
                  setRevealed(false);
                  setEditingCardId(null);
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

        <div
          role="group"
          aria-label="卡片范围筛选"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 self-start"
        >
          {[
            { id: 'due', label: '今日到期' },
            { id: 'all', label: '全部卡片' },
            { id: 'starred', label: '收藏口诀' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setDeckMode(item.id as 'due' | 'all' | 'starred');
                setBrowseIndex(0);
                setRevealed(false);
                setEditingCardId(null);
              }}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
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

      {/* Study Card Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          {currentCard ? (
            <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between min-h-[360px]">
              {/* Card Metadata Top Line (zero-pill unboxed typography) */}
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0 truncate">
                    <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                      {currentCard.subject}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{currentCard.chapter}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">已复习 {currentCard.fsrs.reps} 次</span>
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
                    aria-label={currentCard.starred ? '取消收藏该口诀卡' : '收藏该口诀卡'}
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

                {/* Front Question */}
                <h2 className="mt-4 text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-50 leading-relaxed">
                  {currentCard.front}
                </h2>

                {/* Back Reveal Area */}
                {revealed ? (
                  <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    {editingCardId === currentCard.id ? (
                      <div className="space-y-3 rounded-2xl bg-slate-50 dark:bg-[#0D1418] p-4 border border-slate-200 dark:border-slate-700">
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
                            className="mt-1 w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C21] px-3 text-sm text-slate-900 dark:text-slate-100"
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
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              精准考点解析
                            </p>
                            <p className="mt-1.5 text-[15px] text-slate-800 dark:text-slate-200 leading-relaxed">
                              {currentCard.back}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => startEditCard(currentCard)}
                            aria-label="纠错编辑此闪卡"
                            className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-[#0E746D] dark:text-slate-400 dark:hover:text-[#5EEAD4] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>纠错</span>
                          </button>
                        </div>

                        {/* Mnemonic highlight surface */}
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

                        {/* 4-subject cross link */}
                        <div>
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            四科串联提示
                          </p>
                          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {currentCard.linkNote}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="mt-10 text-center">
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      先在脑中主动回忆关键数值与口诀，再翻面核对
                    </p>
                  </div>
                )}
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
                    <span>显示答案与记忆口诀</span>
                  </button>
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
                {deckMode === 'due' ? '当前筛选下的到期卡片已全部刷完' : '暂无符合条件的卡片'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                FSRS 算法已为你排好下次抗遗忘复习时间，也可以切到「全部卡片」自由巩固或导入新笔记制卡。
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setDeckMode('all');
                    setBrowseIndex(0);
                    setRevealed(false);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] transition-colors inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>浏览全部闪卡</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImport(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  导入笔记生成新卡
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right desktop companion list / mobile below: Quick Card Index */}
        <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              本队列高频卡片一览
            </h3>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              {activeQueue.length} 张
            </span>
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[360px] overflow-y-auto">
            {activeQueue.slice(0, 10).map((card, idx) => {
              const isActive = currentCard?.id === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    if (deckMode === 'due') {
                      setDeckMode('all');
                      const allFiltered = cards.filter(
                        (c) => subjectFilter === '全部' || c.subject === subjectFilter
                      );
                      const pos = allFiltered.findIndex((c) => c.id === card.id);
                      setBrowseIndex(Math.max(0, pos));
                    } else {
                      setBrowseIndex(idx);
                    }
                    setRevealed(false);
                    setEditingCardId(null);
                  }}
                  className={`w-full text-left py-3 px-2 rounded-lg transition-colors ${
                    isActive
                      ? 'bg-[#EEF5F4] dark:bg-[#132629]'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {card.subject} · {card.chapter}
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
                    ? `核对 AI 生成的 ${draftCards.length} 张草稿闪卡`
                    : '粘贴讲义或网课笔记 · AI 批量制卡'}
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
              /* Step 2: Explicit User Verification Gate before committing into FSRS */
              <div className="mt-4 space-y-4">
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  AI 生成内容可能存在个别数值偏差。请勾选确认无误的考点后再写入 FSRS 长期记忆库：
                </p>

                <div className="space-y-2.5 max-h-[46vh] overflow-y-auto pr-1">
                  {draftCards.map((card, idx) => (
                    <label
                      key={idx}
                      className={`block rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                        card.selected
                          ? 'border-[#0E746D]/60 bg-[#F6F9F9] dark:bg-[#0F1B1F]'
                          : 'border-slate-200 dark:border-slate-800 opacity-60'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={card.selected}
                          onChange={() =>
                            setDraftCards((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, selected: !item.selected } : item
                              )
                            )
                          }
                          className="mt-1 h-4 w-4 accent-[#0E746D] shrink-0"
                        />
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {card.subject} · {card.chapter}
                          </p>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {card.front}
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            答：{card.back}
                          </p>
                          <p className="text-xs text-[#0E746D] dark:text-[#5EEAD4]">
                            口诀：{card.mnemonic}
                          </p>
                        </div>
                      </div>
                    </label>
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
                    我已核对 · 加入 FSRS 闪卡（{draftCards.filter((d) => d.selected).length}）
                  </button>
                </div>
              </div>
            ) : (
              /* Step 1: Upload / Paste Notes Form */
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
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#0E746D]/40 bg-[#EEF5F4] dark:bg-[#132629] px-3.5 py-2.5 text-xs">
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        已选讲义：{uploadedFile.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadedFile(null);
                          if (handoutInputRef.current) handoutInputRef.current.value = '';
                        }}
                        aria-label="移除已选讲义文件"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handoutInputRef.current?.click()}
                      className="w-full min-h-[48px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0D1418] hover:border-[#0E746D] px-4 py-2.5 flex items-center justify-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      <Upload className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                      <span>上传讲义截图 / TXT 笔记（≤10MB）</span>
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
                    <span>{generating ? '正在提炼考点与口诀...' : '生成草稿闪卡供核对'}</span>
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
