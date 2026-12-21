'use strict';
const path=require('path'),crypto=require('crypto');
const {initRoles,roleQuery}=require('./roles-v16');

// Keep legacy database role "admin" for doctors, but give each role its own login.
function configureAccounts(db,bcrypt){
 initRoles(db);
 const role=roleQuery(db);
 const named=db.prepare('SELECT id FROM utilisateurs WHERE username=?');
 const rename=db.prepare('UPDATE utilisateurs SET username=? WHERE id=?');
 return db.transaction(()=>{
  let admin=named.get('admin'),doctor=named.get('medecin'),oldTech=named.get('administrateur');
  if(doctor&&role.get(doctor.id)?.role!=='admin')throw Error('Identifiant medecin deja utilise par un autre compte.');
  if(oldTech&&role.get(oldTech.id)?.role!=='administrateur')throw Error('Identifiant administrateur deja utilise par un autre compte.');
  if(admin&&role.get(admin.id)?.role==='admin'){
   if(doctor)throw Error('Deux comptes medecins portent les identifiants admin et medecin : intervention manuelle requise.');
   rename.run('medecin',admin.id);
   doctor=admin;
   admin=null;
  }
  if(!doctor)throw Error('Compte medecin historique introuvable.');
  if(admin&&role.get(admin.id)?.role!=='administrateur')throw Error('Identifiant admin deja utilise par un autre compte.');
  if(admin&&oldTech)throw Error('Deux comptes administrateurs existent : intervention manuelle requise.');
  if(admin)return {status:'existing',doctorId:doctor.id,adminId:admin.id};
  if(oldTech){
   rename.run('admin',oldTech.id);
   db.prepare('INSERT INTO journal_administration(acteur_id,action,objet,date) VALUES (?,?,?,?)').run(oldTech.id,'Mise à jour des identifiants','Médecin : medecin ; administration : admin',new Date().toISOString());
   return {status:'renamed',doctorId:doctor.id,adminId:oldTech.id};
  }
  if(db.prepare('SELECT 1 FROM administrateurs_techniques LIMIT 1').get())throw Error('Un compte administrateur avec un autre identifiant existe deja.');
  const password=crypto.randomBytes(15).toString('base64url');
  const id=db.prepare("INSERT INTO utilisateurs(nom,username,password_hash,role,device_id) VALUES (?,?,?,'admin',NULL)").run('Administration technique','admin',bcrypt.hashSync(password,12)).lastInsertRowid;
  db.prepare('INSERT INTO administrateurs_techniques(utilisateur_id) VALUES (?)').run(id);
  db.prepare('INSERT INTO journal_administration(acteur_id,action,objet,date) VALUES (?,?,?,?)').run(id,'Initialisation','Compte admin ; medecin renomme',new Date().toISOString());
  return {status:'created',doctorId:doctor.id,adminId:id,password};
 })();
}
async function main(){
 const bcrypt=require('bcryptjs'),Database=require('better-sqlite3');
 const db=new Database(path.join(__dirname,'ecg.db'),{fileMustExist:true});
 try {
  db.pragma('foreign_keys=ON');db.pragma('busy_timeout=5000');
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='medecins'").get())throw Error('Base V15 attendue. Aucune migration historique automatique.');
  const backup=path.join(__dirname,'ecg_avant_v16_'+new Date().toISOString().replace(/[:.]/g,'-')+'.db');
  await db.backup(backup);console.log('Sauvegarde SQLite : '+path.basename(backup));
  const result=configureAccounts(db,bcrypt);
  console.log('Medecin : medecin (ancien mot de passe conserve)');
  console.log('Administrateur : admin');
  if(result.status==='created'){
   console.log('Mot de passe administrateur : '+result.password);
   console.log('Conservez ce mot de passe localement. Il ne sera affiche qu’une fois.');
  }else console.log('Mot de passe administrateur conserve.');
  console.log('Comptes patients et affectations conserves.');
 }finally{db.close();}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={configureAccounts};
