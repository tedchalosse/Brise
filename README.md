# Breathe

Le nettoyeur de PC pour Windows 10 et 11, avec un module pour Microsoft Flight Simulator 2024.

## Ce que fait Breathe

- **Nettoie tous tes disques** : fichiers temporaires, caches des navigateurs, corbeilles, restes de Steam, vieux téléchargements.
- **Fichiers système** (Windows.old, anciennes mises à jour, anciens pilotes, points de restauration…) : Breathe passe par l'outil officiel de Windows, qui demande ton autorisation.
- **Corbeille de sécurité** : ce que Breathe nettoie est gardé 7 jours, tu peux tout remettre en un clic.
- **Module MSFS 2024** : caches de shaders, rolling cache, mods cassés ou en double dans Community.
- **Démarrage, gros fichiers, doublons, programmes et extensions** de navigateur.
- **Nettoyage automatique** chaque dimanche à 20:00.

Breathe ne fait **pas** de « nettoyage du registre » ni de « booster de RAM » : ça n'accélère rien et ça peut casser Windows. Ce n'est pas un antivirus : garde Microsoft Defender activé.

## Installer

Télécharge `Breathe-Setup-x.y.z.exe` dans la page **Releases** du dépôt et lance-le.

## Pour les développeurs

```
npm install
npm start        # lance Breathe
npm test         # tests
npm run dist     # fabrique le Setup.exe (sous Windows)
```

- À chaque envoi sur `main`, GitHub Actions fabrique un Setup.exe de test (onglet **Actions**, artefact « Breathe-Setup-test »).
- Pour publier une version : changer `version` dans `package.json`, compléter `CHANGELOG.md`, puis pousser une étiquette `vX.Y.Z`. Les utilisateurs reçoivent la mise à jour automatiquement.
