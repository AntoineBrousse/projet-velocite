// mongosh <adresse-du-serveur> --file partie3.js
// Cree trois index et remplace entierement stats_stations via $out.
// Executer sur la base nettoyee, apres les mises a jour de la partie 2.
const base = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers", "trajets", "avis"]) {
  if (!base.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

function afficher(titre, curseur, limite) {
  const resultats = curseur.toArray();
  print("\n" + titre + " (" + resultats.length + " resultats)");
  printjson(limite ? resultats.slice(0, limite) : resultats);
}

// 3.1a
afficher("3.1a - Trajets et duree par velo et meteo", base.trajets.aggregate([
  { $group: {
    _id: { velo: "$velo.type", meteo: "$meteo" },
    nombre: { $sum: 1 },
    duree_moyenne_min: { $avg: "$duree_min" }
  } },
  { $sort: { "_id.velo": 1, "_id.meteo": 1 } }
]));

// 3.1b
afficher("3.1b - Stations de depart les plus frequentees", base.trajets.aggregate([
  { $group: { _id: "$depart.station_id", departs: { $sum: 1 } } },
  { $sort: { departs: -1, _id: 1 } },
  { $limit: 5 },
  { $lookup: { from: "stations", localField: "_id", foreignField: "_id", as: "station" } },
  { $unwind: { path: "$station", preserveNullAndEmptyArrays: true } },
  { $project: { departs: 1, nom: "$station.nom", quartier: "$station.quartier" } }
]));

// 3.1c : heure de depart en UTC.
afficher("3.1c - Repartition horaire UTC", base.trajets.aggregate([
  { $group: { _id: { $hour: { date: "$depart.date", timezone: "UTC" } }, trajets: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]));

// 3.1d : chiffre d'affaires des trajets, hors abonnements.
afficher("3.1d - Chiffre d'affaires des trajets en 2025 UTC", base.trajets.aggregate([
  { $match: { "depart.date": {
    $gte: new Date("2025-01-01T00:00:00Z"),
    $lt: new Date("2026-01-01T00:00:00Z")
  } } },
  { $group: {
    _id: { $month: { date: "$depart.date", timezone: "UTC" } },
    trajets: { $sum: 1 },
    chiffre_affaires_euros: { $sum: "$prix" }
  } },
  { $sort: { _id: 1 } }
]));

// 3.1e : compter les incidents, pas seulement les trajets avec incident.
afficher("3.1e - Types d'incidents", base.trajets.aggregate([
  { $unwind: "$incidents" },
  { $group: { _id: "$incidents.type", nombre: { $sum: 1 } } },
  { $sort: { nombre: -1, _id: 1 } },
  { $limit: 3 }
]));

// 3.1f : l'index permet la jointure depuis tous les usagers, y compris sans trajet.
print("\nIndex usager_id : " + base.trajets.createIndex({ usager_id: 1 }));
afficher("3.1f - Statistiques par formule", base.usagers.aggregate([
  { $lookup: {
    from: "trajets",
    localField: "_id",
    foreignField: "usager_id",
    pipeline: [{ $count: "nombre" }],
    as: "trajets"
  } },
  { $set: { nombre_trajets: { $ifNull: [{ $arrayElemAt: ["$trajets.nombre", 0] }, 0] } } },
  { $group: {
    _id: "$abonnement.formule",
    usagers: { $sum: 1 },
    ages_connus: { $sum: { $cond: [{ $isNumber: "$age" }, 1, 0] } },
    age_moyen: { $avg: "$age" },
    total_trajets: { $sum: "$nombre_trajets" },
    trajets_moyens: { $avg: "$nombre_trajets" }
  } },
  { $sort: { _id: 1 } }
]));

// 3.1g
afficher("3.1g - Notes par quartier", base.avis.aggregate([
  { $lookup: { from: "stations", localField: "station_id", foreignField: "_id", as: "station" } },
  { $unwind: { path: "$station", preserveNullAndEmptyArrays: true } },
  { $group: { _id: "$station.quartier", avis: { $sum: 1 }, note_moyenne: { $avg: "$note" } } },
  { $sort: { _id: 1 } }
]));

// 3.1h : apres nettoyage, une arrivee inconnue vaut null ; la jointure ne trouve alors aucune station.
const pipelineOrphelins = [
  { $lookup: { from: "stations", localField: "arrivee.station_id", foreignField: "_id", as: "station" } },
  { $match: { station: { $size: 0 } } },
  { $project: { usager_id: 1, "arrivee.station_id": 1, "depart.date": 1 } }
];
afficher("3.1h - Arrivees sans station correspondante", base.trajets.aggregate(pipelineOrphelins), 10);
print("Dont arrivees inconnues (null) : " +
  base.trajets.countDocuments({ "arrivee.station_id": null }));

// 3.1i : une ligne par station, y compris les stations sans trafic.
// La duree moyenne porte sur les trajets au depart de la station.
// Les arrivees inconnues (null) ne sont rattachees a aucune station.
base.stations.aggregate([
  { $project: {
    nom: 1, quartier: 1,
    departs: { $literal: 0 }, arrivees: { $literal: 0 }, somme_durees: { $literal: 0 }
  } },
  { $unionWith: { coll: "trajets", pipeline: [
    { $group: {
      _id: "$depart.station_id",
      departs: { $sum: 1 },
      somme_durees: { $sum: "$duree_min" }
    } }
  ] } },
  { $unionWith: { coll: "trajets", pipeline: [
    { $match: { "arrivee.station_id": { $ne: null } } },
    { $group: { _id: "$arrivee.station_id", arrivees: { $sum: 1 } } }
  ] } },
  { $group: {
    _id: "$_id",
    nom: { $max: "$nom" }, quartier: { $max: "$quartier" },
    departs: { $sum: "$departs" }, arrivees: { $sum: "$arrivees" },
    somme_durees: { $sum: "$somme_durees" }
  } },
  { $set: { duree_moyenne_depart_min: {
    $cond: [{ $gt: ["$departs", 0] }, { $divide: ["$somme_durees", "$departs"] }, null]
  } } },
  { $unset: "somme_durees" },
  { $out: "stats_stations" }
]).toArray();
afficher("3.1i - Statistiques par station, extrait", base.stats_stations.find().sort({ departs: -1, _id: 1 }), 5);
print("Statistiques de ST121 (mise en service en 2026) :");
printjson(base.stats_stations.findOne({ _id: "ST121" }));
print("Lignes de stats_stations : " + base.stats_stations.countDocuments() +
  " ; arrivees inconnues non rattachees : " + base.trajets.countDocuments({ "arrivee.station_id": null }));

// 3.2
print("\nIndex geospatial : " + base.stations.createIndex({ position: "2dsphere" }));

// 3.2a : la zone de Lyon est approchee par un cercle de 10 km autour de Bellecour
// (agglomeration et premiere couronne), pas par la limite administrative.
const bellecour = { type: "Point", coordinates: [4.8320, 45.7578] };
const dansLaZone = { $geoWithin: { $centerSphere: [bellecour.coordinates, 10 / 6378.1] } }; // rayon en radians
print("\n3.2a - Stations dans la zone : " + base.stations.countDocuments({ position: dansLaZone }) +
  " sur " + base.stations.countDocuments());
const stationsHorsZone = base.stations.find({ position: { $not: dansLaZone } }, { nom: 1, position: 1 }).toArray();
print("3.2a - Stations hors de la zone :");
printjson(stationsHorsZone);
afficher("3.2a - Distance a Bellecour des stations hors zone", base.stations.aggregate([
  { $geoNear: { near: bellecour, distanceField: "distance_m", spherical: true } },
  { $match: { distance_m: { $gt: 10000 } } },
  { $project: { nom: 1, distance_km: { $round: [{ $divide: ["$distance_m", 1000] }, 0] } } }
]));

// Correction : une station hors zone dont la "longitude" vaut la latitude de Lyon, et inversement,
// a ses coordonnees inversees ; on les remet dans l'ordre GeoJSON [longitude, latitude].
const correction = base.stations.updateMany(
  {
    _id: { $in: stationsHorsZone.map(s => s._id) },
    "position.coordinates.0": { $gte: 45, $lte: 46 },
    "position.coordinates.1": { $gte: 4, $lte: 5 }
  },
  [{ $set: { "position.coordinates": [
    { $arrayElemAt: ["$position.coordinates", 1] },
    { $arrayElemAt: ["$position.coordinates", 0] }
  ] } }]
);
print("Positions remises dans l'ordre [longitude, latitude] : " + correction.modifiedCount);
print("Stations hors zone apres correction : " + base.stations.countDocuments({ position: { $not: dansLaZone } }));
afficher("3.2a - Station la plus eloignee de Bellecour apres correction", base.stations.aggregate([
  { $geoNear: { near: bellecour, distanceField: "distance_m", spherical: true } },
  { $sort: { distance_m: -1 } },
  { $limit: 1 },
  { $project: { nom: 1, distance_m: { $round: ["$distance_m", 0] } } }
]));

afficher("3.2b - Cinq stations proches de Bellecour", base.stations.aggregate([
  { $geoNear: {
    near: bellecour,
    distanceField: "distance_m",
    spherical: true
  } },
  { $limit: 5 },
  { $project: { nom: 1, quartier: 1, distance_m: 1 } }
]));
afficher("3.2c - Stations a moins de 1 km de Part-Dieu", base.stations.aggregate([
  { $geoNear: {
    near: { type: "Point", coordinates: [4.8590, 45.7605] },
    distanceField: "distance_m",
    maxDistance: 1000,
    spherical: true
  } },
  { $match: { distance_m: { $lt: 1000 } } },
  { $count: "stations" }
]));

// 3.3 : la langue francaise active la racinisation du moteur texte MongoDB.
print("\nIndex texte : " + base.avis.createIndex(
  { commentaire: "text" },
  { default_language: "french" }
));
for (const recherche of [
  { titre: "3.3 - batterie", expression: "batterie" },
  { titre: "3.3 - station sans application", expression: "station -application" }
]) {
  afficher(recherche.titre, base.avis.find(
    { $text: { $search: recherche.expression, $language: "french" } },
    { station_id: 1, commentaire: 1, note: 1 }
  ).sort({ _id: 1 }), 5);
}
