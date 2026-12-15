// Nettoyage rejouable : mongosh <adresse-du-serveur> --file nettoyage.js
// Sauvegarder la base avant execution et verifier la cible.
// Regle : on corrige quand la bonne valeur se deduit des donnees de facon verifiable ;
// sinon la valeur devient null (inconnue). Aucun document n'est supprime.
// Tous les controles sont faits avant la premiere ecriture.
// La position inversee de ST117 n'est pas corrigee ici : elle l'est en 3.2a (partie3.js),
// avec la verification geographique, comme le demande le sujet.
const base = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers", "trajets", "avis"]) {
  if (!base.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

// Mesure par partie2_analyse.js : distance_km = 1,3 x distance a vol d'oiseau entre les stations.
const COEFFICIENT_DETOUR = 1.3;

function verifierEntiers(collection, champ, min, max) {
  const valeurs = base[collection].find({ [champ]: { $type: "string" } }, { [champ]: 1 }).toArray();
  for (const document of valeurs) {
    const valeur = document[champ];
    if (!/^\d+$/.test(valeur) || Number(valeur) < min || Number(valeur) > max) {
      throw new Error("Valeur non convertible pour " + collection + "." + champ + " : " + document._id);
    }
  }
}

function identiteNormalisee(profil) {
  return (profil.prenom + "." + profil.nom).normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Formule de haversine ; a et b sont des coordonnees [longitude, latitude].
function distanceVolOiseauKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Ecritures d'une meme ville (casse et espaces ignores), la plus frequente en premier.
function variantesVille() {
  return base.usagers.aggregate([
    { $match: { ville: { $type: "string" } } },
    { $group: {
      _id: { cle: { $toLower: { $trim: { input: "$ville" } } }, ecriture: "$ville" },
      usagers: { $sum: 1 }
    } },
    { $sort: { usagers: -1, "_id.ecriture": 1 } },
    { $group: { _id: "$_id.cle", ecritures: { $push: { ecriture: "$_id.ecriture", usagers: "$usagers" } } } },
    { $match: { "ecritures.1": { $exists: true } } }
  ]).toArray();
}

function groupesEmailEnDouble() {
  return base.usagers.aggregate([
    { $match: { email: { $type: "string" } } },
    { $group: {
      _id: "$email",
      profils: { $push: { id: "$_id", prenom: "$prenom", nom: "$nom" } },
      nombre: { $sum: 1 }
    } },
    { $match: { nombre: { $gt: 1 } } }
  ]).toArray();
}

// Reference renseignee mais absente de stations (null et champ absent ne sont pas concernes).
function arriveeInvalide() {
  return { "arrivee.station_id": { $nin: [...base.stations.distinct("_id"), null] } };
}

// ---------- Mesures affichees avant et apres le nettoyage ----------
const mesures = {
  "Capacites stockees en chaine": () => base.stations.countDocuments({ capacite: { $type: "string" } }),
  "Ages stockes en chaine": () => base.usagers.countDocuments({ age: { $type: "string" } }),
  "Ages absents (conserves)": () => base.usagers.countDocuments({ age: { $exists: false } }),
  "Usagers avec une variante d'ecriture de ville": () => variantesVille().reduce(
    (total, groupe) => total + groupe.ecritures.slice(1).reduce((s, e) => s + e.usagers, 0), 0),
  "Adresses e-mail en double": () => groupesEmailEnDouble().length,
  "Usagers sans e-mail": () => base.usagers.countDocuments({ email: { $exists: false } }),
  "Durees negatives": () => base.trajets.countDocuments({ duree_min: { $lt: 0 } }),
  "Distances egales a zero": () => base.trajets.countDocuments({ distance_km: 0 }),
  "Distances inconnues (null)": () => base.trajets.countDocuments({ distance_km: null }),
  "Arrivees vers une station inexistante": () => base.trajets.countDocuments(arriveeInvalide()),
  "Arrivees inconnues (null)": () => base.trajets.countDocuments({ "arrivee.station_id": null })
};
const avant = {};
for (const [libelle, mesure] of Object.entries(mesures)) avant[libelle] = mesure();

// ---------- Controles prealables : aucune ecriture si l'un echoue ----------
verifierEntiers("stations", "capacite", 1, 1000);
verifierEntiers("usagers", "age", 0, 120);

// E-mails : l'adresse est gardee par le seul profil dont le prenom et le nom correspondent.
const emailsARetirer = [];
for (const groupe of groupesEmailEnDouble()) {
  const local = groupe._id.split("@")[0].replace(/[0-9]+$/, "");
  const correspondants = groupe.profils.filter(profil => identiteNormalisee(profil) === local);
  if (groupe.nombre !== 2 || correspondants.length !== 1) {
    throw new Error("Impossible d'arbitrer automatiquement le groupe d'e-mail : " + groupe._id);
  }
  for (const profil of groupe.profils) {
    if (profil.id !== correspondants[0].id) emailsARetirer.push(profil.id);
  }
}

// Durees : une duree negative doit pouvoir etre recalculee a partir des dates.
const dureeNegative = { duree_min: { $lt: 0 } };
const dureeRecuperable = {
  ...dureeNegative,
  $expr: {
    $and: [
      { $gt: ["$arrivee.date", "$depart.date"] },
      { $eq: [
        { $mod: [{ $subtract: ["$arrivee.date", "$depart.date"] }, 60000] },
        0
      ] }
    ]
  }
};
if (base.trajets.countDocuments(dureeNegative) !== base.trajets.countDocuments(dureeRecuperable)) {
  throw new Error("Certaines durees negatives ne sont pas recuperables a partir des dates.");
}

// Distances : la formule doit reproduire exactement toutes les distances valides avant d'etre appliquee.
// Une position est inversee si sa "longitude" vaut la latitude de Lyon et inversement (ST117 dans
// la base brute) : pour ce calcul, elle est remise dans l'ordre en memoire, sans modifier la base.
const positions = {};
base.stations.find({ "position.coordinates": { $exists: true } }, { "position.coordinates": 1 }).forEach(s => {
  const [x, y] = s.position.coordinates;
  positions[s._id] = x >= 45 && x <= 46 && y >= 4 && y <= 5 ? [y, x] : [x, y];
});
const idsStations = Object.keys(positions);
function distanceEstimee(depart, arrivee) {
  return Math.round(COEFFICIENT_DETOUR * distanceVolOiseauKm(positions[depart], positions[arrivee]) * 100) / 100;
}
let distancesVerifiees = 0, ecarts = 0;
base.trajets.find({
  distance_km: { $gt: 0 },
  "depart.station_id": { $in: idsStations },
  "arrivee.station_id": { $in: idsStations },
  $expr: { $ne: ["$depart.station_id", "$arrivee.station_id"] }
}, { "depart.station_id": 1, "arrivee.station_id": 1, distance_km: 1 }).forEach(t => {
  distancesVerifiees++;
  if (distanceEstimee(t.depart.station_id, t.arrivee.station_id) !== t.distance_km) ecarts++;
});
if (distancesVerifiees === 0 || ecarts > 0) {
  throw new Error("La formule de distance ne reproduit pas les distances valides : " + ecarts + " ecarts.");
}
print("Formule de distance verifiee sur " + distancesVerifiees + " trajets valides : 0 ecart.");

// Distance nulle : recalculee entre deux stations connues et differentes ; inconnue sinon
// (trajet en boucle : le vol d'oiseau vaut 0 et ne dit rien de la distance parcourue).
// Une correction updateMany par paire de stations concernee.
const pairesDistanceNulle = base.trajets.aggregate([
  { $match: { distance_km: 0 } },
  { $group: { _id: { depart: "$depart.station_id", arrivee: "$arrivee.station_id" } } }
]).toArray().map(paire => paire._id);

// ---------- Corrections ----------
function afficher(libelle, resultat) {
  print(libelle + " : " + resultat.modifiedCount + " documents modifies");
}

afficher("Capacites converties en entier", base.stations.updateMany(
  { capacite: { $type: "string" } },
  [{ $set: { capacite: { $toInt: "$capacite" } } }]
));
afficher("Ages convertis en entier", base.usagers.updateMany(
  { age: { $type: "string" } },
  [{ $set: { age: { $toInt: "$age" } } }]
));
let villesModifiees = 0;
for (const groupe of variantesVille()) {
  const reference = groupe.ecritures[0].ecriture;
  const variantes = groupe.ecritures.slice(1).map(e => e.ecriture);
  print("Ville : " + JSON.stringify(variantes) + " -> " + JSON.stringify(reference));
  villesModifiees += base.usagers.updateMany(
    { ville: { $in: variantes } },
    { $set: { ville: reference } }
  ).modifiedCount;
}
print("Villes ramenees a l'ecriture la plus frequente : " + villesModifiees + " documents modifies");
afficher("E-mails retires des profils non correspondants", base.usagers.updateMany(
  { _id: { $in: emailsARetirer } },
  { $unset: { email: "" } }
));
afficher("Durees recalculees d'apres les dates", base.trajets.updateMany(
  dureeRecuperable,
  [{ $set: {
    duree_min: { $toInt: { $divide: [{ $subtract: ["$arrivee.date", "$depart.date"] }, 60000] } }
  } }]
));
let distancesModifiees = 0;
for (const { depart, arrivee } of pairesDistanceNulle) {
  const calculable = depart !== arrivee && idsStations.includes(depart) && idsStations.includes(arrivee);
  distancesModifiees += base.trajets.updateMany(
    { distance_km: 0, "depart.station_id": depart, "arrivee.station_id": arrivee },
    { $set: { distance_km: calculable ? distanceEstimee(depart, arrivee) : null } }
  ).modifiedCount;
}
print("Distances nulles recalculees ou marquees inconnues : " + distancesModifiees + " documents modifies");
afficher("Arrivees vers une station inexistante marquees inconnues", base.trajets.updateMany(
  arriveeInvalide(),
  { $set: { "arrivee.station_id": null } }
));

// ---------- Bilan ----------
print("\nControle avant -> apres :");
for (const [libelle, mesure] of Object.entries(mesures)) {
  print("  " + libelle + " : " + avant[libelle] + " -> " + mesure());
}
