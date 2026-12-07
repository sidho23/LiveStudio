# Project memory

## Product intent & audience

- Application "StudioLive" importée depuis `studiolive.zip` : régie vidéo multi-caméras en streaming (depuis un téléphone en vue caméra mobile vers une interface régie).
- Fonctionnalités : page d'accueil, régie multi-caméras, vue caméra mobile, création de comptes utilisateurs, essai gratuit (démo), gestion de salles (rooms), connexion temps réel des téléphones.
- Cible : utilisateurs voulant produire des streams multi-angles depuis smartphones.

## Brand personality & voice

- (Rien d'inféré de manière fiable pour l'instant.)

## Visual design & UX direction

- Structure app : page d'accueil publique + interface régie + vue caméra mobile (composants React, Vite).
- Usage de l'API Gemini présent dans le code importé.

## Decisions, constraints & rationale

- Import complet de l'archive à la racine du projet ; dépendances installées ; build de production vérifié sans erreur.
- Conflit de dépendances résolu : `esbuild ^0.25.0` (devDependency du projet importé) retiré car en conflit avec Vite 8 — Vite embarque son propre esbuild.
- Contrainte majeure : l'app dépend d'un serveur Node dédié (comptes, essai gratuit, temps réel des téléphones) que l'aperçu Bolt ne lance pas (aperçu = serveur web frontend uniquement).
  - Conséquence : accueil et UI s'affichent, mais compte/démo/connexion téléphone ne fonctionnent pas dans l'aperçu.
- Une base Supabase est déjà disponible dans le projet.

## Open questions & assumptions

- Choix utilisateur en attente : adapter le serveur Node pour l'aperçu Bolt, ou migrer comptes/données vers Supabase ?