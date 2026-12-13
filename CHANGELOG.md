# Nouveautés de Breathe

## 1.1.0

**Changé**
- Brise s'appelle maintenant **Breathe**. L'installation remplace Brise : ta corbeille de sécurité, ton historique et tes réglages sont gardés.
- Nouveau fond d'écran, avec l'écran d'accueil Breathe au lancement.
- Les titres des pages sont sur un bandeau clair, pour rester lisibles sur le nouveau fond.

## 1.0.2

**Ajouté**
- « Pourquoi … ? » sous la note de santé : le détail des points perdus (disque plein, fichiers inutiles, démarrage, extensions), ce qu'il faut faire pour les regagner, et un bouton vers la bonne page.

**Corrigé**
- Tes vieux fichiers de Téléchargements (non cochés d'office) ne font plus baisser la note de santé.

## 1.0.1

**Corrigé**
- « Nettoyer maintenant » : quand un fichier ne peut pas être mis en sécurité, Brise le dit maintenant (quoi, combien, pourquoi) au lieu de ne rien afficher.
- Le rolling cache de MSFS n'est plus compté dans l'espace à libérer : le simulateur le recrée à la même taille, le vider ne rend pas de place. Il reste dans le module MSFS pour corriger les bugs d'affichage.
- « Anciennes mises à jour Windows » : le dossier des mises à jour déjà installées est maintenant vraiment vidé (avant, seul le Nettoyage de disque de Windows passait, et le chiffre ne baissait pas).
- Si la corbeille de sécurité ne peut pas être créée à la racine d'un disque, Brise utilise un dossier « Brise-Securite » à côté des fichiers.

**Ajouté**
- Bouton « Libérer la place maintenant » après un nettoyage (sinon la place revient au bout de 7 jours).
- Journal de Brise (bouton dans Corbeille de sécurité) pour comprendre ce qui n'a pas marché.

## 1.0.0

Première version.

**Ajouté**
- Accueil : note de santé du PC, espace à libérer par disque (tous les disques, disques externes seulement à la demande), répartition en couleurs, historique de l'espace libéré sur 6 semaines.
- Nettoyage : fichiers temporaires, caches des navigateurs (Chrome, Edge, Brave, Firefox), caches MSFS 2024, corbeilles, téléchargements Steam inachevés et caches, vieux fichiers de Téléchargements.
- Éléments système nettoyés par l'outil officiel de Windows : Windows.old, anciennes mises à jour, anciens pilotes, cache des miniatures, rapports d'erreur, anciens points de restauration (le plus récent est toujours gardé).
- Corbeille de sécurité : tout ce qui est nettoyé est gardé 7 jours sur son propre disque, avec « Tout remettre » et « Effacer maintenant ».
- Module MSFS 2024 : caches de shaders, rolling cache, analyse du dossier Community (mods cassés, doublons), « Mettre de côté » sans rien supprimer.
- Démarrage : activer ou désactiver les programmes lancés avec Windows.
- Gros fichiers et doublons dans tes dossiers personnels et sur tes autres disques.
- Programmes : liste avec taille et date d'installation, désinstallation par le désinstallateur officiel, programmes protégés.
- Extensions de navigateur : repère celles qui peuvent lire toutes tes pages, ouvre la bonne page pour les retirer.
- Nettoyage automatique chaque dimanche à 20:00 (jamais pendant que MSFS tourne).
- Mises à jour automatiques de Brise.
