# Fiche de suivi alimentaire

Application web 100 % statique (HTML/CSS/JS, sans backend, sans compte) qui remplace la fiche papier « Consommation de la semaine ».
Utilisable sur ordinateur et téléphone, installable (PWA) et fonctionnelle hors-ligne.

**Confidentialité** : tout est stocké dans le navigateur de l'appareil (localStorage). La synchronisation entre appareils est facultative ; quand elle est activée, les données sont chiffrées sur l'appareil (AES-GCM, clé dérivée du code de synchro par PBKDF2) avant d'être envoyées à Supabase, qui ne voit ni le code ni le contenu.
Un lien de partage contient la fiche *dans l'adresse elle-même* (après le `#`, jamais transmis au serveur) : à n'envoyer qu'aux personnes concernées.

## Fonctions
- Saisie avec sauvegarde automatique ; sur mobile, un jour à la fois (onglets), sur grand écran le tableau complet.
- Date de début (ramenée au lundi), fin calculée (+6 jours), dates affichées sur chaque jour.
- Historique des semaines, « Nouvelle semaine » (avec reprise facultative d'Objectif/Ration), suppression avec confirmation.
- Partage par lien (lecture seule + « Importer dans mon appli »), copie du lien, partage natif mobile.
- Export image JPG/PNG (envoyée en photo via le partage du téléphone), PDF (A4 paysage), Excel (.xlsx, une feuille par semaine), CSV (semaine actuelle), sauvegarde/restauration JSON.
- Nom / logo de la diététicienne facultatifs (bouton ⚙).
- Mode clair/sombre automatique.

## Mettre en ligne sur GitHub Pages (pas à pas)

1. **Créer le dépôt** : sur https://github.com, cliquez sur **+ > New repository**. Nom, par exemple `fiche-alimentaire`. Laissez **Public** (requis pour Pages gratuit), ne cochez rien d'autre, puis **Create repository**.
2. **Pousser le code** : dans un terminal, dans le dossier du projet :
   ```
   git init
   git add .
   git commit -m "Première version"
   git branch -M main
   git remote add origin https://github.com/VOTRE-PSEUDO/fiche-alimentaire.git
   git push -u origin main
   ```
   (Sans Git : sur la page du dépôt, **Add file > Upload files**, glissez tout le contenu du dossier — y compris les dossiers `vendor` et `icons` — puis **Commit changes**.)
3. **Activer Pages** : dans le dépôt, **Settings > Pages**. Sous **Build and deployment**, *Source* = **Deploy from a branch**, *Branch* = **main**, dossier **/ (root)**, puis **Save**.
4. **URL publique** : après 1 à 2 minutes, la page Pages affiche « Your site is live at… » :
   `https://VOTRE-PSEUDO.github.io/fiche-alimentaire/`. Ouvrez-la, c'est l'appli.
5. **Installer sur le téléphone** : ouvrez l'URL, puis Chrome (Android) : menu ⋮ > *Installer l'application* ; Safari (iPhone) : Partager > *Sur l'écran d'accueil*.

> Après une mise à jour du code, incrémentez `VERSION` dans `sw.js` (ex. `v2`) pour forcer le rafraîchissement du cache hors-ligne.

## Synchroniser plusieurs appareils
⚙ > **Créer un code** sur le premier appareil, puis ⚙ > saisir ce code > **Relier cet appareil** sur les autres. Les modifications partent ~1,5 s après la saisie et arrivent quand l'appli revient au premier plan. Fusion par semaine : la plus récemment modifiée gagne.
Côté serveur (projet Supabase `fiche-alimentaire`) : table `sync_docs` sans accès direct, seulement les fonctions `sync_get(id)` et `sync_put(id, data, ver)` (écriture refusée si la version a changé entre-temps). L'id est dérivé du code : sans le code, on ne peut ni trouver ni lire un document.
Limite connue : n'importe qui peut appeler `sync_put` pour créer des documents (taille plafonnée à 3 Mo chacun) ; sans conséquence sur les données existantes.

## Changer d'appareil sans synchro
**Exporter > Sauvegarde complète (.json)** sur l'ancien appareil, puis **Restaurer une sauvegarde** sur le nouveau (les semaines sont fusionnées).

## Tests
`node tests/test.js` vérifie : aller-retour du lien de partage (semaine entièrement remplie, accents, guillemets, emoji), rejet des liens corrompus, dates, écriture/relecture du .xlsx, CSV.
Les bibliothèques (lz-string 1.5.0, SheetJS 0.18.5) sont embarquées dans `vendor/` : aucun CDN requis, donc OK hors-ligne.

## Structure
`index.html` · `style.css` · `core.js` (logique pure, testée) · `app.js` (interface) · `sw.js` · `manifest.webmanifest` · `icons/` · `vendor/`
