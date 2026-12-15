// Analyse en lecture seule : mongosh <adresse-du-serveur> --file partie2_analyse.js
const base = db.getSiblingDB("velocite");
for (const nom of ["stations", "usagers", "trajets"]) {
  if (!base.getCollectionNames().includes(nom)) {
    throw new Error("Collection manquante : " + nom);
  }
}

const profils = base.usagers.aggregate([
  { $match: { email: { $type: "string" } } },
  { $sort: { inscription: 1, _id: 1 } },
  { $group: {
    _id: "$email",
    nombre: { $sum: 1 },
    profils: { $push: {
      id: "$_id", prenom: "$prenom", nom: "$nom", age: "$age", ville: "$ville",
      inscription: "$inscription", formule: "$abonnement.formule"
    } }
  } },
  { $match: { nombre: { $gt: 1 } } },
  { $sort: { _id: 1 } }
]).toArray();
print("Profils partageant une adresse e-mail, tries par date d'inscription :");
printjson(profils);

function identiteNormalisee(profil) {
  return (profil.prenom + "." + profil.nom).normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
const correspondanceEmail = {
  aucun_profil: 0,
  un_profil: 0,
  plusieurs_profils: 0,
  profil_correspondant_plus_ancien: 0,
  profil_correspondant_plus_recent: 0
};
for (const groupe of profils) {
  const local = groupe._id.split("@")[0].replace(/[0-9]+$/, "");
  const correspondants = groupe.profils.filter(profil => identiteNormalisee(profil) === local);
  if (correspondants.length === 0) correspondanceEmail.aucun_profil++;
  else if (correspondants.length > 1) correspondanceEmail.plusieurs_profils++;
  else {
    correspondanceEmail.un_profil++;
    const dates = groupe.profils.map(profil => profil.inscription.getTime());
    const dateCorrespondante = correspondants[0].inscription.getTime();
    if (dateCorrespondante === Math.min(...dates) && dateCorrespondante < Math.max(...dates)) {
      correspondanceEmail.profil_correspondant_plus_ancien++;
    } else if (dateCorrespondante === Math.max(...dates) && dateCorrespondante > Math.min(...dates)) {
      correspondanceEmail.profil_correspondant_plus_recent++;
    }
  }
}
print("\nCorrespondance indicative entre identite et partie locale de l'e-mail :");
printjson(correspondanceEmail);

const incidentPresent = { $gt: [{ $size: { $ifNull: ["$incidents", []] } }, 0] };
const resume = [
  { $group: {
    _id: {
      meme_station: { $eq: ["$depart.station_id", "$arrivee.station_id"] },
      meme_instant: { $eq: ["$depart.date", "$arrivee.date"] },
      meme_jour_utc: {
        $eq: [
          { $dateTrunc: { date: "$depart.date", unit: "day", timezone: "UTC" } },
          { $dateTrunc: { date: "$arrivee.date", unit: "day", timezone: "UTC" } }
        ]
      },
      incident_present: incidentPresent
    },
    nombre: { $sum: 1 }
  } },
  { $sort: {
    "_id.meme_station": 1, "_id.meme_instant": 1,
    "_id.meme_jour_utc": 1, "_id.incident_present": 1
  } }
];
const incidents = [
  { $unwind: "$incidents" },
  { $group: { _id: "$incidents.type", nombre: { $sum: 1 } } },
  { $sort: { nombre: -1, _id: 1 } }
];
const distanceNulle = { $match: { distance_km: 0 } };
const arriveeOrpheline = [
  { $lookup: {
    from: "stations", localField: "arrivee.station_id", foreignField: "_id", as: "station_arrivee"
  } },
  { $match: { station_arrivee: { $size: 0 } } }
];

print("\nDistances nulles : regroupement par stations, dates et presence d'incident :");
printjson(base.trajets.aggregate([distanceNulle, ...resume]).toArray());
print("\nIncidents des trajets a distance nulle :");
printjson(base.trajets.aggregate([distanceNulle, ...incidents]).toArray());
print("\nDetails des trajets a distance nulle avec incident :");
printjson(base.trajets.find(
  { distance_km: 0, "incidents.0": { $exists: true } },
  { depart: 1, arrivee: 1, distance_km: 1, duree_min: 1, incidents: 1 }
).toArray());
print("\nArrivees orphelines : regroupement par stations, dates et presence d'incident :");
printjson(base.trajets.aggregate([...arriveeOrpheline, ...resume]).toArray());
print("\nIncidents des trajets a arrivee orpheline :");
printjson(base.trajets.aggregate([...arriveeOrpheline, ...incidents]).toArray());
print("\nDetails des trajets a arrivee orpheline avec incident :");
printjson(base.trajets.aggregate([
  ...arriveeOrpheline,
  { $match: { "incidents.0": { $exists: true } } },
  { $project: { depart: 1, arrivee: 1, distance_km: 1, duree_min: 1, incidents: 1 } }
]).toArray());
print("\nStations d'arrivee orphelines :");
printjson(base.trajets.aggregate([
  ...arriveeOrpheline,
  { $group: { _id: "$arrivee.station_id", nombre: { $sum: 1 } } },
  { $sort: { nombre: -1, _id: 1 } }
]).toArray());
print("\nTrajets cumulant distance nulle et arrivee orpheline :");
printjson(base.trajets.aggregate([
  ...arriveeOrpheline, distanceNulle, { $count: "nombre" }
]).toArray());

// ---------- Distances : lien entre distance_km et la position des stations ----------
// ST117 a des coordonnees inversees dans la base brute (voir audit) : on les remet dans l'ordre ici.
function distanceVolOiseauKm(a, b) { // formule de haversine, coordonnees [longitude, latitude]
  const R = 6371, rad = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const positions = {};
base.stations.find({ "position.coordinates": { $exists: true } }, { "position.coordinates": 1 }).forEach(s => {
  const [x, y] = s.position.coordinates;
  positions[s._id] = x >= 45 && x <= 46 && y >= 4 && y <= 5 ? [y, x] : [x, y];
});
const rapports = [];
let distancesTestees = 0, distancesReproduites = 0;
base.trajets.find({
  distance_km: { $gt: 0 },
  "depart.station_id": { $in: Object.keys(positions) },
  "arrivee.station_id": { $in: Object.keys(positions) },
  $expr: { $ne: ["$depart.station_id", "$arrivee.station_id"] }
}, { "depart.station_id": 1, "arrivee.station_id": 1, distance_km: 1 }).forEach(t => {
  const volOiseau = distanceVolOiseauKm(positions[t.depart.station_id], positions[t.arrivee.station_id]);
  distancesTestees++;
  if (volOiseau >= 1) rapports.push(t.distance_km / volOiseau);
  if (Math.round(1.3 * volOiseau * 100) / 100 === t.distance_km) distancesReproduites++;
});
rapports.sort((a, b) => a - b);
print("\nRapport distance_km / distance a vol d'oiseau (trajets entre deux stations distantes d'au moins 1 km) :");
printjson({
  trajets: rapports.length,
  minimum: rapports[0],
  mediane: rapports[Math.floor(rapports.length / 2)],
  maximum: rapports[rapports.length - 1]
});
print("Formule arrondi(1,3 x vol d'oiseau, 0,01 km) : " + distancesReproduites +
  " distances reproduites exactement sur " + distancesTestees + " trajets valides");

// Controle independant : les durees n'entrent pas dans le calcul des distances recalculees.
// Si ces distances sont justes, elles donnent les memes vitesses que les trajets normaux.
const vitesses = { normaux: { electrique: [], mecanique: [] }, recalcules: { electrique: [], mecanique: [] } };
base.trajets.find({
  "depart.station_id": { $in: Object.keys(positions) },
  "arrivee.station_id": { $in: Object.keys(positions) },
  $expr: { $ne: ["$depart.station_id", "$arrivee.station_id"] }
}, { "depart.station_id": 1, "arrivee.station_id": 1, distance_km: 1, duree_min: 1, "velo.type": 1 }).forEach(t => {
  const heures = Math.abs(t.duree_min) / 60; // valeur absolue : les durees negatives sont corrigees au nettoyage
  if (t.distance_km > 0) {
    vitesses.normaux[t.velo.type].push(t.distance_km / heures);
  } else if (t.distance_km === 0) {
    const volOiseau = distanceVolOiseauKm(positions[t.depart.station_id], positions[t.arrivee.station_id]);
    vitesses.recalcules[t.velo.type].push(Math.round(1.3 * volOiseau * 100) / 100 / heures);
  }
});
function resumeVitesses(valeurs) {
  const tri = valeurs.slice().sort((a, b) => a - b);
  const quantile = p => Math.round(tri[Math.floor(p * (tri.length - 1))] * 100) / 100;
  return { trajets: tri.length, minimum: quantile(0), mediane: quantile(0.5), maximum: quantile(1) };
}
print("\nVitesses en km/h (distance / duree) des trajets entre deux stations differentes :");
for (const type of ["electrique", "mecanique"]) {
  printjson({
    velo: type,
    trajets_normaux: resumeVitesses(vitesses.normaux[type]),
    distances_recalculees: resumeVitesses(vitesses.recalcules[type])
  });
}

print("\nTrajets en boucle (depart = arrivee) : distance nulle ou non :");
printjson(base.trajets.aggregate([
  { $match: { $expr: { $eq: ["$depart.station_id", "$arrivee.station_id"] } } },
  { $group: {
    _id: { distance_zero: { $eq: ["$distance_km", 0] } },
    trajets: { $sum: 1 },
    distance_min_km: { $min: "$distance_km" },
    distance_max_km: { $max: "$distance_km" }
  } },
  { $sort: { "_id.distance_zero": 1 } }
]).toArray());
print("Durees (valeur absolue, en minutes) des trajets en boucle a distance nulle :");
printjson(base.trajets.find(
  { distance_km: 0, $expr: { $eq: ["$depart.station_id", "$arrivee.station_id"] } },
  { _id: 0, duree_min: 1 }
).toArray().map(t => Math.abs(t.duree_min)));
