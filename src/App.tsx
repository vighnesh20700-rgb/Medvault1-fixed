/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Lightbulb, MessageSquarePlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { GuidesView } from './components/GuidesView';
import { HomeView } from './components/HomeView';
import { PdfReaderModal } from './components/PdfReaderModal';
import { PinnedView } from './components/PinnedView';
import { PrefsModal } from './components/PrefsModal';
import { RequestModal } from './components/RequestModal';
import { ScreenShield } from './components/ScreenShield';
import { SetupModal } from './components/SetupModal';
import { Sidebar } from './components/Sidebar';
import { Toast } from './components/Toast';
import { TopBar } from './components/TopBar';
import { APP_CONFIG, DEFAULT_PREFS } from './data/config';
import { PRELOADED_TIERS } from './data/preloadedTiers';
import { SEED_FILES } from './data/seedFiles';
import type {
  DriveFile,
  GuideItem,
  GuideTier,
  SortOption,
  SyncConfig,
  TabId,
  TierFilter,
  ToastKind,
  ToastMessage,
  UserPrefs,
  UserProfile,
  ViewMode,
} from './types';
import {
  accountStorageKey,
  enrichFiles,
  findUnclassifiedGuides,
  formatCountdown,
  mergeAiTiers,
  normalizeSortOption,
  validateAiTierMap,
} from './utils/guides';
import {
  getSavedPageForGuide,
  sanitizeReadingHistory,
  upsertReadingHistory,
  type ReadingHistoryEntry,
} from './utils/history';
import { getCaptureShortcutReason } from './utils/screenShield';
import { safeGet, safeSet } from './utils/storage';

interface StoredAccountData {
  pinned?: string[];
  prefs?: Partial<UserPrefs>;
  updatedAt?: number;
}

function loadAccount(user: UserProfile | null): { pinned: Set<string>; prefs: UserPrefs } {
  const key = accountStorageKey(user);
  const stored = safeGet<StoredAccountData | null>(key, null);
  if (stored && typeof stored === 'object') {
    const mergedPrefs: UserPrefs = {
      ...DEFAULT_PREFS,
      ...(stored.prefs ?? {}),
      sort: normalizeSortOption(stored.prefs?.sort),
    };
    return {
      pinned: new Set(Array.isArray(stored.pinned) ? stored.pinned : []),
      prefs: mergedPrefs,
    };
  }
  const legacyPins = safeGet<string[]>('rgh3_pinned', []);
  const legacyDark = safeGet<boolean>('rgh3_dark', false);
  return {
    pinned: new Set(Array.isArray(legacyPins) ? legacyPins : []),
    prefs: { ...DEFAULT_PREFS, theme: legacyDark ? 'dark' : 'light' },
  };
}

function loadInitialConfig(): SyncConfig {
  const saved = safeGet<Partial<SyncConfig> | null>('rgh3_config', null);
  const gasUrl =
    saved?.gasUrl && saved.gasUrl !== APP_CONFIG.legacyAppsScriptUrl
      ? saved.gasUrl
      : APP_CONFIG.appsScriptUrl;
  const googleClientId = saved?.googleClientId || APP_CONFIG.googleClientId || '';
  return { gasUrl, googleClientId };
}

function loadInitialFiles(aiCache: Record<string, string>): GuideItem[] {
  const cached = safeGet<DriveFile[] | null>('rgh3_cached_files', null);
  const source = Array.isArray(cached) && cached.length >= SEED_FILES.length ? cached : SEED_FILES;
  return enrichFiles(source, aiCache);
}

export default function App() {
  const [aiCache] = useState<Record<string, string>>(() =>
    safeGet<Record<string, string>>('rgh3_ai_cache', {})
  );
  const [aiTierMap, setAiTierMap] = useState<Record<string, GuideTier>>(() => ({
    ...PRELOADED_TIERS,
    ...validateAiTierMap(safeGet<unknown>('mv_ai_tier_cache', {})),
  }));
  const [aiClassifying, setAiClassifying] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [config, setConfig] = useState<SyncConfig>(() => loadInitialConfig());
  const [baseFiles, setBaseFiles] = useState<GuideItem[]>(() => loadInitialFiles(aiCache));
  const files = useMemo(() => mergeAiTiers(baseFiles, aiTierMap), [baseFiles, aiTierMap]);
  const [lastSyncMs, setLastSyncMs] = useState<number>(
    () => Number(safeGet<number>('rgh3_last_sync', 0)) || 0
  );
  const [syncing, setSyncing] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(() => {
    const saved = safeGet<UserProfile | null>('mv_current_user', null);
    return saved && saved.email ? saved : null;
  });

  const [initialAcct] = useState(() => loadAccount(user));
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => initialAcct.pinned);
  const [readingHistory, setReadingHistory] = useState<ReadingHistoryEntry[]>(() =>
    sanitizeReadingHistory(safeGet<unknown>('mv_reading_history', []))
  );
  const [prefs, setPrefs] = useState<UserPrefs>(() => initialAcct.prefs);
  const [isDark, setIsDark] = useState<boolean>(() => initialAcct.prefs.theme === 'dark');

  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [category, setCategory] = useState<string>('ALL');
  const [tier, setTier] = useState<TierFilter>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sort, setSort] = useState<SortOption>(() => initialAcct.prefs.sort);
  const [view, setView] = useState<ViewMode>(() => initialAcct.prefs.view);
  const [dailyOffset, setDailyOffset] = useState<number>(0);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [shieldActive, setShieldActive] = useState(false);
  const [shieldReason, setShieldReason] = useState('Content is hidden while the window is inactive.');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const shieldTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, kind: ToastKind = 'ok') => {
    toastSeqRef.current += 1;
    setToast({ id: toastSeqRef.current, text, kind });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const copyText = useCallback(
    (text: string, msg: string) => {
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          showToast(msg);
        } catch {
          showToast('Copy failed.', 'warn');
        }
        document.body.removeChild(ta);
      };
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(msg)).catch(fallback);
      } else {
        fallback();
      }
    },
    [showToast]
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    safeSet('rgh3_dark', isDark);
  }, [isDark]);

  // Persist per-account pins & prefs
  const persistAccount = useCallback(
    (nextUser: UserProfile | null, nextPins: Set<string>, nextPrefs: UserPrefs) => {
      safeSet(accountStorageKey(nextUser), {
        pinned: Array.from(nextPins),
        prefs: nextPrefs,
        updatedAt: Date.now(),
      });
    },
    []
  );

  // Lock body scroll when any modal is open
  useEffect(() => {
    const anyModal = Boolean(activePreviewId || requestOpen || setupOpen || accountOpen || prefsOpen);
    document.body.style.overflow = anyModal ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [activePreviewId, requestOpen, setupOpen, accountOpen, prefsOpen]);

  // Classify guides into Emergency vs. Core during sync (or explicit refresh)
  const classifyTopicsWithAI = useCallback(
    async (targetList: GuideItem[], force = false, silent = false) => {
      const pending = force
        ? targetList
        : targetList.filter((item) => !aiTierMap[item.id]);
      if (pending.length === 0) return 0;

      setAiClassifying(true);
      setAiError(null);
      try {
        const res = await fetch('/api/classify-topics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            force,
            guides: pending.map((g) => ({
              id: g.id,
              title: g.displayTitle,
              specialty: g.specialty,
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          classifications?: unknown;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Classification failed (HTTP ${res.status})`);
        }
        const validated = validateAiTierMap(data.classifications);
        const count = Object.keys(validated).length;
        if (count === 0) {
          throw new Error('No valid topic classifications were returned.');
        }
        setAiTierMap((prev) => {
          const next = force ? { ...prev, ...validated } : { ...validated, ...prev };
          safeSet('mv_ai_tier_cache', next);
          return next;
        });
        if (!silent) {
          showToast(`Updated Emergency & Core tags for ${count} guide${count === 1 ? '' : 's'}.`);
        }
        return count;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to update topic classifications right now.';
        setAiError(message);
        if (!silent) {
          showToast(message, 'warn');
        }
        return 0;
      } finally {
        setAiClassifying(false);
      }
    },
    [aiTierMap, showToast]
  );

  // Sync from server auto-synced library (default feed) or custom Google Apps Script URL
  const syncFromDrive = useCallback(
    async (silent = false, overrideConfig?: SyncConfig) => {
      const activeCfg = overrideConfig ?? config;
      const gasUrl = activeCfg.gasUrl.trim();
      if (!gasUrl) {
        if (!silent) {
          showToast('Connect your 6-hr Apps Script URL to auto-update live.', 'info');
          setSetupOpen(true);
        }
        return;
      }

      const usingDefaultFeed = gasUrl === APP_CONFIG.appsScriptUrl.trim();
      setSyncing(true);
      try {
        if (usingDefaultFeed) {
          const res = await fetch(silent ? '/api/library' : '/api/library?refresh=1', {
            cache: 'no-store',
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const payload = (await res.json()) as {
            files?: DriveFile[];
            tiers?: unknown;
            syncedAt?: number;
            error?: string | null;
          };
          if (Array.isArray(payload.files) && payload.files.length > 0) {
            const known = new Set(baseFiles.map((f) => f.id));
            const added = payload.files.filter((f) => !known.has(f.id)).length;
            const enriched = enrichFiles(payload.files, aiCache);
            const serverTiers = validateAiTierMap(payload.tiers);
            const ts = payload.syncedAt && payload.syncedAt > 0 ? payload.syncedAt : Date.now();

            setBaseFiles(enriched);
            if (Object.keys(serverTiers).length > 0) {
              setAiTierMap((prev) => {
                const next = { ...prev, ...serverTiers };
                safeSet('mv_ai_tier_cache', next);
                return next;
              });
            }
            setLastSyncMs(ts);
            safeSet('rgh3_cached_files', enriched);
            safeSet('rgh3_last_sync', ts);

            // If server returned any unclassified files (e.g. cold boot), kick off fast classification in background
            const stillMissing = findUnclassifiedGuides(enriched, { ...aiTierMap, ...serverTiers });
            if (stillMissing.length > 0) {
              void classifyTopicsWithAI(stillMissing, false, true);
            }

            if (!silent) {
              showToast(
                added > 0
                  ? `Synced! ${added} new guide(s) added.`
                  : `Up to date — ${enriched.length} guides.`
              );
            }
            if (payload.error && !silent) {
              showToast(payload.error, 'warn');
            }
          }
          return;
        }

        // Custom Apps Script feed URL configured in Sync & Edit
        const sep = gasUrl.includes('?') ? '&' : '?';
        const feedUrl = silent ? gasUrl : `${gasUrl}${sep}refresh=1&t=${Date.now()}`;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 15000);
        let raw: string;
        try {
          const res = await fetch(feedUrl, {
            redirect: 'follow',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          raw = await res.text();
        } finally {
          window.clearTimeout(timer);
        }
        let data: { files?: unknown };
        try {
          data = JSON.parse(raw) as { files?: unknown };
        } catch {
          throw new Error('Invalid JSON (check deployment access is Anyone)');
        }
        const cleanFiles = Array.isArray(data.files)
          ? data.files.filter(
              (item): item is DriveFile =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as DriveFile).id === 'string' &&
                (item as DriveFile).id.trim().length > 0 &&
                typeof (item as DriveFile).title === 'string' &&
                (item as DriveFile).title.trim().length > 0
            )
          : [];
        if (cleanFiles.length > 0) {
          const known = new Set(baseFiles.map((f) => f.id));
          const added = cleanFiles.filter((f) => !known.has(f.id)).length;
          const enriched = enrichFiles(cleanFiles, aiCache);
          const ts = Date.now();
          // Show newly synced PDFs immediately; classify in background without blocking the list
          setBaseFiles(enriched);
          setLastSyncMs(ts);
          safeSet('rgh3_cached_files', enriched);
          safeSet('rgh3_last_sync', ts);

          const unclassified = findUnclassifiedGuides(enriched, aiTierMap);
          if (unclassified.length > 0) {
            void classifyTopicsWithAI(unclassified, false, true);
          }
          if (!silent) {
            showToast(
              added > 0 ? `Synced! ${added} new guide(s) added.` : `Up to date — ${enriched.length} guides.`
            );
          }
        }
      } catch (err) {
        if (!silent) {
          const detail = err instanceof Error ? err.message : 'feed unreachable';
          showToast(`Sync failed: ${detail} — showing saved snapshot.`, 'warn');
        }
      } finally {
        setSyncing(false);
      }
    },
    [config, baseFiles, aiCache, aiTierMap, classifyTopicsWithAI, showToast]
  );

  // Automatic silent sync on startup, every 5 min, on tab resume, and when back online
  const startupSyncedRef = useRef(false);
  const syncRef = useRef(syncFromDrive);
  syncRef.current = syncFromDrive;
  const lastSyncMsRef = useRef(lastSyncMs);
  lastSyncMsRef.current = lastSyncMs;

  useEffect(() => {
    if (!config.gasUrl) return;
    if (!startupSyncedRef.current) {
      startupSyncedRef.current = true;
      void syncRef.current(true);
    }

    const AUTO_CHECK_MS = 5 * 60 * 1000;
    const syncTimer = window.setInterval(() => {
      void syncRef.current(true);
    }, AUTO_CHECK_MS);
    const tickTimer = window.setInterval(() => setNowMs(Date.now()), 30000);
    const onOnline = () => void syncRef.current(true);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastSyncMsRef.current > AUTO_CHECK_MS) {
        void syncRef.current(true);
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(syncTimer);
      window.clearInterval(tickTimer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [config.gasUrl]);

  // Global keyboard shortcuts & best-effort screen-capture/print deterrence
  useEffect(() => {
    const showShield = (reason: string, autoClearMs?: number) => {
      document.body.classList.add('capture-blur');
      setShieldReason(reason);
      setShieldActive(true);
      if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
      if (autoClearMs) {
        shieldTimerRef.current = window.setTimeout(() => {
          document.body.classList.remove('capture-blur');
          setShieldActive(false);
        }, autoClearMs);
      }
    };

    const clearShield = () => {
      if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
      document.body.classList.remove('capture-blur');
      setShieldActive(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';

      if (e.key === '/' && !inField) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        setActivePreviewId(null);
        setRequestOpen(false);
        setSetupOpen(false);
        setAccountOpen(false);
        setPrefsOpen(false);
        setSidebarOpen(false);
        return;
      }

      const captureReason = getCaptureShortcutReason(e);
      if (captureReason === 'screenshot') {
        e.preventDefault();
        showShield('Screenshot shortcuts are discouraged on MedVault.', 2200);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText('').catch(() => {});
        }
        showToast('Screenshots are discouraged on MedVault.', 'warn');
      } else if (captureReason === 'print') {
        e.preventDefault();
        showShield('Printing is disabled on MedVault.', 1800);
        showToast('Printing is disabled on MedVault.', 'warn');
      } else if (captureReason === 'save' || captureReason === 'source') {
        e.preventDefault();
        showShield('Saving and viewing page source are disabled on MedVault.', 1600);
        showToast('Saving this page is disabled.', 'warn');
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        showShield('Content is hidden while this tab is in the background.');
      } else {
        clearShield();
      }
    };

    const onWindowBlur = () => {
      showShield('Content is hidden while this window is unfocused.');
    };

    const onWindowFocus = () => {
      clearShield();
    };

    const onBeforePrint = () => {
      showShield('Printing is disabled on MedVault.');
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT'
      ) {
        return;
      }
      e.preventDefault();
    };

    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'CANVAS' || target?.tagName === 'IMG') {
        e.preventDefault();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('dragstart', onDragStart);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('beforeprint', onBeforePrint);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('beforeprint', onBeforePrint);
      document.body.classList.remove('capture-blur');
      if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
    };
  }, [showToast]);

  const handleSelectTab = (tab: TabId) => {
    setActiveTab(tab);
    if (tab === 'guides') {
      // Keep category/tier if navigating from filter buttons, clear only via explicit reset
    }
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCategory = (cat: string) => {
    setCategory(cat);
    handleSelectTab('guides');
  };

  const handleSelectTier = (nextTier: TierFilter) => {
    setTier(nextTier);
    setCategory('ALL');
    handleSelectTab('guides');
  };

  const handleReadingProgress = useCallback((guideId: string, page: number, numPages: number) => {
    setReadingHistory((prev) => {
      const head = prev[0];
      if (head && head.id === guideId && head.lastPage === page && head.numPages === numPages) {
        return prev;
      }
      return upsertReadingHistory(prev, {
        id: guideId,
        lastPage: page,
        numPages,
        openedAt: Date.now(),
      });
    });
  }, []);

  // Persist reading history outside state updater (StrictMode-safe)
  const historyMountedRef = useRef(false);
  useEffect(() => {
    if (!historyMountedRef.current) {
      historyMountedRef.current = true;
      return;
    }
    safeSet('mv_reading_history', readingHistory);
  }, [readingHistory]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (value.trim() && activeTab !== 'guides') {
      setActiveTab('guides');
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setCategory('ALL');
    setTier('ALL');
    setSort('specialty');
  };

  const handleTogglePin = (id: string) => {
    const next = new Set(pinnedIds);
    const removed = next.has(id);
    if (removed) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setPinnedIds(next);
    persistAccount(user, next, prefs);
    showToast(removed ? 'Removed from Saved Guides' : 'Saved to your personal list', removed ? 'info' : 'ok');
  };

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    const nextPrefs: UserPrefs = { ...prefs, theme: nextDark ? 'dark' : 'light' };
    setIsDark(nextDark);
    setPrefs(nextPrefs);
    persistAccount(user, pinnedIds, nextPrefs);
  };

  const handleSignIn = useCallback(
    (nextUser: UserProfile) => {
      setUser(nextUser);
      safeSet('mv_current_user', nextUser);
      const acct = loadAccount(nextUser);
      setPinnedIds(acct.pinned);
      setPrefs(acct.prefs);
      setIsDark(acct.prefs.theme === 'dark');
      setView(acct.prefs.view);
      setSort(acct.prefs.sort);
      setAccountOpen(false);
      showToast(`Signed in as ${nextUser.name}`);
    },
    [showToast]
  );

  const handleSignOut = () => {
    setUser(null);
    safeSet('mv_current_user', null);
    const guest = loadAccount(null);
    setPinnedIds(guest.pinned);
    setPrefs(guest.prefs);
    setIsDark(guest.prefs.theme === 'dark');
    setView(guest.prefs.view);
    setSort(guest.prefs.sort);
    showToast('Signed out', 'info');
  };

  const handleSavePrefs = (nextPrefs: UserPrefs) => {
    setPrefs(nextPrefs);
    setIsDark(nextPrefs.theme === 'dark');
    setView(nextPrefs.view);
    setSort(nextPrefs.sort);
    persistAccount(user, pinnedIds, nextPrefs);
    setPrefsOpen(false);
    showToast('Personal preferences saved');
  };

  const handleExportBackup = () => {
    const payload = {
      user,
      pinned: Array.from(pinnedIds),
      prefs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medvault-backup.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Backup exported (JSON)');
  };

  const handleImportBackup = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Backup must be a JSON object');
        }
        const data = parsed as StoredAccountData;
        const nextPins = Array.isArray(data.pinned)
          ? new Set(
              data.pinned
                .filter((item): item is string => typeof item === 'string')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          : pinnedIds;
        const rawPrefs = data.prefs && typeof data.prefs === 'object' && !Array.isArray(data.prefs)
          ? data.prefs
          : null;
        const nextPrefs: UserPrefs = rawPrefs
          ? {
              theme: rawPrefs.theme === 'dark' || rawPrefs.theme === 'light' ? rawPrefs.theme : DEFAULT_PREFS.theme,
              view: rawPrefs.view === 'list' || rawPrefs.view === 'grid' ? rawPrefs.view : DEFAULT_PREFS.view,
              sort: normalizeSortOption(rawPrefs.sort),
              readerDim: typeof rawPrefs.readerDim === 'boolean' ? rawPrefs.readerDim : DEFAULT_PREFS.readerDim,
            }
          : prefs;
        setPinnedIds(nextPins);
        setPrefs(nextPrefs);
        setIsDark(nextPrefs.theme === 'dark');
        setView(nextPrefs.view);
        setSort(nextPrefs.sort);
        persistAccount(user, nextPins, nextPrefs);
        showToast('Backup imported successfully!');
      } catch {
        showToast('Invalid backup file.', 'warn');
      }
    };
    reader.readAsText(file);
  };

  const handleSaveConfig = (nextCfg: SyncConfig) => {
    setConfig(nextCfg);
    safeSet('rgh3_config', nextCfg);
    setSetupOpen(false);
    void syncFromDrive(false, nextCfg);
  };

  const activeGuide = useMemo(
    () => (activePreviewId ? files.find((f) => f.id === activePreviewId) ?? null : null),
    [activePreviewId, files]
  );

  const countdownText = formatCountdown(
    lastSyncMs,
    APP_CONFIG.syncIntervalMs,
    Boolean(config.gasUrl),
    nowMs
  );

  return (
    <div className="min-h-screen relative protected-surface">
      <div id="app-shell" className="min-h-screen relative">
      {/* Ambient frosted glass backdrop orbs */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-teal-400/22 dark:bg-teal-500/18 blur-3xl" />
        <div className="absolute top-1/4 -right-28 w-[28rem] h-[28rem] rounded-full bg-sky-400/22 dark:bg-sky-500/16 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 w-[30rem] h-[30rem] rounded-full bg-violet-400/18 dark:bg-indigo-500/16 blur-3xl" />
        <div className="absolute bottom-12 -left-16 w-72 h-72 rounded-full bg-rose-400/14 dark:bg-rose-500/12 blur-3xl" />
      </div>

      <div className="flex min-h-screen">
        <Sidebar
          open={sidebarOpen}
          activeTab={activeTab}
          category={category}
          tier={tier}
          files={files}
          pinnedCount={pinnedIds.size}
          onClose={() => setSidebarOpen(false)}
          onSelectTab={(tab) => {
            if (tab === 'guides') {
              setTier('ALL');
            }
            handleSelectTab(tab);
          }}
          onSelectCategory={handleSelectCategory}
          onSelectTier={handleSelectTier}
          onOpenRequest={() => {
            setSidebarOpen(false);
            setRequestOpen(true);
          }}
          onOpenSetup={() => {
            setSidebarOpen(false);
            setSetupOpen(true);
          }}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <TopBar
            search={search}
            searchInputRef={searchInputRef}
            syncing={syncing}
            countdownText={countdownText}
            isDark={isDark}
            user={user}
            onOpenSidebar={() => setSidebarOpen(true)}
            onSearchChange={handleSearchChange}
            onClearSearch={() => setSearch('')}
            onSync={() => void syncFromDrive(false)}
            onOpenSetup={() => setSetupOpen(true)}
            onToggleTheme={handleToggleTheme}
            onOpenAccount={() => setAccountOpen(true)}
            onGoSaved={() => handleSelectTab('pinned')}
            onOpenPrefs={() => setPrefsOpen(true)}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onSignOut={handleSignOut}
          />

          <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-6xl w-full mx-auto space-y-6">
            {activeTab === 'home' && (
              <HomeView
                files={files}
                pinnedIds={pinnedIds}
                history={readingHistory}
                dailyOffset={dailyOffset}
                aiClassifying={aiClassifying}
                aiError={aiError}
                onClassifyAI={(force) => void classifyTopicsWithAI(baseFiles, Boolean(force), false)}
                onShuffleDaily={() => setDailyOffset((o) => o + 1)}
                onOpenGuide={(id) => setActivePreviewId(id)}
                onTogglePin={handleTogglePin}
                onSelectTab={handleSelectTab}
                onSelectCategory={handleSelectCategory}
                onSelectTier={handleSelectTier}
                onViewAllNewest={() => {
                  setSort('newest');
                  setTier('ALL');
                  handleSelectTab('guides');
                }}
                onOpenSetup={() => setSetupOpen(true)}
                onOpenRequest={() => setRequestOpen(true)}
                onExportBackup={handleExportBackup}
              />
            )}

            {activeTab === 'guides' && (
              <GuidesView
                files={files}
                search={search}
                category={category}
                tier={tier}
                sort={sort}
                view={view}
                pinnedIds={pinnedIds}
                history={readingHistory}
                aiClassifying={aiClassifying}
                onSelectTier={setTier}
                onSelectSort={setSort}
                onSelectView={setView}
                onResetFilters={handleResetFilters}
                onOpenGuide={(id) => setActivePreviewId(id)}
                onTogglePin={handleTogglePin}
                onClassifyAI={(force) => void classifyTopicsWithAI(baseFiles, Boolean(force), false)}
              />
            )}

            {activeTab === 'pinned' && (
              <PinnedView
                files={files}
                pinnedIds={pinnedIds}
                history={readingHistory}
                user={user}
                onOpenGuide={(id) => setActivePreviewId(id)}
                onTogglePin={handleTogglePin}
                onBrowseAll={() => handleSelectTab('guides')}
              />
            )}

            {/* Request Topic Banner */}
            <section className="pt-4">
              <div className="rounded-3xl glass-surface border p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-500/20">
                    <Lightbulb className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Missing a guide or clinical approach?
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                      Suggest a new topic and it&apos;ll be added to Drive and auto-synced within 6
                      hours.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRequestOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-700 hover:to-cyan-700 text-white text-sm font-bold shadow-md shadow-teal-600/20 transition cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
                  Request Topic
                </button>
              </div>
            </section>
          </main>

          <footer className="border-t border-slate-200/70 dark:border-slate-800/70 py-4 px-4 sm:px-6 lg:px-8 text-xs text-slate-500 dark:text-slate-400">
            <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
              <span>
                MedVault · PDFs made with Harrison&apos;s &amp; the latest clinical guidelines ·
                Auto-syncs live
              </span>
              <span className="tabular-nums shrink-0">
                {lastSyncMs > 0 ? `Auto-synced · ${files.length} PDFs` : `Snapshot loaded · ${files.length} PDFs`}
              </span>
            </div>
          </footer>
        </div>
      </div>

      <PdfReaderModal
        guide={activeGuide}
        isPinned={activeGuide ? pinnedIds.has(activeGuide.id) : false}
        defaultDim={prefs.readerDim}
        initialPage={activeGuide ? getSavedPageForGuide(readingHistory, activeGuide.id) : 1}
        onProgress={handleReadingProgress}
        onClose={() => setActivePreviewId(null)}
        onTogglePin={handleTogglePin}
      />

      <RequestModal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        onCopy={copyText}
        onToast={showToast}
      />

      <AccountModal
        open={accountOpen}
        googleClientId={config.googleClientId}
        onClose={() => setAccountOpen(false)}
        onSignIn={handleSignIn}
      />

      <PrefsModal
        open={prefsOpen}
        prefs={prefs}
        onClose={() => setPrefsOpen(false)}
        onSave={handleSavePrefs}
      />

      <SetupModal
        open={setupOpen}
        config={config}
        lastSyncMs={lastSyncMs}
        totalGuides={files.length}
        onClose={() => setSetupOpen(false)}
        onCopy={copyText}
        onSaveConfig={handleSaveConfig}
      />

      <Toast toast={toast} />
      </div>

      <ScreenShield
        visible={shieldActive}
        reason={shieldReason}
        onDismiss={() => {
          if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
          document.body.classList.remove('capture-blur');
          setShieldActive(false);
        }}
      />
    </div>
  );
}
