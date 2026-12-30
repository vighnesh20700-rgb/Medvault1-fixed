import { CLINICAL_SYNONYMS, SPECIALTIES } from '../data/config.ts';
import type {
  DriveFile,
  GuideItem,
  GuideTier,
  SortOption,
  SpecialtyMeta,
  TierFilter,
  UserProfile,
} from '../types';

const FALLBACK_SPECIALTY: SpecialtyMeta = {
  id: 'General Medicine',
  short: 'General',
  icon: 'book-open',
  grad: 'from-slate-500 to-slate-600',
  badge:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  dot: 'bg-slate-500',
  keywords: [],
};

export function humanTitle(filename: string): string {
  return filename
    .replace(/\.pdf$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function daysAgo(iso: string, latestMs: number): number {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 999;
  return Math.max(0, Math.round((latestMs - t) / 86400000));
}

export function getSpecialtyMeta(name: string): SpecialtyMeta {
  return SPECIALTIES.find((s) => s.id === name) ?? FALLBACK_SPECIALTY;
}

export function classifyGuide(
  file: Pick<DriveFile, 'id' | 'title'>,
  aiCache: Record<string, string> = {}
): string {
  if (aiCache[file.id]) return aiCache[file.id];
  const t = humanTitle(file.title).toLowerCase();
  if (t.includes('att induced hepatitis')) return 'GI & Hepatology';
  if (
    t.includes('hepatitis b') ||
    t.includes('hepatitis c') ||
    t.includes('infective endocarditis') ||
    t.includes('tb meningitis')
  ) {
    return 'Infectious Disease';
  }
  if (
    t.includes('cardiorenal') ||
    t.includes('hypertension in pregnancy') ||
    t.includes('pulmonary oedema') ||
    t.includes('acute rheumatic fever') ||
    t.includes('rheumatic heart')
  ) {
    return 'Cardiology & Vascular';
  }
  if (t.includes('pulmonary hypertension') || t.includes('approach to pain')) {
    return 'Pulmonology & Critical Care';
  }
  if (t.includes('nephrotic') || t.includes('nephritic') || t.includes('glomerulo')) {
    return 'Nephrology & Electrolytes';
  }
  let best = 'General Medicine';
  let bestScore = 0;
  for (const s of SPECIALTIES) {
    let score = 0;
    for (const kw of s.keywords) {
      if (t.includes(kw)) score += kw.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = s.id;
    }
  }
  return best;
}

export function extractTags(file: Pick<DriveFile, 'title'>, specialty: string): string[] {
  const clean = humanTitle(file.title).toLowerCase();
  const tags = new Set<string>();
  if (clean.includes('approach to')) tags.add('Approach');
  if (clean.includes('acute')) tags.add('Acute');
  if (clean.includes('protocol') || clean.includes('drips') || clean.includes('dosing')) {
    tags.add('Dosing');
  }
  if (clean.includes('pregnancy')) tags.add('Obstetric');
  if (tags.size === 0) tags.add(getSpecialtyMeta(specialty).short);
  return Array.from(tags).slice(0, 3);
}

export function enrichFiles(
  raw: DriveFile[],
  aiCache: Record<string, string> = {}
): GuideItem[] {
  const seen = new Set<string>();
  return raw
    .filter((f) => {
      if (!f || !f.id || seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    })
    .map((f) => {
      const specialty = classifyGuide(f, aiCache);
      return {
        ...f,
        folderName: f.folderName || 'EMS GUIDES',
        displayTitle: humanTitle(f.title),
        specialty,
        tags: extractTags(f, specialty),
        viewUrl: f.viewUrl || `https://drive.google.com/file/d/${f.id}/view?usp=drivesdk`,
        previewUrl: `https://drive.google.com/file/d/${f.id}/preview`,
      };
    });
}

export function expandTerms(raw: string): string[] {
  const q = raw.trim().toLowerCase();
  if (!q) return [];
  const out = [q];
  q.split(/\s+/).forEach((tok) => {
    if (CLINICAL_SYNONYMS[tok]) out.push(...CLINICAL_SYNONYMS[tok]);
  });
  return Array.from(new Set(out));
}

export function normalizeSortOption(value: unknown): SortOption {
  if (value === 'newest' || value === 'alpha' || value === 'specialty') {
    return value;
  }
  return 'specialty';
}

export function validateAiTierMap(raw: unknown): Record<string, GuideTier> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, GuideTier> = {};
  for (const [id, tier] of Object.entries(raw as Record<string, unknown>)) {
    if (id && (tier === 'Emergency' || tier === 'Core')) {
      out[id] = tier;
    }
  }
  return out;
}

export function mergeAiTiers(
  files: GuideItem[],
  aiTierMap: Record<string, GuideTier>
): GuideItem[] {
  return files.map((file) => {
    const tier = aiTierMap[file.id];
    if (tier === 'Emergency' || tier === 'Core') {
      return { ...file, aiTier: tier };
    }
    if (file.aiTier !== undefined) {
      const rest = { ...file };
      delete rest.aiTier;
      return rest;
    }
    return file;
  });
}

export function findUnclassifiedGuides(
  files: GuideItem[],
  tierMap: Record<string, GuideTier>
): GuideItem[] {
  return files.filter((file) => tierMap[file.id] !== 'Emergency' && tierMap[file.id] !== 'Core');
}

export function filterGuides(
  files: GuideItem[],
  search: string,
  category: string,
  tier: TierFilter = 'ALL'
): GuideItem[] {
  const terms = expandTerms(search);
  return files.filter((f) => {
    if (category !== 'ALL' && f.specialty !== category) return false;
    if (tier !== 'ALL' && f.aiTier !== tier) return false;
    if (!terms.length) return true;
    const hay = `${f.displayTitle} ${f.title} ${f.specialty} ${f.tags.join(' ')} ${f.aiTier ?? ''}`.toLowerCase();
    return terms.some((t) => hay.includes(t));
  });
}

export function sortGuides(list: GuideItem[], sort: SortOption): GuideItem[] {
  const copy = [...list];
  if (sort === 'newest') {
    copy.sort((a, b) => (Date.parse(b.createdTime) || 0) - (Date.parse(a.createdTime) || 0));
  } else if (sort === 'alpha') {
    copy.sort((a, b) => a.displayTitle.localeCompare(b.displayTitle));
  } else {
    copy.sort((a, b) =>
      a.specialty !== b.specialty
        ? a.specialty.localeCompare(b.specialty)
        : a.displayTitle.localeCompare(b.displayTitle)
    );
  }
  return copy;
}

export function getDailyTopic(
  files: GuideItem[],
  offset = 0,
  now: Date = new Date()
): GuideItem | null {
  if (!files.length) return null;
  const dateStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;
  }
  return files[(hash + offset) % files.length];
}

export function formatCountdown(
  lastSyncMs: number,
  intervalMs: number,
  hasFeedUrl: boolean,
  nowMs: number = Date.now()
): string {
  if (!hasFeedUrl) return '6h sync ready';
  const base = lastSyncMs || nowMs;
  const diff = Math.max(0, base + intervalMs - nowMs);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `Next sync: ${h}h ${String(m).padStart(2, '0')}m`;
}

export function buildRequestText(topic: string, category: string, notes: string): string {
  const cleanTopic = topic.trim();
  const cleanNotes = notes.trim();
  return `Topic Request — MedVault\n• Topic: ${cleanTopic || '(unspecified)'}\n• Category: ${category}${
    cleanNotes ? `\n• Notes: ${cleanNotes}` : ''
  }`;
}

export function accountStorageKey(user: UserProfile | null): string {
  if (!user) return 'mv_acct_guest';
  return `mv_acct_${(user.id || user.email).replace(/[^a-zA-Z0-9_@.-]/g, '_')}`;
}

export function decodeJwtPayload(token: string): Record<string, string> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const unpadded = part.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (unpadded.length % 4)) % 4;
    const base64 = `${unpadded}${'='.repeat(padLen)}`;
    const binary = atob(base64);
    const decoded = decodeURIComponent(
      binary
        .split('')
        .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join('')
    );
    return JSON.parse(decoded) as Record<string, string>;
  } catch {
    return null;
  }
}

export function getUserInitials(name: string): string {
  return (name || 'U')
    .trim()
    .split(/\s+/)
    .map((w) => w[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
