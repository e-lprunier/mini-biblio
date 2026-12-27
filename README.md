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
  - ✍️ saisie manuelle en dernier recours.

  Titre, auteur, couverture, résumé, catégories et nombre de pages sont récupérés automatiquement (Google Books, Open Library en secours).
- **« Tu l'as déjà »** : au scan, l'app reconnaît les livres déjà présents, même dans une autre édition (comparaison par ISBN, puis par titre + auteur). Depuis la Wishlist : *Je l'achète → Dans ma pile*.
- **5 statuts** : Wishlist → Dans ma pile → En cours → Lu → Abandonné, plus un marqueur « je le possède ». Les dates de début et de fin se remplissent automatiquement.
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

## 🧠 Moteur de recommandation « lectures proches »

Un moteur de recommandation **par le contenu** : il lit les résumés des livres que j'ai aimés et cherche des livres qui *parlent de la même chose*, même d'auteurs que je ne connais pas. Code : [`recos/`](recos/) — Python, exécuté chaque nuit par GitHub Actions.

```mermaid
flowchart LR
    A[Mes livres<br/>titre · thèmes · résumé · note] -->|sentence-transformers| B[Embeddings 384-d<br/>pgvector]
    B --> C[Profil de goût<br/>moyenne pondérée par la note]
    A -->|TF-IDF sur les résumés| D[Mots-clés distinctifs<br/>+ thèmes favoris]
    D -->|Google Books API| E[Candidats<br/>FR, avec résumé]
    E -->|filtres| F[Pas déjà lu · pas d'autre édition<br/>pas « écarté »]
    F -->|embeddings| G[Similarité cosinus<br/>avec le profil]
    C --> G
    G -->|MMR| H[Top 20 diversifié<br/>« Proche de Le Prince »]
    H --> I[(Supabase<br/>recommendations)]
    I --> J[Flux façon TikTok<br/>dans l'app]
```

### Méthode

1. **Représentation des livres** — chaque livre (titre, auteur, thèmes, résumé) est encodé par [`paraphrase-multilingual-MiniLM-L12-v2`](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), un modèle *sentence-transformers* multilingue (les résumés sont en français) qui produit des vecteurs de 384 dimensions, stockés dans Postgres via **pgvector**. Le modèle ne lit que 128 tokens (≈ 500 caractères) : le résumé est découpé en morceaux d'environ 350 caractères, chacun précédé du titre, de l'auteur et des thèmes, et le vecteur du livre est la moyenne de ses morceaux (4 au plus). La version du modèle est figée et enregistrée avec chaque vecteur : si elle change, tous les vecteurs sont recalculés.
2. **Profil de goût** — moyenne des embeddings pondérée par la note :
   $$\vec p = \frac{\sum_i w_i \, \vec e_i}{\lVert \sum_i w_i \, \vec e_i \rVert}, \qquad w_i = \text{note}_i - 2{,}5$$
   Un 5★ pèse +2,5 ; un 1★ pèse −1,5 et éloigne le profil de ce type de livre. Sans note : lu +0,5, envie +0,3, abandonné −0,5.
   *C'est un choix de conception, pas un gain démontré : sur ma bibliothèque, ni la pondération par la note ni les poids négatifs n'améliorent les métriques de l'évaluation (un profil non pondéré fait au moins aussi bien). Voir plus bas.*
3. **Génération de candidats** — on ne peut pas comparer le profil à tous les livres du monde : on interroge Google Books avec les **3 termes les plus distinctifs (TF-IDF)** du résumé de chacun des 8 livres préférés, plus les thèmes favoris. Seuls les livres en français et avec un résumé sont gardés.
4. **Filtres** — exclusion des livres déjà dans la bibliothèque (ISBN, titre + auteur), de leurs autres éditions et traductions, et des suggestions écartées (« Pas pour moi »).
5. **Classement diversifié (MMR)** — similarité cosinus avec le profil, puis *Maximal Marginal Relevance* pour éviter dix livres sur le même sujet :
   $$\text{MMR}(c) = \lambda \cdot \cos(\vec c, \vec p) - (1-\lambda) \cdot \max_{s \in S} \cos(\vec c, \vec s), \quad \lambda = 0{,}75$$
6. **Explicabilité** — chaque suggestion affiche le livre apprécié dont elle est la plus proche (« Proche de *Le Prince* »).

### Évaluation

Validation **leave-one-out** ([`evaluate.py`](recos/minibiblio_recos/evaluate.py)) : pour chaque livre noté ≥ 4★, on le cache, on recalcule le profil avec les autres livres, puis on le mélange à des livres « distracteurs » (jusqu'à 99 par tirage, au plus les trois quarts du pool) et on regarde à quel rang chaque méthode le replace. Pour que le résultat ne dépende pas d'un tirage chanceux, on refait 20 tirages par livre caché ; chaque tableau indique le nombre de distracteurs réellement utilisés.

- **Deux difficultés.** Les distracteurs *faciles* sont des livres de genres variés (cuisine, sport, BD…). Les distracteurs *difficiles* sont les vrais candidats que le moteur trouve pour moi (collectés plus largement qu'en production : 20 livres préférés, 8 thèmes, 3 pages de résultats), souvent du même thème : c'est la tâche réelle. Si, après exclusion, il en reste moins de 20, la variante n'est pas mesurée et le tableau le dit. Tout livre que je possède, ou d'un auteur que je possède, est retiré des distracteurs.
- **Deux protocoles.** Cacher le livre seul laisse ses autres tomes et les autres livres de l'auteur dans le profil : c'est en partie « retrouver un tome quand on connaît les autres ». Cacher **tous les livres de l'auteur** mesure la découverte d'un auteur nouveau, sans cette fuite.
- **Des références.** Le moteur est comparé au hasard, à TF-IDF sur les mêmes textes, à une heuristique « même auteur / mêmes thèmes », et à ses propres variantes sans poids négatifs ou sans pondération par la note.
- **Des intervalles de confiance.** IC 95 % de Wilson pour le Hit Rate, bootstrap sur les livres cachés pour les autres métriques. Les ex-aequo prennent le rang moyen.

**Limite principale :** une seule bibliothèque, la mienne. Les livres cachés ne sont pas indépendants (mêmes goûts, mêmes auteurs) : ces chiffres décrivent le comportement du moteur sur ma bibliothèque, pas une performance générale.

<!-- EVAL:START -->
**Résultat publié jusqu'ici (ancien protocole, 14/12/2026)** : le livre caché revenait dans le top 10 pour **4 livres sur 13** (Hit Rate@10 = 0,31), contre 0,10 attendu au hasard.

| Métrique | Moteur | Hasard |
|---|---|---|
| Hit Rate@10 [IC 95 % Wilson] | 0,31 [0,13 – 0,58] | 0,10 |
| Rang médian (sur 96) | 29 | 48,5 |

Avec n = 13, l'intervalle de confiance est large : il exclut le hasard de peu, mais ne permet pas d'affirmer « 3× mieux que le hasard ». Ce chiffre surestimait aussi la difficulté réelle : un seul tirage de distracteurs, de genres très éloignés (cuisine, sport…), dont une partie venait des recommandations du moteur lui-même, et les autres livres de l'auteur restaient dans le profil.

*Le protocole ci-dessus remplace celui-ci. Les nouveaux tableaux (distracteurs faciles et difficiles, livre ou auteur caché, toutes les références) seront générés par la CI à partir de `eval-results.json` (`python -m minibiblio_recos.evaluate --from-json eval-results.json --readme ../README.md`), avec la date et le commit de la mesure.*
<!-- EVAL:END -->

### Pistes d'amélioration

- Filtrage collaboratif hybride quand il y aura assez de lecteurs (« ceux qui ont aimé X ont aimé Y »).
- Recherche des candidats directement par similarité vectorielle dans un catalogue pré-indexé (index HNSW de pgvector).
- Ré-ordonnancement par un LLM pour des explications en langage naturel.

## Feuille de route

- [x] **V1** : ajout (scan, recherche), statuts, « déjà possédé », liens d'achat, import, design, PWA
- [x] **V2** : comptes, profils public/privé, recommandations par auteurs et thèmes, puis par similarité des résumés (embeddings) — voir [`recos/`](recos/)
- [ ] **Ouverture au public** : ajout par photo de couverture et recommandations via LLM, avec quotas par utilisateur
