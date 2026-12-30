import test from 'node:test';
import assert from 'node:assert/strict';
import {
  humanTitle,
  classifyGuide,
  extractTags,
  enrichFiles,
  expandTerms,
  filterGuides,
  sortGuides,
  normalizeSortOption,
  validateAiTierMap,
  mergeAiTiers,
  findUnclassifiedGuides,
  getDailyTopic,
  formatCountdown,
  buildRequestText,
  accountStorageKey,
  decodeJwtPayload,
  getUserInitials,
} from './guides';
import { SEED_FILES } from '../data/seedFiles';
import { PRELOADED_TIERS } from '../data/preloadedTiers';

test('seed library contains all 87 guides and classifies by specialty', () => {
  const enriched = enrichFiles(SEED_FILES);
  assert.equal(enriched.length, 87);
  assert.ok(enriched.every((g) => typeof g.specialty === 'string' && g.specialty.length > 0));
  assert.ok(enriched.every((g) => g.aiTier === undefined));
});

test('preloaded tiers cover every seed guide with Emergency or Core', () => {
  const enriched = enrichFiles(SEED_FILES);
  const merged = mergeAiTiers(enriched, PRELOADED_TIERS);
  assert.equal(merged.length, 87);
  assert.ok(merged.every((g) => g.aiTier === 'Emergency' || g.aiTier === 'Core'));
  const emergencyCount = merged.filter((g) => g.aiTier === 'Emergency').length;
  const coreCount = merged.filter((g) => g.aiTier === 'Core').length;
  assert.equal(emergencyCount, 43);
  assert.equal(coreCount, 44);
});

test('humanTitle normalizes filenames cleanly', () => {
  assert.equal(humanTitle('ACS_STEMI  guide.pdf'), 'ACS STEMI guide');
});

test('classifyGuide applies explicit overrides before keyword scoring', () => {
  assert.equal(classifyGuide({ id: '1', title: 'ATT induced hepatitis.pdf' }), 'GI & Hepatology');
  assert.equal(classifyGuide({ id: '2', title: 'Hepatitis B.pdf' }), 'Infectious Disease');
  assert.equal(classifyGuide({ id: '3', title: 'Cardiorenal syndrome.pdf' }), 'Cardiology & Vascular');
  assert.equal(classifyGuide({ id: '4', title: 'Acute stroke.pdf' }), 'Neurology');
  assert.equal(classifyGuide({ id: '5', title: 'OP poisoning.pdf' }), 'Toxicology & Bites');
  assert.equal(
    classifyGuide({ id: 'custom', title: 'Unknown topic.pdf' }, { custom: 'Neurology' }),
    'Neurology'
  );
});

test('extractTags picks descriptive tags or falls back to specialty short name', () => {
  assert.deepEqual(extractTags({ title: 'Acute hypertensive crisis protocol.pdf' }, 'Cardiology & Vascular'), [
    'Acute',
    'Dosing',
  ]);
  assert.deepEqual(extractTags({ title: 'Amyloidosis.pdf' }, 'Hematology & Oncology'), ['Hem / Onc']);
});

test('validateAiTierMap and mergeAiTiers strictly accept AI Emergency and Core values', () => {
  const valid = validateAiTierMap({
    a: 'Emergency',
    b: 'Core',
    c: 'Urgent',
    d: 123,
    '': 'Core',
  });
  assert.deepEqual(valid, { a: 'Emergency', b: 'Core' });
  assert.deepEqual(validateAiTierMap(null), {});
  assert.deepEqual(validateAiTierMap(['Emergency']), {});

  const enriched = enrichFiles(SEED_FILES).slice(0, 3);
  const merged = mergeAiTiers(enriched, {
    [enriched[0].id]: 'Emergency',
    [enriched[1].id]: 'Core',
  });
  assert.equal(merged[0].aiTier, 'Emergency');
  assert.equal(merged[1].aiTier, 'Core');
  assert.equal(merged[2].aiTier, undefined);

  const missing = findUnclassifiedGuides(enriched, {
    [enriched[0].id]: 'Emergency',
    [enriched[1].id]: 'Core',
  });
  assert.deepEqual(missing.map((g) => g.id), [enriched[2].id]);
});

test('expandTerms and filterGuides resolve abbreviations, categories, and AI tier', () => {
  assert.ok(expandTerms('STEMI').includes('myocardial'));
  const enriched = enrichFiles(SEED_FILES);
  const withTiers = mergeAiTiers(enriched, {
    [enriched[0].id]: 'Emergency',
    [enriched[1].id]: 'Core',
  });
  const stemiMatches = filterGuides(withTiers, 'STEMI', 'ALL');
  assert.ok(stemiMatches.some((g) => g.displayTitle === 'ACS STEMI'));
  const cardio = filterGuides(withTiers, '', 'Cardiology & Vascular');
  assert.ok(cardio.length > 0);
  assert.ok(cardio.every((g) => g.specialty === 'Cardiology & Vascular'));
  const emergencyOnly = filterGuides(withTiers, '', 'ALL', 'Emergency');
  assert.deepEqual(emergencyOnly.map((g) => g.id), [enriched[0].id]);
  const coreOnly = filterGuides(withTiers, '', 'ALL', 'Core');
  assert.deepEqual(coreOnly.map((g) => g.id), [enriched[1].id]);
});

test('sortGuides orders by alpha, newest, and specialty; normalizeSortOption sanitizes legacy size', () => {
  const enriched = enrichFiles(SEED_FILES).slice(0, 10);
  const byAlpha = sortGuides(enriched, 'alpha');
  assert.ok(byAlpha[0].displayTitle.localeCompare(byAlpha[1].displayTitle) <= 0);
  const byNewest = sortGuides(enriched, 'newest');
  assert.ok(
    new Date(byNewest[0].createdTime).getTime() >= new Date(byNewest[1].createdTime).getTime()
  );
  assert.equal(normalizeSortOption('size'), 'specialty');
  assert.equal(normalizeSortOption('alpha'), 'alpha');
  assert.equal(normalizeSortOption('newest'), 'newest');
  assert.equal(normalizeSortOption(undefined), 'specialty');
});

test('getDailyTopic is deterministic for a given date and shifts with offset', () => {
  const enriched = enrichFiles(SEED_FILES);
  const d = new Date(2026, 11, 29);
  const t1 = getDailyTopic(enriched, 0, d);
  const t2 = getDailyTopic(enriched, 0, d);
  const t3 = getDailyTopic(enriched, 1, d);
  assert.equal(t1?.id, t2?.id);
  assert.notEqual(t1?.id, t3?.id);
  assert.equal(getDailyTopic([]), null);
});

test('formatCountdown, buildRequestText, accountStorageKey, and getUserInitials', () => {
  const now = 10000000;
  assert.equal(formatCountdown(now, 6 * 3600000, false, now), '6h sync ready');
  assert.equal(formatCountdown(now, 6 * 3600000, true, now + 90 * 60000), 'Next sync: 4h 30m');
  assert.equal(
    buildRequestText('Hyponatremia', 'Nephrology & Electrolytes', 'Include SIADH'),
    'Topic Request — MedVault\n• Topic: Hyponatremia\n• Category: Nephrology & Electrolytes\n• Notes: Include SIADH'
  );
  assert.equal(accountStorageKey(null), 'mv_acct_guest');
  assert.equal(
    accountStorageKey({ id: 'u_a+b@x.com', name: 'Dr. Test', email: 'a@x.com', picture: '', provider: 'local' }),
    'mv_acct_u_a_b@x.com'
  );
  assert.equal(getUserInitials('Dr. Vighnesh'), 'DV');
});

test('sortGuides newest places invalid createdTime last without NaN ordering', () => {
  const enriched = enrichFiles([
    {
      id: 'invalid-date-id',
      title: 'Invalid Date.pdf',
      fileSize: 100,
      createdTime: 'not-a-date',
      folderId: 'f1',
      folderName: 'EMS GUIDES',
    },
    {
      id: 'valid-date-id-1',
      title: 'Valid Newer.pdf',
      fileSize: 100,
      createdTime: '2026-12-20T00:00:00.000Z',
      folderId: 'f1',
      folderName: 'EMS GUIDES',
    },
    {
      id: 'valid-date-id-2',
      title: 'Valid Older.pdf',
      fileSize: 100,
      createdTime: '2026-12-10T00:00:00.000Z',
      folderId: 'f1',
      folderName: 'EMS GUIDES',
    },
  ]);
  const sorted = sortGuides(enriched, 'newest');
  assert.deepEqual(
    sorted.map((g) => g.id),
    ['valid-date-id-1', 'valid-date-id-2', 'invalid-date-id']
  );
});

test('decodeJwtPayload handles unpadded base64url payloads safely', () => {
  const payload = { sub: '12345', name: 'Dr. Test', email: 'test@example.com' };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const token = `hdr.${encoded}.sig`;
  assert.deepEqual(decodeJwtPayload(token), payload);
  assert.equal(decodeJwtPayload('malformed'), null);
});
