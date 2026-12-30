import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_CONFIG } from './src/data/config.ts';
import { PRELOADED_TIERS } from './src/data/preloadedTiers.ts';
import { SEED_FILES } from './src/data/seedFiles.ts';
import type { DriveFile, GuideTier } from './src/types.ts';
import { classifyGuide, humanTitle, validateAiTierMap } from './src/utils/guides.ts';
import { parseByteRange } from './src/utils/reader.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,80}$/;
const ALLOWED_HOSTS = new Set([
  'drive.google.com',
  'drive.usercontent.google.com',
  'docs.google.com',
]);

interface CachedPdf {
  buffer: Buffer;
  cachedAt: number;
}

const PDF_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const PDF_CACHE_MAX_BYTES = 40 * 1024 * 1024; // 40 MB
const PDF_CACHE_MAX_ENTRIES = 20;
const pdfCache = new Map<string, CachedPdf>();
const inFlightPdfs = new Map<string, Promise<Buffer>>();
let pdfCacheBytes = 0;

function isAllowedDriveHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return ALLOWED_HOSTS.has(lower) || lower.endsWith('.googleusercontent.com');
}

function isPdfBuffer(buf: Buffer): boolean {
  if (buf.length < 5) return false;
  // Allow rare leading whitespace/BOM before %PDF header
  const head = buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1');
  return head.includes('%PDF-');
}

function getCachedPdf(id: string): Buffer | null {
  const entry = pdfCache.get(id);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > PDF_CACHE_TTL_MS) {
    pdfCache.delete(id);
    pdfCacheBytes -= entry.buffer.length;
    return null;
  }
  // Refresh LRU order
  pdfCache.delete(id);
  pdfCache.set(id, entry);
  return entry.buffer;
}

function setCachedPdf(id: string, buffer: Buffer): void {
  if (buffer.length > PDF_CACHE_MAX_BYTES / 2) return;
  const existing = pdfCache.get(id);
  if (existing) {
    pdfCacheBytes -= existing.buffer.length;
    pdfCache.delete(id);
  }
  while (
    pdfCache.size >= PDF_CACHE_MAX_ENTRIES ||
    pdfCacheBytes + buffer.length > PDF_CACHE_MAX_BYTES
  ) {
    const oldestKey = pdfCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = pdfCache.get(oldestKey);
    if (oldest) pdfCacheBytes -= oldest.buffer.length;
    pdfCache.delete(oldestKey);
  }
  pdfCache.set(id, { buffer, cachedAt: Date.now() });
  pdfCacheBytes += buffer.length;
}

const MAX_PDF_BYTES = 40 * 1024 * 1024;

async function readResponseWithLimit(
  upstream: globalThis.Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLength = Number(upstream.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    throw new Error('PDF exceeds maximum allowed size');
  }

  if (!upstream.body || typeof upstream.body.getReader !== 'function') {
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error('PDF exceeds maximum allowed size');
    }
    return buffer;
  }

  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('PDF exceeds maximum allowed size');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)), total);
}

async function fetchDrivePdf(id: string): Promise<Buffer> {
  let url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  const maxRedirects = 5;
  let confirmAttempted = false;

  for (let i = 0; i <= maxRedirects; i++) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !isAllowedDriveHost(parsed.hostname)) {
      throw new Error('Blocked unexpected redirect host');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const upstream = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MedVault-Reader/1.0',
        },
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location) throw new Error('Missing redirect location');
        url = new URL(location, url).toString();
        continue;
      }

      if (!upstream.ok) {
        throw new Error(`Upstream status ${upstream.status}`);
      }

      const buffer = await readResponseWithLimit(upstream, MAX_PDF_BYTES);

      if (isPdfBuffer(buffer)) {
        return buffer;
      }

      // Handle Google Drive large-file confirmation page once (may occur after a redirect)
      const contentType = upstream.headers.get('content-type') || '';
      if (!confirmAttempted && contentType.includes('text/html')) {
        confirmAttempted = true;
        const html = buffer.toString('utf8');
        const confirmMatch =
          html.match(/name="confirm"\s+value="([^"]+)"/) || html.match(/confirm=([0-9A-Za-z_-]+)/);
        const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/);
        if (confirmMatch) {
          const extra = uuidMatch ? `&uuid=${encodeURIComponent(uuidMatch[1])}` : '';
          url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=${encodeURIComponent(confirmMatch[1])}${extra}`;
          continue;
        }
      }

      throw new Error('Document is not a readable PDF');
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects fetching PDF');
}

const AI_MODEL = 'gemini-3.5-flash-lite';
const MAX_CLASSIFY_BATCH = 120;
const AI_BATCH_SIZE = 100;
const SERVER_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const TIER_CACHE_FILE = path.resolve(__dirname, '.medvault-tiers.json');

function loadPersistedTiers(): Record<string, GuideTier> {
  try {
    if (!fs.existsSync(TIER_CACHE_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TIER_CACHE_FILE, 'utf8')) as unknown;
    return validateAiTierMap(parsed);
  } catch {
    return {};
  }
}

function savePersistedTiers(map: Map<string, GuideTier>): void {
  const tmpFile = `${TIER_CACHE_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const obj: Record<string, GuideTier> = {};
    for (const [id, tier] of map.entries()) {
      obj[id] = tier;
    }
    fs.writeFileSync(tmpFile, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpFile, TIER_CACHE_FILE);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup error
    }
    console.warn('Could not persist tier cache:', err instanceof Error ? err.message : err);
  }
}

const aiTierCache = new Map<string, GuideTier>(
  Object.entries({ ...PRELOADED_TIERS, ...loadPersistedTiers() })
);

function getTierCacheObject(): Record<string, GuideTier> {
  const out: Record<string, GuideTier> = {};
  for (const [id, tier] of aiTierCache.entries()) {
    out[id] = tier;
  }
  return out;
}

let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 15000,
      },
    });
  }
  return geminiClient;
}

interface ClassifyGuideInput {
  id: string;
  title: string;
  specialty?: string;
}

function sanitizeGuideInputs(raw: unknown): ClassifyGuideInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CLASSIFY_BATCH) {
    return null;
  }
  const seen = new Set<string>();
  const out: ClassifyGuideInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 120) : '';
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 240) : '';
    const specialty =
      typeof rec.specialty === 'string' ? rec.specialty.trim().slice(0, 100) : undefined;
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    out.push(specialty ? { id, title, specialty } : { id, title });
  }
  return out.length > 0 ? out : null;
}

async function classifyBatchWithAI(
  ai: GoogleGenAI,
  guides: ClassifyGuideInput[]
): Promise<Record<string, 'Emergency' | 'Core'>> {
  const indexToId = new Map<number, string>();
  const compactList = guides
    .map((g, idx) => {
      const n = idx + 1;
      indexToId.set(n, g.id);
      return `${n}. ${g.title}${g.specialty ? ` [${g.specialty}]` : ''}`;
    })
    .join('\n');

  const systemInstruction = [
    'You are an attending internal medicine and emergency medicine physician.',
    'Classify every numbered clinical PDF guide strictly into either "emergency" or "core" based SOLELY on its clinical topic and acuity — never on any folder name or source.',
    '- emergency: Acute, time-critical, life/limb/organ-threatening presentations or resuscitation protocols requiring immediate stabilization, ED/ICU action, drips/vasopressors, poisoning/envenomation antidotes, acute crises, shock, status epilepticus, ACS/STEMI, stroke, upper GI bleed, DKA/HHS, anaphylaxis, acute respiratory failure, withdrawal emergencies, acute severe electrolyte crises, OHSS.',
    '- core: Non-emergent foundational medicine, diagnostic approaches to chronic or subacute syndromes, outpatient/ward chronic disease management, vaccination/preventive therapy, long-term subspecialty frameworks, interpretation references.',
    'Put every single item number from 1 to N into EXACTLY one of the two arrays. Return JSON matching the schema.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: AI_MODEL,
    system_instruction: systemInstruction,
    input: `Classify all ${guides.length} guides (1 to ${guides.length}):\n${compactList}`,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          emergency: { type: 'array', items: { type: 'integer' } },
          core: { type: 'array', items: { type: 'integer' } },
        },
        required: ['emergency', 'core'],
      },
    },
    store: false,
  });

  const rawText = interaction.output_text;
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Gemini returned an empty classification response');
  }

  let parsed: { emergency?: unknown; core?: unknown };
  try {
    parsed = JSON.parse(rawText) as { emergency?: unknown; core?: unknown };
  } catch {
    throw new Error('Gemini returned malformed JSON');
  }

  if (!Array.isArray(parsed.emergency) || !Array.isArray(parsed.core)) {
    throw new Error('Gemini classification response was missing expected lists');
  }

  const result: Record<string, 'Emergency' | 'Core'> = {};
  for (const rawNum of parsed.emergency) {
    const n = Number(rawNum);
    const id = Number.isInteger(n) ? indexToId.get(n) : undefined;
    if (id) {
      result[id] = 'Emergency';
      aiTierCache.set(id, 'Emergency');
    }
  }
  for (const rawNum of parsed.core) {
    const n = Number(rawNum);
    const id = Number.isInteger(n) ? indexToId.get(n) : undefined;
    if (id && !result[id]) {
      result[id] = 'Core';
      aiTierCache.set(id, 'Core');
    }
  }

  if (Object.keys(result).length === 0) {
    throw new Error('Gemini did not return valid classifications for the requested guides');
  }

  return result;
}

async function classifyGuidesWithAI(
  ai: GoogleGenAI,
  guides: ClassifyGuideInput[]
): Promise<Record<string, 'Emergency' | 'Core'>> {
  const chunks: ClassifyGuideInput[][] = [];
  for (let i = 0; i < guides.length; i += AI_BATCH_SIZE) {
    chunks.push(guides.slice(i, i + AI_BATCH_SIZE));
  }
  const results = await Promise.all(chunks.map((chunk) => classifyBatchWithAI(ai, chunk)));
  const merged: Record<string, 'Emergency' | 'Core'> = {};
  for (const part of results) {
    Object.assign(merged, part);
  }
  if (Object.keys(merged).length > 0) {
    savePersistedTiers(aiTierCache);
  }
  return merged;
}

interface SyncResult {
  added: number;
  newlyClassified: number;
  error?: string;
}

let libraryFiles: DriveFile[] = [...SEED_FILES];
let libraryUpdatedAt = '';
let lastLibrarySyncMs = 0;
let inFlightLibrarySync: Promise<SyncResult> | null = null;
let inFlightSyncForced = false;

async function syncDriveLibraryAndClassify(forceRefresh = false): Promise<SyncResult> {
  if (inFlightLibrarySync) {
    if (forceRefresh && !inFlightSyncForced) {
      await inFlightLibrarySync;
      return syncDriveLibraryAndClassify(true);
    }
    return inFlightLibrarySync;
  }

  inFlightSyncForced = forceRefresh;
  inFlightLibrarySync = (async (): Promise<SyncResult> => {
    const baseUrl = APP_CONFIG.appsScriptUrl;
    const sep = baseUrl.includes('?') ? '&' : '?';
    const feedUrl = forceRefresh ? `${baseUrl}${sep}refresh=1&t=${Date.now()}` : baseUrl;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let raw: string;
    try {
      const res = await fetch(feedUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'MedVault-Server/1.0' },
      });
      if (!res.ok) {
        throw new Error(`Feed HTTP ${res.status}`);
      }
      raw = await res.text();
    } finally {
      clearTimeout(timer);
    }

    const parsed = JSON.parse(raw) as { files?: unknown; updatedAt?: unknown };
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
      throw new Error('Feed returned no PDF files');
    }

    const seen = new Set<string>();
    const cleanFiles: DriveFile[] = [];
    for (const item of parsed.files) {
      if (!item || typeof item !== 'object') continue;
      const f = item as DriveFile;
      if (!f.id || !f.title || seen.has(f.id)) continue;
      seen.add(f.id);
      cleanFiles.push(f);
    }

    const prevIds = new Set(libraryFiles.map((f) => f.id));
    const added = cleanFiles.filter((f) => !prevIds.has(f.id)).length;
    libraryFiles = cleanFiles;
    libraryUpdatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString();
    lastLibrarySyncMs = Date.now();

    // Classify any PDFs not yet in cache immediately with Gemini
    let newlyClassified = 0;
    let classifyError: string | undefined;
    const unclassified = cleanFiles.filter((f) => !aiTierCache.has(f.id));
    if (unclassified.length > 0) {
      const ai = getGeminiClient();
      if (ai) {
        try {
          const fresh = await classifyGuidesWithAI(
            ai,
            unclassified.map((f) => ({
              id: f.id,
              title: humanTitle(f.title),
              specialty: classifyGuide(f),
            }))
          );
          newlyClassified = Object.keys(fresh).length;
        } catch (err) {
          classifyError = err instanceof Error ? err.message : 'Unable to classify new guides';
        }
      }
    }

    return { added, newlyClassified, error: classifyError };
  })()
    .catch((err): SyncResult => {
      return {
        added: 0,
        newlyClassified: 0,
        error: err instanceof Error ? err.message : 'Unable to sync Drive feed',
      };
    })
    .finally(() => {
      inFlightLibrarySync = null;
      inFlightSyncForced = false;
    });

  return inFlightLibrarySync;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(
    '/pdf-standard-fonts',
    express.static(path.resolve(__dirname, 'node_modules/pdfjs-dist/standard_fonts'), {
      maxAge: '30d',
      immutable: true,
    })
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/library', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    let syncResult: SyncResult | null = null;

    if (force) {
      syncResult = await syncDriveLibraryAndClassify(true);
    } else if (lastLibrarySyncMs === 0) {
      // On cold boot wait briefly for the initial sync + Gemini classification to finish
      const task = syncDriveLibraryAndClassify(false);
      syncResult = await Promise.race([
        task,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
    } else if (Date.now() - lastLibrarySyncMs > SERVER_SYNC_INTERVAL_MS) {
      // Stale in memory — refresh quietly in background without delaying client load
      void syncDriveLibraryAndClassify(false);
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      files: libraryFiles,
      tiers: getTierCacheObject(),
      updatedAt: libraryUpdatedAt || new Date().toISOString(),
      syncedAt: lastLibrarySyncMs,
      syncing: inFlightLibrarySync !== null,
      added: syncResult?.added ?? 0,
      newlyClassified: syncResult?.newlyClassified ?? 0,
      error: syncResult?.error ?? null,
    });
  });

  app.post('/api/classify-topics', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const guides = sanitizeGuideInputs(body.guides);
    if (!guides) {
      res.status(400).json({ error: 'Provide between 1 and 120 guides with valid id and title.' });
      return;
    }

    const force = body.force === true;
    const classifications: Record<string, 'Emergency' | 'Core'> = {};
    const toClassify: ClassifyGuideInput[] = [];

    for (const guide of guides) {
      const cached = !force ? aiTierCache.get(guide.id) : undefined;
      if (cached) {
        classifications[guide.id] = cached;
      } else {
        toClassify.push(guide);
      }
    }

    if (toClassify.length === 0) {
      res.json({ classifications, cached: true });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Topic classification service is not configured right now.',
      });
      return;
    }

    try {
      const fresh = await classifyGuidesWithAI(ai, toClassify);
      Object.assign(classifications, fresh);
      res.json({ classifications, cached: false });
    } catch (err) {
      const statusCandidate =
        err && typeof err === 'object' && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : NaN;
      const status =
        Number.isInteger(statusCandidate) && statusCandidate >= 400 && statusCandidate < 600
          ? statusCandidate
          : 502;
      const message = err instanceof Error ? err.message : 'Unable to classify topics right now';
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/pdf/:id', async (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const id = String(rawId || '').trim();
    if (!DRIVE_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid document identifier' });
      return;
    }

    try {
      let buffer = getCachedPdf(id);
      if (!buffer) {
        let pending = inFlightPdfs.get(id);
        if (!pending) {
          pending = fetchDrivePdf(id)
            .then((fetched) => {
              setCachedPdf(id, fetched);
              return fetched;
            })
            .finally(() => {
              inFlightPdfs.delete(id);
            });
          inFlightPdfs.set(id, pending);
        }
        buffer = await pending;
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const range = parseByteRange(req.headers.range, buffer.length);
      if (range === 'unsatisfiable') {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${buffer.length}`);
        res.end();
        return;
      }
      if (range) {
        const chunk = buffer.subarray(range.start, range.end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${buffer.length}`);
        res.setHeader('Content-Length', String(chunk.length));
        res.end(chunk);
        return;
      }

      res.setHeader('Content-Length', String(buffer.length));
      res.end(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load PDF';
      res.status(502).json({ error: message });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^\/(?!api\/).*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedVault server running on http://localhost:${PORT}`);
    // Automatically sync live Drive PDFs and classify new topics with Gemini on startup and every 5 min
    void syncDriveLibraryAndClassify(false);
    const timer = setInterval(() => {
      void syncDriveLibraryAndClassify(false);
    }, SERVER_SYNC_INTERVAL_MS);
    timer.unref?.();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
