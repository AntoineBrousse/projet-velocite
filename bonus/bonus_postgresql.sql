-- Bonus : la requête 2.1c sur les 200 000 trajets de ml_trajets.csv, en table PostgreSQL classique et en JSONB.
-- Lancé par bonus_postgresql.ps1 (psql dans un conteneur PostgreSQL 18) ; affiche comptages, plans et tailles.
\pset pager off
\timing on
\echo 'Version PostgreSQL'
SELECT version();

DROP SCHEMA IF EXISTS velocite_bonus CASCADE;
CREATE SCHEMA velocite_bonus;
SET search_path TO velocite_bonus, public;

CREATE TABLE trips_relational (
    trajet_id text PRIMARY KEY,
    date_depart timestamptz NOT NULL,
    heure smallint NOT NULL,
    jour_semaine smallint NOT NULL,
    mois smallint NOT NULL,
    velo_type text NOT NULL,
    meteo text NOT NULL,
    distance_km numeric,
    formule text NOT NULL,
    age smallint,
    quartier_depart text NOT NULL,
    duree_min integer NOT NULL
);

COPY trips_relational (
    trajet_id, date_depart, heure, jour_semaine, mois, velo_type, meteo,
    distance_km, formule, age, quartier_depart, duree_min
)
FROM '/tmp/ml_trajets.csv'
WITH (FORMAT csv, HEADER true, NULL '');

CREATE TABLE trips_jsonb (
    trajet_id text PRIMARY KEY,
    doc jsonb NOT NULL
);

INSERT INTO trips_jsonb (trajet_id, doc)
SELECT trajet_id,
       jsonb_build_object(
           'date_depart', date_depart,
           'heure', heure,
           'jour_semaine', jour_semaine,
           'mois', mois,
           'velo_type', velo_type,
           'meteo', meteo,
           'distance_km', distance_km,
           'formule', formule,
           'age', age,
           'quartier_depart', quartier_depart,
           'duree_min', duree_min
       )
FROM trips_relational;

CREATE INDEX trips_relational_filter_idx
    ON trips_relational (velo_type, meteo, duree_min);

CREATE INDEX trips_jsonb_filter_idx
    ON trips_jsonb (
        (doc ->> 'velo_type'),
        (doc ->> 'meteo'),
        ((doc ->> 'duree_min')::integer)
    );

CREATE INDEX trips_jsonb_gin_idx
    ON trips_jsonb USING GIN (doc jsonb_path_ops);

ANALYZE trips_relational;
ANALYZE trips_jsonb;

\echo 'Comptage de la requête partie 2.c — relationnel'
SELECT count(*) AS trajets
FROM trips_relational
WHERE velo_type = 'electrique'
  AND duree_min > 30
  AND meteo = 'pluie';

\echo 'Comptage de la même requête — JSONB'
SELECT count(*) AS trajets
FROM trips_jsonb
WHERE doc ->> 'velo_type' = 'electrique'
  AND (doc ->> 'duree_min')::integer > 30
  AND doc ->> 'meteo' = 'pluie';

\echo 'Plan relationnel : B-tree composé'
EXPLAIN (ANALYZE, BUFFERS, COSTS, SUMMARY)
SELECT count(*)
FROM trips_relational
WHERE velo_type = 'electrique'
  AND duree_min > 30
  AND meteo = 'pluie';

\echo 'Plan JSONB : index B-tree sur expressions'
EXPLAIN (ANALYZE, BUFFERS, COSTS, SUMMARY)
SELECT count(*)
FROM trips_jsonb
WHERE doc ->> 'velo_type' = 'electrique'
  AND (doc ->> 'duree_min')::integer > 30
  AND doc ->> 'meteo' = 'pluie';

\echo 'Taille des tables et index'
SELECT 'relationnel' AS modele,
       pg_size_pretty(pg_relation_size('trips_relational')) AS table_heap,
       pg_size_pretty(pg_indexes_size('trips_relational')) AS index,
       pg_size_pretty(pg_total_relation_size('trips_relational')) AS total
UNION ALL
SELECT 'JSONB',
       pg_size_pretty(pg_relation_size('trips_jsonb')),
       pg_size_pretty(pg_indexes_size('trips_jsonb')),
       pg_size_pretty(pg_total_relation_size('trips_jsonb'));

\echo 'Taille individuelle des index (dont GIN JSONB)'
SELECT i.indrelid::regclass AS table_name,
       c.relname AS index_name,
       pg_size_pretty(pg_relation_size(c.oid)) AS index_size
FROM pg_index AS i
JOIN pg_class AS c ON c.oid = i.indexrelid
WHERE i.indrelid IN (
    'trips_relational'::regclass,
    'trips_jsonb'::regclass
)
ORDER BY i.indrelid::regclass::text, c.relname;
