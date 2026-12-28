# Moteur de recommandations « lectures proches »

Voir la section **🧠 Moteur de recommandation** du [README principal](../README.md) pour la méthode et l'évaluation.

```bash
cd recos
pip install -r requirements.lock --extra-index-url https://download.pytorch.org/whl/cpu   # versions exactes de la CI

export SUPABASE_URL=https://xxxx.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=...      # Supabase → Project Settings → API Keys (secret, ne jamais committer)
export GOOGLE_BOOKS_API_KEY=...

python -m minibiblio_recos.run --dry-run   # calcule et affiche, sans écrire
python -m minibiblio_recos.run             # écrit dans la table `recommendations`
python -m minibiblio_recos.evaluate        # évaluation → eval-results.json (+ --readme ../README.md pour régénérer le tableau)
```

| Fichier | Rôle |
|---|---|
| `text.py` | normalisation, clés de dédoublonnage (identiques à l'app), texte à vectoriser |
| `candidates.py` | mots-clés TF-IDF, requêtes Google Books, filtres langue / résumé |
| `engine.py` | poids des notes, profil de goût, classement MMR et calibration des thèmes |
| `sources.py` | sources de candidats (auteurs, nouveautés, thèmes, amis, bibliothèques visibles, découvertes) et bandit de Thompson |
| `learn.py` | régression logistique par lecteur sur ses réactions (`rec_events` + `rec_shown`) |
| `run.py` | pipeline complet (lancé chaque nuit par `.github/workflows/recos.yml`) |
| `evaluate.py` | leave-one-out (livre / auteur), distracteurs faciles et difficiles, références (hasard, TF-IDF, auteur/thèmes), Hit@10 et nDCG@10 avec IC 95 %, hasard exact et tests appariés, effet du MMR et de la calibration, refus contre ajouts, apprentissage simulé |
| `../tests/test_recos.py` | tests avec un faux modèle d'embeddings (sans réseau) |
