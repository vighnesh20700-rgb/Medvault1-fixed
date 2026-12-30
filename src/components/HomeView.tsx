import {
  BookOpen,
  Clock,
  Files,
  Grid2x2,
  History,
  Shuffle,
  Siren,
  Star,
} from 'lucide-react';
import { SPECIALTIES } from '../data/config';
import type { GuideItem, TabId, TierFilter } from '../types';
import { computeLibraryStats } from '../utils/dashboard';
import { daysAgo, getDailyTopic, getSpecialtyMeta } from '../utils/guides';
import type { ReadingHistoryEntry } from '../utils/history';
import { DashboardCharts } from './DashboardCharts';
import { AiTierBadge } from './GuideCard';
import { QuickNavPanel } from './QuickNavPanel';
import { SpecialtyIcon } from './SpecialtyIcon';

interface HomeViewProps {
  files: GuideItem[];
  pinnedIds: Set<string>;
  history: ReadingHistoryEntry[];
  dailyOffset: number;
  aiClassifying: boolean;
  aiError: string | null;
  onClassifyAI: (force?: boolean) => void;
  onShuffleDaily: () => void;
  onOpenGuide: (id: string) => void;
  onTogglePin: (id: string) => void;
  onSelectTab: (tab: TabId) => void;
  onSelectCategory: (cat: string) => void;
  onSelectTier: (tier: TierFilter) => void;
  onViewAllNewest: () => void;
  onOpenSetup: () => void;
  onOpenRequest: () => void;
  onExportBackup: () => void;
}

export function HomeView({
  files,
  pinnedIds,
  history,
  dailyOffset,
  aiClassifying,
  aiError,
  onClassifyAI,
  onShuffleDaily,
  onOpenGuide,
  onTogglePin,
  onSelectTab,
  onSelectCategory,
  onSelectTier,
  onViewAllNewest,
  onOpenSetup,
  onOpenRequest,
  onExportBackup,
}: HomeViewProps) {
  const stats = computeLibraryStats(files, pinnedIds.size);
  const hasAI = stats.classifiedCount > 0;
  const daily = getDailyTopic(files, dailyOffset);
  const dailyMeta = daily ? getSpecialtyMeta(daily.specialty) : null;
  const dailyPinned = daily ? pinnedIds.has(daily.id) : false;
  const nowStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  const latestMs = files.reduce((max, f) => Math.max(max, Date.parse(f.createdTime) || 0), 0);
  const newest = [...files]
    .sort((a, b) => (Date.parse(b.createdTime) || 0) - (Date.parse(a.createdTime) || 0))
    .slice(0, 4);

  const recentItems = history
    .map((entry) => {
      const guide = files.find((f) => f.id === entry.id);
      return guide ? { guide, entry } : null;
    })
    .filter((x): x is { guide: GuideItem; entry: ReadingHistoryEntry } => x !== null)
    .slice(0, 3);

  const counts: Record<string, number> = {};
  files.forEach((f) => {
    counts[f.specialty] = (counts[f.specialty] || 0) + 1;
  });

  return (
    <div className="space-y-7 animate-up">
      {/* Daily Topic Spotlight */}
      {daily && dailyMeta && (
        <section className="relative overflow-hidden rounded-3xl glass-hero text-white p-6 sm:p-8">
          <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-teal-500/20 blur-3xl pointer-events-none" />
          <div className="absolute -left-16 -bottom-16 w-64 h-64 rounded-full bg-cyan-500/15 blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="text-xs font-medium text-teal-200 flex flex-wrap items-center gap-2">
                <span>Topic of the Day</span>
                <span aria-hidden="true">·</span>
                <span>{dailyOffset === 0 ? nowStr : 'Shuffled preview'}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-200">{dailyMeta.short}</span>
                {daily.aiTier && <AiTierBadge tier={daily.aiTier} />}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-balance">
                {daily.displayTitle}
              </h1>
              <p className="text-sm text-slate-200/90 leading-relaxed max-w-xl">
                {daily.specialty}. All PDFs are made with reference to Harrison&apos;s and the latest
                clinical guidelines.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenGuide(daily.id)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs sm:text-sm font-bold shadow-md transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                  Read Today&apos;s Guide
                </button>
                <button
                  type="button"
                  onClick={onShuffleDaily}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-medium border border-white/15 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                >
                  <Shuffle className="w-4 h-4" aria-hidden="true" />
                  Shuffle Topic
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(daily.id)}
                  aria-pressed={dailyPinned}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-medium border border-white/15 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                >
                  <Star
                    className={`w-4 h-4 ${dailyPinned ? 'fill-amber-400 text-amber-400' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{dailyPinned ? 'Saved' : 'Save'}</span>
                </button>
              </div>
            </div>
            <div
              className={`hidden md:flex w-28 h-28 rounded-3xl bg-gradient-to-br ${dailyMeta.grad} text-white items-center justify-center shrink-0 shadow-2xl border border-white/20`}
              aria-hidden="true"
            >
              <SpecialtyIcon name={dailyMeta.icon} className="w-12 h-12" />
            </div>
          </div>
        </section>
      )}

      {/* Stats Row */}
      <section aria-label="Library statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onSelectTab('guides')}
          className="card-lift text-left glass-card rounded-2xl border p-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        >
          <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mb-2.5">
            <Files className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="font-display text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-white">
            {stats.totalGuides}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">
            Total PDF Guides
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {stats.specialtyCount} specialties
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectTier('Emergency')}
          className="card-lift text-left glass-card rounded-2xl border p-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-2.5">
            <Siren className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="font-display text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-white">
            {hasAI ? stats.emergencyGuides : '—'}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">
            Emergency
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {hasAI ? `${stats.emergencyPercent}% of library` : aiClassifying ? 'Updating…' : 'Sync to classify'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectTier('Core')}
          className="card-lift text-left glass-card rounded-2xl border p-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-2.5">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="font-display text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-white">
            {hasAI ? stats.coreGuides : '—'}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">
            Core Medicine
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {hasAI ? `${stats.corePercent}% of library` : aiClassifying ? 'Updating…' : 'Sync to classify'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('pinned')}
          className="card-lift text-left glass-card rounded-2xl border p-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-2.5">
            <Star className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="font-display text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-white">
            {stats.savedCount}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">
            Saved by You
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {stats.savedPercent}% bookmarked
          </div>
        </button>
      </section>

      {/* Continue Reading strip when user has history */}
      {recentItems.length > 0 && (
        <section aria-label="Continue reading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              Continue Reading
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Resumes your last page</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {recentItems.map(({ guide, entry }) => {
              const meta = getSpecialtyMeta(guide.specialty);
              const pct =
                entry.numPages > 0 ? Math.min(100, Math.round((entry.lastPage / entry.numPages) * 100)) : 0;
              return (
                <button
                  key={guide.id}
                  type="button"
                  onClick={() => onOpenGuide(guide.id)}
                  className="text-left group glass-card border rounded-2xl p-4 card-lift cursor-pointer flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg bg-gradient-to-br ${meta.grad} text-white flex items-center justify-center shrink-0`}
                      >
                        <SpecialtyIcon name={meta.icon} className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                        {meta.short}
                      </span>
                    </div>
                    <AiTierBadge tier={guide.aiTier} />
                  </div>
                  <div className="font-display font-bold text-sm text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-300 truncate transition-colors">
                    {guide.displayTitle}
                  </div>
                  <div className="space-y-1 mt-auto">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        Page {entry.lastPage}
                        {entry.numPages > 0 ? ` of ${entry.numPages}` : ''}
                      </span>
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Resume →
                      </span>
                    </div>
                    {entry.numPages > 0 && (
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-teal-500 to-cyan-500"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Responsive Dashboard Charts */}
      <DashboardCharts
        files={files}
        savedCount={pinnedIds.size}
        aiClassifying={aiClassifying}
        aiError={aiError}
        onClassifyAI={onClassifyAI}
        onSelectCategory={onSelectCategory}
        onSelectTier={onSelectTier}
        onSelectTab={onSelectTab}
      />

      {/* Quick Navigation Shortcuts */}
      <QuickNavPanel
        onSelectTab={onSelectTab}
        onOpenSetup={onOpenSetup}
        onOpenRequest={onOpenRequest}
        onExportBackup={onExportBackup}
        onShuffleDaily={onShuffleDaily}
      />

      {/* Latest Uploads */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            Latest Uploads
          </h2>
          <button
            type="button"
            onClick={onViewAllNewest}
            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            Open full library →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {newest.map((f) => {
            const meta = getSpecialtyMeta(f.specialty);
            const d = daysAgo(f.createdTime, latestMs);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onOpenGuide(f.id)}
                className="text-left group glass-card border rounded-2xl p-4 card-lift cursor-pointer flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div
                    className={`w-8 h-8 rounded-lg bg-gradient-to-br ${meta.grad} text-white flex items-center justify-center shrink-0`}
                  >
                    <SpecialtyIcon name={meta.icon} className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {d === 0 ? 'Latest' : `${d}d ago`}
                  </span>
                </div>
                <div className="font-display font-bold text-sm text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-300 leading-snug line-clamp-2 transition-colors">
                  {f.displayTitle}
                </div>
                <div className="flex items-center justify-between gap-2 mt-auto pt-1 w-full">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
                    {meta.short}
                  </span>
                  <AiTierBadge tier={f.aiTier} />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Jump to Category */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Grid2x2 className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            Jump to Category
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Opens filtered view</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {SPECIALTIES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectCategory(s.id)}
              className="card-lift text-left glass-card border rounded-2xl p-3.5 cursor-pointer flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <div
                className={`w-10 h-10 rounded-xl bg-gradient-to-br ${s.grad} text-white flex items-center justify-center shrink-0 shadow-sm`}
              >
                <SpecialtyIcon name={s.icon} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {s.short}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {counts[s.id] || 0} guides
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
