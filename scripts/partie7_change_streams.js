// R4 — Change streams : affiche en temps réel chaque nouveau trajet qui signale un incident.
// Terminal 1 : mongosh <adresse-du-replica-set> --file partie7_change_streams.js
// Terminal 2 : mongosh <adresse-du-replica-set> --file partie7_change_streams_insertions.js
// Arrêt : Ctrl+C. Les change streams exigent un replica set (un seul membre suffit).
if (!db.hello().setName) {
  throw new Error("Ce serveur n'est pas membre d'un replica set : les change streams y sont indisponibles.");
}

const velocite = db.getSiblingDB("velocite");
const flux = velocite.trajets.watch([
  // Seules les insertions dont le tableau incidents a au moins un élément sont transmises.
  { $match: { operationType: "insert", "fullDocument.incidents.0": { $exists: true } } },
  { $project: {
    "fullDocument._id": 1,
    "fullDocument.usager_id": 1,
    "fullDocument.velo.type": 1,
    "fullDocument.depart.station_id": 1,
    "fullDocument.incidents": 1
  } }
]);

print("Surveillance de velocite.trajets : nouveaux trajets avec incident (Ctrl+C pour arrêter)");
while (!flux.isClosed()) {
  const evenement = flux.tryNext();
  if (evenement === null) continue; // aucun événement pendant l'attente du serveur : on réessaie
  const trajet = evenement.fullDocument;
  print(new Date().toISOString() + " | trajet " + trajet._id +
    " | usager " + trajet.usager_id +
    " | vélo " + trajet.velo.type +
    " | départ " + trajet.depart.station_id +
    " | incidents : " + trajet.incidents.map(incident => incident.type).join(", "));
}
