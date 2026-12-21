'use strict';
const path = require('path');
const Database = require('better-sqlite3');
if (!['ecg-web-v15','ecg-web-v16'].includes(path.basename(process.cwd()).toLowerCase())) throw Error('Executer depuis ecg-web-v16 (ou ecg-web-v15)');
const db = new Database('ecg.db', {fileMustExist:true});
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
require('./roles-v16').initRoles(db);
const archived=db.prepare('SELECT 1 FROM patients p JOIN patients_archives pa ON pa.patient_id=p.id WHERE p.code=?');
const lookup = db.prepare(`SELECT p.id AS patient_id,p.code,e.id AS equipement_id,e.device_id,c.seuil_bas,c.seuil_haut FROM patients p JOIN equipements e ON e.patient_id=p.id JOIN configuration c ON c.patient_id=p.id WHERE p.code=? AND e.device_id=? AND e.source='fictif'`);
const insert = db.prepare(`INSERT INTO mesures(bpm,hrv,etat,statut,date,rssi,snr,seuil_bas,seuil_haut,version,patient_id,equipement_id,provenance) VALUES (?,NULL,?,?,?,NULL,NULL,?,?,'V15-TEST',?,?,'fictif')`);
const alert = db.prepare('INSERT INTO alertes(patient_id,mesure_id,etat,date) VALUES (?,?,?,?)');
const recent = db.prepare("SELECT 1 FROM notifications WHERE patient_id=? AND etat=? AND statut='TEST_NON_ENVOYE' AND date>=? LIMIT 1");
const notification = db.prepare("INSERT INTO notifications(mesure_id,device_id,etat,date,statut,patient_id,alerte_id) VALUES (?,?,?,?,'TEST_NON_ENVOYE',?,?)");
const profiles = [['PAT-002','holter-002',[72,105,108,78,52,49,76,69]],['PAT-003','holter-003',[76,110,115,78,48,45,73,120]]];
let tick=0;
const generate=db.transaction(()=>{
 const now=new Date(); const date=now.toISOString(); const cutoff=new Date(now.getTime()-900000).toISOString();
 const rows=[];
 for(const [code,device,values] of profiles){
  if(archived.get(code))continue;
  const p=lookup.get(code,device); if(!p) throw Error('Equipement fictif introuvable : '+code);
  const bpm=values[tick%values.length]; const etat=bpm<p.seuil_bas?1:bpm>p.seuil_haut?2:0;
  const statut=etat===1?'Frequence basse':etat===2?'Frequence elevee':'Dans les seuils';
  const id=insert.run(bpm,etat,statut,date,p.seuil_bas,p.seuil_haut,p.patient_id,p.equipement_id).lastInsertRowid;
  if(etat){const a=alert.run(p.patient_id,id,etat,date).lastInsertRowid; if(!recent.get(p.patient_id,etat,cutoff)) notification.run(id,device,etat,date,p.patient_id,a);}
  rows.push({patient:code,bpm,etat,date,source:'fictif'});
 }
 return rows;
});
function run(){console.table(generate());tick++;}
let timer;
function stop(){clearInterval(timer);db.close();console.log('Generateur arrete');}
try {run();timer=setInterval(()=>{try{run();}catch(e){console.error(e.message);stop();process.exitCode=1;}},120000);console.log('Generation toutes les 120 secondes. Ctrl+C pour arreter. Aucun email reel.');process.once('SIGINT',stop);process.once('SIGTERM',stop);} catch(e){console.error(e.message);stop();process.exitCode=1;}
