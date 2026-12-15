// Audit en lecture seule : mongosh <adresse-du-serveur> --file partie2_audit.js
// La zone geographique est une enveloppe approximative, pas une limite administrative.
const v = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers", "trajets", "avis"]) {
  if (!v.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}
const count = (collection, filter) => v[collection].countDocuments(filter);
// Reference renseignee qui ne correspond a aucun document (les valeurs null sont comptees a part).
const orphans = (collection, field, target) => {
  const result = v[collection].aggregate([
    { $match: { [field]: { $ne: null } } },
    { $lookup: { from: target, localField: field, foreignField: "_id", as: "correspondance" } },
    { $match: { correspondance: { $size: 0 } } },
    { $count: "nombre" }
  ]).toArray();
  return result.length ? result[0].nombre : 0;
};
const doublons = v.usagers.aggregate([
  { $match: { email: { $type: "string" } } },
  { $group: {
    _id: "$email", nombre: { $sum: 1 },
    identites: { $addToSet: { prenom: "$prenom", nom: "$nom" } }
  } },
  { $match: { nombre: { $gt: 1 } } },
  { $group: {
    _id: null, emails: { $sum: 1 }, documents: { $sum: "$nombre" },
    excedentaires: { $sum: { $subtract: ["$nombre", 1] } },
    groupes_identites_distinctes: {
      $sum: { $cond: [{ $gt: [{ $size: "$identites" }, 1] }, 1, 0] }
    }
  } }
]).toArray();
// Variantes d'ecriture : villes identiques une fois la casse et les espaces ignores.
// On ne suppose aucune variante a l'avance ; l'ecriture la plus frequente est listee en premier.
const variantesVille = v.usagers.aggregate([
  { $match: { ville: { $type: "string" } } },
  { $group: {
    _id: { cle: { $toLower: { $trim: { input: "$ville" } } }, ecriture: "$ville" },
    usagers: { $sum: 1 }
  } },
  { $sort: { usagers: -1, "_id.ecriture": 1 } },
  { $group: { _id: "$_id.cle", ecritures: { $push: { ecriture: "$_id.ecriture", usagers: "$usagers" } } } },
  { $match: { "ecritures.1": { $exists: true } } }
]).toArray();
const distanceNulle = v.trajets.aggregate([
  { $match: { distance_km: 0 } },
  { $group: {
    _id: { $eq: ["$depart.station_id", "$arrivee.station_id"] },
    nombre: { $sum: 1 }
  } }
]).toArray();
const dureeIncoherente = {
  $expr: {
    $ne: ["$duree_min", { $divide: [{ $subtract: ["$arrivee.date", "$depart.date"] }, 60000] }]
  }
};
printjson({
  volumes: {
    stations: count("stations", {}),
    usagers: count("usagers", {}),
    trajets: count("trajets", {}),
    avis: count("avis", {}),
    trajets_electriques: count("trajets", { "velo.type": "electrique" }),
    avis_5: count("avis", { note: 5 })
  },
  qualite: {
    station_capacite_chaine: count("stations", { capacite: { $type: "string" } }),
    stations_hors_zone_lyon: v.stations.find({
      $or: [
        { "position.coordinates.0": { $not: { $gte: 4.75, $lte: 4.95 } } },
        { "position.coordinates.1": { $not: { $gte: 45.68, $lte: 45.83 } } }
      ]
    }, { nom: 1, position: 1 }).toArray(),
    usagers_age_absent: count("usagers", { age: { $exists: false } }),
    usagers_age_chaine: count("usagers", { age: { $type: "string" } }),
    villes_ecritures_multiples: variantesVille,
    usagers_ecriture_ville_minoritaire: variantesVille.reduce(
      (total, groupe) => total + groupe.ecritures.slice(1).reduce((s, e) => s + e.usagers, 0), 0),
    emails_dupliques: doublons,
    trajets_duree_negative: count("trajets", { duree_min: { $lt: 0 } }),
    trajets_distance_zero: count("trajets", { distance_km: 0 }),
    trajets_distance_inconnue: count("trajets", { distance_km: { $type: "null" } }),
    trajets_distance_zero_par_meme_station: distanceNulle,
    trajets_duree_incoherente_dates: count("trajets", dureeIncoherente),
    trajets_duree_negative_et_incoherente: count("trajets", {
      duree_min: { $lt: 0 }, ...dureeIncoherente
    }),
    trajets_depart_apres_arrivee: count("trajets", { $expr: { $gt: ["$depart.date", "$arrivee.date"] } }),
    trajets_usager_absent: orphans("trajets", "usager_id", "usagers"),
    trajets_station_depart_absente: orphans("trajets", "depart.station_id", "stations"),
    trajets_station_arrivee_absente: orphans("trajets", "arrivee.station_id", "stations"),
    trajets_arrivee_inconnue: count("trajets", { "arrivee.station_id": null }),
    avis_usager_absent: orphans("avis", "usager_id", "usagers"),
    avis_station_absente: orphans("avis", "station_id", "stations"),
    controles_supplementaires: {
      station_capacite_non_positive: count("stations", { capacite: { $lte: 0 } }),
      usagers_age_hors_plage: count("usagers", { $or: [{ age: { $lt: 0 } }, { age: { $gt: 120 } }] }),
      usagers_email_absent: count("usagers", { email: { $exists: false } }),
      usagers_ville_absente: count("usagers", { ville: { $exists: false } }),
      trajets_duree_zero: count("trajets", { duree_min: 0 }),
      trajets_distance_negative: count("trajets", { distance_km: { $lt: 0 } }),
      trajets_prix_negatif: count("trajets", { prix: { $lt: 0 } }),
      avis_note_hors_plage: count("avis", { $or: [{ note: { $lt: 1 } }, { note: { $gt: 5 } }] })
    }
  }
});
