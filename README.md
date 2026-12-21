# Holter ECG IoT V16

Projet AMS – IoT et Cloud, Avignon Université  
**Abdoulaye Diallo et Serge Chabi**

Prototype pédagogique de supervision de signaux ECG de test : acquisition embarquée,
calcul du BPM et de la HRV, transmission LoRaWAN, réception MQTT puis affichage web
multipatient. Ce prototype n'est pas destiné à un usage médical.

## Structure

- `arduino/Holter_ECG_V13_Epure/` : programme Arduino Leonardo et modèle de configuration OTAA.
- `ecg-web-v16/` : serveur Node.js, interfaces, générateur et scripts de test.
- `ttn/` : décodeur JavaScript des trames uplink.
- `documentation/` : architecture et informations de mise en œuvre.

[Schéma de l’architecture matérielle et logicielle](documentation/architecture.png).

## Prérequis

- Node.js 24 LTS et npm ; Git.
- Arduino IDE, carte Arduino Leonardo avec module RN2483, Raspberry Pi Pico et
  carte de simulation ECG avec DAC8551, pour la recette matérielle.
- Simulateur PicoECG-Sim fourni pour le cours, avec les fichiers CSV de test.
  Son code et son éventuelle URL d'origine doivent être obtenus auprès du cours
  si leur redistribution n'est pas autorisée.
- Pour les essais avec radio : équipement et application TTN autorisés,
  passerelle LoRaWAN opérationnelle et paramètres MQTT de l'application.
- Pour l'envoi facultatif des emails : un compte SMTP et une adresse de test autorisés.

## 1. Installation locale depuis une copie neuve

Ouvrir un terminal dans le dossier du dépôt.

```powershell
cd ecg-web-v16
npm ci --ignore-scripts
Copy-Item .env.example .env
node init-demo.js
node tests-v16.js
node server.js
```

Le script `init-demo.js` crée une nouvelle base de démonstration, cinq comptes
et trois profils fictifs. Il affiche des mots de passe initiaux aléatoires une seule fois.
Les conserver localement, sans les committer. Il refuse de modifier une base existante.
Le programme est prévu pour Node.js 24 (module intégré node:sqlite).
Ne pas exécuter `setup-v16.js` sur une base neuve : il concerne les migrations de V15.

Ouvrir http://localhost:3000/login.

| Espace | Identifiant |
| --- | --- |
| Administrateur technique | admin |
| Médecin | medecin |
| Claire Martin (PAT-001) | patient001 |
| Paul Bernard (PAT-002) | patient002 |
| Michel Dubois (PAT-003) | patient003 |

Les mots de passe sont attribués à l'initialisation, pas définis dans le dépôt.

## 2. Démonstration sans équipement physique

Laisser le serveur en cours d'exécution. Dans un second terminal, à partir de la racine :

```powershell
cd ecg-web-v16
node simulate-patients-v15.js
```

Deux profils virtuels (PAT-002 et PAT-003) produisent une mesure toutes les
120 secondes. PAT-001 ne reçoit aucune nouvelle mesure sans la chaîne matérielle.
Les profils virtuels ne déclenchent pas d'email réel.

## 3. Recette avec le banc ECG du cours

Voir [documentation/mise-en-oeuvre.md](documentation/mise-en-oeuvre.md).
Pour associer PAT-001 à votre équipement TTN, lors de la **première** création
de la base, utiliser `node init-demo.js identifiant-de-votre-equipement` au lieu
de `node init-demo.js`. L'identifiant doit correspondre au device ID TTN
et non à une clé ou à un EUI.

Les modifications de la configuration de test s'effectuent localement dans
`.env`. Les valeurs par défaut désactivent MQTT et SMTP. N'utiliser
que les identifiants de vos propres services de test autorisés.

## 4. Tests de recette

- Tests isolés : `node tests-v16.js`.
- Intégration matérielle : simuler un signal ECG, observer le calcul embarqué,
  vérifier un uplink décodé dans TTN puis la mesure correspondante dans le navigateur.
- Validation fonctionnelle : vérifier accès par rôle, sélection des patients, historique,
  notifications de test, rendez-vous, création et archivage d'un dossier fictif.
- Les deux profils virtuels ne doivent pas émettre de notifications de test réelles.

## Confidentialité

Ne jamais publier `.env`, `secrets.h`, `ecg.db`, fichiers de sauvegarde,
mots de passe ou identifiants personnels. Les données ECG utilisées doivent être
strictement celles du banc de test ou des profils fictifs.
