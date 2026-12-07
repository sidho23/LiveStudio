import fs from 'fs';
import path from 'path';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
  trialEndsAt: string;
  plan: 'trial' | 'active';
  exportsUsed: number;
  maxTrialExports: number;
  cardLast4?: string;
  renewalDate?: string;
}

export interface StoredInvoice {
  id: string;
  userId: string;
  date: string;
  amountEur: number;
  description: string;
  status: 'Payée';
  reference: string;
}

export interface StoredPreset {
  cameraName: string;
  ghostDataUrl: string;
  updatedAt: string;
}

export interface StoredProject {
  id: string;
  userId: string;
  title: string;
  durationSec: number;
  createdAt: string;
  format: '16:9' | '9:16';
  trimStart: number;
  trimEnd: number;
  lowerThirdText: string;
  speed: 1 | 1.25 | 1.5;
  sourceType: 'recording' | 'import';
}

export interface StoredRtmpConfig {
  youtube: { enabled: boolean; url: string; key: string };
  facebook: { enabled: boolean; url: string; key: string };
  tiktok: { enabled: boolean; url: string; key: string };
}

export interface DatabaseSchema {
  users: StoredUser[];
  invoices: StoredInvoice[];
  presetsByUser: Record<string, Record<string, StoredPreset>>;
  projects: StoredProject[];
  rtmpByUser: Record<string, StoredRtmpConfig>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'studiolive-db.json');

const DEFAULT_DB: DatabaseSchema = {
  users: [],
  invoices: [],
  presetsByUser: {},
  projects: [],
  rtmpByUser: {},
};

export function createDefaultRtmp(): StoredRtmpConfig {
  return {
    youtube: { enabled: false, url: 'rtmp://a.rtmp.youtube.com/live2', key: '' },
    facebook: { enabled: false, url: 'rtmps://live-api-s.facebook.com:443/rtmp/', key: '' },
    tiktok: { enabled: false, url: '', key: '' },
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDb(): DatabaseSchema {
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
    return structuredClone(DEFAULT_DB);
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      presetsByUser: parsed.presetsByUser && typeof parsed.presetsByUser === 'object' ? parsed.presetsByUser : {},
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      rtmpByUser: parsed.rtmpByUser && typeof parsed.rtmpByUser === 'object' ? parsed.rtmpByUser : {},
    };
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

export function saveDb(db: DatabaseSchema): void {
  ensureDataDir();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}
