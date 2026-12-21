
require("dotenv").config();

const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE == null ? Number(process.env.SMTP_PORT || 465) === 465 : process.env.SMTP_SECURE === "true",
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

async function testerEmail() {
    if (!require("./notifications-v16").config(process.env).complete) { console.error("Configuration SMTP ou destinataire de test incomplet."); process.exitCode=1; return; }
    try {
        await transporter.verify();

        console.log("Connexion SMTP Gmail reussie");

        const info = await transporter.sendMail({
            from: `"Holter ECG IoT" <${process.env.SMTP_USER}>`,
            to: process.env.PATIENT_EMAIL,
            subject: "Holter ECG IoT - Test de notification",

            text: `
Bonjour,

Ceci est un message de test de notre plateforme
Holter ECG IoT V16.

Scenario experimental :
- Frequence cardiaque simulee : 105 BPM
- Seuil superieur experimental : 90 BPM
- Etat : Tachycardie simulee

Le mecanisme de notification par email est operationnel.

Ce message utilise des donnees fictives
et ne constitue pas un diagnostic medical.

Cordialement,
Equipe Holter ECG IoT
            `
        });

        if (!info.accepted?.length) throw Error("Destinataire non accepte");
        console.log("Email envoye avec succes !");
        console.log("Message ID :", info.messageId);

    } catch (error) {
        console.error("Erreur SMTP :", error.code || "SMTP");
        process.exitCode = 1;
    }
}

testerEmail();
