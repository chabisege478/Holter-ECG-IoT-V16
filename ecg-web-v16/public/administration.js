'use strict';
const $=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
let data=null;
function msg(value,error=false){$('message').textContent=value;$('message').classList.toggle('error',error);$('message').hidden=!value;}
async function api(url,body){const r=await fetch('/api/administration/'+url,body?{method:'POST',body:new URLSearchParams(body)}:{cache:'no-store'});if(r.status===403){location.href='/login';throw Error('Accès refusé');}const v=await r.json();if(!r.ok)throw Error(v.erreur||'Erreur serveur');return v;}
const name=p=>[p?.prenom,p?.nom].filter(Boolean).join(' ');
const date=s=>s?new Date(s).toLocaleString('fr-FR'):'—';
function table(target,heads,rows){const wrap=$(target);wrap.replaceChildren();if(!rows.length){wrap.append(el('p','Aucun enregistrement.','muted'));return;}const t=el('table'),h=el('thead'),hr=el('tr');for(const v of heads)hr.append(el('th',v));h.append(hr);t.append(h);const b=el('tbody');for(const row of rows){const tr=el('tr');for(const v of row){const td=el('td');if(v instanceof Node)td.append(v);else td.textContent=v??'—';tr.append(td);}b.append(tr);}t.append(b);wrap.append(t);}
function options(target,rows,fn){const s=$(target),prev=s.value;s.replaceChildren();const blank=el('option',rows.length?'Choisir…':'Aucun disponible');blank.value='';s.append(blank);for(const r of rows){const o=el('option',fn(r));o.value=r.id;s.append(o);}if([...s.options].some(o=>o.value===prev))s.value=prev;}
function syncRole(){const p=$('accountRole').value==='patient';$('doctorName').hidden=p;$('linkedPatient').hidden=!p;$('doctorName').querySelector('input').required=!p;$('accountPatient').required=p;}
function render(d){
 const {patients,archives=[],medecins,comptes,equipements,affectations,journal,mail,mqttConfigure}=d;
 const patientBy=id=>patients.find(p=>p.id===id),doctorBy=id=>medecins.find(m=>m.id===id);
 const metrics=$('metrics');metrics.replaceChildren();for(const [k,v] of [['Patients',patients.length],['Médecins',medecins.length],['Comptes actifs',comptes.filter(c=>c.role!=='Patient archivé').length],['Équipements',equipements.length]]){const box=el('div',null,'metric');box.append(el('span',k),el('strong',v));metrics.append(box);}
 $('services').replaceChildren();for(const [title,value,warning] of [['Base SQLite','Accessible',false],['Configuration MQTT',mqttConfigure?'Renseignée':'Non renseignée',!mqttConfigure],['Email de test PAT-001',mail.enabled?(mail.complete?'Activé · configuration renseignée':'Configuration incomplète'):'Désactivé',!mail.enabled||!mail.complete]]){const row=el('div');row.append(el('span',title),el('span',value,'tag'+(warning?' attention':'')));$('services').append(row);}
 table('accountsTable',['Nom','Identifiant','Rôle'],comptes.map(c=>[c.nom,c.username,c.role]));
 function statutButton(p,archived){
  const button=el('button',archived?'Restaurer':'Supprimer',archived?'restore':'danger');button.type='button';
  button.setAttribute('aria-label',(archived?'Restaurer ':'Supprimer ')+name(p));
  button.onclick=async()=>{
   const prompt=archived?'Restaurer le dossier de '+name(p)+' et réactiver son compte, ses affectations et son équipement ?':'Retirer '+name(p)+' des patients actifs ? Son compte, ses affectations et ses nouvelles mesures seront désactivés. Son historique est conservé et le dossier pourra être restauré.';
   if(!confirm(prompt))return;
   button.disabled=true;
   try{await action('patients/statut',{patient_id:p.id,action:archived?'restaurer':'archiver'},archived?'Patient restauré.':'Patient retiré des listes actives.');}finally{button.disabled=false;}
  };
  return button;
 }
 table('patientsTable',['Code','Nom et prénom','Compte','Action'],patients.map(p=>[p.code,name(p),p.username||'Non créé',statutButton(p,false)]));
 $('archiveDetails').hidden=!archives.length;
 $('archiveSummary').textContent='Patients archivés ('+archives.length+')';
 table('archivesTable',['Code','Nom et prénom','Compte','Date d’archivage','Action'],archives.map(p=>[p.code,name(p),p.username||'Non créé',date(p.archive_date),statutButton(p,true)]));
 table('devicesTable',['Identifiant','Patient','Source','Dernière transmission'],equipements.map(e=>[e.device_id,name(patientBy(e.patient_id))||e.code,e.source==='prototype'?'Équipement physique':'Virtuel',date(e.derniere_reception)]));
 table('assignmentsTable',['Médecin','Patient','Action'],affectations.map(a=>{const b=el('button','Retirer');b.type='button';b.onclick=async()=>{if(!confirm('Retirer cet accès au médecin ?'))return;b.disabled=true;await action('affectations',{medecin_id:a.medecin_id,patient_id:a.patient_id,action:'retirer'},'Affectation retirée.');b.disabled=false;};return [doctorBy(a.medecin_id)?.nom||'—',name(patientBy(a.patient_id))||'—',b];}));
 table('journalTable',['Date','Utilisateur','Action','Objet'],journal.map(j=>[date(j.date),j.username,j.action,j.objet]));
 options('accountPatient',patients.filter(p=>p.utilisateur_id==null),p=>name(p)+' ('+p.code+')');
 options('patientSelect',patients,p=>name(p)+' ('+p.code+')');
 options('doctorSelect',medecins,m=>m.nom);
 options('devicePatient',patients.filter(p=>!equipements.some(e=>e.patient_id===p.id)),p=>name(p)+' ('+p.code+')');syncRole();
 $('updated').textContent='Actualisé à '+new Date().toLocaleTimeString('fr-FR');
}
async function load(){data=await api('overview');render(data);}
async function action(route,body,success){try{msg('');const v=await api(route,body);if(v.password){$('credential').textContent='Identifiant : '+v.username+'\nMot de passe temporaire : '+v.password+'\nNotez ce mot de passe maintenant. Il ne sera plus affiché après rechargement.';$('credential').hidden=false;}msg(success);try{await load();}catch(e){msg(success+' Actualisation impossible : '+e.message,true);}return true;}catch(e){msg(e.message,true);return false;}}
function bind(form,route,success,extra={}){$(form).addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button[type=submit]');b.disabled=true;const values=Object.fromEntries(new FormData(f));try{if(form==='accountForm'){$('credential').hidden=true;$('credential').textContent='';}if(await action(route,{...values,...extra},success)){f.reset();syncRole();}}finally{b.disabled=false;}});}
bind('accountForm','comptes','Compte créé.');bind('patientForm','patients','Dossier enregistré.');bind('deviceForm','equipements','Équipement virtuel enregistré.');bind('assignmentForm','affectations','Affectation enregistrée.',{action:'ajouter'});
$('accountRole').onchange=syncRole;$('reload').onclick=()=>load().then(()=>msg('')).catch(e=>msg(e.message,true));document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{document.querySelectorAll('nav button').forEach(n=>{n.classList.toggle('active',n===b);n.setAttribute('aria-pressed',String(n===b));});document.querySelectorAll('.content>section').forEach(s=>s.hidden=s.id!==b.dataset.tab);msg('');if(b.dataset.tab!=='accounts'){$('credential').hidden=true;$('credential').textContent='';}});syncRole();load().catch(e=>msg(e.message,true));
