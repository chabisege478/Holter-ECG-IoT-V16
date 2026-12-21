# Mise en œuvre du banc expérimental

## Matériel

La chaîne mise en œuvre lors du projet est la suivante :
ordinateur (simulateur CSV) → Raspberry Pi Pico → DAC8551 → Arduino Leonardo
→ RN2483 → passerelle LoRaWAN → TTN → MQTT → serveur Node.js / SQLite.

Le montage est celui du banc ECG pédagogique. Utiliser le câblage et les
niveaux électriques validés par le cours ; le dispositif est destiné uniquement
aux signaux du simulateur, pas à une connexion sur une personne.

## Programme embarqué

1. Dans le dossier `arduino/Holter_ECG_V13_Epure/`, copier
   `secrets.example.h` sous le nom `secrets.h`.
2. Indiquer localement le JoinEUI / AppEUI et l'AppKey de votre propre équipement OTAA.
3. Ouvrir le sketch dans Arduino IDE. Sélectionner la carte **Arduino Leonardo** et
   le port série attribué au raccordement.
4. Compiler et téléverser le programme avec le banc ECG du cours.
5. Le moniteur série permet de suivre le BPM, les intervalles RR et l'état LoRaWAN.

Le programme utilise la chaîne existante : entrée analogique A0, UART Serial1
vers le RN2483, échantillonnage visé à 360 Hz, fenêtre de moyennage de cinq RR,
seuils expérimentaux 60 et 90 BPM et intervalle de transmission de 120 s.
Les seuils sont des paramètres du banc, pas des critères diagnostiques.

## Simulateur

Utiliser l'application et les signaux CSV fournis pour le cours (PicoECG-Sim).
Depuis son dossier `tools`, lancer `python app-gui-simulateur.py` en utilisant
un environnement Python disposant des dépendances du simulateur.
Les signaux du projet comportent 3600 échantillons, à 360 Hz (10 secondes).
Sélectionner le port du Pico, charger le CSV de test et lancer la simulation.

## TTN et MQTT

Configurer l'équipement autorisé pour le réseau de test OTAA et sa passerelle.
Importer le contenu de `ttn/decode-uplink.js` en tant que décodeur uplink JavaScript
de l'équipement (Payload Formatter). Ce décodeur a été reconstitué depuis le
format réellement utilisé par le programme Arduino.

La trame sur le fPort 1 contient quatre octets : BPM, HRV haut, HRV bas, état.
La valeur HRV 65535 est réservée à l'indisponibilité de la mesure et le serveur
la représente par une valeur nulle.

Renseigner dans le fichier local `ecg-web-v16/.env` les trois paramètres
MQTT_HOST, MQTT_USERNAME et MQTT_PASSWORD fournis pour l'application TTN.
N'afficher aucune clé ni aucun secret dans le rapport ou le diaporama.
L'identifiant de l'équipement doit correspondre à celui enregistré pour PAT-001
à la création de la base de démonstration.

## Notifications de test

Par défaut, ENABLE_TEST_EMAIL=false. Pour l'essai autorisé uniquement,
renseigner les paramètres SMTP et PATIENT_EMAIL dans le fichier local
`.env`, puis activer ENABLE_TEST_EMAIL=true. Redémarrer le serveur.
Le script `node test-email.js` permet un essai SMTP indépendant.
Le serveur limite les notifications répétitives de même état à une fenêtre de
15 minutes par patient. Les emails sont des messages de démonstration.

## Contrôle

Pendant la recette comparer le BPM reçu dans TTN et la valeur affichée
dans l'espace médecin, puis dans l'espace patient PAT-001. Vérifier également
le journal des notifications et les deux profils virtuels. Documenter les
résultats effectivement observés, sans assimiler le test à une validation clinique.
