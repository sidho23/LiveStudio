import type {
  CameraPreset,
  InvoiceRecord,
  MediaProject,
  RtmpConfigs,
  UserAccount,
} from '../types';
import { supabase } from './supabase';

/* Row mapping helpers (DB snake_case -> app camelCase) */

type ProfileRow = {
  id: string;
  email: string;
  name: string;
  plan: string;
  trial_ends_at: string;
  exports_used: number;
  max_trial_exports: number;
  card_last4: string | null;
  renewal_date: string | null;
  created_at: string;
};

type ProjectRow = {
  id: string;
  user_id: string;
  title: string;
  duration_sec: number;
  created_at: string;
  format: string;
  trim_start: number;
  trim_end: number;
  lower_third_text: string;
  speed: number;
  source_type: string;
};

type InvoiceRow = {
  id: string;
  user_id: string;
  created_at: string;
  amount_eur: number;
  description: string;
  status: string;
  reference: string;
};

function mapProfile(row: ProfileRow): UserAccount {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
    trialEndsAt: new Date(row.trial_ends_at).toISOString(),
    plan: row.plan === 'active' ? 'active' : 'trial',
    exportsUsed: row.exports_used,
    maxTrialExports: row.max_trial_exports,
    cardLast4: row.card_last4 || undefined,
    renewalDate: row.renewal_date ? new Date(row.renewal_date).toISOString() : undefined,
  };
}

function mapProject(row: ProjectRow): MediaProject {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    durationSec: Number(row.duration_sec),
    createdAt: row.created_at,
    format: row.format === '9:16' ? '9:16' : '16:9',
    trimStart: Number(row.trim_start),
    trimEnd: Number(row.trim_end),
    lowerThirdText: row.lower_third_text,
    speed: row.speed === 1.25 || Number(row.speed) === 1.25 ? 1.25 : row.speed == 1.5 ? 1.5 : 1,
    sourceType: row.source_type === 'import' ? 'import' : 'recording',
  };
}

function mapInvoice(row: InvoiceRow): InvoiceRecord {
  return {
    id: row.id,
    userId: row.user_id,
    date: row.created_at,
    amountEur: Number(row.amount_eur),
    description: row.description,
    status: 'Payée',
    reference: row.reference,
  };
}

export const DEFAULT_RTMP: RtmpConfigs = {
  youtube: { enabled: false, url: 'rtmp://a.rtmp.youtube.com/live2', key: '' },
  facebook: { enabled: false, url: 'rtmps://live-api-s.facebook.com:443/rtmp/', key: '' },
  tiktok: { enabled: false, url: '', key: '' },
};

/* Account */

export async function fetchAccount(): Promise<{
  user: UserAccount;
  invoices: InvoiceRecord[];
  presets: CameraPreset[];
  projects: MediaProject[];
  rtmp: RtmpConfigs;
}> {
  const { data: sessionData, error: sessErr } = await supabase.auth.getSession();
  if (sessErr) throw sessErr;
  const userId = sessionData.session?.user.id;
  if (!userId) throw new Error('Non authentifié.');

  const [profileRes, invoicesRes, presetsRes, projectsRes, rtmpRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('invoices').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('camera_presets').select('*').eq('user_id', userId),
    supabase.from('media_projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('rtmp_configs').select('*').eq('user_id', userId),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (!profileRes.data) throw new Error('Profil introuvable.');

  const rtmp: RtmpConfigs = structuredClone(DEFAULT_RTMP);
  for (const row of rtmpRes.data || []) {
    const plat = row.platform as keyof RtmpConfigs;
    if (rtmp[plat]) {
      rtmp[plat] = { enabled: row.enabled, url: row.url, key: row.stream_key };
    }
  }

  return {
    user: mapProfile(profileRes.data as ProfileRow),
    invoices: (invoicesRes.data || []).map(mapInvoice),
    presets: (presetsRes.data || []).map((row) => ({
      cameraName: row.camera_name,
      ghostDataUrl: row.ghost_data_url,
      updatedAt: row.updated_at,
    })),
    projects: (projectsRes.data || []).map(mapProject),
    rtmp,
  };
}

/* Billing (simulated checkout, kept client-side against the profiles table) */

export async function subscribePro(
  user: UserAccount,
  cardNumber: string,
): Promise<{ user: UserAccount; invoices: InvoiceRecord[] }> {
  const digits = cardNumber.replace(/\D/g, '');
  const now = new Date();
  const renewal = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const { count } = await supabase.from('invoices').select('*', { count: 'exact', head: true });
  const reference = `SL-${now.getFullYear()}-${String((count || 0) + 101).padStart(4, '0')}`;

  const invoiceId = `inv_${crypto.randomUUID().slice(0, 12)}`;
  const { error: invErr } = await supabase.from('invoices').insert({
    id: invoiceId,
    user_id: user.id,
    reference,
    amount_eur: 20,
    description: 'Abonnement StudioLive Pro — Mensuel sans engagement',
    status: 'Payée',
  });
  if (invErr) throw invErr;

  const { data, error } = await supabase
    .from('profiles')
    .update({ plan: 'active', card_last4: digits.slice(-4), renewal_date: renewal })
    .eq('id', user.id)
    .select('*')
    .maybeSingle();
  if (error) throw error;

  const { data: invoices, error: listErr } = await supabase
    .from('invoices')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (listErr) throw listErr;

  return { user: mapProfile(data as ProfileRow), invoices: (invoices || []).map(mapInvoice) };
}

export async function cancelSubscription(user: UserAccount): Promise<UserAccount> {
  const { data, error } = await supabase
    .from('profiles')
    .update({ plan: 'trial', renewal_date: null })
    .eq('id', user.id)
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return mapProfile(data as ProfileRow);
}

export async function consumeExportQuota(
  user: UserAccount,
): Promise<{ allowed: boolean; user: UserAccount; error?: string }> {
  const now = Date.now();
  const trialExpired = user.plan !== 'active' && now > new Date(user.trialEndsAt).getTime();
  const limitReached =
    user.plan !== 'active' && user.exportsUsed >= user.maxTrialExports;

  if (trialExpired) {
    return {
      allowed: false,
      user,
      error:
        'Votre essai gratuit de 30 jours est terminé. Passez à StudioLive Pro (20 €/mois) pour continuer.',
    };
  }
  if (limitReached) {
    return {
      allowed: false,
      user,
      error: "Vous avez atteint la limite de 3 exports vidéo complets de l'essai gratuit.",
    };
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({ exports_used: user.exportsUsed + 1 })
    .eq('id', user.id)
    .select('*')
    .maybeSingle();
  if (error || !data) {
    return { allowed: true, user };
  }
  return { allowed: true, user: mapProfile(data as ProfileRow) };
}

/* Projects */

export async function createProject(
  userId: string,
  project: Omit<MediaProject, 'userId'>,
): Promise<MediaProject | null> {
  const { data, error } = await supabase
    .from('media_projects')
    .insert({
      id: project.id,
      user_id: userId,
      title: project.title.slice(0, 120),
      duration_sec: project.durationSec,
      created_at: project.createdAt,
      format: project.format,
      trim_start: project.trimStart,
      trim_end: project.trimEnd,
      lower_third_text: project.lowerThirdText,
      speed: project.speed,
      source_type: project.sourceType,
    })
    .select('*')
    .maybeSingle();
  if (error || !data) return null;
  return mapProject(data as ProjectRow);
}

export async function updateProject(id: string, patch: Partial<MediaProject>): Promise<void> {
  const dbPatch: Record<string, unknown> = {};
  if (patch.title !== undefined) dbPatch.title = patch.title.slice(0, 120);
  if (patch.format !== undefined) dbPatch.format = patch.format;
  if (patch.trimStart !== undefined) dbPatch.trim_start = patch.trimStart;
  if (patch.trimEnd !== undefined) dbPatch.trim_end = patch.trimEnd;
  if (patch.lowerThirdText !== undefined) dbPatch.lower_third_text = patch.lowerThirdText;
  if (patch.speed !== undefined) dbPatch.speed = patch.speed;
  if (Object.keys(dbPatch).length === 0) return;
  const { error } = await supabase.from('media_projects').update(dbPatch).eq('id', id);
  if (error) throw error;
}

export async function deleteProject(id: string): Promise<void> {
  const { error } = await supabase.from('media_projects').delete().eq('id', id);
  if (error) throw error;
}

/* Presets */

export async function savePreset(
  userId: string,
  cameraName: string,
  ghostDataUrl: string,
): Promise<CameraPreset[]> {
  const { error } = await supabase.from('camera_presets').upsert(
    {
      user_id: userId,
      camera_name: cameraName.trim().toLowerCase(),
      ghost_data_url: ghostDataUrl,
    },
    { onConflict: 'user_id,camera_name' },
  );
  if (error) throw error;
  const { data, error: listErr } = await supabase
    .from('camera_presets')
    .select('*')
    .eq('user_id', userId);
  if (listErr) throw listErr;
  return (data || []).map((row) => ({
    cameraName: row.camera_name,
    ghostDataUrl: row.ghost_data_url,
    updatedAt: row.updated_at,
  }));
}

/* RTMP */

export async function saveRtmp(userId: string, rtmp: RtmpConfigs): Promise<RtmpConfigs> {
  for (const plat of ['youtube', 'facebook', 'tiktok'] as const) {
    const cfg = rtmp[plat];
    const { error } = await supabase.from('rtmp_configs').upsert(
      {
        user_id: userId,
        platform: plat,
        enabled: cfg.enabled,
        url: cfg.url.slice(0, 300),
        stream_key: cfg.key.slice(0, 300),
      },
      { onConflict: 'user_id,platform' },
    );
    if (error) throw error;
  }
  return rtmp;
}

/* Invoice download (generated locally as HTML) */

export function buildInvoiceHtml(invoice: InvoiceRecord, user: UserAccount): string {
  const formattedDate = new Date(invoice.date).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const esc = (t: string) =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const amount = invoice.amountEur.toFixed(2).replace('.', ',');
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8" /><title>Facture ${esc(invoice.reference)} - StudioLive</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;max-width:720px;margin:40px auto;padding:32px;border:1px solid #e2e8f0;border-radius:12px}
.head{display:flex;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:20px;margin-bottom:24px}h1{margin:0;font-size:22px}
table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:12px 8px;border-bottom:1px solid #e2e8f0;font-size:14px}
.total{font-size:18px;font-weight:700;text-align:right;margin-top:20px}</style></head>
<body><div class="head"><div><h1>StudioLive</h1><p style="color:#475569;margin:4px 0 0;">Régie vidéo multi-caméras cloud</p></div>
<div style="text-align:right;"><strong>Facture ${esc(invoice.reference)}</strong><br/><span>Date : ${esc(formattedDate)}</span><br/><span>Statut : ${esc(invoice.status)}</span></div></div>
<div><strong>Facturé à :</strong><br/>${esc(user.name)}<br/>${esc(user.email)}</div>
<table><thead><tr><th>Désignation</th><th>Montant HT</th><th>TVA (20%)</th><th>Total TTC</th></tr></thead>
<tbody><tr><td>${esc(invoice.description)}</td><td>16,67 €</td><td>3,33 €</td><td>${amount} €</td></tr></tbody></table>
<div class="total">Total réglé : ${amount} € TTC</div></body></html>`;
}
