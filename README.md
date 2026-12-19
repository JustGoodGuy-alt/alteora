# Alteora AI Search — application Shopify

Alteora remplace la recherche d'une boutique Shopify par une recherche IA. Elle comprend ce que cherche le client, même avec une faute de frappe ou dans une autre langue : « écharpe » trouve une « Wool Scarf ».

## Ce que fait l'application

- **Indexation automatique** : à l'installation, Alteora copie les produits visibles de la boutique et calcule leurs vecteurs IA. Les ajouts, modifications et suppressions de produits sont suivis par webhooks.
- **Résultats instantanés** : une liste déroulante sous chaque barre de recherche du thème, avec photo, prix et navigation au clavier.
- **Page de résultats complète** dans le thème de la boutique, à l'adresse `/apps/alteora/page`.
- **Tableau de bord marchand** : état de l'index, test de recherche, recherches les plus fréquentes, recherches sans résultat, consommation du forfait.
- **Abonnements via Shopify Billing** :
  - Free : 100 produits, 500 recherches par mois ;
  - Starter : 9,99 $ par mois ;
  - Growth : 24,99 $ par mois ;
  - les forfaits payants ont 7 jours d'essai.
  
  Les prix et les limites se modifient dans `app/lib/plans.ts`.
- **Webhooks RGPD obligatoires** déjà en place. Alteora ne stocke aucune donnée personnelle de client.

## Ce que tu dois faire toi-même

Personne ne peut créer ces comptes à ta place :

1. **Compte Shopify Partner** (gratuit) sur partners.shopify.com, puis une **boutique de développement** pour tester.
2. **Clé API OpenAI** sur platform.openai.com. Le modèle d'embeddings coûte quelques centimes pour des milliers de produits.
3. **Node.js 22** sur ton ordinateur (nodejs.org).

## Lancer l'application en test

```bash
npm install
npm run dev
```

`npm run dev` te demande de te connecter à ton compte Partner et de créer l'application, puis ouvre une adresse pour l'installer sur ta boutique de développement.

Avant de lancer, crée un fichier `.env` à la racine avec :

```
AI_API_KEY=ta_cle_openai
BILLING_TEST=true
```

Ensuite, dans la boutique de test :

1. Ouvre l'application ; l'indexation démarre seule.
2. Clique sur « Open theme editor » et active l'app embed « Alteora AI Search ».
3. Enregistre.
4. Tape une recherche sur la boutique.

## Mettre en production (Render)

Le fichier `render.yaml` décrit tout le serveur : Render le lit automatiquement.

1. Crée un compte sur render.com, puis **New → Blueprint** et choisis ce projet (il doit être sur GitHub).
2. Render te demande les valeurs secrètes : `SHOPIFY_API_KEY` et `SHOPIFY_API_SECRET` (dans le Dev Dashboard Shopify, onglet Paramètres), `SHOPIFY_APP_URL` (l'adresse donnée par Render), `AI_API_KEY` (une clé OpenAI dédiée), `SUPPORT_EMAIL`.
3. La base de données est un fichier SQLite sur un disque persistant (`/data`), inclus dans le plan Starter.
4. Mets `application_url` et `redirect_urls` de `shopify.app.toml` à l'adresse Render, puis lance `npm run deploy`.
5. Pages publiques pour la fiche App Store : `/privacy` (confidentialité) et `/support`.

## Ancienne méthode (Postgres)

1. **Héberger le serveur.** Render, Fly.io ou Railway conviennent, avec le `Dockerfile` fourni.
2. **Passer à Postgres.** Dans `prisma/schema.prisma`, remplace SQLite par Postgres (`provider = "postgresql"`). Recrée ensuite les migrations avec `npx prisma migrate dev`.
3. **Variables d'environnement à renseigner** : `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `SCOPES=read_products`, `AI_API_KEY`, `DATABASE_URL`, `BILLING_TEST=false`.
4. **Publier la configuration** : `npm run deploy` envoie la configuration et l'extension de thème à Shopify.
5. **Soumettre la fiche App Store** depuis le tableau de bord Partner : nom, description, captures d'écran, politique de confidentialité, adresse de support.

## Où se trouve quoi

| Fichier | Rôle |
| --- | --- |
| `app/lib/search.server.ts` | Moteur de recherche (IA + mots-clés + fautes de frappe) |
| `app/lib/indexer.server.ts` | Synchronisation des produits et calcul des vecteurs |
| `app/lib/embeddings.server.ts` | Appel à l'API d'embeddings |
| `app/lib/plans.ts` | Forfaits, prix et limites |
| `app/routes/app._index.tsx` | Tableau de bord marchand |
| `app/routes/app.plans.tsx` | Page des forfaits |
| `app/routes/proxy.search.tsx` | API des résultats instantanés (`/apps/alteora/search`) |
| `app/routes/proxy.page.tsx` | Page de résultats dans le thème (`/apps/alteora/page`) |
| `app/routes/webhooks.*.tsx` | Webhooks produits, abonnements, désinstallation, RGPD |
| `extensions/findly-search/` | Widget de recherche ajouté au thème |

## À vérifier avant la soumission

- Teste sur au moins deux thèmes, Dawn et un thème payant, pour confirmer que la liste déroulante remplace bien la recherche native.
- Une boutique de plus de 2 000 produits : l'indexation complète peut prendre plusieurs minutes.
