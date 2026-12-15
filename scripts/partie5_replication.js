// Executer sur des mongod locaux isoles, sans authentification, sur 29091-29093.
// PARTIE5_REPL_ACTION : init, statut, ecrire, verifier ou nettoyer.
// Pour ecrire/verifier/nettoyer, fournir PARTIE5_TEST_ID et PARTIE5_NB_TRAJETS.
// Pour verifier, fournir aussi PARTIE5_ANCIEN_PORT.
const action = process.env.PARTIE5_REPL_ACTION;
const membres = ["127.0.0.1:29091", "127.0.0.1:29092", "127.0.0.1:29093"];
const testId = process.env.PARTIE5_TEST_ID;
const nombre = Number(process.env.PARTIE5_NB_TRAJETS);
if (action === "init") {
  const resultat = rs.initiate({
    _id: "rsVelocite",
    members: membres.map((host, i) => ({ _id: i, host: host }))
  });
  if (resultat.ok !== 1) throw new Error("Initialisation impossible : " + EJSON.stringify(resultat));
  print("Replica set initialise : " + membres.join(", "));
} else if (action === "statut") {
  const statut = rs.status();
  printjson({
    date: new Date(),
    membres: statut.members.map(m => ({ nom: m.name, etat: m.stateStr, optimeDate: m.optimeDate }))
  });
} else if (action === "ecrire") {
  if (!testId || !Number.isInteger(nombre) || nombre <= 0) throw new Error("Identifiant ou nombre de trajets invalide");
  const base = db.getSiblingDB("velocite");
  if (base.trajets.countDocuments({ test_replication: testId })) throw new Error("Identifiant de test deja utilise");
  for (let sequence = 1; sequence <= nombre; sequence++) {
    const id = new ObjectId();
    const depart = new Date();
    const trajet = {
      _id: id, usager_id: "U00001", velo: { id: "V_TEST", type: "mecanique" },
      depart: { station_id: "ST001", date: depart },
      arrivee: { station_id: "ST002", date: new Date(depart.getTime() + 180000) },
      duree_min: 3, distance_km: 1, prix: 0, meteo: "soleil",
      test_replication: testId, sequence_test: sequence
    };
    let ecrit = false;
    for (let tentative = 1; tentative <= 12 && !ecrit; tentative++) {
      try {
        base.trajets.updateOne({ _id: id }, { $setOnInsert: trajet }, { upsert: true, writeConcern: { w: "majority", wtimeout: 5000 } });
        ecrit = true;
        print(new Date().toISOString() + " trajet " + sequence + " confirme en majorite");
      } catch (e) {
        const codesTransitoires = [6, 7, 64, 89, 91, 189, 262, 9001, 10107, 11600, 11602, 13435, 13436];
        const nomsTransitoires = ["MongoNetworkError", "MongoServerSelectionError", "MongoNetworkTimeoutError", "MongoWriteConcernError"];
        if (!codesTransitoires.includes(e.code) && !nomsTransitoires.includes(e.name)) throw e;
        print(new Date().toISOString() + " trajet " + sequence + " attente, tentative " + tentative + " : " + e.name + " code " + e.code);
        sleep(1000);
      }
    }
    if (!ecrit) throw new Error("Ecriture non confirmee apres nouvelles tentatives : " + sequence);
    sleep(1000);
  }
  print("Toutes les ecritures ont ete confirmees.");
} else if (action === "verifier") {
  const ancienPort = process.env.PARTIE5_ANCIEN_PORT;
  if (!testId || !Number.isInteger(nombre) || nombre <= 0 || !["29091", "29092", "29093"].includes(ancienPort)) {
    throw new Error("Parametres de verification invalides");
  }
  const statut = rs.status();
  const ancien = statut.members.find(m => m.name === "127.0.0.1:" + ancienPort);
  if (!ancien || ancien.stateStr !== "SECONDARY") throw new Error("Ancien primaire non revenu en secondaire");
  let idsAttendus;
  for (const host of membres) {
    const connection = new Mongo("mongodb://" + host + "/?directConnection=true&readPreference=secondaryPreferred");
    const trajets = connection.getDB("velocite").trajets.find(
      { test_replication: testId }, { _id: 1, sequence_test: 1 }
    ).sort({ sequence_test: 1 }).toArray();
    if (trajets.length !== nombre || trajets.some((t, i) => t.sequence_test !== i + 1)) {
      throw new Error("Trajets de test incomplets sur " + host + " : " + trajets.length);
    }
    const ids = trajets.map(t => t._id.toString()).join(",");
    if (idsAttendus && idsAttendus !== ids) throw new Error("Identifiants differents sur " + host);
    idsAttendus = ids;
    print(host + " : " + trajets.length + " trajets de test identiques");
  }
  print("Ancien primaire " + ancienPort + " revenu SECONDARY ; rattrapage verifie.");
} else if (action === "nettoyer") {
  if (!testId || !Number.isInteger(nombre) || nombre <= 0) throw new Error("Identifiant ou nombre de trajets invalide");
  const collection = db.getSiblingDB("velocite").trajets;
  if (collection.countDocuments({ test_replication: testId }) !== nombre) throw new Error("Nombre de trajets de test inattendu");
  const resultat = collection.deleteMany({ test_replication: testId }, { writeConcern: { w: "majority", wtimeout: 5000 } });
  if (resultat.deletedCount !== nombre) throw new Error("Suppression des trajets de test incomplete");
  print(nombre + " trajets de test supprimes avec confirmation majoritaire.");
} else {
  throw new Error("PARTIE5_REPL_ACTION inconnu");
}
