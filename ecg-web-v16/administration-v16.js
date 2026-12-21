'use strict';
const {config}=require('./notifications-v16');
module.exports=function({app,db,bcrypt,crypto,user,deny,page}){
 const technical=(req,res,next)=>user(req)?.role==='administrateur'?next():deny(res);
 const sameOrigin=(req,res,next)=>req.get('origin')===`http://${req.get('host')}`?next():deny(res);
 const problem=(res,message,status=400)=>res.status(status).json({erreur:message});
 const id=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):null;
 const str=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():null;
 const username=v=>typeof v==='string'&&/^[a-zA-Z0-9_.-]{3,48}$/.test(v)?v:null;
 const log=(req,action,objet)=>db.prepare('INSERT INTO journal_administration(acteur_id,action,objet,date) VALUES (?,?,?,?)').run(user(req).id,action,objet,new Date().toISOString());
 const pt=db.prepare('SELECT id,code,nom,prenom,utilisateur_id FROM patients WHERE id=? AND NOT EXISTS (SELECT 1 FROM patients_archives pa WHERE pa.patient_id=patients.id)');
 const dossier=db.prepare('SELECT p.id,p.code,p.nom,p.prenom,p.utilisateur_id,pa.date AS archive_date FROM patients p LEFT JOIN patients_archives pa ON pa.patient_id=p.id WHERE p.id=?');
 const med=db.prepare('SELECT d.id,d.utilisateur_id FROM medecins d LEFT JOIN administrateurs_techniques a ON a.utilisateur_id=d.utilisateur_id WHERE d.id=? AND a.utilisateur_id IS NULL');
 app.get('/administration',(req,res)=>user(req)?.role==='administrateur'?page(res,'administration.html'):res.redirect('/login'));
 app.get('/administration.css',technical,(req,res)=>page(res,'administration.css'));
 app.get('/administration.js',technical,(req,res)=>page(res,'administration.js'));
 app.get('/api/administration/overview',technical,(req,res)=>{
  const patients=db.prepare('SELECT p.id,p.code,p.nom,p.prenom,p.utilisateur_id,u.username FROM patients p LEFT JOIN utilisateurs u ON u.id=p.utilisateur_id WHERE NOT EXISTS (SELECT 1 FROM patients_archives pa WHERE pa.patient_id=p.id) ORDER BY p.code').all();
  const archives=db.prepare('SELECT p.id,p.code,p.nom,p.prenom,u.username,pa.date AS archive_date FROM patients_archives pa JOIN patients p ON p.id=pa.patient_id LEFT JOIN utilisateurs u ON u.id=p.utilisateur_id ORDER BY pa.date DESC,p.code').all();
  const medecins=db.prepare('SELECT d.id,u.nom,u.username FROM medecins d JOIN utilisateurs u ON u.id=d.utilisateur_id LEFT JOIN administrateurs_techniques a ON a.utilisateur_id=u.id WHERE a.utilisateur_id IS NULL ORDER BY u.nom').all();
  const comptes=db.prepare(`SELECT u.id,u.nom,u.username,CASE WHEN a.utilisateur_id IS NOT NULL THEN 'Administrateur' WHEN d.id IS NOT NULL THEN 'Médecin' WHEN p.id IS NOT NULL AND pa.patient_id IS NOT NULL THEN 'Patient archivé' WHEN p.id IS NOT NULL THEN 'Patient' ELSE 'Non associé' END AS role
    FROM utilisateurs u LEFT JOIN administrateurs_techniques a ON a.utilisateur_id=u.id LEFT JOIN medecins d ON d.utilisateur_id=u.id LEFT JOIN patients p ON p.utilisateur_id=u.id LEFT JOIN patients_archives pa ON pa.patient_id=p.id ORDER BY u.id`).all();
  const equipements=db.prepare(`SELECT e.id,e.device_id,e.source,e.patient_id,p.code,
    (SELECT MAX(date) FROM mesures WHERE equipement_id=e.id) AS derniere_reception
    FROM equipements e JOIN patients p ON p.id=e.patient_id WHERE NOT EXISTS (SELECT 1 FROM patients_archives pa WHERE pa.patient_id=p.id) ORDER BY e.id`).all();
  const affectations=db.prepare('SELECT mp.medecin_id,mp.patient_id FROM medecin_patient mp WHERE NOT EXISTS (SELECT 1 FROM patients_archives pa WHERE pa.patient_id=mp.patient_id) ORDER BY mp.medecin_id,mp.patient_id').all();
  const journal=db.prepare('SELECT j.date,j.action,j.objet,u.username FROM journal_administration j JOIN utilisateurs u ON u.id=j.acteur_id ORDER BY j.id DESC LIMIT 50').all();
  const mail=config(process.env);
  res.json({patients,archives,medecins,comptes,equipements,affectations,journal,mail,mqttConfigure:!!(process.env.MQTT_HOST&&process.env.MQTT_USERNAME&&process.env.MQTT_PASSWORD)});
 });
 app.post('/api/administration/patients',technical,sameOrigin,(req,res)=>{
  const code=str(req.body?.code,24),nom=str(req.body?.nom,100),prenom=str(req.body?.prenom,100);
  if(!code||!/^PAT-[A-Z0-9]{3,16}$/.test(code)||!nom||!prenom)return problem(res,'Code PAT-xxx, nom et prénom requis.');
  if(db.prepare('SELECT 1 FROM patients WHERE code=?').get(code))return problem(res,'Ce code existe déjà.',409);
  db.transaction(()=>{const patientId=db.prepare('INSERT INTO patients(code,nom,prenom) VALUES (?,?,?)').run(code,nom,prenom).lastInsertRowid;db.prepare('INSERT INTO configuration(patient_id) VALUES (?)').run(patientId);log(req,'Création dossier',code);})();
  res.status(201).json({ok:true});
 });
 app.post('/api/administration/patients/statut',technical,sameOrigin,(req,res)=>{
  const pid=id(req.body?.patient_id),action=req.body?.action;
  if(!pid||!['archiver','restaurer'].includes(action))return problem(res,'Patient et action valides requis.');
  const result=db.transaction(()=>{
   const p=dossier.get(pid);if(!p)return {status:404,message:'Patient introuvable.'};
   const archiver=action==='archiver';
   if(archiver&&p.archive_date!==null)return {status:409,message:'Patient déjà archivé.'};
   if(!archiver&&p.archive_date===null)return {status:409,message:'Patient déjà actif.'};
   if(archiver)db.prepare('INSERT INTO patients_archives(patient_id,date) VALUES (?,?)').run(pid,new Date().toISOString());
   else db.prepare('DELETE FROM patients_archives WHERE patient_id=?').run(pid);
   log(req,archiver?'Archivage patient':'Restauration patient',p.code);
   return {ok:true};
  })();
  if(!result.ok)return problem(res,result.message,result.status);
  res.json({ok:true});
 });
 app.post('/api/administration/comptes',technical,sameOrigin,(req,res)=>{
  const role=req.body?.role,login=username(req.body?.username);
  if(!['medecin','patient'].includes(role)||!login)return problem(res,'Identifiant (3 à 48 caractères) et rôle valides requis.');
  if(db.prepare('SELECT 1 FROM utilisateurs WHERE username=?').get(login))return problem(res,'Identifiant déjà utilisé.',409);
  const p=role==='patient'?pt.get(id(req.body?.patient_id)):null;
  if(role==='patient'&&(!p||p.utilisateur_id!==null))return problem(res,'Sélectionnez un patient sans compte.',409);
  const nom=role==='patient'?[p.prenom,p.nom].filter(Boolean).join(' '):str(req.body?.nom,100);
  if(!nom)return problem(res,'Nom requis.');
  const password=crypto.randomBytes(15).toString('base64url');
  const hash=bcrypt.hashSync(password,12);
  db.transaction(()=>{
   const device=role==='patient'?db.prepare('SELECT device_id FROM equipements WHERE patient_id=? ORDER BY id LIMIT 1').get(p.id)?.device_id??null:null;
   const uid=db.prepare('INSERT INTO utilisateurs(nom,username,password_hash,role,device_id) VALUES (?,?,?,?,?)').run(nom,login,hash,role==='medecin'?'admin':'patient',device).lastInsertRowid;
   if(role==='medecin')db.prepare('INSERT INTO medecins(utilisateur_id) VALUES (?)').run(uid);
   else db.prepare('UPDATE patients SET utilisateur_id=? WHERE id=?').run(uid,p.id);
   log(req,'Création compte',login+' ('+role+')');
  })();
  res.status(201).json({username:login,password});
 });
 app.post('/api/administration/affectations',technical,sameOrigin,(req,res)=>{
  const mid=id(req.body?.medecin_id),pid=id(req.body?.patient_id);
  if(!mid||!pid||!med.get(mid)||!pt.get(pid))return problem(res,'Médecin et patient valides requis.');
  if(!['ajouter','retirer'].includes(req.body?.action))return problem(res,'Action inconnue.');
  db.transaction(()=>{
   const adding=req.body.action==='ajouter';
   const result=db.prepare(adding?'INSERT OR IGNORE INTO medecin_patient(medecin_id,patient_id) VALUES (?,?)':'DELETE FROM medecin_patient WHERE medecin_id=? AND patient_id=?').run(mid,pid);
   if(result.changes)log(req,adding?'Affectation médecin':'Retrait affectation','Médecin #'+mid+' / '+pt.get(pid).code);
  })();
  res.json({ok:true});
 });
 app.post('/api/administration/equipements',technical,sameOrigin,(req,res)=>{
  const pid=id(req.body?.patient_id),device=str(req.body?.device_id,64);
  if(!pid||!pt.get(pid)||!device||!/^holter-[a-z0-9-]{2,56}$/.test(device))return problem(res,'Patient et identifiant virtuel holter-xxx valides requis.');
  if(db.prepare('SELECT 1 FROM equipements WHERE device_id=?').get(device))return problem(res,'Équipement déjà enregistré.',409);
  if(db.prepare('SELECT 1 FROM equipements WHERE patient_id=?').get(pid))return problem(res,'Ce patient possède déjà un équipement ; réaffectation non autorisée pour conserver l’historique.',409);
  db.transaction(()=>{db.prepare("INSERT INTO equipements(device_id,patient_id,source) VALUES (?,?,'fictif')").run(device,pid);log(req,'Enregistrement équipement virtuel',device+' / '+pt.get(pid).code);})();
  res.status(201).json({ok:true});
 });
};
