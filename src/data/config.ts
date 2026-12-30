import type { FolderSource, SpecialtyMeta, UserPrefs } from '../types';

export const APP_CONFIG = {
  folders: [
    {
      id: '1dSEoz8x-XkAUMOisytbZJUs9eVMobs3I',
      name: 'EMS GUIDES',
      url: 'https://drive.google.com/drive/folders/1dSEoz8x-XkAUMOisytbZJUs9eVMobs3I',
    },
    {
      id: '1qWJVmxtGqfi0fDqBAUwo6pLGM6DoAf4N',
      name: 'Approaches',
      url: 'https://drive.google.com/drive/folders/1qWJVmxtGqfi0fDqBAUwo6pLGM6DoAf4N',
    },
  ] as FolderSource[],
  appsScriptUrl:
    'https://script.google.com/macros/s/AKfycbx3sfK-wxWClR4bjnh5cE7OaaPQ9E6oUUB-UWMK4Kb5GtyAqLqr_FknEx3LOQFwTL1L/exec',
  legacyAppsScriptUrl:
    'https://script.google.com/macros/s/AKfycbxwpsboV0_MfIJkCGvEt3lMl8HIQ7a5GKq0AgXW-J5CelBJPmfAMb63m5rYuGqUdK0k/exec',
  googleClientId:
    '861578520723-0u1o80uou48fckvu95h279rkvjj5ukov.apps.googleusercontent.com',
  whatsappNumber: '',
  syncIntervalMs: 6 * 60 * 60 * 1000,
};

export const DEFAULT_PREFS: UserPrefs = {
  theme: 'light',
  view: 'grid',
  sort: 'specialty',
  readerDim: false,
};

export const SPECIALTIES: SpecialtyMeta[] = [
  {
    id: 'Cardiology & Vascular',
    short: 'Cardiology',
    icon: 'heart-pulse',
    grad: 'from-rose-500 to-pink-600',
    badge:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    dot: 'bg-rose-500',
    keywords: [
      'myocardial',
      'stemi',
      'acs',
      'hypertensive',
      'hypertension',
      '2d echo',
      'echo',
      'arrhythmia',
      'ecg',
      'lvf',
      'pulmonary oedema',
      'heart failure',
      'adhf',
      'gdmt',
      'rheumatic fever',
      'arf',
      'rheumatic heart',
      'rhd',
      'cardiorenal',
      'vasopressor',
      'inotrope',
      'chest discomfort',
    ],
  },
  {
    id: 'Neurology',
    short: 'Neurology',
    icon: 'brain',
    grad: 'from-indigo-500 to-violet-600',
    badge:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    dot: 'bg-indigo-500',
    keywords: [
      'stroke',
      'status epilepticus',
      'seizure',
      'altered sensorium',
      'limb weakness',
      'paralysis',
      'nmosd',
      'mogad',
      'neuromyelitis',
      'cvst',
      'cerebral venous',
      'autoimmune encephalitis',
      'encephalitis',
    ],
  },
  {
    id: 'Pulmonology & Critical Care',
    short: 'Pulm & ICU',
    icon: 'wind',
    grad: 'from-sky-500 to-blue-600',
    badge:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    dot: 'bg-sky-500',
    keywords: [
      'sepsis',
      'septic shock',
      'respiratory failure',
      'oxygen',
      'ventilation',
      'asthma',
      'aecopd',
      'copd',
      'ild',
      'interstitial lung',
      'pulmonary thromboembolism',
      'pulmonary hypertension',
      'cough',
      'dyspnoea',
      'dyspnea',
      'pain',
    ],
  },
  {
    id: 'Nephrology & Electrolytes',
    short: 'Nephrology',
    icon: 'droplets',
    grad: 'from-cyan-500 to-teal-600',
    badge:
      'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/60',
    dot: 'bg-cyan-500',
    keywords: [
      'ckd',
      'dialysis',
      'sodium',
      'hyponatraemia',
      'hypernatraemia',
      'potassium',
      'hypokalaemia',
      'hyperkalaemia',
      'calcium',
      'hypocalcaemia',
      'hypercalcaemia',
      'renal tubular acidosis',
      'rta',
      'glomerulopath',
      'nephrotic',
      'nephritic',
      'nephropath',
    ],
  },
  {
    id: 'GI & Hepatology',
    short: 'GI & Hepato',
    icon: 'activity',
    grad: 'from-amber-500 to-orange-500',
    badge:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    dot: 'bg-amber-500',
    keywords: [
      'ald',
      'cld',
      'decompensation',
      'upper gi bleed',
      'gi bleed',
      'abdominal pain',
      'hepatitis',
      'att induced',
      'liver disorders',
      'alf',
    ],
  },
  {
    id: 'Infectious Disease',
    short: 'Infectious Dx',
    icon: 'bug',
    grad: 'from-emerald-500 to-green-600',
    badge:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    dot: 'bg-emerald-500',
    keywords: [
      'febrile illness',
      'dengue',
      'malaria',
      'lepto',
      'scrub',
      'lrti',
      'cap',
      'hap',
      'vap',
      'pulmonary tb',
      'tb preventive',
      'tpt',
      'tb meningitis',
      'tetanus',
      'hiv',
      'crbsi',
      'uti',
      'urosepsis',
      'infective endocarditis',
      'vaccination',
    ],
  },
  {
    id: 'Endocrinology & Metabolic',
    short: 'Endocrine',
    icon: 'flame',
    grad: 'from-orange-500 to-red-500',
    badge:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60',
    dot: 'bg-orange-500',
    keywords: ['dka', 'hhs', 'hypoglycaemia', 'hypothyroidism', 'insulin', 'steroids', 'porphyria'],
  },
  {
    id: 'Hematology & Oncology',
    short: 'Hem / Onc',
    icon: 'dna',
    grad: 'from-purple-500 to-fuchsia-600',
    badge:
      'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/60',
    dot: 'bg-purple-500',
    keywords: [
      'anaemia',
      'aplastic',
      'thrombotic microangiopathy',
      'ttp',
      'hus',
      'itp',
      'immune thrombocytopenia',
      'multiple myeloma',
      'pnh',
      'paroxysmal nocturnal',
      'amyloidosis',
    ],
  },
  {
    id: 'Rheumatology & Allergy',
    short: 'Rheum & Allergy',
    icon: 'shield-alert',
    grad: 'from-fuchsia-500 to-pink-600',
    badge:
      'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800/60',
    dot: 'bg-fuchsia-500',
    keywords: [
      'sle',
      'lupus',
      'antiphospholipid',
      'aps',
      'apla',
      'sjogren',
      'rheumatoid arthritis',
      'gout',
      'sarcoidosis',
      'anaphylaxis',
    ],
  },
  {
    id: 'Toxicology & Bites',
    short: 'Tox & Bites',
    icon: 'flask-conical',
    grad: 'from-lime-500 to-emerald-600',
    badge:
      'bg-lime-50 text-lime-700 border-lime-200 dark:bg-lime-950/50 dark:text-lime-300 dark:border-lime-800/60',
    dot: 'bg-lime-500',
    keywords: [
      'snake bite',
      'op poisoning',
      'yellow phosphorus',
      'alcohol withdrawal',
      'tobacco withdrawal',
      'scorpion sting',
    ],
  },
];

export const CLINICAL_SYNONYMS: Record<string, string[]> = {
  stemi: ['acs', 'stemi', 'myocardial', 'chest discomfort'],
  acs: ['acs', 'stemi'],
  dka: ['dka', 'hhs'],
  hhs: ['hhs', 'dka'],
  gdmt: ['gdmt', 'heart failure'],
  adhf: ['adhf', 'heart failure', 'lvf'],
  lvf: ['lvf', 'pulmonary oedema', 'heart failure'],
  rhd: ['rheumatic heart', 'rhd'],
  arf: ['rheumatic fever', 'arf'],
  cvst: ['cvst', 'cerebral venous'],
  nmosd: ['nmosd', 'mogad', 'neuromyelitis'],
  aecopd: ['aecopd', 'asthma', 'copd'],
  copd: ['copd', 'aecopd', 'gold'],
  ild: ['ild', 'interstitial'],
  pe: ['thromboembolism', 'pulmonary'],
  ckd: ['ckd', 'dialysis'],
  rta: ['renal tubular acidosis'],
  ald: ['ald', 'cld', 'decompensation'],
  att: ['att induced hepatitis'],
  cap: ['lrti', 'cap', 'hap', 'vap'],
  tb: ['pulmonary tb', 'tpt', 'tb meningitis'],
  uti: ['uti', 'urosepsis'],
  ie: ['endocarditis', 'ie'],
  ttp: ['ttp', 'hus', 'microangiopathy'],
  itp: ['itp', 'thrombocytopenia'],
  pnh: ['pnh', 'paroxysmal'],
  sle: ['sle', 'lupus'],
  aps: ['aps', 'apla', 'antiphospholipid'],
  op: ['op poisoning'],
  echo: ['2d echo'],
};

export const GAS_SCRIPT_SOURCE = `const FOLDERS = [
  { id: '1dSEoz8x-XkAUMOisytbZJUs9eVMobs3I', name: 'EMS GUIDES' },
  { id: '1qWJVmxtGqfi0fDqBAUwo6pLGM6DoAf4N', name: 'Approaches' }
];

function refreshIndex() {
  const seen = {};
  const list = [];
  FOLDERS.forEach(folder => {
    const files = DriveApp.getFolderById(folder.id).getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (f.getMimeType() === 'application/pdf' && !seen[f.getId()]) {
        seen[f.getId()] = true;
        list.push({
          id: f.getId(), title: f.getName(), fileSize: f.getSize(),
          createdTime: f.getDateCreated().toISOString(),
          modifiedTime: f.getLastUpdated().toISOString(),
          viewUrl: f.getUrl(), folderId: folder.id, folderName: folder.name
        });
      }
    }
  });
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), files: list });
  CacheService.getScriptCache().put('pdf_index', payload, 21600);
  return payload;
}

function doGet(e) {
  const force = e && e.parameter && e.parameter.refresh === '1';
  const cached = force ? null : CacheService.getScriptCache().get('pdf_index');
  return ContentService
    .createTextOutput(cached || refreshIndex())
    .setMimeType(ContentService.MimeType.JSON);
}`;
