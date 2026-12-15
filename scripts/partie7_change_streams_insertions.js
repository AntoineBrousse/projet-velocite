// R4 — Insertions de démonstration, à lancer pendant que partie7_change_streams.js tourne :
// mongosh <adresse-du-replica-set> --file partie7_change_streams_insertions.js
// Trois trajets sont insérés à deux secondes d'intervalle ; seuls les deux trajets avec
// incident doivent apparaître dans le terminal de surveillance. Ils sont supprimés à la fin.
const trajets = db.getSiblingDB("velocite").trajets;
const marque = "demonstration_r4";

function trajet(type, minutes, incident) {
  const depart = new Date();
  const document = {
    usager_id: "U00042",
    velo: { id: "V0901", type: type },
    depart: { station_id: "ST023", date: depart },
    arrivee: { station_id: "ST093", date: new Date(depart.getTime() + minutes * 60000) },
    duree_min: minutes,
    distance_km: 4.2,
    prix: 0.5,
    meteo: "soleil",
    demonstration: marque
  };
  if (incident) {
    document.incidents = [{ type: incident, signale_a: new Date(depart.getTime() + 60000) }];
  }
  return document;
}

const essais = [
  ["sans incident", trajet("mecanique", 18)],
  ["incident crevaison", trajet("electrique", 14, "crevaison")],
  ["incident freins", trajet("mecanique", 21, "freins")]
];
try {
  for (const [libelle, document] of essais) {
    const resultat = trajets.insertOne(document);
    print("Inséré (" + libelle + ") : " + resultat.insertedId);
    sleep(2000);
  }
} finally {
  print("Trajets de démonstration supprimés : " + trajets.deleteMany({ demonstration: marque }).deletedCount);
}
