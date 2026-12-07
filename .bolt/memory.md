# Project memory

## Product intent & audience

- Application "StudioLive" importée depuis `studiolive.zip` : régie vidéo multi-caméras en streaming (téléphone en vue caméra mobile → interface régie).
- Fonctionnalités : accueil, régie multi-caméras, vue caméra mobile (route `/cam/:code`), comptes utilisateurs, essai gratuit (démo), gestion de salles (rooms) avec code, connexion des téléphones par QR Code.
- Cible : utilisateurs produisant des streams multi-angles depuis smartphones.

## Brand personality & voice

- (Rien d'inféré de manière fiable pour l'instant.)

## Visual design & UX direction

- Structure app : accueil publique + interface régie + vue caméra mobile (composants React, Vite).
- Flux clé UX : création de salle sur ordinateur → affichage d'un QR Code dans une fenêtre « Connecter une caméra » → scan par téléphone. Le QR est construit à partir de l'URL courante du navigateur + code de salle (ex. `.../cam/ABCD12`).
- La page caméra doit être accessible en arrivée directe sur mobile (redirection nécessaire).

## Decisions, constraints & rationale

- Import complet de l'archive à la racine ; dépendances installées ; build de production vérifié sans erreur.
- `esbuild ^0.25.0` (devDependency importée) retiré car en conflit avec Vite 8 — Vite embarque son propre esbuild.
- Contrainte majeure : l'app dépend d'un serveur Node dédié (comptes, essai gratuit, temps réel des téléphones, signaling vidéo) que l'aperçu Bolt ne lance pas.
- Diagnostic erreur « could not found project » au scan du QR : le QR pointe vers l'aperçu (non publié), pas vers un site en ligne.
- Plan convenu (en cours) :
  1. Publier l'app et faire pointer le QR Code vers l'URL de production.
  2. Migrer comptes, essai gratuit et salles vers Supabase (base déjà disponible dans le projet).
  3. Remplacer le temps réel/signaling du serveur Node par le temps réel Supabase (découverte régie/caméras + réacheminement du flux vidéo entre navigateurs).
  4. Tester le parcours complet : salle sur PC → scan mobile → caméra visible en régie ; vérifier démo/compte/abonnement après migration.

## Open questions & assumptions

- L'utilisateur a-t-il déjà publié le projet, ou le plan s'appuie-t-il sur l'URL de production une fois publiée ?
- Priorité confirmée à valider : connexion des téléphones par QR Code comme fonctionnalité critique.