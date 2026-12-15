// Sur une instance isolee demarree avec --auth, sans utilisateur preexistant.
// Fournir PARTIE5_URI et les quatre mots de passe via l'environnement.
const uri = process.env.PARTIE5_URI;
const motsDePasse = {
  admin: process.env.PARTIE5_ADMIN_MDP,
  application: process.env.PARTIE5_APP_MDP,
  analyste: process.env.PARTIE5_ANALYSTE_MDP,
  sauvegarde: process.env.PARTIE5_SAUVEGARDE_MDP
};
if (!uri || Object.values(motsDePasse).some(mdp => !mdp)) {
  throw new Error("URI ou mots de passe temporaires manquants");
}
function refuse(libelle, operation) {
  try {
    const resultat = operation();
    if (resultat && resultat.ok === 0 && resultat.code === 13) {
      print(libelle + " : refuse (Unauthorized, code 13)");
      return;
    }
  } catch (e) {
    if (e.code !== 13) throw e;
    print(libelle + " : refuse (Unauthorized, code 13)");
    return;
  }
  throw new Error(libelle + " aurait du etre refuse");
}
function connexion(utilisateur, motDePasse, baseAuthentification) {
  const c = new Mongo(uri);
  if (!c.getDB(baseAuthentification).auth(utilisateur, motDePasse)) {
    throw new Error("Authentification impossible : " + utilisateur);
  }
  return c;
}

refuse("Lecture sans authentification", () => db.getSiblingDB("velocite").avis.findOne());
const admin = db.getSiblingDB("admin");
admin.createUser({
  user: "admin_velocite_test",
  pwd: motsDePasse.admin,
  roles: [{ role: "root", db: "admin" }]
});
if (!admin.auth("admin_velocite_test", motsDePasse.admin)) throw new Error("Authentification administrateur impossible");
const base = db.getSiblingDB("velocite");
base.createRole({
  role: "sauvegarde_velocite",
  privileges: [
    { resource: { db: "velocite", collection: "" }, actions: ["find", "listCollections", "listIndexes"] }
  ],
  roles: []
});
base.createUser({ user: "application", pwd: motsDePasse.application, roles: [{ role: "readWrite", db: "velocite" }] });
base.createUser({ user: "analyste", pwd: motsDePasse.analyste, roles: [{ role: "read", db: "velocite" }] });
base.createUser({ user: "sauvegarde", pwd: motsDePasse.sauvegarde, roles: [{ role: "sauvegarde_velocite", db: "velocite" }] });

const app = connexion("application", motsDePasse.application, "velocite");
const analyste = connexion("analyste", motsDePasse.analyste, "velocite");
const sauvegarde = connexion("sauvegarde", motsDePasse.sauvegarde, "velocite");
const id = "TEST_PARTIE5_DROITS";
if (base.avis.findOne({ _id: id })) throw new Error("Identifiant de test deja present");
try {
  if (!app.getDB("velocite").avis.findOne()) throw new Error("Lecture application impossible");
  app.getDB("velocite").avis.insertOne({ _id: id, commentaire: "Test temporaire" });
  if (!app.getDB("velocite").avis.findOne({ _id: id })) throw new Error("Ecriture application impossible");
  print("Application : lecture et insertion autorisees.");
  refuse("Application : administration des comptes", () => app.getDB("admin").runCommand({ usersInfo: 1 }));

  if (!analyste.getDB("velocite").avis.findOne()) throw new Error("Lecture analyste impossible");
  print("Analyste : lecture autorisee.");
  refuse("Analyste : insertion", () => analyste.getDB("velocite").avis.insertOne({ _id: "TEST_PARTIE5_INTERDIT_ANALYSTE" }));

  if (!sauvegarde.getDB("velocite").avis.findOne() ||
      !sauvegarde.getDB("velocite").getCollectionNames().includes("avis") ||
      !sauvegarde.getDB("velocite").avis.getIndexes().length) {
    throw new Error("Lecture de sauvegarde impossible");
  }
  print("Sauvegarde : lecture des donnees et metadonnees autorisee.");
  refuse("Sauvegarde : insertion", () => sauvegarde.getDB("velocite").avis.insertOne({ _id: "TEST_PARTIE5_INTERDIT_SAUVEGARDE" }));
  refuse("Sauvegarde : lecture d'une autre base", () => sauvegarde.getDB("velocite_reference").avis.findOne());
} finally {
  base.avis.deleteMany({ _id: { $in: [id, "TEST_PARTIE5_INTERDIT_ANALYSTE", "TEST_PARTIE5_INTERDIT_SAUVEGARDE"] } });
}
print("Fixtures supprimees ; aucun mot de passe n'est affiche.");
