// mongosh <adresse-du-serveur> --file partie4.js
// Necessite deux copies isolees : velocite apres partie 3 et velocite_brut avant nettoyage.
// Cree des index permanents ; ne pas relancer sur une base deja indexee par ce script.
const base = db.getSiblingDB("velocite");
const brut = db.getSiblingDB("velocite_brut");
const indexAttendus = {
  usagers: ["_id_"],
  trajets: ["_id_", "usager_id_1"],
  avis: ["_id_", "commentaire_text"],
  stations: ["_id_", "position_2dsphere"]
};
for (const [collection, noms] of Object.entries(indexAttendus)) {
  if (!base.getCollectionNames().includes(collection)) throw new Error("Collection manquante : " + collection);
  const existants = base[collection].getIndexes().map(i => i.name).sort();
  if (JSON.stringify(existants) !== JSON.stringify(noms.slice().sort())) {
    throw new Error("Etat initial des index inattendu pour " + collection + " : " + existants);
  }
}
if (!brut.getCollectionNames().includes("usagers")) throw new Error("Copie brute velocite_brut.usagers manquante");
if (brut.usagers.getIndexes().length !== 1) throw new Error("La copie brute comporte des index supplementaires");

function stages(plan, resultat = []) {
  if (Array.isArray(plan)) {
    for (const element of plan) stages(element, resultat);
  } else if (plan && typeof plan === "object") {
    if (typeof plan.stage === "string" && !resultat.includes(plan.stage)) resultat.push(plan.stage);
    for (const champ of ["queryPlan", "inputStage", "inputStages", "outerStage", "innerStage", "thenStage", "elseStage"]) {
      if (plan[champ]) stages(plan[champ], resultat);
    }
  }
  return resultat;
}

function mesure(recherche, hint) {
  let curseur = base[recherche.collection].find(recherche.filtre, recherche.projection);
  if (recherche.tri) curseur = curseur.sort(recherche.tri);
  if (recherche.saut) curseur = curseur.skip(recherche.saut);
  if (recherche.limite) curseur = curseur.limit(recherche.limite);
  if (hint) curseur = curseur.hint(hint);
  const documents = curseur.toArray();
  const explication = curseur.explain("executionStats");
  const e = explication.executionStats;
  const indexScan = trouverIXScan(e.executionStages);
  const ids = documents.map(d => d._id.toString()).sort();
  return {
    stats: {
      stages: stages(e.executionStages),
      indexUtilise: indexScan ? indexScan.indexName : null,
      totalKeysExamined: Number(e.totalKeysExamined),
      totalDocsExamined: Number(e.totalDocsExamined),
      nReturned: Number(e.nReturned),
      executionTimeMillis: Number(e.executionTimeMillis)
    },
    ids: ids,
    documents: documents
  };
}

const recherches = [
  {
    nom: "2.1b - moins de 25 ans et formule annuelle",
    collection: "usagers",
    filtre: { age: { $lt: 25 }, "abonnement.formule": "annuel" },
    projection: { prenom: 1, nom: 1, age: 1, "abonnement.formule": 1 },
    index: { "abonnement.formule": 1, age: 1 },
    nomIndex: "formule_age"
  },
  {
    nom: "2.1c - trajets electriques longs sous la pluie",
    collection: "trajets",
    filtre: { "velo.type": "electrique", duree_min: { $gt: 30 }, meteo: "pluie" },
    projection: { "velo.type": 1, "depart.date": 1, duree_min: 1, meteo: 1 },
    index: { "velo.type": 1, meteo: 1, duree_min: 1 },
    nomIndex: "velo_meteo_duree"
  },
  {
    nom: "2.1f - incidents de freins",
    collection: "trajets",
    filtre: { "incidents.type": "freins" },
    projection: { usager_id: 1, "depart.date": 1, incidents: 1 },
    index: { "incidents.type": 1 },
    nomIndex: "incidents_type"
  },
  {
    nom: "2.1h - troisieme page des avis a une etoile",
    collection: "avis",
    filtre: { note: 1 },
    projection: { station_id: 1, note: 1, commentaire: 1, date: 1 },
    tri: { date: -1, _id: 1 },
    saut: 40,
    limite: 20,
    index: { note: 1, date: -1, _id: 1 },
    nomIndex: "note_date_id"
  }
];

print("\n4.2 - Mesures avant index");
print("Taille initiale des index de trajets : " + base.trajets.totalIndexSize() + " octets");
const avant = recherches.map(r => mesure(r));
for (let i = 0; i < recherches.length; i++) {
  printjson({ requete: recherches[i].nom, avant: avant[i].stats });
}
print("\n4.2 - Mesures apres index");
for (let i = 0; i < recherches.length; i++) {
  const r = recherches[i];
  base[r.collection].createIndex(r.index, { name: r.nomIndex });
  const apres = mesure(r);
  if (apres.stats.indexUtilise !== r.nomIndex) {
    throw new Error("Index non choisi par le planificateur : " + r.nomIndex);
  }
  if (JSON.stringify(avant[i].ids) !== JSON.stringify(apres.ids)) {
    throw new Error("Resultats modifies par l'index : " + r.nom);
  }
  if (r.tri && EJSON.stringify(avant[i].documents) !== EJSON.stringify(apres.documents)) {
    throw new Error("Ordre ou contenu de la page modifie : " + r.nom);
  }
  printjson({ requete: r.nom, index: r.nomIndex, apres: apres.stats });
}

// 4.3 : memes filtre et tri ; seuls les hints et l'ordre des cles changent.
const rechercheESR = {
  collection: "trajets",
  filtre: { usager_id: "U00001", "velo.type": "electrique" },
  projection: { usager_id: 1, "velo.type": 1, "depart.date": 1 },
  tri: { "depart.date": -1 }
};
base.trajets.createIndex({ usager_id: 1, "velo.type": 1, "depart.date": -1 }, { name: "esr_egalites_date" });
base.trajets.createIndex({ "depart.date": -1, "velo.type": 1, usager_id: 1 }, { name: "date_avant_egalites" });
const bon = mesure(rechercheESR, "esr_egalites_date");
const mauvais = mesure(rechercheESR, "date_avant_egalites");
if (bon.ids.length === 0 || JSON.stringify(bon.ids) !== JSON.stringify(mauvais.ids)) {
  throw new Error("Resultats ESR differents ou absents");
}
for (const resultat of [bon, mauvais]) {
  for (let i = 1; i < resultat.documents.length; i++) {
    if (resultat.documents[i - 1].depart.date < resultat.documents[i].depart.date) {
      throw new Error("Tri ESR incorrect");
    }
  }
}
print("\n4.3 - Comparaison ESR pour U00001");
printjson({ index: "esr_egalites_date", stats: bon.stats });
printjson({ index: "date_avant_egalites", stats: mauvais.stats });

// 4.4 : seuls les echecs de cle dupliquee attendus sont interceptes.
function erreurDoublonAttendue(collection, nomIndex) {
  let erreur;
  try {
    collection.createIndex({ email: 1 }, { unique: true, name: nomIndex });
  } catch (e) {
    if (e.code !== 11000) throw e;
    erreur = e;
  }
  if (!erreur) throw new Error("Un echec de creation d'index unique etait attendu : " + nomIndex);
  print(nomIndex + " : echec attendu, code " + erreur.code);
}
print("\n4.4 - Index uniques et multicle");
const doublons = collection => collection.aggregate([
  { $match: { email: { $type: "string" } } },
  { $group: { _id: "$email", nombre: { $sum: 1 } } },
  { $match: { nombre: { $gt: 1 } } },
  { $count: "nombre" }
]).toArray();
const doublonsBrut = doublons(brut.usagers);
const doublonsPropres = doublons(base.usagers);
const emailsAbsents = base.usagers.countDocuments({ email: { $exists: false } });
if (!doublonsBrut.length || doublonsPropres.length || emailsAbsents < 2) {
  throw new Error("Les copies ne presentent pas les anomalies attendues pour le test d'unicite");
}
print("Adresses dupliquees dans la copie brute : " + doublonsBrut[0].nombre);
print("Adresses dupliquees apres nettoyage : 0 ; emails absents : " + emailsAbsents);
erreurDoublonAttendue(brut.usagers, "email_unique_brut");
erreurDoublonAttendue(base.usagers, "email_unique_sans_filtre");
base.usagers.createIndex(
  { email: 1 },
  { unique: true, name: "email_unique_string", partialFilterExpression: { email: { $type: "string" } } }
);
// Effet de l'index partiel : une adresse deja utilisee est refusee, plusieurs profils sans e-mail sont acceptes.
const idsTest44 = ["TEST_44_DOUBLON", "TEST_44_SANS_EMAIL_1", "TEST_44_SANS_EMAIL_2"];
if (base.usagers.countDocuments({ _id: { $in: idsTest44 } })) throw new Error("Identifiants de test 4.4 deja presents");
try {
  let codeRefus = null;
  try {
    base.usagers.insertOne({ _id: idsTest44[0], email: base.usagers.findOne({ email: { $type: "string" } }).email });
  } catch (e) {
    if (e.code !== 11000) throw e;
    codeRefus = e.code;
  }
  if (codeRefus !== 11000) throw new Error("L'adresse deja utilisee aurait du etre refusee");
  base.usagers.insertMany([{ _id: idsTest44[1] }, { _id: idsTest44[2] }]);
  print("email_unique_string : adresse deja utilisee refusee (code 11000) ; deux profils sans e-mail acceptes");
} finally {
  base.usagers.deleteMany({ _id: { $in: idsTest44 } });
}
base.usagers.createIndex({ badges: 1 }, { name: "badges_multicle" });
const planBadges = base.usagers.find({ badges: { $all: ["écolo", "lève-tôt"] } })
  .hint("badges_multicle").explain("executionStats");
function trouverIXScan(plan) {
  if (!plan || typeof plan !== "object") return null;
  if (plan.stage === "IXSCAN") return plan;
  for (const champ of ["queryPlan", "inputStage", "inputStages", "outerStage", "innerStage"]) {
    const enfant = plan[champ];
    if (Array.isArray(enfant)) {
      for (const element of enfant) {
        const trouve = trouverIXScan(element);
        if (trouve) return trouve;
      }
    } else {
      const trouve = trouverIXScan(enfant);
      if (trouve) return trouve;
    }
  }
  return null;
}
const scanBadges = trouverIXScan(planBadges.queryPlanner.winningPlan);
if (!scanBadges || !scanBadges.isMultiKey) throw new Error("L'index badges n'est pas multicle");
printjson({ index: "badges_multicle", isMultiKey: scanBadges.isMultiKey, multiKeyPaths: scanBadges.multiKeyPaths });
printjson({ index: "email_unique_string", definitions: base.usagers.getIndexes().find(i => i.name === "email_unique_string") });
print("Usagers sans email : " + base.usagers.countDocuments({ email: { $exists: false } }));

print("\n4.5 - Tailles des index de trajets");
printjson({ totalIndexSize: base.trajets.totalIndexSize(), indexSizes: base.trajets.stats().indexSizes });
