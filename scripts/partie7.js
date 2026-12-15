const velocite = db.getSiblingDB("velocite");

// R1 — Validation de schéma
const regleTrajet = {
  $jsonSchema: {
    bsonType: "object",
    required: ["usager_id", "duree_min"],
    properties: {
      usager_id: { bsonType: "string" },
      duree_min: { bsonType: "int", minimum: 0 }
    }
  }
};
function verifierCommande(resultat) {
  if (resultat.ok !== 1) {
    throw new Error("Échec d'une commande MongoDB : " + tojson(resultat));
  }
}

const demonstrationLegacy = velocite.getCollection("trajets_validation_demo");
demonstrationLegacy.drop();
demonstrationLegacy.insertOne({ _id: "trajet_ancien_invalide", duree_min: -1 });
verifierCommande(velocite.runCommand({
  collMod: "trajets_validation_demo",
  validator: regleTrajet,
  validationLevel: "strict",
  validationAction: "error"
}));
printjson({
  r1: "Document invalide préexistant conservé après activation du validateur",
  documentsInvalidesPreexistants: demonstrationLegacy.countDocuments({})
});

verifierCommande(velocite.runCommand({
  collMod: "trajets",
  validator: regleTrajet,
  validationLevel: "strict",
  validationAction: "error"
}));
printjson({
  r1: "Validateur strict installé sur trajets",
  trajetsExistants: velocite.trajets.countDocuments({}),
  trajetsSansUsager: velocite.trajets.countDocuments({ usager_id: { $exists: false } }),
  dureesNegatives: velocite.trajets.countDocuments({ duree_min: { $lt: 0 } })
});

function verifierRejet(label, document) {
  try {
    velocite.trajets.insertOne(document);
  } catch (error) {
    if (error.code !== 121) {
      throw error;
    }
    print("R1 : insertion rejetée comme prévu (" + label + ", code 121).");
    return;
  }
  throw new Error("Le validateur aurait dû rejeter le document : " + label);
}

verifierRejet("usager_id absent", {
  _id: "trajet_partie7_sans_usager",
  duree_min: 5
});
verifierRejet("durée négative", {
  _id: "trajet_partie7_duree_negative",
  usager_id: "U00001",
  duree_min: -5
});
demonstrationLegacy.drop();

// R3 — Départs quotidiens et moyenne mobile sur sept jours calendaires
const stationChoisie = "ST001";
const pipelineFenetre = [
  {
    $match: {
      "depart.station_id": stationChoisie,
      "depart.date": { $type: "date" }
    }
  },
  {
    $group: {
      _id: {
        $dateTrunc: {
          date: "$depart.date",
          unit: "day",
          timezone: "UTC"
        }
      },
      station_id: { $first: "$depart.station_id" },
      departs: { $sum: 1 }
    }
  },
  {
    $project: {
      _id: 0,
      station_id: 1,
      jour: "$_id",
      departs: 1
    }
  },
  {
    $densify: {
      field: "jour",
      partitionByFields: ["station_id"],
      range: {
        step: 1,
        unit: "day",
        bounds: "full"
      }
    }
  },
  {
    $fill: {
      partitionByFields: ["station_id"],
      sortBy: { jour: 1 },
      output: { departs: { value: 0 } }
    }
  },
  {
    $setWindowFields: {
      partitionBy: "$station_id",
      sortBy: { jour: 1 },
      output: {
        moyenneMobile7J: {
          $avg: "$departs",
          window: { documents: [-6, "current"] }
        }
      }
    }
  },
  { $sort: { jour: 1 } }
];

const resultatsFenetre = velocite.trajets.aggregate(pipelineFenetre).toArray();
if (resultatsFenetre.length === 0) {
  throw new Error("Aucun départ trouvé pour " + stationChoisie);
}
printjson({
  r3: "Départs et moyenne mobile sur sept jours",
  station: stationChoisie,
  joursCalculés: resultatsFenetre.length,
  joursSansDépart: resultatsFenetre.filter((jour) => jour.departs === 0).length,
  premiersJoursAvecFenêtreComplète: resultatsFenetre.slice(6, 13)
});
