// Recherches en lecture seule sur la base nettoyee :
// mongosh <adresse-du-serveur> --file partie2.js
// Les recherches a-f parcourent tous les resultats et n'en affichent qu'un extrait.
const base = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers", "trajets", "avis"]) {
  if (!base.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

const recherches = [
  {
    nom: "2.1a - Stations de Confluence par capacite",
    collection: "stations",
    filtre: { quartier: "Confluence" },
    projection: { nom: 1, quartier: 1, capacite: 1 },
    tri: { capacite: -1, _id: 1 },
    extrait: 5
  },
  {
    nom: "2.1b - Usagers de moins de 25 ans abonnes annuels",
    collection: "usagers",
    filtre: { age: { $lt: 25 }, "abonnement.formule": "annuel" },
    projection: { prenom: 1, nom: 1, age: 1, "abonnement.formule": 1 },
    extrait: 5
  },
  {
    nom: "2.1c - Trajets electriques de plus de 30 minutes sous la pluie",
    collection: "trajets",
    filtre: { "velo.type": "electrique", duree_min: { $gt: 30 }, meteo: "pluie" },
    projection: { "velo.type": 1, "depart.date": 1, duree_min: 1, meteo: 1 },
    extrait: 5
  },
  {
    nom: "2.1d - Usagers avec les badges ecolo et leve-tot",
    collection: "usagers",
    filtre: { badges: { $all: ["écolo", "lève-tôt"] } },
    projection: { prenom: 1, nom: 1, badges: 1 },
    extrait: 5
  },
  {
    nom: "2.1e - Stations avec borne electrique mais sans abri",
    collection: "stations",
    filtre: { services: { $all: ["borne_electrique"], $nin: ["abri"] } },
    projection: { nom: 1, quartier: 1, services: 1 },
    extrait: 5
  },
  {
    nom: "2.1f - Trajets avec incident de freins",
    collection: "trajets",
    filtre: { "incidents.type": "freins" },
    projection: { usager_id: 1, "depart.date": 1, incidents: 1 },
    extrait: 5
  },
  {
    nom: "2.1g - Dix plus longues distances de janvier 2025",
    collection: "trajets",
    filtre: {
      "depart.date": { $gte: new Date("2025-01-01T00:00:00Z"), $lt: new Date("2025-02-01T00:00:00Z") }
    },
    projection: { "depart.date": 1, distance_km: 1, duree_min: 1 },
    tri: { distance_km: -1, _id: 1 },
    limite: 10
  },
  {
    nom: "2.1h - Troisieme page d'avis a une etoile",
    collection: "avis",
    filtre: { note: 1 },
    projection: { station_id: 1, note: 1, commentaire: 1, date: 1 },
    tri: { date: -1, _id: 1 },
    saut: 40,
    limite: 20
  }
];

for (const recherche of recherches) {
  const collection = base[recherche.collection];
  let curseur = collection.find(recherche.filtre, recherche.projection);
  if (recherche.tri) curseur = curseur.sort(recherche.tri);
  if (recherche.saut) curseur = curseur.skip(recherche.saut);
  if (recherche.limite) curseur = curseur.limit(recherche.limite);
  const documents = curseur.toArray();
  const affiches = recherche.extrait ? documents.slice(0, recherche.extrait) : documents;
  print("\n" + recherche.nom);
  print("Documents correspondant au filtre : " + collection.countDocuments(recherche.filtre));
  print("Documents retournes : " + documents.length);
  print("Documents affiches : " + affiches.length);
  printjson(affiches);
}
