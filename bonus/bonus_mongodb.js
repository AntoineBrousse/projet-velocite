// Bonus : la requete 2.1c cote MongoDB, sur ml_trajets, qui contient les memes 200 000 lignes
// et les memes 12 champs que les tables PostgreSQL de bonus_postgresql.sql.
// mongosh <adresse-du-serveur> --file bonus_mongodb.js   (apres partie6.js)
// L'index cree pour la mesure est supprime a la fin.
const ml = db.getSiblingDB("velocite").ml_trajets;
const filtre = { velo_type: "electrique", duree_min: { $gt: 30 }, meteo: "pluie" };
const nomIndex = "bonus_velo_meteo_duree";
ml.createIndex({ velo_type: 1, meteo: 1, duree_min: 1 }, { name: nomIndex });
try {
  const execution = ml.explain("executionStats").count(filtre).executionStats;
  const etapes = [];
  for (let etape = execution.executionStages; etape; etape = etape.inputStage) etapes.push(etape.stage);
  const stats = ml.stats();
  printjson({
    trajets: ml.countDocuments(filtre),
    etapes: etapes,
    totalKeysExamined: execution.totalKeysExamined,
    totalDocsExamined: execution.totalDocsExamined,
    executionTimeMillis: execution.executionTimeMillis,
    taille_bson_octets: stats.size,
    taille_stockage_compresse_octets: stats.storageSize,
    taille_index_filtre_octets: stats.indexSizes[nomIndex],
    taille_index_id_octets: stats.indexSizes._id_
  });
} finally {
  ml.dropIndex(nomIndex);
}
