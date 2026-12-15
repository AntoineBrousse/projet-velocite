// mongosh <adresse-du-serveur> --file partie6.js
// Sur la base nettoyee : $out remplace entierement velocite.ml_trajets.
const base = db.getSiblingDB("velocite");
for (const nom of ["trajets", "usagers", "stations"]) {
  if (!base.getCollectionNames().includes(nom)) throw new Error("Collection manquante : " + nom);
}
const invalides = base.trajets.countDocuments({ $or: [
  { "depart.date": { $not: { $type: "date" } } },
  { duree_min: { $not: { $type: "number" } } },
  { duree_min: { $lt: 0 } },
  { distance_km: { $exists: true, $ne: null, $not: { $type: "number" } } },
  { distance_km: { $lt: 0 } }
] });
const agesInvalides = base.usagers.countDocuments({ age: { $exists: true, $ne: null, $not: { $type: "number" } } });
if (invalides || agesInvalides) {
  throw new Error("Donnees non nettoyees : " + invalides + " trajets invalides, " + agesInvalides + " ages invalides");
}

base.trajets.aggregate([
  { $lookup: { from: "usagers", localField: "usager_id", foreignField: "_id", as: "usager" } },
  { $unwind: { path: "$usager", preserveNullAndEmptyArrays: true } },
  { $lookup: { from: "stations", localField: "depart.station_id", foreignField: "_id", as: "station" } },
  { $unwind: { path: "$station", preserveNullAndEmptyArrays: true } },
  { $project: {
    trajet_id: { $toString: "$_id" },
    date_depart: "$depart.date",
    heure: { $hour: { date: "$depart.date", timezone: "UTC" } },
    jour_semaine: { $isoDayOfWeek: { date: "$depart.date", timezone: "UTC" } },
    mois: { $month: { date: "$depart.date", timezone: "UTC" } },
    velo_type: { $ifNull: ["$velo.type", null] },
    meteo: { $ifNull: ["$meteo", null] },
    distance_km: { $ifNull: ["$distance_km", null] },
    formule: { $ifNull: ["$usager.abonnement.formule", null] },
    age: { $ifNull: ["$usager.age", null] },
    quartier_depart: { $ifNull: ["$station.quartier", null] },
    duree_min: 1
  } },
  { $out: "ml_trajets" }
], { allowDiskUse: true }).toArray();

const total = base.trajets.countDocuments();
const totalML = base.ml_trajets.countDocuments();
if (total !== totalML) throw new Error("Nombre de lignes ML incorrect : " + total + " trajets, " + totalML + " lignes");
print("Trajets sources : " + total + " ; lignes ml_trajets : " + totalML);
for (const champ of ["distance_km", "age", "formule", "quartier_depart", "velo_type", "meteo"]) {
  print(champ + " inconnu : " + base.ml_trajets.countDocuments({ [champ]: null }));
}
print("Distances egales a zero : " + base.ml_trajets.countDocuments({ distance_km: 0 }));
print("Trajets a arrivee inconnue (null) : " + base.trajets.countDocuments({ "arrivee.station_id": null }));
print("Avant octobre 2025 UTC : " + base.ml_trajets.countDocuments({ date_depart: { $lt: new Date("2025-10-01T00:00:00Z") } }));
print("A partir d'octobre 2025 UTC : " + base.ml_trajets.countDocuments({ date_depart: { $gte: new Date("2025-10-01T00:00:00Z") } }));
