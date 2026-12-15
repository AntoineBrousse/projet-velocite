// Test 5.1 uniquement sur une instance isolee.
// Restaurer l'archive dans velocite_reference.avis avant la suppression.
// PARTIE5_ACTION=avant_supprimer supprime velocite.avis apres verification ;
// PARTIE5_ACTION=apres_restauration controle la collection restauree.
const base = db.getSiblingDB("velocite");
const reference = db.getSiblingDB("velocite_reference");
const action = process.env.PARTIE5_ACTION;
if (!["avant_supprimer", "apres_restauration"].includes(action)) {
  throw new Error("PARTIE5_ACTION doit valoir avant_supprimer ou apres_restauration");
}
if (!reference.getCollectionNames().includes("avis") || !base.getCollectionNames().includes("avis")) {
  throw new Error("Collection avis absente dans la base cible ou la reference");
}
const hashBase = base.runCommand({ dbHash: 1, collections: ["avis"] });
const hashReference = reference.runCommand({ dbHash: 1, collections: ["avis"] });
const compte = base.avis.countDocuments();
const compteReference = reference.avis.countDocuments();
const indexes = collection => collection.getIndexes().sort((a, b) => a.name.localeCompare(b.name));
if (hashBase.ok !== 1 || hashReference.ok !== 1 || compte !== 3000 || compteReference !== compte ||
    hashBase.collections.avis !== hashReference.collections.avis ||
    EJSON.stringify(indexes(base.avis)) !== EJSON.stringify(indexes(reference.avis))) {
  throw new Error("Avis ou index non conformes a la reference restauree");
}
print("Avis : " + compte + " documents ; contenu et index identiques a l'archive restauree.");
if (action === "avant_supprimer") {
  if (process.env.PARTIE5_CONFIRMER_SUPPRESSION !== "OUI") {
    throw new Error("Suppression non confirmee par PARTIE5_CONFIRMER_SUPPRESSION=OUI");
  }
  if (!base.avis.drop()) throw new Error("Suppression de avis impossible");
  if (base.getCollectionNames().includes("avis")) throw new Error("Collection avis encore presente");
  print("Apres suppression : collection absente, 0 document.");
} else {
  print("Apres restauration : 3000 avis, contenu et index verifies.");
}
