# Recommandations (V2)

Module Python prévu pour la V2 :

1. **Niveau 1** : mêmes auteurs et mêmes catégories que les livres notés 4★ et plus.
2. **Niveau 2** : embeddings des résumés (`paraphrase-multilingual-MiniLM-L12-v2`, 384 dimensions) stockés dans la colonne `books.embedding` (pgvector). On calcule un profil de lecture (moyenne des vecteurs pondérée par la note), puis on classe des livres candidats récupérés via Google Books / Open Library par similarité cosinus, en excluant ceux déjà dans la bibliothèque.

Plus tard : recommandations via un LLM (API Claude), avec quotas par utilisateur.
