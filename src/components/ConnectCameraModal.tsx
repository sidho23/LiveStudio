import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, Check, Copy, Smartphone, X } from 'lucide-react';
import type { RemoteCameraInfo } from '../types';

interface ConnectCameraModalProps {
  roomCode: string;
  connectedPhones: RemoteCameraInfo[];
  onClose: () => void;
  onOpenMobileSimulator: () => void;
}

export default function ConnectCameraModal({
  roomCode,
  connectedPhones,
  onClose,
  onOpenMobileSimulator,
}: ConnectCameraModalProps) {
  const [copied, setCopied] = useState(false);
  const [copiedShared, setCopiedShared] = useState(false);

  const isPrivateDevPreview = window.location.hostname.startsWith('ais-dev-');
  const sharedOrigin = isPrivateDevPreview
    ? window.location.origin.replace('://ais-dev-', '://ais-pre-')
    : window.location.origin;

  const mobileUrl = `${window.location.origin}/cam/${roomCode}`;

  const handleCopy = async (text: string, which: 'mobile' | 'shared') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'mobile') {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } else {
        setCopiedShared(true);
        window.setTimeout(() => setCopiedShared(false), 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#13161E] p-6 shadow-2xl my-6">
        <div className="flex items-start justify-between border-b border-slate-800 pb-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Connecter une caméra smartphone
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Scannez ce QR Code avec l&apos;appareil photo d&apos;un iPhone ou d&apos;un smartphone Android. Aucune application à installer.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isPrivateDevPreview && (
          <div className="mb-5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5 text-xs text-amber-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Aperçu privé détecté :</strong> l&apos;URL de développement (
                <span className="font-mono-tabular">ais-dev-…</span>) renvoie une erreur{' '}
                <strong>403</strong> sur les téléphones externes. Pour connecter un smartphone,
                partagez/publiez l&apos;app dans AI Studio puis ouvrez la régie sur l&apos;URL partagée
                ci-dessous avant de scanner le QR Code.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={sharedOrigin}
                className="w-full rounded-md border border-amber-500/30 bg-[#0B0D12] px-2.5 py-1.5 text-[11px] font-mono-tabular text-amber-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopy(sharedOrigin, 'shared')}
                className="rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-400 shrink-0 cursor-pointer"
              >
                {copiedShared ? 'Copié' : 'Copier URL partagée'}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
          <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl bg-white p-4">
            <QRCodeSVG value={mobileUrl} size={168} level="M" />
          </div>

          <div className="sm:col-span-7 space-y-4">
            <div>
              <p className="text-xs text-slate-400 mb-1">Code de session régie</p>
              <p className="font-mono-tabular text-2xl font-bold tracking-wider text-white">
                {roomCode}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1.5">Lien direct mobile</p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={mobileUrl}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0D12] px-3 py-2 text-xs font-mono-tabular text-slate-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(mobileUrl, 'mobile')}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700 transition-colors shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copié
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copier
                    </>
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenMobileSimulator}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2.5 text-xs font-semibold text-blue-300 hover:bg-blue-500/20 transition-colors cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Simuler un smartphone connecté sur cet écran
            </button>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-800 pt-4">
          <p className="text-xs font-medium text-slate-300 mb-2">
            Caméras mobiles connectées ({connectedPhones.length})
          </p>
          {connectedPhones.length === 0 ? (
            <p className="text-xs text-slate-500">
              En attente de connexion d&apos;un smartphone sur la salle {roomCode}...
            </p>
          ) : (
            <div className="space-y-2">
              {connectedPhones.map((cam) => (
                <div
                  key={cam.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0B0D12] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 text-slate-200">
                    <Smartphone className="w-4 h-4 text-emerald-400" />
                    <span className="font-medium">{cam.name}</span>
                  </div>
                  <span className="text-emerald-400 font-medium">Flux WebRTC actif</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
