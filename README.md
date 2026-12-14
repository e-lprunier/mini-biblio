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
- **Import de l'ancienne version** (fichier `books.json`), avec enrichissement automatique.
- **App installable** (PWA) : « Ajouter à l'écran d'accueil » sur iPhone et Android.

## Stack

| | |
|---|---|
| Front | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 |
| Données & auth | Supabase (Postgres, Row Level Security, pgvector) |
| Scan | ZXing (EAN-13) |
| Métadonnées | Google Books API, Open Library |
| Hébergement | Vercel |

L'app fonctionne en deux modes :
- **local**, sans configuration : les livres sont enregistrés dans le navigateur ;
- **cloud**, avec Supabase : compte utilisateur et synchronisation entre le téléphone et l'ordinateur.

## Lancer en local

```bash
npm install
npm run dev        # http://localhost:3000 (mode local)
```

### Activer Supabase (synchronisation et comptes)

1. Créer un projet sur [supabase.com](https://supabase.com).
2. *SQL Editor* → exécuter `supabase/migrations/0001_init.sql`.
3. Copier `.env.example` en `.env.local` et renseigner l'URL et la clé `anon` (*Project Settings → API*).
4. Sur Vercel, ajouter les deux mêmes variables d'environnement.

## Feuille de route

- [x] **V1** : ajout (scan, recherche), statuts, « déjà possédé », liens d'achat, import, design, PWA
- [ ] **V2** : recommandations (auteurs et thèmes, puis similarité des résumés par embeddings) — voir [`recos/`](recos/)
- [ ] **Ouverture au public** : ajout par photo de couverture et recommandations via LLM, avec quotas par utilisateur
