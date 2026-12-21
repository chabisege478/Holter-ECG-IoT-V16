#include <math.h>

// Holter ECG IoT - Arduino Leonardo, banc ECG

// Configuration LoRaWAN (RN2483)

#include "secrets.h"

const unsigned long intervalleTransmission = 120000UL;
const unsigned long intervalleMinimum = 120000UL;

unsigned long derniereTransmission = 0;
unsigned long derniereCommande = 0;

bool connexionTTN = false;
bool transmissionEnCours = false;
bool premiereTransmission = true;
bool envoiEvenement = false;

char reponseLoRa[100];
uint8_t indexReponse = 0;

enum PhaseLoRa {
  RESET_MODULE,
  SET_APPEUI,
  SET_APPKEY,
  SET_ADR,
  JOIN_RESEAU,
  ATTENTE_JOIN,
  PRET,
  ATTENTE_TX,
  REESSAI
};

PhaseLoRa phaseLoRa = RESET_MODULE;

// Acquisition ECG

const int pinECG = A0;

const int seuilPic = 250;
const int hysteresis = 50;

const unsigned long periodeRefractaire = 300;
const unsigned long delaiSansBattement = 2500;

const unsigned long periodeEchantillonnage = 2778;

unsigned long dernierEchantillon = 0;

// Seuils du banc de test et confirmation des alertes

const int seuilBas = 60;
const int seuilHaut = 90;

const int nombreMesuresAlerte = 5;

int compteurBas = 0;
int compteurHaut = 0;

const uint8_t NORMAL = 0;
const uint8_t ALERTE_BASSE = 1;
const uint8_t ALERTE_HAUTE = 2;
const uint8_t SIGNAL_INVALIDE = 3;
const uint8_t SURVEILLANCE_BASSE = 4;
const uint8_t SURVEILLANCE_HAUTE = 5;

uint8_t etat = SIGNAL_INVALIDE;

bool picEnCours = false;
bool premierPicDetecte = false;

unsigned long dernierPic = 0;
unsigned long dernierAffichage = 0;

int valeurECG = 0;
int bpm = 0;

uint16_t hrv = 65535;

// Historique RR (20 intervalles)

const int N = 20;

uint16_t intervallesRR[N];

int nombreRR = 0;
int indexRR = 0;

// File d'attente des alertes

struct Evenement {
  uint8_t bpm;
  uint16_t hrv;
  uint8_t etat;
  unsigned long instant;
};

const uint8_t MAX_EVENEMENTS = 32;

Evenement fileEvenements[MAX_EVENEMENTS];

uint8_t teteFile = 0;
uint8_t finFile = 0;
uint8_t nombreEvenements = 0;

unsigned long totalEpisodesBas = 0;
unsigned long totalEpisodesHaut = 0;
unsigned long totalEvenementsTransmis = 0;
unsigned long evenementsPerdus = 0;

void memoriserEvenement() {
  if (etat != ALERTE_BASSE &&
      etat != ALERTE_HAUTE) {
    return;
  }
  if (etat == ALERTE_BASSE) {
    totalEpisodesBas++;
  }
  if (etat == ALERTE_HAUTE) {
    totalEpisodesHaut++;
  }
  if (nombreEvenements >= MAX_EVENEMENTS) {
    evenementsPerdus++;
    Serial.println(F("ATTENTION : FILE PLEINE"));
    return;
  }
  fileEvenements[finFile].bpm =
    (uint8_t)constrain(bpm, 0, 255);
  fileEvenements[finFile].hrv = hrv;
  fileEvenements[finFile].etat = etat;
  fileEvenements[finFile].instant = millis();
  finFile = (finFile + 1) % MAX_EVENEMENTS;
  nombreEvenements++;
  Serial.println(F("========================"));
  Serial.println(F("NOUVELLE ALERTE MEMORISEE"));
  Serial.print(F("BPM : "));
  Serial.println(bpm);
  Serial.print(F("Etat : "));
  Serial.println(etat);
  Serial.print(F("Evenements en attente : "));
  Serial.println(nombreEvenements);
  Serial.println(F("========================"));
}

void retirerEvenement() {
  if (nombreEvenements > 0) {
    teteFile = (teteFile + 1) % MAX_EVENEMENTS;
    nombreEvenements--;
    totalEvenementsTransmis++;
  }
}

void ajouterRR(uint16_t rr) {
  intervallesRR[indexRR] = rr;
  indexRR = (indexRR + 1) % N;
  if (nombreRR < N) {
    nombreRR++;
  }
}

// BPM : 60 000 / moyenne des 5 derniers RR (ms)
int calculerBPM() {
  if (nombreRR == 0) {
    return 0;
  }
  int taille = min(nombreRR, 5);
  unsigned long somme = 0;
  for (int i = 0; i < taille; i++) {
    int position = (indexRR - 1 - i + N) % N;
    somme += intervallesRR[position];
  }
  float moyenneRR = (float)somme / taille;
  return (int)(60000.0 / moyenneRR + 0.5);
}

// HRV : RMSSD sur 20 intervalles RR
uint16_t calculerHRV() {
  if (nombreRR < N) {
    return 65535;
  }
  float sommeCarres = 0;
  for (int i = 0; i < N - 1; i++) {
    int a = (indexRR + i) % N;
    int b = (indexRR + i + 1) % N;
    float difference =
      (float)intervallesRR[b] -
      (float)intervallesRR[a];
    sommeCarres += difference * difference;
  }
  return (uint16_t)(
    sqrt(sommeCarres / (N - 1)) + 0.5
  );
}

// Confirmation apres 5 mesures consecutives hors seuil
void classifierMesure() {
  uint8_t ancienEtat = etat;
  if (bpm == 0) {
    compteurBas = 0;
    compteurHaut = 0;
    etat = SIGNAL_INVALIDE;
  }
  else if (bpm < seuilBas) {
    compteurHaut = 0;
    if (compteurBas < nombreMesuresAlerte) {
      compteurBas++;
    }
    etat = compteurBas >= nombreMesuresAlerte
      ? ALERTE_BASSE
      : SURVEILLANCE_BASSE;
  }
  else if (bpm > seuilHaut) {
    compteurBas = 0;
    if (compteurHaut < nombreMesuresAlerte) {
      compteurHaut++;
    }
    etat = compteurHaut >= nombreMesuresAlerte
      ? ALERTE_HAUTE
      : SURVEILLANCE_HAUTE;
  }
  else {
    compteurBas = 0;
    compteurHaut = 0;
    etat = NORMAL;
  }
  if (etat != ancienEtat) {
    if (etat == ALERTE_BASSE ||
        etat == ALERTE_HAUTE) {
      memoriserEvenement();
    }
  }
}

void afficherEtat() {
  switch (etat) {
    case NORMAL:
      Serial.print(F("DANS LES SEUILS"));
      break;
    case ALERTE_BASSE:
      Serial.print(F("BRADYCARDIE SIMULEE"));
      break;
    case ALERTE_HAUTE:
      Serial.print(F("TACHYCARDIE SIMULEE"));
      break;
    case SURVEILLANCE_BASSE:
      Serial.print(F("SURVEILLANCE BASSE"));
      break;
    case SURVEILLANCE_HAUTE:
      Serial.print(F("SURVEILLANCE HAUTE"));
      break;
    default:
      Serial.print(F("SIGNAL NON EXPLOITABLE"));
      break;
  }
}

// Detection des pics R par seuil, hysteresis et periode refractaire
void detecterPic() {
  unsigned long maintenant = millis();
  if (!picEnCours && valeurECG >= seuilPic) {
    picEnCours = true;
    if (!premierPicDetecte) {
      dernierPic = maintenant;
      premierPicDetecte = true;
      return;
    }
    unsigned long rr = maintenant - dernierPic;
    if (rr >= periodeRefractaire) {
      dernierPic = maintenant;
      if (rr <= delaiSansBattement) {
        ajouterRR((uint16_t)rr);
        bpm = calculerBPM();
        hrv = calculerHRV();
        classifierMesure();
        Serial.print(F("PIC R | RR : "));
        Serial.print(rr);
        Serial.println(F(" ms"));
      }
      else {
        nombreRR = 0;
        indexRR = 0;
        bpm = 0;
        hrv = 65535;
        classifierMesure();
      }
    }
  }
  if (valeurECG <= seuilPic - hysteresis) {
    picEnCours = false;
  }
}

void verifierSignal() {
  if (premierPicDetecte &&
      millis() - dernierPic > delaiSansBattement) {
    bpm = 0;
    hrv = 65535;
    nombreRR = 0;
    indexRR = 0;
    premierPicDetecte = false;
    classifierMesure();
  }
}

void envoyerCommande(const char* commande) {
  Serial1.println(commande);
  derniereCommande = millis();
}

void programmerReessai() {
  connexionTTN = false;
  transmissionEnCours = false;
  envoiEvenement = false;
  phaseLoRa = REESSAI;
  derniereCommande = millis();
  Serial.println(F("LORA : REESSAI DANS 120 S"));
}

// Machine a etats du module RN2483
void traiterReponse(const char* reponse) {
  Serial.print(F("LORA > "));
  Serial.println(reponse);
  if (phaseLoRa == RESET_MODULE) {
    if (strncmp(reponse, "RN2483", 6) == 0) {
      Serial1.print(F("mac set appeui "));
      Serial1.println(appEui);
      derniereCommande = millis();
      phaseLoRa = SET_APPEUI;
    }
    return;
  }
  if (phaseLoRa == SET_APPEUI) {
    if (strcmp(reponse, "ok") == 0) {
      Serial1.print(F("mac set appkey "));
      Serial1.println(appKey);
      derniereCommande = millis();
      phaseLoRa = SET_APPKEY;
    } else {
      programmerReessai();
    }
    return;
  }
  if (phaseLoRa == SET_APPKEY) {
    if (strcmp(reponse, "ok") == 0) {
      envoyerCommande("mac set adr on");
      phaseLoRa = SET_ADR;
    } else {
      programmerReessai();
    }
    return;
  }
  if (phaseLoRa == SET_ADR) {
    if (strcmp(reponse, "ok") == 0) {
      envoyerCommande("mac join otaa");
      phaseLoRa = JOIN_RESEAU;
    } else {
      programmerReessai();
    }
    return;
  }
  if (phaseLoRa == JOIN_RESEAU) {
    if (strcmp(reponse, "ok") == 0) {
      phaseLoRa = ATTENTE_JOIN;
      derniereCommande = millis();
    } else {
      programmerReessai();
    }
    return;
  }
  if (phaseLoRa == ATTENTE_JOIN) {
    if (strcmp(reponse, "accepted") == 0) {
      connexionTTN = true;
      phaseLoRa = PRET;
      Serial.println(F("TTN CONNECTE"));
    } else {
      programmerReessai();
    }
    return;
  }
  if (phaseLoRa == ATTENTE_TX) {
    if (strcmp(reponse, "ok") == 0) {
      return;
    }
    if (strcmp(reponse, "mac_tx_ok") == 0 ||
        strncmp(reponse, "mac_rx ", 7) == 0) {
      transmissionEnCours = false;
      phaseLoRa = PRET;
      Serial.println(F("TRANSMISSION TERMINEE"));
      if (envoiEvenement) {
        retirerEvenement();
        Serial.println(F("ALERTE ENVOYEE PAR LE MODULE"));
        Serial.print(F("Alertes restantes : "));
        Serial.println(nombreEvenements);
      }
      envoiEvenement = false;
    } else if (strcmp(reponse, "not_joined") == 0 ||
               strcmp(reponse, "mac_err") == 0) {
      programmerReessai();
    } else {
      transmissionEnCours = false;
      envoiEvenement = false;
      phaseLoRa = PRET;
      Serial.println(F("TRANSMISSION A REESSAYER"));
    }
  }
}

void gererLoRa() {
  while (Serial1.available()) {
    char c = Serial1.read();
    if (c == '\n') {
      reponseLoRa[indexReponse] = '\0';
      if (indexReponse > 0) {
        traiterReponse(reponseLoRa);
      }
      indexReponse = 0;
    } else if (c != '\r') {
      if (indexReponse < sizeof(reponseLoRa) - 1) {
        reponseLoRa[indexReponse++] = c;
      }
    }
  }
  if (phaseLoRa == REESSAI) {
    if (millis() - derniereCommande >= 120000UL) {
      phaseLoRa = RESET_MODULE;
      envoyerCommande("sys reset");
    }
    return;
  }
  if (phaseLoRa != PRET &&
      millis() - derniereCommande >= 30000UL) {
    programmerReessai();
  }
}

void transmettreMesures() {
  if (!connexionTTN ||
      transmissionEnCours ||
      phaseLoRa != PRET) {
    return;
  }
  uint8_t bpmEnvoi;
  uint16_t hrvEnvoi;
  uint8_t etatEnvoi;
  // Priorite aux alertes memorisees.
  if (nombreEvenements > 0) {
    bpmEnvoi = fileEvenements[teteFile].bpm;
    hrvEnvoi = fileEvenements[teteFile].hrv;
    etatEnvoi = fileEvenements[teteFile].etat;
    envoiEvenement = true;
    Serial.println(F("ENVOI PRIORITAIRE : ALERTE"));
    Serial.print(F("Age evenement (ms) : "));
    Serial.println(
      millis() - fileEvenements[teteFile].instant
    );
  } else {
    bpmEnvoi = (uint8_t)constrain(bpm, 0, 255);
    hrvEnvoi = hrv;
    etatEnvoi = etat;
    envoiEvenement = false;
    Serial.println(F("ENVOI PERIODIQUE : MESURE"));
  }
  // Trame TTN : BPM (1 octet), HRV (2 octets), etat (1 octet).
  uint8_t payload[4];
  payload[0] = bpmEnvoi;
  payload[1] = (uint8_t)(hrvEnvoi >> 8);
  payload[2] = (uint8_t)(hrvEnvoi & 0xFF);
  payload[3] = etatEnvoi;
  char commande[40];
  snprintf(
    commande,
    sizeof(commande),
    "mac tx uncnf 1 %02X%02X%02X%02X",
    (unsigned int)payload[0],
    (unsigned int)payload[1],
    (unsigned int)payload[2],
    (unsigned int)payload[3]
  );
  transmissionEnCours = true;
  premiereTransmission = false;
  derniereTransmission = millis();
  phaseLoRa = ATTENTE_TX;
  Serial.println(F("========================"));
  Serial.println(F("TRANSMISSION LORAWAN"));
  Serial.print(F("BPM transmis : "));
  Serial.println(bpmEnvoi);
  Serial.print(F("HRV transmise : "));
  Serial.println(hrvEnvoi);
  Serial.print(F("Etat transmis : "));
  Serial.println(etatEnvoi);
  Serial.print(F("Commande : "));
  Serial.println(commande);
  Serial.println(F("========================"));
  envoyerCommande(commande);
}

void gererTransmission() {
  if (!connexionTTN ||
      transmissionEnCours ||
      phaseLoRa != PRET) {
    return;
  }
  if (premiereTransmission) {
    if (nombreRR >= 5 ||
        nombreEvenements > 0 ||
        millis() >= intervalleTransmission) {
      transmettreMesures();
    }
    return;
  }
  unsigned long ecoule =
    millis() - derniereTransmission;
  if (ecoule < intervalleMinimum) {
    return;
  }
  if (nombreEvenements > 0) {
    transmettreMesures();
    return;
  }
  if (ecoule >= intervalleTransmission) {
    transmettreMesures();
  }
}

void afficherResultats() {
  Serial.println(F("========================"));
  Serial.print(F("ADC : "));
  Serial.println(valeurECG);
  Serial.print(F("BPM : "));
  Serial.println(bpm);
  Serial.print(F("HRV : "));
  if (hrv == 65535) {
    Serial.println(F("Indisponible"));
  } else {
    Serial.print(hrv);
    Serial.println(F(" ms"));
  }
  Serial.print(F("Intervalles RR : "));
  Serial.print(nombreRR);
  Serial.println(F("/20"));
  Serial.print(F("Etat : "));
  Serial.println(etat);
  Serial.print(F("Statut : "));
  afficherEtat();
  Serial.println();
  Serial.print(F("Compteur bas : "));
  Serial.println(compteurBas);
  Serial.print(F("Compteur haut : "));
  Serial.println(compteurHaut);
  Serial.print(F("Episodes bas detectes : "));
  Serial.println(totalEpisodesBas);
  Serial.print(F("Episodes hauts detectes : "));
  Serial.println(totalEpisodesHaut);
  Serial.print(F("Alertes en attente : "));
  Serial.print(nombreEvenements);
  Serial.println(F("/32"));
  Serial.print(F("Alertes envoyees : "));
  Serial.println(totalEvenementsTransmis);
  Serial.print(F("Evenements perdus (file pleine) : "));
  Serial.println(evenementsPerdus);
  Serial.print(F("Connexion TTN : "));
  if (connexionTTN) {
    Serial.println(F("CONNECTE"));
  } else {
    Serial.println(F("NON CONNECTE"));
  }
  Serial.print(F("Transmission : "));
  if (transmissionEnCours) {
    Serial.println(F("EN COURS"));
  } else {
    Serial.println(F("EN ATTENTE"));
  }
  Serial.println(F("========================"));
}

void setup() {
  Serial.begin(115200);
  Serial1.begin(57600);
  pinMode(pinECG, INPUT);
  Serial.println(F("========================"));
  Serial.println(F("HOLTER ECG IoT - V13"));
  Serial.println(F("VERSION FINALE EXPERIMENTALE"));
  Serial.println(F("ACQUISITION ECG SIMULE"));
  Serial.println(F("CALCUL BPM ET HRV"));
  Serial.println(F("MEMORISATION DES ALERTES"));
  Serial.println(F("LORAWAN - TTN"));
  Serial.println(F("SEUILS : 60 - 90 BPM"));
  Serial.println(F("========================"));
  phaseLoRa = RESET_MODULE;
  envoyerCommande("sys reset");
}

void loop() {
  unsigned long maintenant = micros();
  if (maintenant - dernierEchantillon >=
      periodeEchantillonnage) {
    dernierEchantillon = maintenant;
    valeurECG = analogRead(pinECG);
    verifierSignal();
    detecterPic();
  }
  gererLoRa();
  gererTransmission();
  if (millis() - dernierAffichage >= 1000) {
    dernierAffichage = millis();
    afficherResultats();
  }
}
