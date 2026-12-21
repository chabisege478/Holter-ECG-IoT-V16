'use strict';
function initRoles(db){
 db.exec(`CREATE TABLE IF NOT EXISTS administrateurs_techniques (
     utilisateur_id INTEGER PRIMARY KEY REFERENCES utilisateurs(id)
 );
 CREATE TABLE IF NOT EXISTS patients_archives (
     patient_id INTEGER PRIMARY KEY REFERENCES patients(id),
     date TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS journal_administration (
     id INTEGER PRIMARY KEY, acteur_id INTEGER NOT NULL REFERENCES utilisateurs(id),
     action TEXT NOT NULL, objet TEXT NOT NULL, date TEXT NOT NULL
 );`);
}
function roleQuery(db){
 return db.prepare(`SELECT u.id,u.username,u.nom,
 CASE WHEN a.utilisateur_id IS NOT NULL AND u.role='admin' THEN 'administrateur'
      WHEN u.role='admin' AND d.id IS NOT NULL THEN 'admin'
      WHEN u.role='patient' AND p.id IS NOT NULL AND pa.patient_id IS NULL THEN 'patient'
      ELSE 'inactif' END AS role
 FROM utilisateurs u LEFT JOIN administrateurs_techniques a ON a.utilisateur_id=u.id
 LEFT JOIN medecins d ON d.utilisateur_id=u.id LEFT JOIN patients p ON p.utilisateur_id=u.id
 LEFT JOIN patients_archives pa ON pa.patient_id=p.id
 WHERE u.id=?`);
}
module.exports={initRoles,roleQuery};
