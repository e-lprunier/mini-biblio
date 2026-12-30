# 📚 Mini-biblio

Ma bibliothèque personnelle, pensée pour le téléphone : je scanne un livre en librairie, il est ajouté en quelques secondes, et je sais tout de suite si je l'ai déjà.

Ambiance **bibliothèque anglaise ancienne** : bois sombre, reliures cuir, dorures.

<p>
  <img src="docs/mobile-etagere.png" width="260" alt="Bibliothèque en vue étagère sur mobile">
  <img src="docs/mobile-ajouter.png" width="260" alt="Ajout d'un livre par scan">
</p>

![Vue ordinateur](docs/desktop.png)

## Fonctionnalités

- **Ajout express**
  - 📷 scan du code-barres ISBN avec la caméra ;
  - 🔎 recherche avec suggestions (titre, auteur ou ISBN) ;
  - 🖼️ photo de la couverture, du dos ou de la page de titre, lue par Claude (optionnel, clés `ANTHROPIC_API_KEY` et `SUPABASE_SERVICE_ROLE_KEY` ; sans elles, l'onglet Photo affiche « à venir ») réservé aux membres Premium, 100 photos par mois (voir [Premium](#-premium)) ;
  - ✍️ saisie manuelle en dernier recours.

  Titre, auteur, couverture, résumé, catégories et nombre de pages sont récupérés automatiquement (Google Books, Open Library en secours).
- **« Tu l'as déjà »** : au scan, l'app reconnaît les livres déjà présents, même dans une autre édition (comparaison par ISBN, puis par titre + auteur). Depuis la Wishlist : *Je l'achète → À lire*.
- **5 statuts** : Wishlist → À lire → En cours → Lu → Abandonné, plus un marqueur « je le possède ». Les dates de début et de fin se remplissent automatiquement.
- **Note sur 5** (par demi-étoiles) et avis personnel.
- **Se procurer un livre de la Wishlist** : liens Fnac et Amazon, et [Paris Librairies](https://www.parislibrairies.fr) pour trouver une librairie qui l'a en stock.
- **Deux vues** : étagère (tranches de reliures) ou grille de couvertures. Recherche dans la bibliothèque.
- **Statistiques** : livres lus dans l'année, note moyenne, pages lues.
- **Comptes** (e-mail ou Google), bibliothèque synchronisée, **profil public ou privé** avec une page partageable `/u/pseudo`.
- **Recommandations** : livres des auteurs et thèmes que tu as le mieux notés.
- **App installable** (PWA) : « Ajouter à l'écran d'accueil » sur iPhone et Android.

## Stack

| | |
|---|---|
| Front | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 |
| Données & auth | Supabase (Postgres, Row Level Security, pgvector) |
| Scan | ZXing (EAN-13) |
| Métadonnées | Google Books API, Open Library |
| Recommandations | Python · sentence-transformers · scikit-learn (TF-IDF) · NumPy · GitHub Actions |
| Hébergement | Vercel |

L'app fonctionne en deux modes :
- **local**, sans configuration : les livres sont enregistrés dans le navigateur ;
- **cloud**, avec Supabase : compte utilisateur et synchronisation entre le téléphone et l'ordinateur.

## Lancer en local

```bash
npm install
npm run dev        # http://localhost:3000 (mode local)
```

### Activer Supabase (comptes, synchronisation, profils publics)

1. Vercel → projet → *Storage* → **Supabase** (intégration) : crée la base et renseigne `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. Supabase → *SQL Editor* → exécuter, dans l'ordre, `supabase/migrations/0001_init.sql` puis `0002_confidentialite.sql` (profils privés non listables, pseudo neutre à l'inscription, images en https).
3. Supabase → *Authentication → URL Configuration* : Site URL = l'URL de l'app, Redirect URL = `https://<app>/**`.
4. (Optionnel) *Authentication → Sign In / Providers → Google* pour « Continuer avec Google ».
5. Variable `GOOGLE_BOOKS_API_KEY` (clé gratuite Google Cloud, API « Books ») pour les résumés, couvertures et recommandations.
6. (Optionnel) Variables `ANTHROPIC_API_KEY` et `SUPABASE_SERVICE_ROLE_KEY` (secrète, jamais en `NEXT_PUBLIC_`) pour l'ajout par photo,
   et migrations `0017_premium.sql` et `0018_premium_badge_photos.sql`. Le compteur est tenu en base : la photo est réservée à Premium, 100 par mois civil.
   S'y ajoutent 6 photos par minute et 30 par jour et par utilisateur (en mémoire, par instance Vercel). Fixe aussi une
   limite de dépense dans la console Anthropic. `COUVERTURE_MODEL` choisit le modèle (Haiku 5.5 par défaut, le moins cher ; voir
   `scripts/photoBench.ts`).

7. *Authentication → Emails* : SMTP personnalisé (par exemple Resend) et modèles en français, à copier depuis `supabase/templates/` :
   `confirmation.html` dans « Confirm signup », `mot-de-passe.html` dans « Reset Password ». Leurs liens passent par `/confirmer`
   et `/mot-de-passe` avec un `token_hash` : ils marchent même ouverts sur un autre appareil que celui de la demande.

## 🧠 Moteur de recommandation « lectures proches »

Un moteur de recommandation **par le contenu** : il lit les résumés des livres que j'ai aimés et cherche des livres qui *parlent de la même chose*, même d'auteurs que je ne connais pas. Code : [`recos/`](recos/) — Python, exécuté chaque nuit par GitHub Actions.

```mermaid
flowchart LR
    A[Mes livres<br/>titre · thèmes · résumé · note] -->|sentence-transformers| B[Embeddings 384-d<br/>pgvector]
    B --> C[Profil de goût<br/>moyenne pondérée par la note]
    A -->|TF-IDF, auteurs, thèmes| D[Requêtes<br/>+ livres aimés par les amis]
    D -->|Google Books API · bibliothèques visibles| E[Candidats de plusieurs sources<br/>auteurs · nouveautés · thèmes · amis · découvertes]
    E -->|filtres| F[Pas déjà lu · pas d'autre édition<br/>pas « écarté »]
    F -->|embeddings| G[Pertinence<br/>apprise de mes réactions]
    C --> G
    G -->|MMR + calibration des thèmes| G2[Classement diversifié]
    G2 -->|bandit de Thompson par source| H[Top 20<br/>« Aimé par Léa (5★) »]
    H --> I[(Supabase<br/>recommendations)]
    I --> J[Flux façon TikTok<br/>dans l'app]
```

### Méthode

1. **Représentation des livres** — chaque livre (titre, auteur, thèmes, résumé) est encodé par [`paraphrase-multilingual-MiniLM-L12-v2`](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), un modèle *sentence-transformers* multilingue (les résumés sont en français) qui produit des vecteurs de 384 dimensions, stockés dans Postgres via **pgvector**. Le modèle ne lit que 128 tokens (≈ 500 caractères) : le résumé est découpé en morceaux d'environ 350 caractères, chacun précédé du titre, de l'auteur et des thèmes, et le vecteur du livre est la moyenne de ses morceaux (4 au plus). La version du modèle est figée et enregistrée avec chaque vecteur : si elle change, tous les vecteurs sont recalculés.
2. **Profil de goût** — moyenne des embeddings pondérée par la note :
   $$\vec p = \frac{\sum_i w_i \, \vec e_i}{\lVert \sum_i w_i \, \vec e_i \rVert}, \qquad w_i = \text{note}_i - 2{,}5$$
   Un 5★ pèse +2,5 ; un 1★ pèse −1,5 et éloigne le profil de ce type de livre. Sans note : lu +0,5, envie +0,3, abandonné −0,5.
   Un livre relu (journal des lectures) pèse 1,5 fois plus, ou comme un 4★ s'il n'est pas noté : on relit ce qu'on aime. C'est la note de la relecture la plus récente qui compte (relu puis noté 2★, il ne pousse plus rien).
   *C'est un choix de conception, pas un gain démontré : sur ma bibliothèque, ni la pondération par la note ni les poids négatifs n'améliorent les métriques de l'évaluation (un profil non pondéré fait au moins aussi bien). Voir plus bas.*
3. **Génération de candidats, de plusieurs sources** — on ne peut pas comparer le profil à tous les livres du monde. Google Books est interrogé avec les **3 termes les plus distinctifs (TF-IDF)** du résumé de chacun des 8 livres préférés et les thèmes favoris (source « similarité »), les autres livres des auteurs aimés (une page de résultats différente chaque nuit), leurs **nouveautés** de moins d'un an et les thèmes en texte libre. S'y ajoutent les livres notés 4★ ou plus par mes **amis** et ceux des bibliothèques que je vois déjà dans l'app (amis, profils publics, jamais un profil bloqué), ainsi que des **découvertes** : des livres proches de mes goûts mais d'un thème absent de ma bibliothèque. Seuls les livres en français et avec un résumé sont gardés.
4. **Filtres** — exclusion des livres déjà dans la bibliothèque (ISBN, titre + auteur), de leurs autres éditions et traductions, et des suggestions écartées (« Pas pour moi »).
5. **Pertinence apprise de mes réactions** — une régression logistique par lecteur prédit « ajouté à la wishlist » plutôt que « Pas pour moi » à partir de la proximité avec le profil, de la source, d'un auteur déjà aimé, des thèmes en commun et de la nouveauté. Elle part d'un a priori qui ne regarde que la proximité (le classement d'avant), puis s'en écarte à mesure que les réactions arrivent : modèle commun à tous les lecteurs à partir de 20 réactions franches, modèle personnel à partir de 5, chacun rappelé vers le niveau au-dessus (régularisation L2). Le rang auquel une carte a été vue entre dans l'apprentissage mais pas dans le classement, pour corriger le biais de position.
6. **Classement diversifié (MMR) et calibré** — *Maximal Marginal Relevance* pour éviter dix livres sur le même sujet, avec une pénalité qui garde la répartition de mes thèmes ([Steck, 2018](https://dl.acm.org/doi/10.1145/3240323.3240372)) :
   $$\text{score}(c) = \lambda \cdot r(c) - (1-\lambda) \cdot \max_{s \in S} \cos(\vec c, \vec s) - \beta \cdot \mathrm{KL}\big(q \,\|\, \tilde p_{S \cup \{c\}}\big), \quad \lambda = 0{,}75,\ \beta = 0{,}05$$
   où $r$ est la pertinence apprise, $q$ la répartition de mes thèmes et $\tilde p$ celle de la liste.
7. **Répartition entre sources (bandit de Thompson)** — chaque source a une loi Bêta(1 + ajouts, 1 + refus) tirée de mes réactions des 90 derniers jours ; à chaque place, la source au plus haut tirage donne son meilleur livre suivant. Au plus 2 livres par auteur et 3 découvertes.
8. **Explicabilité** — chaque suggestion dit d'où elle vient : « Proche de *Le Prince* », « Aimé par Léa (5★) », « Nouveauté de Karine Tuil », « Découverte : géopolitique ».

### Évaluation

Validation **leave-one-out** ([`evaluate.py`](recos/minibiblio_recos/evaluate.py)) : pour chaque livre noté ≥ 4★, on le cache, on recalcule le profil avec les autres livres, puis on le mélange à des livres « distracteurs » (jusqu'à 99 par tirage, au plus les trois quarts du pool) et on regarde à quel rang chaque méthode le replace. Pour que le résultat ne dépende pas d'un tirage chanceux, on refait 20 tirages par livre caché ; chaque tableau indique le nombre de distracteurs réellement utilisés.

- **Deux difficultés.** Les distracteurs *généraux* viennent de requêtes de genres variés (cuisine, sport, BD…, mais aussi philosophie ou géopolitique : ils ne sont pas tous éloignés de mes goûts). Les distracteurs *difficiles* sont les vrais candidats que le moteur trouve pour moi (collectés plus largement qu'en production : 20 livres préférés, 8 thèmes, 3 pages de résultats), souvent du même thème : c'est la tâche réelle. Si, après exclusion, il en reste moins de 20, la variante n'est pas mesurée et le tableau le dit. Tout livre que je possède, ou d'un auteur que je possède, est retiré des distracteurs.
- **Deux protocoles.** Cacher le livre seul laisse ses autres tomes et les autres livres de l'auteur dans le profil : c'est en partie « retrouver un tome quand on connaît les autres ». Cacher **tous les livres de l'auteur** mesure la découverte d'un auteur nouveau, sans cette fuite.
- **Des références.** Le moteur est comparé au hasard, à TF-IDF sur les mêmes textes, à une heuristique « même auteur / mêmes thèmes », et à ses propres variantes sans poids négatifs ou sans pondération par la note.
- **Des intervalles de confiance.** IC 95 % de Wilson pour le Hit Rate, bootstrap sur les livres cachés pour les autres métriques. Les ex-aequo prennent le rang moyen.
- **Refus contre ajouts, diversité, apprentissage simulé.** Le moteur doit classer un livre que j'ai mis en wishlist au-dessus d'un livre écarté (AUC sur toutes les paires, sans fuite, comparée au moteur qui ignore les refus). On mesure aussi la diversité, le nombre d'auteurs et l'écart de thèmes du top 10 avec et sans calibration. Enfin, un lecteur fictif dont les goûts sont la moitié cachée de ma bibliothèque réagit pendant 7 nuits : le moteur qui apprend est comparé au moteur fixe sur les mêmes tirages.
- **Les bons tests.** La performance du hasard n'est pas estimée : elle est connue exactement (Hit Rate@10 = 10/(n+1) avec n distracteurs). Le moteur bat le hasard si la borne basse de son intervalle dépasse cette valeur. Face aux autres méthodes, la comparaison est **appariée** : mêmes livres cachés, mêmes tirages, et intervalle bootstrap de la différence de nDCG@10, qui doit exclure 0. Regarder si deux intervalles se recouvrent n'est pas un test : c'est beaucoup trop sévère.

**Limite principale :** une seule bibliothèque, la mienne. Les livres cachés ne sont pas indépendants (mêmes goûts, mêmes auteurs) : ces chiffres décrivent le comportement du moteur sur ma bibliothèque, pas une performance générale.

**En bref** (lecture des tableaux ci-dessous) :
- Face à des **distracteurs généraux**, le moteur **bat le hasard**, y compris quand tous les livres de l'auteur sont cachés : il découvre des livres proches par le contenu, pas seulement d'autres livres du même auteur. Livre seul : Hit Rate@10 de 0,47 (borne basse 0,26) contre 0,10 pour le hasard. Auteur caché : 0,36 (borne basse 0,18), et significativement mieux que l'heuristique « même auteur / mêmes thèmes » (test apparié).
- Face aux **vrais candidats**, du même thème (la tâche réelle du moteur), l'avantage sur le hasard **n'est pas démontré** sur ma bibliothèque : 17 livres notés ne suffisent pas à départager des livres aussi proches. C'est le principal axe d'amélioration (et il faudra plus de lecteurs pour conclure).
- Ni la pondération par la note ni les poids négatifs n'apportent de gain mesurable. Le MMR diversifie un peu le top 10 sans le dégrader.

<!-- EVAL:START -->
**Distracteurs généraux, livre caché seul** (n = 17 livres cachés ; 20 tirages de 99 distracteurs parmi 170)

| Méthode | Hit Rate@10 [IC 95 %] | nDCG@10 | MRR | Rang médian |
|---|---|---|---|---|
| **Moteur** (embeddings, poids ±) | 0,47 [0,26 – 0,69] | 0,22 | 0,17 | 11 |
| Moteur sans poids négatifs | 0,47 [0,26 – 0,69] | 0,22 | 0,17 | 11 |
| Profil non pondéré | 0,50 [0,28 – 0,71] | 0,23 | 0,17 | 10 |
| TF-IDF sur les textes | 0,25 [0,10 – 0,48] | 0,10 | 0,08 | 49,50 |
| Même auteur / mêmes thèmes | 0,16 [0,05 – 0,39] | 0,13 | 0,15 | 22,50 |
| Hasard (valeur exacte) | 0,10 | 0,04 | 0,05 | 50,50 |

*Lecture : **le moteur bat le hasard** (Hit Rate@10 : borne basse 0,26 > 0,10, valeur exacte du hasard) ; pas de différence démontrée avec le moteur sans poids négatifs (+0,00 [+0,00 ; +0,00]), le profil non pondéré (−0,01 [−0,04 ; +0,02]), TF-IDF (+0,12 [−0,02 ; +0,27]), « même auteur / mêmes thèmes » (+0,09 [−0,10 ; +0,27]) ; écarts de nDCG@10 du moteur, test apparié sur les mêmes livres cachés, IC 95 %.*

**Distracteurs généraux, tous les livres de l'auteur cachés** (n = 17 livres cachés ; 20 tirages de 99 distracteurs parmi 170)

| Méthode | Hit Rate@10 [IC 95 %] | nDCG@10 | MRR | Rang médian |
|---|---|---|---|---|
| **Moteur** (embeddings, poids ±) | 0,36 [0,18 – 0,59] | 0,19 | 0,17 | 13 |
| Moteur sans poids négatifs | 0,36 [0,18 – 0,59] | 0,19 | 0,17 | 13,50 |
| Profil non pondéré | 0,42 [0,22 – 0,65] | 0,20 | 0,17 | 12 |
| TF-IDF sur les textes | 0,15 [0,05 – 0,38] | 0,07 | 0,07 | 55 |
| Même auteur / mêmes thèmes | 0,00 [0,00 – 0,18] | 0,00 | 0,04 | 22,25 |
| Hasard (valeur exacte) | 0,10 | 0,04 | 0,05 | 50,50 |

*Lecture : **le moteur bat le hasard** (Hit Rate@10 : borne basse 0,18 > 0,10, valeur exacte du hasard) ; meilleur que « même auteur / mêmes thèmes » (+0,19 [+0,07 ; +0,34]) ; pas de différence démontrée avec le moteur sans poids négatifs (+0,00 [+0,00 ; +0,00]), le profil non pondéré (−0,01 [−0,04 ; +0,01]), TF-IDF (+0,12 [−0,03 ; +0,28]) ; écarts de nDCG@10 du moteur, test apparié sur les mêmes livres cachés, IC 95 %.*

**Vrais candidats du moteur (même thème), livre caché seul** (n = 17 livres cachés ; 20 tirages de 48 distracteurs parmi 64)

| Méthode | Hit Rate@10 [IC 95 %] | nDCG@10 | MRR | Rang médian |
|---|---|---|---|---|
| **Moteur** (embeddings, poids ±) | 0,28 [0,12 – 0,52] | 0,12 | 0,12 | 13 |
| Moteur sans poids négatifs | 0,28 [0,12 – 0,52] | 0,12 | 0,11 | 13 |
| Profil non pondéré | 0,29 [0,13 – 0,53] | 0,12 | 0,11 | 13 |
| TF-IDF sur les textes | 0,18 [0,07 – 0,42] | 0,07 | 0,06 | 33 |
| Même auteur / mêmes thèmes | 0,29 [0,13 – 0,53] | 0,17 | 0,18 | 13 |
| Hasard (valeur exacte) | 0,20 | 0,09 | 0,09 | 25 |

*Lecture : **l'avantage sur le hasard n'est pas démontré** (Hit Rate@10 : borne basse 0,12 ≤ 0,20, valeur exacte du hasard) ; pas de différence démontrée avec le moteur sans poids négatifs (+0,00 [+0,00 ; +0,00]), le profil non pondéré (+0,00 [−0,02 ; +0,01]), TF-IDF (+0,06 [−0,05 ; +0,15]), « même auteur / mêmes thèmes » (−0,05 [−0,24 ; +0,10]) ; écarts de nDCG@10 du moteur, test apparié sur les mêmes livres cachés, IC 95 %.*

**Vrais candidats du moteur (même thème), tous les livres de l'auteur cachés** (n = 17 livres cachés ; 20 tirages de 48 distracteurs parmi 64)

| Méthode | Hit Rate@10 [IC 95 %] | nDCG@10 | MRR | Rang médian |
|---|---|---|---|---|
| **Moteur** (embeddings, poids ±) | 0,24 [0,10 – 0,48] | 0,12 | 0,12 | 16 |
| Moteur sans poids négatifs | 0,24 [0,10 – 0,48] | 0,12 | 0,12 | 15 |
| Profil non pondéré | 0,24 [0,10 – 0,48] | 0,11 | 0,12 | 15 |
| TF-IDF sur les textes | 0,08 [0,02 – 0,30] | 0,03 | 0,05 | 43 |
| Même auteur / mêmes thèmes | 0,12 [0,03 – 0,34] | 0,03 | 0,07 | 12,75 |
| Hasard (valeur exacte) | 0,20 | 0,09 | 0,09 | 25 |

*Lecture : **l'avantage sur le hasard n'est pas démontré** (Hit Rate@10 : borne basse 0,10 ≤ 0,20, valeur exacte du hasard) ; pas de différence démontrée avec le moteur sans poids négatifs (+0,00 [+0,00 ; +0,00]), le profil non pondéré (+0,00 [−0,01 ; +0,01]), TF-IDF (+0,08 [−0,04 ; +0,21]), « même auteur / mêmes thèmes » (+0,08 [−0,01 ; +0,19]) ; écarts de nDCG@10 du moteur, test apparié sur les mêmes livres cachés, IC 95 %.*

*MMR (vrais candidats) : Hit@10 0,38 avec MMR contre 0,29 sans ; diversité du top 10 0,47 contre 0,44.*

*Mesuré le 2026-12-27 (commit `34abd50`, 1 lecteur(s), modèle `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2@e8f8c211226b/chunks350x4h120`). Les livres cachés d'un même lecteur ne sont pas indépendants : avec un seul lecteur, ces intervalles décrivent ma bibliothèque, pas les lecteurs en général. Régénéré par `python -m minibiblio_recos.evaluate --readme`.*
<!-- EVAL:END -->

### Pistes d'amélioration

- Filtrage collaboratif hybride quand il y aura assez de lecteurs (« ceux qui ont aimé X ont aimé Y »).
- Recherche des candidats directement par similarité vectorielle dans un catalogue pré-indexé (index HNSW de pgvector).
- Ré-ordonnancement par un LLM pour des explications en langage naturel.

## 🔐 Sauvegarde et restauration

L'offre gratuite de Supabase ne garde aucune sauvegarde. Le workflow `.github/workflows/sauvegarde.yml` en fait une chaque nuit
(et à la demande : *Actions → Sauvegarde de la base → Run workflow*) avec `scripts/sauvegarde.sh` :

- rôles, schéma, données (comptes compris) et triggers posés sur `auth`, exportés avec `supabase db dump` (méthode officielle) ;
- **chiffrés avec une clé publique gpg avant de quitter le serveur de GitHub** : le dépôt est public, l'artefact aussi, mais
  seule la clé privée, gardée hors de GitHub, peut l'ouvrir. Sans clé publique, le script refuse de sauvegarder ;
- gardés 30 jours comme artefacts (un par nuit : les 30 dernières sauvegardes).

Le workflow `sauvegarde-test.yml` prouve la procédure à chaque modification des scripts ou des migrations : il sauvegarde une
base Supabase locale jetable, la restaure dans une base neuve et vérifie que l'empreinte (`scripts/empreinte.sql` : comptes,
profils, livres, politiques RLS, droits, trigger d'inscription) est identique.

### Mise en place (une fois)

1. Dans **Git Bash**, créer la paire de clés (une phrase de passe solide est demandée) :
   ```bash
   gpg --quick-gen-key "mini-biblio sauvegarde" default default never
   gpg --armor --export "mini-biblio sauvegarde" > cle-publique.asc
   gpg --armor --export-secret-keys "mini-biblio sauvegarde" > cle-privee-mini-biblio.asc
   ```
2. Ranger `cle-privee-mini-biblio.asc` **et** sa phrase de passe dans un gestionnaire de mots de passe (pièce jointe d'une note
   sécurisée), plus une copie sur une clé USB rangée chez soi ; puis supprimer le fichier de l'ordinateur. Sans elles, aucune
   sauvegarde ne pourra jamais être ouverte. Ne jamais les mettre sur GitHub, Vercel ou Supabase.
3. GitHub → *Settings → Secrets and variables → Actions* :
   - `BACKUP_GPG_PUBLIC_KEY` : tout le contenu de `cle-publique.asc` ;
   - `SUPABASE_DB_URL` : Supabase → *Connect* → **Session pooler** (les serveurs de GitHub n'ont pas d'IPv6, la connexion directe
     ne marche pas), avec le mot de passe de la base à la place de `[YOUR-PASSWORD]`.
4. Lancer le workflow à la main une première fois et vérifier qu'un artefact `mini-biblio-AAAA-MM-JJ` apparaît.

### Restaurer (pas à pas)

Il faut : Git Bash (gpg et tar sont inclus), `psql` 17 ou plus récent (installeur PostgreSQL pour Windows, composant
« Command Line Tools » seulement, puis ajouter `C:\Program Files\PostgreSQL\<version>\bin` au `PATH`), et la clé privée.

1. Importer la clé privée (une fois par ordinateur) : `gpg --import cle-privee-mini-biblio.asc`.
2. GitHub → *Actions → Sauvegarde de la base* → la nuit voulue → *Artifacts* : télécharger et dézipper
   `mini-biblio-AAAA-MM-JJ.tar.gz.gpg`.
3. Créer un **projet Supabase neuf** (même région) et copier sa chaîne de connexion *Session pooler*. Le script refuse une base
   qui contient déjà les tables de l'app : il ne peut pas écraser la production par erreur.
4. Depuis le dossier du dépôt, dans Git Bash :
   ```bash
   RESTORE_DB_URL='postgresql://postgres.<ref>:<mot-de-passe>@<hôte>:5432/postgres' \
     bash scripts/restaurer.sh ~/Downloads/mini-biblio-AAAA-MM-JJ.tar.gz.gpg
   ```
   La phrase de passe de la clé est demandée. Tout est restauré en une seule transaction (tout ou rien), puis le script affiche
   le nombre de comptes, profils, livres, politiques RLS et la présence du trigger d'inscription.
5. Rebrancher l'app sur le nouveau projet : variables Supabase dans Vercel (puis redéployer) ; dans Supabase, *URL
   Configuration*, Google, SMTP et modèles d'e-mails (étape 7 plus haut), CAPTCHA Turnstile ; dans GitHub, les secrets
   `SUPABASE_DB_URL` et `SUPABASE_SERVICE_ROLE_KEY`. Les comptes, mots de passe et sessions sont conservés.

## 💎 Premium

Premium donne 100 photos de couverture par mois (et, plus tard, des statistiques et un bilan annuel détaillé), pour
3 € par mois ou 25 € par an. **Le paiement est éteint** : la page `/premium` affiche « Bientôt disponible » et
« Me prévenir au lancement » (enregistré dans `premium_interest`, pour mesurer la demande).

- **Droits** (`0017_premium.sql`) : table `subscriptions` (plan, statut, date de fin, origine `manual` ou `stripe`).
  Chacun lit la sienne ; seul le serveur (clé `service_role`) écrit. La règle « est Premium » est en base
  (`private.is_premium`) et, côté serveur, passe par une seule fonction : `isPremium()` de `src/lib/premiumServer.ts`.
- **Quotas** : `photo_usage`, réservé avant l'appel à Claude par `photo_quota_take` (une seule instruction, atomique :
  des appels simultanés ne dépassent jamais le quota) et rendu par `photo_quota_give_back` si la lecture échoue.
- **Paiement** : Stripe Checkout, portail client et webhook (`src/app/api/premium/*`), sans dépendance. Le webhook,
  à signature vérifiée, est la seule source de vérité : abonnement actif → Premium ; fin ou échec de paiement → gratuit.

### Activer ou retirer le Premium à la main (avant le lancement)

Supabase → *SQL Editor* :

```sql
-- Activer (sans date de fin)
insert into public.subscriptions (user_id, plan, status, source)
select id, 'premium', 'active', 'manual' from auth.users where email = 'adresse@exemple.fr'
on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual',
  current_period_end = null, updated_at = now();

-- Désactiver
update public.subscriptions set plan = 'free', updated_at = now()
where user_id = (select id from auth.users where email = 'adresse@exemple.fr');

-- Vérifier
select s.plan, s.status, s.source, s.current_period_end from public.subscriptions s
join auth.users u on u.id = s.user_id where u.email = 'adresse@exemple.fr';
```

### Essayer le paiement en mode test (en local)

1. Compte Stripe en **mode test** ; deux prix récurrents (3 €/mois, 25 €/an) ; dans `.env.local` :
   `PREMIUM_PAYMENTS_ENABLED=true`, `STRIPE_SECRET_KEY=sk_test_…`, `STRIPE_PRICE_MONTHLY=price_…`,
   `STRIPE_PRICE_YEARLY=price_…`, `SUPABASE_SERVICE_ROLE_KEY=…`.
2. `stripe listen --forward-to localhost:3000/api/premium/webhook` donne le `STRIPE_WEBHOOK_SECRET=whsec_…` à ajouter.
3. Payer avec la carte de test `4242 4242 4242 4242` ; le compte passe Premium à la réception du webhook.
   Une clé `sk_live_…` est refusée tant que `PREMIUM_LIVE` ne vaut pas `true`.

### Le jour du lancement

1. **Légal d'abord** (le service devient commercial) : statut (micro-entreprise par exemple) et SIRET ;
   **mentions légales** (nom, adresse, SIRET, hébergeurs) ; **CGV** (prix TTC, durée, renouvellement automatique,
   résiliation, médiation de la consommation) ; **droit de rétractation** de 14 jours (art. L221-18 du Code de la
   consommation) : le rembourser, ou faire renoncer expressément le lecteur lors du paiement pour un accès immédiat
   (art. L221-28) ; TVA ou mention « TVA non applicable, art. 293 B du CGI » en franchise. À faire relire.
2. **Vercel Pro** : le plan Hobby est réservé à un usage non commercial.
3. **Stripe en mode réel** : activer le compte (identité, IBAN), recréer les deux prix, activer le portail client
   (*Settings → Billing → Customer portal* : résiliation et changement de formule).
4. **Webhook** : *Developers → Webhooks* → `https://<app>/api/premium/webhook`, événements
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`,
   `invoice.paid`, `invoice.payment_failed`.
5. **Variables Vercel** (Production) : `STRIPE_SECRET_KEY=sk_live_…`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_MONTHLY`,
   `STRIPE_PRICE_YEARLY`, `PREMIUM_LIVE=true`, puis `PREMIUM_PAYMENTS_ENABLED=true` en dernier ; redéployer.
6. Vérifier avec un vrai abonnement (puis le rembourser) ; prévenir les lecteurs inscrits dans `premium_interest`.
7. Mettre à jour `/conditions` (CGV) et `/confidentialite` (Stripe comme destinataire) avant d'ouvrir.

## Feuille de route

- [x] **V1** : ajout (scan, recherche), statuts, « déjà possédé », liens d'achat, import, design, PWA
- [x] **V2** : comptes, profils public/privé, recommandations par auteurs et thèmes, puis par similarité des résumés (embeddings) — voir [`recos/`](recos/)
- [x] Ajout par photo de couverture (Claude), avec quotas par utilisateur
- [ ] Premium : tout est prêt, paiement éteint (voir [Premium](#-premium))
- [ ] Recommandations via LLM
