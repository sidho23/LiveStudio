import { ArrowRight, Check, Film, Mic, Smartphone, Tv } from 'lucide-react';

interface LandingPageProps {
  onOpenAuth: (mode: 'register' | 'login') => void;
  onQuickDemo: () => void;
  isLoadingDemo: boolean;
}

export default function LandingPage({
  onOpenAuth,
  onQuickDemo,
  isLoadingDemo,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#0B0D12] text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#0B0D12]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#accueil"
            className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            StudioLive
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a
              href="#fonctionnalites"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Régie multi-caméras
            </a>
            <a
              href="#assistant-cadrage"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Assistant Cadrage
            </a>
            <a
              href="#montage"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Montage Express
            </a>
            <a
              href="#tarifs"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Tarifs
            </a>
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="hidden sm:inline-block text-sm font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Démarrer mon essai gratuit
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="accueil" className="mx-auto max-w-7xl px-6 pt-14 pb-20 lg:pt-20 lg:pb-28">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-7">
            <p className="text-sm font-medium text-blue-400">
              Régie vidéo navigateur · iOS, Android et ordinateur
            </p>
            <h1
              className="font-display font-bold tracking-tight text-white leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
            >
              Transformez vos smartphones en régie vidéo multi-caméras
            </h1>
            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
              Connectez jusqu&apos;à 4 téléphones via un simple QR Code sans installer d&apos;application. Commutez vos plans en direct, guidez vos cadreurs à distance, mixez le son et exportez vos montages prêts à publier.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                Démarrer mon essai gratuit
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onQuickDemo}
                disabled={isLoadingDemo}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-5 py-3.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {isLoadingDemo ? 'Ouverture de la régie...' : 'Tester la régie en 1 clic'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400 pt-1">
              <span>Essai gratuit 30 jours</span>
              <span aria-hidden="true">·</span>
              <span>Puis 20 €/mois sans engagement</span>
              <span aria-hidden="true">·</span>
              <span>Aucune application à télécharger sur mobile</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#13161E]">
              <img
                src="/src/assets/images/hero_studiolive_regie_1796669778887.jpg"
                alt="Poste de régie vidéo multi-caméras StudioLive avec ordinateur portable et smartphones sur trépieds"
                referrerPolicy="no-referrer"
                className="aspect-video w-full object-cover"
              />
              <div className="border-t border-slate-800 bg-[#13161E] px-5 py-3.5 flex items-center justify-between text-xs text-slate-300">
                <span>Flux WebRTC temps réel · Commutation Cut & Fondu 0,5 s</span>
                <span className="font-mono-tabular text-slate-400">1080p · 30 ips</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento */}
      <section id="fonctionnalites" className="border-t border-slate-800/80 bg-[#0F1219] py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="max-w-2xl mb-12">
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mb-3"
              style={{ textWrap: 'balance' }}
            >
              Une salle de contrôle complète inspirée des régies professionnelles
            </h2>
            <p className="text-slate-400 text-base">
              Tout le cycle de production — de la prise de vue multi-angles jusqu&apos;à l&apos;export vertical pour les réseaux — réuni dans une seule interface sombre optimisée pour la concentration.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Large Primary Feature */}
            <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#13161E] p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-blue-400 text-sm font-medium">
                  <Tv className="w-4 h-4" />
                  <span>01. Salle de contrôle Programme & Prévisualisation</span>
                </div>
                <h3 className="font-display text-xl font-semibold text-white">
                  Commutez entre vos angles au clavier ou à la souris sans latence
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                  Visualisez toutes vos caméras connectées sur votre grille de prévisualisation et passez à l&apos;antenne via les touches 1, 2, 3, 4 en coupe franche ou en fondu enchaîné de 0,5 seconde. Enregistrez directement le mixage vidéo et audio final sur votre ordinateur.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-800 pt-5 text-xs">
                <div>
                  <p className="font-semibold text-white mb-1">Tally visuel sur mobile</p>
                  <p className="text-slate-400">Bordure rouge à l&apos;antenne, bordure verte en attente.</p>
                </div>
                <div>
                  <p className="font-semibold text-white mb-1">Caméras démo intégrées</p>
                  <p className="text-slate-400">Testez toute la régie sur un seul ordinateur dès l&apos;ouverture.</p>
                </div>
                <div>
                  <p className="font-semibold text-white mb-1">Maintien d&apos;écran actif</p>
                  <p className="text-slate-400">Verrouillage Wake Lock automatique sur iOS et Android.</p>
                </div>
              </div>
            </div>

            {/* Audio Console Feature */}
            <div className="rounded-xl border border-slate-800 bg-[#13161E] p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-amber-400 text-sm font-medium">
                  <Mic className="w-4 h-4" />
                  <span>02. Console de mixage Web Audio</span>
                </div>
                <h3 className="font-display text-xl font-semibold text-white">
                  Équilibrage automatique Voix et Musique
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Contrôlez le volume de chaque micro de 0 % à 150 %, isolez une piste en Solo et observez les vumètres en temps réel. L&apos;option auto-ducking abaisse automatiquement la musique à 20 % dès qu&apos;un intervenant parle.
                </p>
              </div>
              <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 font-mono-tabular">
                Pistes voix + Musique d&apos;ambiance · Vumètres crête vert/jaune/rouge
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Assistant Cadrage Feature Split */}
      <section id="assistant-cadrage" className="mx-auto max-w-7xl px-6 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 overflow-hidden rounded-xl border border-slate-800 bg-[#13161E]">
            <img
              src="/src/assets/images/showcase_mobile_framing_1796669785793.jpg"
              alt="Smartphone monté sur trépied en studio affichant le retour caméra avec repère de cadrage"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover min-h-[300px]"
            />
          </div>

          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <div className="flex items-center gap-2.5 text-emerald-400 text-sm font-medium">
              <Smartphone className="w-4 h-4" />
              <span>03. Assistant Cadrage pour équipes non techniques</span>
            </div>
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Guidez un cadreur débutant en un clic depuis votre ordinateur
            </h2>
            <p className="text-slate-300 leading-relaxed">
              Grâce aux grilles de règle des tiers et aux repères visage/buste affichés sur le smartphone, n&apos;importe qui peut cadrer proprement. Envoyez des instructions visuelles et sonores instantanées (« Recule un peu », « Monte la caméra », « Parfait, ne bouge plus ! »).
            </p>
            <div className="border-t border-slate-800 pt-5 space-y-3 text-sm text-slate-300">
              <div className="flex items-start gap-3">
                <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="text-white">Mémorisation du cadrage (Calque fantôme) :</strong> enregistrez le repère visuel d&apos;un angle et réaffichez-le en transparence lors du prochain tournage.
                </span>
              </div>
              <div className="flex items-start gap-3">
                <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="text-white">Connexion par QR Code :</strong> ouvrez la caméra sur navigateur mobile en moins de 10 secondes.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Express Editor Section */}
      <section id="montage" className="border-t border-slate-800/80 bg-[#0F1219] py-20">
        <div className="mx-auto max-w-7xl px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div className="flex items-center gap-2.5 text-blue-400 text-sm font-medium">
              <Film className="w-4 h-4" />
              <span>04. Montage Express & Diffusion Multi-plateformes</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Passez du direct au format 9:16 Reels et Shorts en deux minutes
            </h2>
            <p className="text-slate-300 leading-relaxed">
              Retrouvez vos enregistrements dans la bibliothèque, découpez le début et la fin, incrustez un bandeau titre, basculez entre 16:9 et 9:16, ajustez la vitesse et exportez votre vidéo finale. Préparez également vos clés RTMP YouTube, Facebook et TikTok Live.
            </p>
          </div>
          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#13161E] p-5">
              <p className="font-mono-tabular text-2xl font-bold text-white">30 sec</p>
              <p className="text-sm font-medium text-slate-200 mt-1">Modèle Réel</p>
              <p className="text-xs text-slate-400 mt-2">Format vertical 9:16 avec recadrage instantané.</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#13161E] p-5">
              <p className="font-mono-tabular text-2xl font-bold text-white">1 min</p>
              <p className="text-sm font-medium text-slate-200 mt-1">Modèle Résumé</p>
              <p className="text-xs text-slate-400 mt-2">Découpe rapide, vitesse 1.25x et titre incrusté.</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#13161E] p-5">
              <p className="font-mono-tabular text-2xl font-bold text-white">3 min</p>
              <p className="text-sm font-medium text-slate-200 mt-1">Modèle Vlog</p>
              <p className="text-xs text-slate-400 mt-2">Format paysage 16:9 prêt pour YouTube.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Pricing */}
      <section id="tarifs" className="mx-auto max-w-7xl px-6 py-24">
        <div className="max-w-2xl mb-12">
          <h2 className="font-display text-3xl font-bold tracking-tight text-white mb-3">
            Une tarification simple et transparente
          </h2>
          <p className="text-slate-400">
            Testez toutes les fonctionnalités pendant 30 jours, puis passez à l&apos;abonnement unique sans engagement.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl">
          <div className="rounded-xl border border-slate-800 bg-[#13161E] p-8 flex flex-col justify-between gap-8">
            <div>
              <p className="text-sm font-medium text-slate-400">Pour découvrir et tester en tournage</p>
              <h3 className="font-display text-2xl font-bold text-white mt-1">Essai gratuit 30 jours</h3>
              <p className="font-mono-tabular text-4xl font-bold text-white mt-5">
                0 € <span className="text-sm font-normal text-slate-400">/ 30 jours</span>
              </p>
              <ul className="mt-6 space-y-3 text-sm text-slate-300">
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Régie multi-caméras et connexion QR Code illimitée</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Assistant Cadrage et console audio avec auto-ducking</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>Jusqu&apos;à 3 exports vidéo complets inclus</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Démarrer mon essai gratuit
            </button>
          </div>

          <div className="rounded-xl border border-blue-600/60 bg-[#13161E] p-8 flex flex-col justify-between gap-8">
            <div>
              <p className="text-sm font-medium text-blue-400">Pour créateurs, podcasts et événements</p>
              <h3 className="font-display text-2xl font-bold text-white mt-1">StudioLive Pro</h3>
              <p className="font-mono-tabular text-4xl font-bold text-white mt-5">
                20 € <span className="text-sm font-normal text-slate-400">/ mois sans engagement</span>
              </p>
              <ul className="mt-6 space-y-3 text-sm text-slate-300">
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Exports vidéo complets et enregistrements illimités</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Sauvegarde illimitée des repères fantômes de cadrage</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Configuration RTMP multi-plateformes et facturation mensuelle</span>
                </li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="w-full rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
            >
              Commencer l&apos;essai 30 jours
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-800/80 py-10">
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span className="font-display font-semibold text-slate-300">StudioLive</span>
          <span>Régie vidéo multi-caméras sur navigateur · Essai gratuit 30 jours puis 20 €/mois</span>
        </div>
      </footer>
    </div>
  );
}
