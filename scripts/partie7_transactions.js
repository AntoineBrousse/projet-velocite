// R2 — Transactions multi-documents : transfert de 10 euros entre deux usagers, puis annulation pour solde insuffisant.
// mongosh <adresse-du-replica-set> --file partie7_transactions.js
// Les transactions exigent un replica set (un seul membre suffit). Les deux usagers de test sont supprimés à la fin.
const session = db.getMongo().startSession();
const velocite = session.getDatabase("velocite");
const usagers = velocite.usagers;
const sourceId = "U_PARTIE7_SOURCE";
const destinationId = "U_PARTIE7_DEST";
const montant = 10;

usagers.deleteMany({ _id: { $in: [sourceId, destinationId] } });
usagers.insertMany([
  { _id: sourceId, porte_monnaie: 12 },
  { _id: destinationId, porte_monnaie: 3 }
]);

session.startTransaction();
try {
  const source = usagers.findOne({ _id: sourceId });
  if (source.porte_monnaie < montant) {
    throw new Error("SOLDE_INSUFFISANT");
  }
  usagers.updateOne({ _id: sourceId }, { $inc: { porte_monnaie: -montant } });
  usagers.updateOne({ _id: destinationId }, { $inc: { porte_monnaie: montant } });
  session.commitTransaction();
} catch (error) {
  session.abortTransaction();
  throw error;
}

printjson({
  r2: "Transfert validé dans une transaction",
  soldesAprèsTransfert: usagers
    .find({ _id: { $in: [sourceId, destinationId] } })
    .sort({ _id: 1 })
    .toArray()
});

usagers.updateOne({ _id: sourceId }, { $set: { porte_monnaie: 5 } });
session.startTransaction();
let annulationAttendue = false;
try {
  const source = usagers.findOne({ _id: sourceId });
  if (source.porte_monnaie < montant) {
    throw new Error("SOLDE_INSUFFISANT");
  }
  usagers.updateOne({ _id: sourceId }, { $inc: { porte_monnaie: -montant } });
  usagers.updateOne({ _id: destinationId }, { $inc: { porte_monnaie: montant } });
  session.commitTransaction();
} catch (error) {
  session.abortTransaction();
  if (error.message !== "SOLDE_INSUFFISANT") {
    throw error;
  }
  annulationAttendue = true;
}

if (!annulationAttendue) {
  throw new Error("Le transfert avec solde insuffisant aurait dû être annulé.");
}
const soldesAprèsAnnulation = usagers
  .find({ _id: { $in: [sourceId, destinationId] } })
  .sort({ _id: 1 })
  .toArray();
printjson({
  r2: "Transaction annulée pour solde insuffisant",
  soldesInchangés: soldesAprèsAnnulation
});

if (
  soldesAprèsAnnulation.find((usager) => usager._id === sourceId).porte_monnaie !== 5 ||
  soldesAprèsAnnulation.find((usager) => usager._id === destinationId).porte_monnaie !== 13
) {
  throw new Error("Les soldes ont changé après l'annulation.");
}

usagers.deleteMany({ _id: { $in: [sourceId, destinationId] } });
session.endSession();
