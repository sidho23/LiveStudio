import { useState } from 'react';
import { CreditCard, Download, Lock, ShieldCheck, X } from 'lucide-react';
import type { InvoiceRecord, UserAccount } from '../types';

interface AccountModalProps {
  token: string;
  user: UserAccount;
  invoices: InvoiceRecord[];
  limitReason?: string | null;
  onClose: () => void;
  onUpdated: (user: UserAccount, invoices?: InvoiceRecord[]) => void;
  onLogout: () => void;
}

export default function AccountModal({
  token,
  user,
  invoices,
  limitReason,
  onClose,
  onUpdated,
  onLogout,
}: AccountModalProps) {
  const [holderName, setHolderName] = useState(user.name);
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(user.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
  );

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/billing/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ holderName, cardNumber, expiry, cvc }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Paiement refusé.');
        return;
      }
      onUpdated(data.user as UserAccount, data.invoices as InvoiceRecord[]);
      setCardNumber('');
      setExpiry('');
      setCvc('');
      setSuccessMsg('Abonnement StudioLive Pro activé (20 €/mois). Facture générée.');
    } catch {
      setError('Erreur réseau lors du règlement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/billing/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        onUpdated(data.user as UserAccount);
        setSuccessMsg('Abonnement résilié. Retour sur le mode essai.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadInvoice = async (inv: InvoiceRecord) => {
    try {
      const res = await fetch(`/api/invoices/${inv.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const html = await res.text();
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Facture-${inv.reference}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-xl border border-slate-800 bg-[#13161E] p-6 shadow-2xl my-8">
        <div className="flex items-start justify-between border-b border-slate-800 pb-4 mb-5">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Mon compte & Abonnement</h2>
            <p className="text-xs text-slate-400 mt-1">
              {user.name} · {user.email}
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

        {limitReason && (
          <div className="mb-5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-amber-200">
            {limitReason}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            {successMsg}
          </div>
        )}

        {/* Current Plan Status */}
        <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-400">Statut actuel</p>
            <p className="font-display text-lg font-semibold text-white mt-0.5">
              {user.plan === 'active'
                ? 'StudioLive Pro — 20 €/mois (Actif)'
                : `Essai gratuit : ${daysLeft} jour${daysLeft > 1 ? 's' : ''} restant${daysLeft > 1 ? 's' : ''}`}
            </p>
            <p className="text-xs text-slate-400 mt-1 font-mono-tabular">
              {user.plan === 'active' && user.renewalDate
                ? `Prochain renouvellement : ${new Date(user.renewalDate).toLocaleDateString('fr-FR')} · Carte •••• ${user.cardLast4 || '4242'}`
                : `Exports vidéo utilisés : ${user.exportsUsed} / ${user.maxTrialExports} inclus dans l'essai`}
            </p>
          </div>
          {user.plan === 'active' && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={submitting}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              Résilier l&apos;abonnement
            </button>
          )}
        </div>

        {/* Stripe-ready Credit Card Form when on Trial */}
        {user.plan !== 'active' && (
          <form
            onSubmit={handleSubscribe}
            className="rounded-lg border border-slate-800 bg-[#0B0D12] p-5 mb-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-semibold text-white">
                  Passer à StudioLive Pro — 20 €/mois sans engagement
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                <Lock className="w-3.5 h-3.5" />
                Paiement sécurisé (Prêt Stripe)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Titulaire de la carte</label>
                <input
                  type="text"
                  required
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#13161E] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  Numéro de carte bancaire (simulation)
                </label>
                <input
                  type="text"
                  required
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="4242 4242 4242 4242"
                  maxLength={19}
                  className="w-full rounded-lg border border-slate-700 bg-[#13161E] px-3 py-2 text-sm font-mono-tabular text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Expiration (MM/AA)</label>
                <input
                  type="text"
                  required
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                  placeholder="12/28"
                  maxLength={5}
                  className="w-full rounded-lg border border-slate-700 bg-[#13161E] px-3 py-2 text-sm font-mono-tabular text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">CVC</label>
                <input
                  type="text"
                  required
                  value={cvc}
                  onChange={(e) => setCvc(e.target.value)}
                  placeholder="424"
                  maxLength={4}
                  className="w-full rounded-lg border border-slate-700 bg-[#13161E] px-3 py-2 text-sm font-mono-tabular text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <ShieldCheck className="w-4 h-4 text-slate-400" />
                Exports illimités · Résiliable en 1 clic
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Traitement...' : 'Activer pour 20 €/mois'}
              </button>
            </div>
          </form>
        )}

        {/* Invoices History */}
        <div>
          <h3 className="text-sm font-semibold text-white mb-3">Historique des factures</h3>
          {invoices.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-4 text-xs text-slate-400">
              Aucune facture émise pour le moment pendant la période d&apos;essai gratuit.
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0B0D12]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Référence</th>
                    <th className="px-4 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 font-medium">Statut</th>
                    <th className="px-4 py-2.5 font-medium text-right">Montant</th>
                    <th className="px-4 py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-900/50">
                      <td className="px-4 py-2.5 font-mono-tabular text-slate-200">
                        {inv.reference}
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">
                        {new Date(inv.date).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="px-4 py-2.5 text-emerald-400">{inv.status}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-white">
                        {inv.amountEur.toFixed(2).replace('.', ',')} €
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadInvoice(inv)}
                          className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Télécharger
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onLogout}
            className="text-xs font-medium text-red-400 hover:text-red-300 cursor-pointer"
          >
            Se déconnecter
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
