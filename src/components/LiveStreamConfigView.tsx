import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Eye, EyeOff, Radio, Save } from 'lucide-react';
import type { RtmpConfigs } from '../types';

interface LiveStreamConfigViewProps {
  token: string;
  rtmp: RtmpConfigs;
  onRtmpUpdated: (rtmp: RtmpConfigs) => void;
}

type PlatformKey = 'youtube' | 'facebook' | 'tiktok';

interface PlatformMeta {
  key: PlatformKey;
  title: string;
  defaultUrl: string;
  steps: string[];
}

const PLATFORMS: PlatformMeta[] = [
  {
    key: 'youtube',
    title: 'YouTube Live',
    defaultUrl: 'rtmp://a.rtmp.youtube.com/live2',
    steps: [
      'Ouvrez YouTube Studio sur votre ordinateur puis cliquez sur le bouton « Créer » en haut à droite et choisissez « Passer au direct ».',
      'Dans les paramètres du flux (onglet Diffusion), copiez le champ « URL du flux » (généralement rtmp://a.rtmp.youtube.com/live2).',
      'Cliquez sur « Copier » à côté de « Clé de flux » et collez-la ci-dessous sans jamais la partager publiquement.',
    ],
  },
  {
    key: 'facebook',
    title: 'Facebook Live',
    defaultUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    steps: [
      'Rendez-vous sur Facebook Live Producer (facebook.com/live/producer) depuis votre Page ou Profil.',
      'Dans la colonne « Sélectionner une source vidéo », choisissez « Logiciel de streaming ».',
      'Dépliez « Paramètres avancés » pour copier l’URL du serveur RTMPS ainsi que la Clé de streaming permanente ou de session.',
    ],
  },
  {
    key: 'tiktok',
    title: 'TikTok Live',
    defaultUrl: 'rtmp://push.tiktokv.com/live/',
    steps: [
      'Ouvrez TikTok LIVE Studio ou votre tableau de bord LIVE sur tiktok.com avec un compte éligible à la diffusion.',
      'Sélectionnez « Diffuser depuis un PC / OBS » afin d’afficher votre adresse serveur RTMP dédiée.',
      'Copiez l’URL du serveur et la clé de diffusion générée pour cette session puis activez le relais ci-dessous.',
    ],
  },
];

export default function LiveStreamConfigView({
  token,
  rtmp,
  onRtmpUpdated,
}: LiveStreamConfigViewProps) {
  const [draft, setDraft] = useState<RtmpConfigs>(rtmp);
  const [openHelp, setOpenHelp] = useState<PlatformKey | null>('youtube');
  const [revealedKeys, setRevealedKeys] = useState<Record<PlatformKey, boolean>>({
    youtube: false,
    facebook: false,
    tiktok: false,
  });
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const handleFieldChange = (
    platform: PlatformKey,
    field: 'enabled' | 'url' | 'key',
    value: boolean | string,
  ) => {
    setDraft((prev) => ({
      ...prev,
      [platform]: {
        ...prev[platform],
        [field]: value,
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedToast(false);
    try {
      const res = await fetch('/api/rtmp', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        const data = await res.json();
        onRtmpUpdated(data.rtmp as RtmpConfigs);
        setSavedToast(true);
        window.setTimeout(() => setSavedToast(false), 3000);
      }
    } finally {
      setSaving(false);
    }
  };

  const activeCount = [draft.youtube.enabled, draft.facebook.enabled, draft.tiktok.enabled].filter(
    Boolean,
  ).length;

  return (
    <form onSubmit={handleSave} className="max-w-4xl mx-auto space-y-6">
      <div className="rounded-xl border border-slate-800 bg-[#13161E] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-blue-400" />
            <h2 className="font-display text-xl font-bold text-white">
              Diffusion Multi-plateformes
            </h2>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Configurez vos destinations RTMP pour diffuser simultanément sur plusieurs réseaux.
          </p>
        </div>

        <span className="inline-flex items-center rounded-lg border border-blue-500/40 bg-blue-500/10 px-3.5 py-2 text-xs font-semibold text-blue-300 shrink-0">
          Prêt pour le relais cloud (Activation V1.1)
        </span>
      </div>

      <div className="space-y-4">
        {PLATFORMS.map((plat) => {
          const cfg = draft[plat.key];
          const isHelpOpen = openHelp === plat.key;
          const isKeyVisible = revealedKeys[plat.key];

          return (
            <div
              key={plat.key}
              className="rounded-xl border border-slate-800 bg-[#13161E] overflow-hidden"
            >
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={(e) => handleFieldChange(plat.key, 'enabled', e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 bg-[#0B0D12] text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-display text-base font-semibold text-white">
                      {plat.title}
                    </span>
                  </label>

                  <span
                    className={`text-xs font-medium ${
                      cfg.enabled ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {cfg.enabled ? 'Destination activée' : 'Désactivé'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      URL du serveur RTMP
                    </label>
                    <input
                      type="text"
                      value={cfg.url}
                      onChange={(e) => handleFieldChange(plat.key, 'url', e.target.value)}
                      placeholder={plat.defaultUrl}
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0D12] px-3 py-2 text-xs font-mono-tabular text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Clé de diffusion (Stream Key)
                    </label>
                    <div className="relative">
                      <input
                        type={isKeyVisible ? 'text' : 'password'}
                        value={cfg.key}
                        onChange={(e) => handleFieldChange(plat.key, 'key', e.target.value)}
                        placeholder="Collez votre clé secrète RTMP"
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0D12] pl-3 pr-10 py-2 text-xs font-mono-tabular text-white focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedKeys((prev) => ({ ...prev, [plat.key]: !prev[plat.key] }))
                        }
                        aria-label="Afficher ou masquer la clé"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      >
                        {isKeyVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Step-by-step French Help Accordion */}
              <div className="border-t border-slate-800 bg-[#0F1219]">
                <button
                  type="button"
                  onClick={() => setOpenHelp(isHelpOpen ? null : plat.key)}
                  className="w-full px-5 py-3 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                >
                  <span>Où trouver l&apos;URL RTMP et la clé de diffusion sur {plat.title} ?</span>
                  {isHelpOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {isHelpOpen && (
                  <ol className="px-5 pb-4 space-y-2 text-xs text-slate-400 list-decimal list-inside">
                    {plat.steps.map((step, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#13161E] px-5 py-4">
        <div className="text-xs text-slate-400">
          {activeCount} plateforme{activeCount > 1 ? 's' : ''} sélectionnée
          {activeCount > 1 ? 's' : ''} · Sauvegarde chiffrée sur votre espace StudioLive
        </div>

        <div className="flex items-center gap-3">
          {savedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="w-4 h-4" />
              Configuration enregistrée
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Enregistrement...' : 'Sauvegarder les clés RTMP'}
          </button>
        </div>
      </div>
    </form>
  );
}
