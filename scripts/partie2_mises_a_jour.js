// Mises a jour metier de la partie 2 :
// mongosh <adresse-du-serveur> --file partie2_mises_a_jour.js
// ATTENTION : le credit de 5 euros est repete si ce script est relance.
// Utiliser une copie de travail sauvegardee et executer le script une seule fois.
const base = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers"]) {
  if (!base.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

const credit = base.usagers.updateMany(
  { badges: "100_trajets" },
  { $inc: { porte_monnaie: 5 } }
);
print("Credit de 5 euros : " + credit.matchedCount + " correspondances, " +
  credit.modifiedCount + " modifications");

const badge = base.usagers.updateMany(
  { inscription: { $lt: new Date("2023-01-01T00:00:00Z") } },
  { $addToSet: { badges: "fidèle" } }
);
print("Badge fidele : " + badge.matchedCount + " correspondances, " +
  badge.modifiedCount + " modifications");

// Nouvelle station a Gerland, quartier le moins bien note par les avis (voir 3.1g),
// placee dans un espace sans station proche. Mise en service en 2026 : elle n'a donc
// aucun trajet dans les donnees de 2025.
const station = {
  nom: "Gerland - Bibliothèque",
  quartier: "Gerland",
  position: { type: "Point", coordinates: [4.8290, 45.7290] },
  capacite: 20,
  services: [],
  mise_en_service: new Date("2026-01-01T00:00:00Z")
};
const filtre = { _id: "ST121" };
const modification = { $setOnInsert: station };
const premier = base.stations.updateOne(filtre, modification, { upsert: true });
const second = base.stations.updateOne(filtre, modification, { upsert: true });
print("ST121, premiere execution : " + premier.upsertedCount + " insertion, " +
  premier.modifiedCount + " modification");
print("ST121, deuxieme execution : " + second.upsertedCount + " insertion, " +
  second.matchedCount + " correspondance, " + second.modifiedCount + " modification");
