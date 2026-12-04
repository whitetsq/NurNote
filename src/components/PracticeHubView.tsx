import React, { useEffect, useState } from 'react';
import { Camera, Headphones, Stethoscope } from 'lucide-react';
import type {
  ClinicalCase,
  MistakeRecord,
  NursingSubject,
  PodcastEpisode,
} from '../types/study';
import { CaseTutorView } from './CaseTutorView';
import { MistakeLabView } from './MistakeLabView';
import { PodcastView } from './PodcastView';

export type PracticeSubTab = 'mistakes' | 'cases' | 'audio';

interface PracticeHubViewProps {
  initialSubTab?: PracticeSubTab;
  mistakes: MistakeRecord[];
  cases: ClinicalCase[];
  podcasts: PodcastEpisode[];
  onAddMistake: (
    record: Omit<MistakeRecord, 'id' | 'createdAt' | 'mastered' | 'addedToDeck'>
  ) => MistakeRecord;
  onConvertMistakeToCard: (mistakeId: string) => void;
  onToggleMistakeMastered: (mistakeId: string) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onAddCase: (newCase: Omit<ClinicalCase, 'id' | 'source'>) => ClinicalCase;
  onCaseCompleted: () => void;
  onSaveCaseFlashcard: (card: {
    subject: NursingSubject;
    chapter: string;
    front: string;
    back: string;
    mnemonic: string;
    linkNote: string;
    source?: 'seed' | 'mistake' | 'notes' | 'dictionary';
    verificationStatus?: 'builtin' | 'ai-unverified' | 'user-verified';
  }) => void;
  onAddPodcast: (episode: Omit<PodcastEpisode, 'id' | 'source'>) => PodcastEpisode;
  onMarkPodcastListened: (episodeId: string) => void;
  onOpenSettings?: () => void;
}

const SUB_TABS: Array<{
  id: PracticeSubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'mistakes', label: '拍题拆解', icon: Camera },
  { id: 'cases', label: 'A3/A4 病例', icon: Stethoscope },
  { id: 'audio', label: '耳边听学', icon: Headphones },
];

export const PracticeHubView: React.FC<PracticeHubViewProps> = ({
  initialSubTab = 'mistakes',
  mistakes,
  cases,
  podcasts,
  onAddMistake,
  onConvertMistakeToCard,
  onToggleMistakeMastered,
  onDeleteMistake,
  onAddCase,
  onCaseCompleted,
  onSaveCaseFlashcard,
  onAddPodcast,
  onMarkPodcastListened,
  onOpenSettings,
}) => {
  const [subTab, setSubTab] = useState<PracticeSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  return (
    <div className="space-y-5">
      {/* Clean Segmented Switcher for Practice Tools */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div
          role="tablist"
          aria-label="练习工具切换"
          className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 w-full sm:w-auto sm:inline-grid"
        >
          {SUB_TABS.map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(item.id)}
                className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          错题补强 · 临床题眼 · 离线磨耳朵
        </p>
      </div>

      {subTab === 'mistakes' && (
        <MistakeLabView
          mistakes={mistakes}
          onAddMistake={onAddMistake}
          onConvertToCard={onConvertMistakeToCard}
          onToggleMastered={onToggleMistakeMastered}
          onDeleteMistake={onDeleteMistake}
          onOpenSettings={onOpenSettings}
        />
      )}

      {subTab === 'cases' && (
        <CaseTutorView
          cases={cases}
          onAddCase={onAddCase}
          onCaseCompleted={onCaseCompleted}
          onSaveAsFlashcard={onSaveCaseFlashcard}
          onOpenSettings={onOpenSettings}
        />
      )}

      {subTab === 'audio' && (
        <div className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <PodcastView
            episodes={podcasts}
            onAddPodcast={onAddPodcast}
            onMarkListened={onMarkPodcastListened}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
    </div>
  );
};
