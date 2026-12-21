'use strict';
function config(env){
 const enabled=env.ENABLE_TEST_EMAIL==='true';
 const port=Number(env.SMTP_PORT||465);
 const complete=!!(Number.isInteger(port)&&port>0&&port<=65535&&env.SMTP_HOST&&env.SMTP_USER&&env.SMTP_PASS&&env.PATIENT_EMAIL&&/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(env.PATIENT_EMAIL.trim()));
 return {enabled,complete};
}
function createNotifier(db,nodemailer,env){
 const {enabled,complete}=config(env);
 console.log('Notifications email (test PAT-001) : '+(!enabled?'desactivees':complete?'activees':'configuration SMTP/destinataire incomplete'));
 const mailer=enabled&&complete?nodemailer.createTransport({host:env.SMTP_HOST,port:Number(env.SMTP_PORT||465),secure:env.SMTP_SECURE==null?Number(env.SMTP_PORT||465)===465:env.SMTP_SECURE==='true',auth:{user:env.SMTP_USER,pass:env.SMTP_PASS},connectionTimeout:15000,socketTimeout:30000}):null;
 // Hard restriction: only a real uplink from the existing PAT-001 bench equipment; no synthetic profiles.
 const eligible=db.prepare(`SELECT 1 FROM mesures m JOIN patients p ON p.id=m.patient_id
 JOIN equipements e ON e.id=m.equipement_id AND e.patient_id=p.id
 JOIN alertes a ON a.mesure_id=m.id AND a.patient_id=p.id
 WHERE m.id=? AND p.code='PAT-001' AND NOT EXISTS (SELECT 1 FROM patients_archives pa WHERE pa.patient_id=p.id) AND e.source='prototype' AND e.device_id=? AND m.provenance='prototype_test' AND a.id=? AND a.etat=m.etat AND m.etat IN (1,2)`);
 const reserve=db.transaction(m=>{
  if(db.prepare("SELECT 1 FROM notifications WHERE patient_id=? AND etat=? AND statut IN ('en_cours','envoye') AND date>=?").get(m.patient_id,m.etat,new Date(Date.now()-900000).toISOString()))return null;
  const r=db.prepare("INSERT OR IGNORE INTO notifications(mesure_id,device_id,etat,date,statut,patient_id,alerte_id) VALUES (?,?,?,?,'en_cours',?,?)").run(m.id,m.device_id,m.etat,new Date().toISOString(),m.patient_id,m.alerte_id);
  return r.changes?r.lastInsertRowid:null;
 });
 return async function notify(m){
  if(![1,2].includes(m.etat)||!m.alerte_id||!eligible.get(m.id,m.device_id,m.alerte_id))return;
  if(!mailer){console.log('Alerte PAT-001 : email non envoye (activation/configuration manquante)');return;}
  let id;
  try {
   id=reserve(m);
   if(!id){console.log('Alerte PAT-001 : notification deja traitee ou temporisation de 15 minutes');return;}
   const type=m.etat===1?'Bradycardie':'Tachycardie';
   const info=await mailer.sendMail({from:env.SMTP_USER,to:env.PATIENT_EMAIL.trim(),subject:'Holter ECG IoT — '+type+' (test)',text:'Alerte de fréquence cardiaque — essai sur banc ECG.\n'+type+' : '+m.bpm+' BPM.\nRéception UTC : '+m.date+'.\nSignal de test ; ce message ne constitue pas un diagnostic médical.'});
   if(!info.accepted?.length)throw Error('Recipient rejected');
   db.prepare("UPDATE notifications SET statut='envoye',message_id=? WHERE id=?").run(info.messageId||null,id);
   console.log('Notification PAT-001 envoyee au destinataire de test.');
  }catch(e){
   if(id)db.prepare("UPDATE notifications SET statut='erreur' WHERE id=?").run(id);
   // No credential, recipient or health value in the error message.
   const code=typeof e.code==='string'&&/^[A-Z0-9_]{1,30}$/.test(e.code)?e.code:'SMTP';
   console.error('Echec notification PAT-001 : '+code);
  }
 };
}
module.exports={config,createNotifier};
