
"use strict";

// ==========================================
// 1. CONFIGURATION
// ==========================================

const socket = io();

const VERSION = "V13";

let seuilBas = 60;
let seuilHaut = 90;

let mesures = [];

const MAX_MESURES = 500;

const couleurs = {
    vert: "#16a34a",
    bleu: "#2563eb",
    rouge: "#dc2626",
    orange: "#d97706",
    violet: "#7c3aed",
    gris: "#64748b",
    cyan: "#0891b2",
    fond: "#e2e8f0"
};

// ==========================================
// 2. ETATS EXPERIMENTAUX
// ==========================================

const etats = {

    0: {
        nom: "Dans les seuils",
        classe: "normal",
        couleur: couleurs.vert,
        description: "BPM compris dans les seuils experimentaux."
    },

    1: {
        nom: "Bradycardie simulee",
        classe: "alerte-basse",
        couleur: couleurs.bleu,
        description: "Alerte basse confirmee par l'algorithme."
    },

    2: {
        nom: "Tachycardie simulee",
        classe: "alerte-haute",
        couleur: couleurs.rouge,
        description: "Alerte haute confirmee par l'algorithme."
    },

    3: {
        nom: "Signal non exploitable",
        classe: "signal-invalide",
        couleur: couleurs.gris,
        description: "Donnees indisponibles ou signal invalide."
    },

    4: {
        nom: "Surveillance basse",
        classe: "surveillance-basse",
        couleur: couleurs.orange,
        description: "Seuil bas franchi. Confirmation en attente."
    },

    5: {
        nom: "Surveillance haute",
        classe: "surveillance-haute",
        couleur: couleurs.orange,
        description: "Seuil haut franchi. Confirmation en attente."
    }
};

// ==========================================
// 3. FONCTIONS UTILITAIRES
// ==========================================

function element(id) {
    return document.getElementById(id);
}

function afficher(id, valeur) {

    const cible = element(id);

    if (cible) {

        cible.textContent =
            valeur === null || valeur === undefined
                ? "--"
                : valeur;
    }
}

function nombreValide(valeur) {
    return typeof valeur === "number" &&
           Number.isFinite(valeur);
}

function formaterNombre(valeur, decimales = 2) {

    if (!nombreValide(valeur)) {
        return "--";
    }

    return valeur.toLocaleString("fr-FR", {
        maximumFractionDigits: decimales
    });
}

function formaterDate(date) {

    if (!date) {
        return "--";
    }

    const d = new Date(date);

    if (Number.isNaN(d.getTime())) {
        return "--";
    }

    return d.toLocaleString("fr-FR");
}

function bpmValide(mesure) {

    return mesure &&
           mesure.etat !== 3 &&
           nombreValide(mesure.bpm) &&
           mesure.bpm > 0;
}

function hrvValide(mesure) {

    return mesure &&
           mesure.etat !== 3 &&
           nombreValide(mesure.hrv) &&
           mesure.hrv >= 0 &&
           mesure.hrv < 65535;
}

function configurationMesure(mesure) {

    if (
        nombreValide(mesure.seuil_bas) &&
        nombreValide(mesure.seuil_haut)
    ) {

        return `${mesure.seuil_bas} - ${mesure.seuil_haut} BPM`;
    }

    return "Non renseignee";
}

function obtenirEtat(mesure) {

    if (["V10", VERSION].includes(mesure.version) && etats[mesure.etat]) {
        return etats[mesure.etat];
    }

    return {
        nom: mesure.statut || "Ancienne mesure",
        classe: "signal-invalide",
        couleur: couleurs.gris,
        description: "Mesure historique. Configuration V13 non appliquee."
    };
}

async function recupererAPI(url) {

    const reponse = await fetch(url, {
        cache: "no-store"
    });

    if (!reponse.ok) {
        throw new Error(`Erreur API : ${url}`);
    }

    return reponse.json();
}

// ==========================================
// 4. CREATION DES JAUGES
// ==========================================

let bpmGauge = null;
let hrvGauge = null;

const aiguillePlugin = {

    id: "aiguille",

    afterDatasetsDraw(chart) {

        const valeur = chart.$valeur;

        if (!nombreValide(valeur)) {
            return;
        }

        const arc = chart.getDatasetMeta(0).data[0];

        if (!arc) {
            return;
        }

        const maximum = chart.$maximum || 180;

        const ratio = Math.max(
            0,
            Math.min(valeur / maximum, 1)
        );

        const angle = -Math.PI + ratio * Math.PI;

        const ctx = chart.ctx;

        const rayon = arc.outerRadius;

        ctx.save();

        ctx.translate(arc.x, arc.y);

        ctx.rotate(angle);

        ctx.beginPath();

        ctx.moveTo(rayon * 0.72, 0);

        ctx.lineTo(rayon * 1.02, 0);

        ctx.strokeStyle = "#0f172a";

        ctx.lineWidth = 4;

        ctx.lineCap = "round";

        ctx.stroke();

        ctx.restore();
    }
};

function creerJauges() {

    if (typeof Chart === "undefined") {
        return;
    }

    bpmGauge = new Chart(element("bpmGauge"), {

        type: "doughnut",

        data: {

            labels: [
                "Zone basse",
                "Dans les seuils",
                "Zone haute"
            ],

            datasets: [{

                data: [
                    seuilBas,
                    seuilHaut - seuilBas,
                    180 - seuilHaut
                ],

                backgroundColor: [
                    couleurs.bleu,
                    couleurs.vert,
                    couleurs.rouge
                ],

                borderWidth: 0,

                hoverOffset: 0
            }]
        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            rotation: -90,

            circumference: 180,

            cutout: "80%",

            animation: false,

            plugins: {

                legend: {
                    display: false
                },

                tooltip: {
                    enabled: false
                }
            }
        },

        plugins: [aiguillePlugin]
    });

    bpmGauge.$maximum = 180;
    bpmGauge.$valeur = null;

    hrvGauge = new Chart(element("hrvGauge"), {

        type: "doughnut",

        data: {

            datasets: [{

                data: [0, 200],

                backgroundColor: [
                    couleurs.violet,
                    couleurs.fond
                ],

                borderWidth: 0,

                hoverOffset: 0
            }]
        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            rotation: -90,

            circumference: 180,

            cutout: "80%",

            animation: false,

            plugins: {

                legend: {
                    display: false
                },

                tooltip: {
                    enabled: false
                }
            }
        }
    });
}

// ==========================================
// 5. ACTUALISATION DES JAUGES
// ==========================================

function actualiserJauges(mesure) {

    const estV13 = mesure.version === VERSION;

    const bpm = bpmValide(mesure)
        ? mesure.bpm
        : null;

    const hrv = hrvValide(mesure)
        ? mesure.hrv
        : null;

    afficher("bpm", bpm);

    afficher("hrv", hrv);

    if (bpmGauge) {

        bpmGauge.$valeur = estV13 ? bpm : null;

        bpmGauge.update("none");
    }

    if (hrvGauge) {

        // Echelle de visualisation uniquement.
        // Aucun seuil clinique de HRV.

        const maximum = Math.max(200, hrv || 0);

        const valeur = hrv === null ? 0 : hrv;

        hrvGauge.data.datasets[0].data = [
            valeur,
            maximum - valeur
        ];

        hrvGauge.update("none");
    }

    if (!estV13) {

        afficher(
            "bpm-jauge-info",
            "Ancienne mesure - seuils V13 non appliques"
        );

        element("bpm").style.color = couleurs.gris;

    } else {

        const etat = obtenirEtat(mesure);

        afficher("bpm-jauge-info", etat.nom);

        element("bpm").style.color = etat.couleur;

        element("bpm-jauge-info").style.color =
            etat.couleur;
    }
}

// ==========================================
// 6. DERNIERE MESURE
// ==========================================

function afficherDerniereMesure(mesure) {

    if (!mesure) {
        return;
    }

    actualiserJauges(mesure);

    const etat = obtenirEtat(mesure);

    afficher("statut", etat.nom);

    element("statut").className =
        `statut ${etat.classe}`;

    afficher(
        "statut-description",
        etat.description
    );

    afficher(
        "version-mesure",
        `Version : ${mesure.version || "Ancienne"}`
    );

    afficher(
        "configuration-mesure",
        `Configuration : ${configurationMesure(mesure)}`
    );

    afficher(
        "date",
        formaterDate(mesure.date)
    );

    afficher(
        "rssi",
        formaterNombre(mesure.rssi)
    );

    afficher(
        "snr",
        formaterNombre(mesure.snr)
    );
}

// ==========================================
// 7. CONFIGURATION EXPERIMENTALE
// ==========================================

async function chargerConfiguration() {

    try {

        const config = await recupererAPI(
            "/api/configuration"
        );

        seuilBas = config.seuil_bas;

        seuilHaut = config.seuil_haut;

        afficher("seuil-bas", `${seuilBas} BPM`);

        afficher("seuil-haut", `${seuilHaut} BPM`);

        afficher(
            "intervalle",
            `${config.intervalle_transmission / 60} min`
        );

        afficher(
            "evaluations",
            `${config.evaluations_alerte} evaluations`
        );

        afficher(
            "mode-experimental",
            "Mode simulation"
        );

        if (bpmGauge) {

            bpmGauge.data.datasets[0].data = [

                seuilBas,

                seuilHaut - seuilBas,

                180 - seuilHaut
            ];

            bpmGauge.update("none");
        }

    } catch (error) {

        console.error(
            "Erreur configuration :",
            error
        );
    }
}

// ==========================================
// 8. CREATION DES GRAPHIQUES
// ==========================================

let bpmChart = null;
let hrvChart = null;
let rssiChart = null;
let snrChart = null;

function creerGraphique(id, titre, couleur, unite) {

    return new Chart(element(id), {

        type: "line",

        data: {

            labels: [],

            datasets: [{

                label: titre,

                data: [],

                borderColor: couleur,

                backgroundColor: couleur,

                borderWidth: 2,

                pointRadius: 3,

                pointHoverRadius: 6,

                tension: 0.15,

                spanGaps: false
            }]
        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            animation: false,

            interaction: {

                mode: "index",

                intersect: false
            },

            scales: {

                x: {

                    ticks: {
                        maxTicksLimit: 10
                    }
                },

                y: {

                    title: {

                        display: true,

                        text: unite
                    }
                }
            },

            plugins: {

                legend: {

                    display: true
                }
            }
        }
    });
}

function creerGraphiques() {

    if (typeof Chart === "undefined") {

        console.error("Chart.js indisponible");

        return;
    }

    bpmChart = creerGraphique(
        "bpmChart",
        "BPM",
        couleurs.vert,
        "BPM"
    );

    bpmChart.data.datasets.push({

        label: "Seuil bas V13",

        data: [],

        borderColor: couleurs.bleu,

        borderDash: [6, 5],

        borderWidth: 2,

        pointRadius: 0,

        tension: 0
    });

    bpmChart.data.datasets.push({

        label: "Seuil haut V13",

        data: [],

        borderColor: couleurs.rouge,

        borderDash: [6, 5],

        borderWidth: 2,

        pointRadius: 0,

        tension: 0
    });

    hrvChart = creerGraphique(
        "hrvChart",
        "HRV - RMSSD",
        couleurs.violet,
        "ms"
    );

    rssiChart = creerGraphique(
        "rssiChart",
        "RSSI",
        couleurs.cyan,
        "dBm"
    );

    snrChart = creerGraphique(
        "snrChart",
        "SNR",
        couleurs.bleu,
        "dB"
    );
}

// ==========================================
// 9. ACTUALISATION DES GRAPHIQUES
// ==========================================

function actualiserGraphiques() {

    if (!bpmChart) {
        return;
    }

    const donnees = mesures.slice(-MAX_MESURES);

    const labels = donnees.map(
        m => formaterDate(m.date)
    );

    bpmChart.data.labels = labels;

    bpmChart.data.datasets[0].data =
        donnees.map(
            m => bpmValide(m) ? m.bpm : null
        );

    bpmChart.data.datasets[0].pointBackgroundColor =
        donnees.map(
            m => obtenirEtat(m).couleur
        );

    // Les seuils V13 ne sont pas appliques
    // retroactivement aux anciennes mesures.

    bpmChart.data.datasets[1].data =
        donnees.map(
            m => m.version === VERSION
                ? m.seuil_bas
                : null
        );

    bpmChart.data.datasets[2].data =
        donnees.map(
            m => m.version === VERSION
                ? m.seuil_haut
                : null
        );

    hrvChart.data.labels = labels;

    hrvChart.data.datasets[0].data =
        donnees.map(
            m => hrvValide(m) ? m.hrv : null
        );

    rssiChart.data.labels = labels;

    rssiChart.data.datasets[0].data =
        donnees.map(
            m => nombreValide(m.rssi)
                ? m.rssi
                : null
        );

    snrChart.data.labels = labels;

    snrChart.data.datasets[0].data =
        donnees.map(
            m => nombreValide(m.snr)
                ? m.snr
                : null
        );

    bpmChart.update("none");

    hrvChart.update("none");

    rssiChart.update("none");

    snrChart.update("none");
}

// ==========================================
// 10. STATISTIQUES ET COMPTEURS
// ==========================================

async function chargerStatistiques() {

    try {

        const stats = await recupererAPI(
            "/api/statistiques"
        );

        const correspondances = {

            "stat-transmissions": "total_transmissions",

            "stat-total": "total",

            "stat-bpm-moyen": "bpm_moyen",

            "stat-bpm-min": "bpm_min",

            "stat-bpm-max": "bpm_max",

            "stat-hrv-moyenne": "hrv_moyenne",

            "rssi-moyen": "rssi_moyen",

            "snr-moyen": "snr_moyen",

            "total-normal": "total_normal",

            "total-bradycardie": "total_bradycardie",

            "total-tachycardie": "total_tachycardie",

            "total-surveillance-basse":
                "total_surveillance_basse",

            "total-surveillance-haute":
                "total_surveillance_haute",

            "total-invalides": "total_invalides",

            "total-v13": "total_v13",

            "total-alertes": "total_alertes",

            "total-surveillance": "total_surveillance"
        };

        for (const [id, propriete] of
             Object.entries(correspondances)) {

            afficher(
                id,
                formaterNombre(stats[propriete])
            );
        }

        afficher(
            "stat-info",
            "Statistiques calculees depuis SQLite."
        );

    } catch (error) {

        console.error(
            "Erreur statistiques :",
            error
        );

        afficher(
            "stat-info",
            "Impossible de charger les statistiques."
        );
    }
}

// ==========================================
// 11. CONSTRUCTION DES TABLEAUX
// ==========================================

function ajouterCellule(ligne, valeur) {

    const cellule = document.createElement("td");

    cellule.textContent = valeur ?? "--";

    ligne.appendChild(cellule);

    return cellule;
}

function ajouterBadgeStatut(ligne, mesure) {

    const cellule = document.createElement("td");

    const badge = document.createElement("span");

    const etat = obtenirEtat(mesure);

    badge.className =
        `badge-statut ${etat.classe}`;

    badge.textContent = etat.nom;

    cellule.appendChild(badge);

    ligne.appendChild(cellule);
}

function ajouterBadgeVersion(ligne, mesure) {

    const cellule = document.createElement("td");

    const badge = document.createElement("span");

    badge.className = mesure.version === VERSION

        ? "badge-version"

        : "badge-version badge-ancienne";

    badge.textContent =
        mesure.version || "Ancienne";

    cellule.appendChild(badge);

    ligne.appendChild(cellule);
}

function tableauVide(tableau, colonnes, message) {

    const ligne = document.createElement("tr");

    const cellule = document.createElement("td");

    cellule.colSpan = colonnes;

    cellule.textContent = message;

    ligne.appendChild(cellule);

    tableau.appendChild(ligne);
}

// ==========================================
// 12. HISTORIQUE DES TRANSMISSIONS
// ==========================================

function actualiserHistorique() {

    const tableau = element("historique");

    tableau.replaceChildren();

    if (mesures.length === 0) {

        tableauVide(
            tableau,
            8,
            "Aucune transmission enregistree."
        );

        return;
    }

    const historique = [...mesures].reverse();

    for (const mesure of historique) {

        const ligne = document.createElement("tr");

        ajouterCellule(
            ligne,
            formaterDate(mesure.date)
        );

        ajouterCellule(
            ligne,
            bpmValide(mesure) ? mesure.bpm : "--"
        );

        ajouterCellule(
            ligne,
            hrvValide(mesure) ? mesure.hrv : "--"
        );

        ajouterBadgeStatut(ligne, mesure);

        ajouterCellule(
            ligne,
            formaterNombre(mesure.rssi)
        );

        ajouterCellule(
            ligne,
            formaterNombre(mesure.snr)
        );

        ajouterCellule(
            ligne,
            configurationMesure(mesure)
        );

        ajouterBadgeVersion(ligne, mesure);

        tableau.appendChild(ligne);
    }
}

// ==========================================
// 13. HISTORIQUE DES ALERTES V13
// ==========================================

async function chargerAlertes() {

    try {

        const alertes = await recupererAPI(
            "/api/alertes"
        );

        const tableau = element("historique-alertes");

        tableau.replaceChildren();

        if (alertes.length === 0) {

            tableauVide(
                tableau,
                7,
                "Aucune alerte V13 enregistree."
            );

            return;
        }

        for (const mesure of alertes) {

            const ligne = document.createElement("tr");

            if (mesure.etat === 1) {

                ligne.className = "ligne-alerte-basse";

            } else if (mesure.etat === 2) {

                ligne.className = "ligne-alerte-haute";

            } else {

                ligne.className = "ligne-surveillance";
            }

            ajouterCellule(
                ligne,
                formaterDate(mesure.date)
            );

            ajouterCellule(
                ligne,
                bpmValide(mesure) ? mesure.bpm : "--"
            );

            ajouterCellule(
                ligne,
                hrvValide(mesure) ? mesure.hrv : "--"
            );

            ajouterBadgeStatut(ligne, mesure);

            ajouterCellule(
                ligne,
                formaterNombre(mesure.rssi)
            );

            ajouterCellule(
                ligne,
                formaterNombre(mesure.snr)
            );

            ajouterBadgeVersion(ligne, mesure);

            tableau.appendChild(ligne);
        }

    } catch (error) {

        console.error(
            "Erreur historique alertes :",
            error
        );
    }
}

// ==========================================
// 14. CHARGEMENT DEPUIS SQLITE
// ==========================================

async function chargerHistorique() {

    try {

        const historique = await recupererAPI(
            "/api/mesures"
        );

        // Fusion avec les mesures recues en direct
        // pour eviter les doublons.

        const fusion = new Map();

        for (const mesure of historique) {

            fusion.set(mesure.id, mesure);
        }

        for (const mesure of mesures) {

            fusion.set(mesure.id, mesure);
        }

        mesures = [...fusion.values()]

            .sort((a, b) => a.id - b.id)

            .slice(-MAX_MESURES);

        actualiserHistorique();

        actualiserGraphiques();

        if (mesures.length > 0) {

            afficherDerniereMesure(
                mesures[mesures.length - 1]
            );
        }

    } catch (error) {

        console.error(
            "Erreur historique :",
            error
        );
    }
}

// ==========================================
// 15. CONNEXION SOCKET.IO
// ==========================================

socket.on("connect", () => {

    afficher(
        "connexion",
        "Serveur connecte"
    );

    element("connexion").className =
        "connexion connecte";

    chargerHistorique();

    chargerStatistiques();

    chargerAlertes();

    console.log("Dashboard connecte");
});

socket.on("disconnect", () => {

    afficher(
        "connexion",
        "Serveur deconnecte"
    );

    element("connexion").className =
        "connexion deconnecte";
});

socket.on("connect_error", () => {

    afficher(
        "connexion",
        "Connexion indisponible"
    );

    element("connexion").className =
        "connexion deconnecte";
});

// ==========================================
// 16. RECEPTION EN TEMPS REEL
// ==========================================

socket.on("ecg-data", mesure => {

    if (!mesure || !nombreValide(mesure.id)) {
        return;
    }

    console.log(
        "Nouvelle mesure recue :",
        mesure
    );

    const existe = mesures.some(
        m => m.id === mesure.id
    );

    if (!existe) {

        mesures.push(mesure);

        mesures.sort((a, b) => a.id - b.id);

        mesures = mesures.slice(-MAX_MESURES);
    }

    afficherDerniereMesure(
        mesures[mesures.length - 1]
    );

    actualiserGraphiques();

    actualiserHistorique();

    chargerStatistiques();

    chargerAlertes();
});

// ==========================================
// 17. INITIALISATION
// ==========================================

async function initialiserDashboard() {

    creerJauges();

    creerGraphiques();

    await chargerConfiguration();

    await Promise.all([

        chargerHistorique(),

        chargerStatistiques(),

        chargerAlertes()
    ]);

    console.log("Dashboard V13 initialise");
}

initialiserDashboard();

;(() => {
 let busy=false; async function refreshNotifications(){if(busy)return;busy=true;const el=id=>document.getElementById(id);try{const r=await fetch('/api/notifications',{cache:'no-store'});if(r.status===403){location.href='/login';return;}if(!r.ok)throw Error();const rows=await r.json();const sent=rows.filter(n=>n.statut==='envoye');el('notif-total').textContent=sent.length;el('notif-high').textContent=sent.filter(n=>n.etat===2).length;el('notif-low').textContent=sent.filter(n=>n.etat===1).length;const body=el('notif-rows');body.replaceChildren();for(const n of rows){const tr=body.insertRow();for(const v of [new Date(n.date).toLocaleString('fr-FR'),n.mesure_id,n.etat===1?'Bradycardie simulée':n.etat===2?'Tachycardie simulée':'Autre',n.bpm??'—',({envoye:'Envoyé',en_cours:'En cours',erreur:'Erreur'})[n.statut]??n.statut])tr.insertCell().textContent=v;}el('notif-status').textContent=rows.length?'Actualisé à '+new Date().toLocaleTimeString('fr-FR'):'Aucune notification enregistrée.';}catch{el('notif-status').textContent='Historique indisponible — nouvelle tentative automatique.';}finally{busy=false;}} refreshNotifications();setInterval(refreshNotifications,5000);})();
