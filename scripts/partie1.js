// Exploration en lecture seule : mongosh <adresse-du-serveur> --file partie1.js
const base = db.getSiblingDB("velocite");
const champs = {
  stations: ["_id", "nom", "quartier", "position", "position.type",
    "position.coordinates", "capacite", "services", "mise_en_service"],
  usagers: ["_id", "prenom", "nom", "email", "age", "ville", "inscription",
    "abonnement", "abonnement.formule", "abonnement.prix_mensuel",
    "preferences", "preferences.electrique", "preferences.notifications",
    "porte_monnaie", "badges"],
  trajets: ["_id", "usager_id", "velo", "velo.id", "velo.type", "depart",
    "depart.station_id", "depart.date", "arrivee", "arrivee.station_id",
    "arrivee.date", "duree_min", "distance_km", "prix", "meteo", "incidents"],
  avis: ["_id", "usager_id", "station_id", "note", "commentaire", "date"]
};
const collections = base.getCollectionNames().sort();
for (const nom of Object.keys(champs)) {
  if (!collections.includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

print("Collections : " + collections.join(", "));
for (const [nom, chemins] of Object.entries(champs)) {
  const types = chemins.map(chemin => ({
    champ: { $literal: chemin },
    type: { $type: "$" + chemin }
  }));
  const profil = base[nom].aggregate([
    { $project: { _id: 0, champs: types } },
    { $unwind: "$champs" },
    { $group: { _id: "$champs", nombre: { $sum: 1 } } },
    { $sort: { "_id.champ": 1, "_id.type": 1 } }
  ]).toArray();
  print("\n" + nom + " : " + base[nom].countDocuments() + " documents");
  printjson(profil);
}

const tableaux = [
  ["stations", "services", ["services"]],
  ["usagers", "badges", ["badges"]],
  ["trajets", "incidents", ["incidents.type", "incidents.signale_a"]]
];
for (const [nom, tableau, chemins] of tableaux) {
  const types = chemins.map(chemin => ({
    champ: { $literal: chemin },
    type: { $type: "$" + chemin }
  }));
  print("\nTypes des elements : " + nom + "." + tableau);
  printjson(base[nom].aggregate([
    { $unwind: "$" + tableau },
    { $project: { _id: 0, champs: types } },
    { $unwind: "$champs" },
    { $group: { _id: "$champs", nombre: { $sum: 1 } } },
    { $sort: { "_id.champ": 1, "_id.type": 1 } }
  ]).toArray());
}

const valeurs = [
  ["stations", "quartier"],
  ["usagers", "ville"],
  ["usagers", "abonnement.formule"],
  ["trajets", "velo.type"],
  ["trajets", "meteo"],
  ["avis", "note"]
];
for (const [nom, chemin] of valeurs) {
  print("\nValeurs frequentes : " + nom + "." + chemin);
  printjson(base[nom].aggregate([
    { $group: { _id: "$" + chemin, nombre: { $sum: 1 } } },
    { $sort: { nombre: -1, _id: 1 } },
    { $limit: 10 }
  ]).toArray());
}

print("\nControles du sujet :");
printjson({
  trajets_electriques: base.trajets.countDocuments({ "velo.type": "electrique" }),
  avis_5: base.avis.countDocuments({ note: 5 })
});
