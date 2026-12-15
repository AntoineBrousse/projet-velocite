# Projet VéloCité — base MongoDB

**Équipe :** Brousse Antoine, Syphax Medjkane, Pierlouis Pillet, Gabriel Marie Brisson

Le rapport est `rapport_velocite.pdf` ; ce fichier indique comment rejouer les scripts.

## Contenu

- `rapport_velocite.pdf` : le rapport
- `scripts/` : les scripts `mongosh`
- `notebook/` : le notebook Python et ses dépendances
- `bonus/` : la comparaison avec PostgreSQL

| Fichier | Rôle | Partie |
|---|---|---|
| `scripts/generer_velocite.js` | Générateur fourni avec le sujet | 1.1 |
| `scripts/partie1.js` | Types et valeurs fréquentes de chaque collection | 1.2 |
| `scripts/partie2.js` | Requêtes de recherche | 2.1 |
| `scripts/partie2_audit.js` | Audit de qualité (lecture seule) | 2.2 |
| `scripts/partie2_analyse.js` | Analyse des cas ambigus (lecture seule) | 2.2, 2.3 |
| `scripts/nettoyage.js` | Nettoyage rejouable | 2.3 |
| `scripts/partie2_mises_a_jour.js` | Mises à jour métier | 2.4 |
| `scripts/partie3.js` | Agrégations, géospatial, recherche textuelle | 3 |
| `scripts/partie4.js` | Index et mesures `explain` | 4 |
| `scripts/partie5.js`, `scripts/partie5_securite.js`, `scripts/partie5_replication.js` | Sauvegarde, comptes et droits, replica set | 5.1, 5.2, 5.3 |
| `scripts/partie6.js`, `notebook/partie6_notebook.ipynb`, `notebook/requirements-partie6.txt` | Jeu d'apprentissage et modèle | 6 |
| `scripts/partie7.js` | Validation de schéma, fonctions de fenêtre | R1, R3 |
| `scripts/partie7_transactions.js` | Transactions | R2 |
| `scripts/partie7_change_streams.js`, `scripts/partie7_change_streams_insertions.js` | Change streams (deux terminaux) | R4 |
| `bonus/bonus_postgresql.sql`, `bonus/bonus_postgresql.ps1`, `bonus/bonus_mongodb.js` | Comparaison avec PostgreSQL | Bonus |

## Prérequis

- MongoDB 5.0 ou plus récent (testé avec 7.0.50), `mongosh` et les MongoDB Database Tools.
- Python avec les versions de `notebook/requirements-partie6.txt`, pour le notebook.
- Docker, pour le bonus PostgreSQL.

## Ordre d'exécution

Le générateur **supprime puis recrée** la base `velocite`. Chaque script se lance depuis le dossier `scripts/`, avec `mongosh --file <script>`.

| Étape | Script | Remarque |
|---|---|---|
| 1 | `generer_velocite.js`, puis `partie1.js` | |
| 2 | Copie de la base brute dans `velocite_brut` (`mongodump`, puis `mongorestore --nsFrom='velocite.*' --nsTo='velocite_brut.*'`) | Nécessaire au 4.4 |
| 3 | `partie2_audit.js`, puis `partie2_analyse.js` | Sur la base brute |
| 4 | `nettoyage.js` | Peut être relancé sans effet |
| 5 | `partie2.js`, puis `partie2_mises_a_jour.js` | Mises à jour : **une seule fois** |
| 6 | `partie3.js`, puis `partie4.js` | `partie4.js` : **une seule fois** |
| 7 | Partie 5 | Voir ci-dessous |
| 8 | `partie6.js`, export CSV, puis le notebook | Voir ci-dessous |
| 9 | `partie7.js`, puis R2 et R4 | `partie7.js` installe un validateur permanent |
| 10 | Bonus | Après l'étape 8 |

## Partie 5

- **5.1** : `mongodump --db velocite --gzip --archive=velocite_5.gz` ; restaurer `avis` dans `velocite_reference` (option `--nsFrom=velocite.avis --nsTo=velocite_reference.avis`) ; lancer `partie5.js` avec `PARTIE5_ACTION=avant_supprimer` et `PARTIE5_CONFIRMER_SUPPRESSION=OUI` ; restaurer `avis` seule (`--nsInclude=velocite.avis`) ; relancer `partie5.js` avec `PARTIE5_ACTION=apres_restauration`.
- **5.2** : sur une instance neuve contenant la base, redémarrée avec `--auth`, lancer `partie5_securite.js` depuis la machine du serveur, avec `PARTIE5_URI` et les mots de passe `PARTIE5_ADMIN_MDP`, `PARTIE5_APP_MDP`, `PARTIE5_ANALYSTE_MDP` et `PARTIE5_SAUVEGARDE_MDP` dans l'environnement.
- **5.3** : lancer trois `mongod --replSet rsVelocite`, sur les ports 29091, 29092 et 29093, chacun avec un répertoire de données vide. Lancer `partie5_replication.js` avec `PARTIE5_REPL_ACTION=init`, restaurer `velocite_5.gz`, puis lancer l'action `ecrire` (avec `PARTIE5_TEST_ID` et `PARTIE5_NB_TRAJETS=60`). Pendant les écritures, arrêter le primaire (`db.adminCommand({ shutdown: 1, force: true })`), puis le redémarrer. Terminer par les actions `verifier` (avec `PARTIE5_ANCIEN_PORT`) et `nettoyer`.

## Partie 6

```
cd scripts
mongosh --file partie6.js
cd ../notebook
mongoexport --db velocite --collection ml_trajets --type=csv --out=ml_trajets.csv --fields trajet_id,date_depart,heure,jour_semaine,mois,velo_type,meteo,distance_km,formule,age,quartier_depart,duree_min
pip install -r requirements-partie6.txt
jupyter nbconvert --to notebook --execute --inplace partie6_notebook.ipynb
```

## R2 et R4

Les transactions et les change streams exigent un replica set ; un seul membre suffit (`mongod --replSet rsR2`, puis `rs.initiate()`), avec la base restaurée. Lancer `partie7_transactions.js`. Pour le R4, lancer `partie7_change_streams.js` dans un terminal, puis `partie7_change_streams_insertions.js` dans un autre.

## Bonus

Dans le dossier `bonus/`, après l'export de la partie 6 : `bonus_postgresql.ps1` lance PostgreSQL 18 dans un conteneur temporaire et exécute `bonus_postgresql.sql` ; `mongosh --file bonus_mongodb.js` fait la mesure côté MongoDB.
