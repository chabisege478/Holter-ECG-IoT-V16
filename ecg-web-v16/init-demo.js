'use strict';
// Initialise uniquement une nouvelle base de test, sans historique ni données réelles.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const { initRoles } = require('./roles-v16');

const file = path.join(__dirname, 'ecg.db');
const device = process.argv[2] || 'holter-001-demo';
if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(device)) {
  console.error('Identifiant équipement TTN invalide.');
  process.exit(1);
}
if (['holter-002', 'holter-003'].includes(device)) {
  console.error('Identifiant déjà réservé aux profils virtuels.');
  process.exit(1);
}
try {
  const fd = fs.openSync(file, 'wx', 0o600);
  fs.closeSync(fd);
} catch (error) {
  console.error(error.code === 'EEXIST' ? 'ecg.db existe déjà : aucune modification.' : error.message);
  process.exit(1);
}

let db;
try {
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    BEGIN;
    CREATE TABLE utilisateurs (
      id INTEGER PRIMARY KEY, nom TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','patient')),
      email TEXT, device_id TEXT
    );
    CREATE TABLE patients (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, nom TEXT NOT NULL,
      prenom TEXT, date_naissance TEXT, utilisateur_id INTEGER UNIQUE REFERENCES utilisateurs(id)
    );
    CREATE TABLE medecins (
      id INTEGER PRIMARY KEY, utilisateur_id INTEGER NOT NULL UNIQUE REFERENCES utilisateurs(id)
    );
    CREATE TABLE medecin_patient (
      medecin_id INTEGER NOT NULL REFERENCES medecins(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id), PRIMARY KEY(medecin_id, patient_id)
    );
    CREATE TABLE equipements (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL UNIQUE,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      source TEXT NOT NULL CHECK(source IN ('prototype','fictif'))
    );
    CREATE TABLE configuration (
      patient_id INTEGER PRIMARY KEY REFERENCES patients(id), seuil_bas INTEGER NOT NULL DEFAULT 60,
      seuil_haut INTEGER NOT NULL DEFAULT 90, transmission_secondes INTEGER NOT NULL DEFAULT 120,
      CHECK(seuil_bas > 0 AND seuil_haut > seuil_bas)
    );
    CREATE TABLE mesures (
      id INTEGER PRIMARY KEY AUTOINCREMENT, bpm INTEGER NOT NULL, hrv INTEGER, etat INTEGER,
      statut TEXT, date TEXT NOT NULL, rssi REAL, snr REAL, seuil_bas INTEGER,
      seuil_haut INTEGER, version TEXT, patient_id INTEGER REFERENCES patients(id),
      equipement_id INTEGER REFERENCES equipements(id), provenance TEXT NOT NULL DEFAULT 'historique_test'
    );
    CREATE TABLE alertes (
      id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id),
      mesure_id INTEGER NOT NULL UNIQUE REFERENCES mesures(id),
      etat INTEGER NOT NULL CHECK(etat IN (1,2)), date TEXT NOT NULL
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT, mesure_id INTEGER NOT NULL UNIQUE REFERENCES mesures(id),
      device_id TEXT NOT NULL, etat INTEGER NOT NULL, date TEXT NOT NULL,
      statut TEXT NOT NULL, message_id TEXT, patient_id INTEGER REFERENCES patients(id),
      alerte_id INTEGER REFERENCES alertes(id)
    );
    CREATE INDEX idx_mesures_patient_date ON mesures(patient_id,date);
    CREATE INDEX idx_alertes_patient_date ON alertes(patient_id,date);
    CREATE INDEX idx_notifications_patient_date ON notifications(patient_id,date);
  `);
  initRoles(db);
  const credentials = [];
  const insertUser = db.prepare('INSERT INTO utilisateurs(nom,username,password_hash,role,device_id) VALUES (?,?,?,?,?)');
  function addUser(nom, login, role, equipment = null) {
    const password = crypto.randomBytes(18).toString('base64url');
    const id = Number(insertUser.run(nom, login, bcrypt.hashSync(password, 12), role, equipment).lastInsertRowid);
    credentials.push({ compte: login, mot_de_passe_initial: password });
    return id;
  }
  const doc = addUser('Medecin Demo','medecin','admin');
  const admin = addUser('Administration technique','admin','admin');
  db.prepare('INSERT INTO medecins(utilisateur_id) VALUES (?)').run(doc);
  db.prepare('INSERT INTO administrateurs_techniques(utilisateur_id) VALUES (?)').run(admin);
  const mid = db.prepare('SELECT id FROM medecins WHERE utilisateur_id=?').get(doc).id;
  const profiles = [
    ['PAT-001','Claire','Martin','patient001',device,'prototype'],
    ['PAT-002','Paul','Bernard','patient002','holter-002','fictif'],
    ['PAT-003','Michel','Dubois','patient003','holter-003','fictif']
  ];
  for (const [code, prenom, nom, login, equipment, source] of profiles) {
    const uid = addUser(prenom + ' ' + nom,login,'patient',equipment);
    const pid = Number(db.prepare('INSERT INTO patients(code,nom,prenom,utilisateur_id) VALUES (?,?,?,?)')
      .run(code,nom,prenom,uid).lastInsertRowid);
    db.prepare('INSERT INTO medecin_patient(medecin_id,patient_id) VALUES (?,?)').run(mid,pid);
    db.prepare('INSERT INTO equipements(device_id,patient_id,source) VALUES (?,?,?)').run(equipment,pid,source);
    db.prepare('INSERT INTO configuration(patient_id) VALUES (?)').run(pid);
  }
  if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Relations SQLite invalides.');
  db.exec('COMMIT');
  db.close();
  db = null;
  console.log('Base de démonstration créée (aucune donnée patient réelle).');
  console.log('Identifiants initiaux générés aléatoirement : à conserver localement, jamais dans Git.');
  console.table(credentials);
} catch (error) {
  if (db) {
    try { db.exec('ROLLBACK'); } catch {}
    try { db.close(); } catch {}
  }
  try { fs.unlinkSync(file); } catch {}
  console.error('Initialisation interrompue : ' + error.message);
  process.exitCode = 1;
}
