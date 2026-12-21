// Décodeur reconstitué à partir du format de trame V13 de l'Arduino.
function decodeUplink(input) {
  const b = input.bytes;
  if (input.fPort !== 1 || !Array.isArray(b) || b.length !== 4)
    return { errors: ['Trame Holter attendue : fPort 1, 4 octets'] };
  const labels = [
    'Dans les seuils', 'Alerte fréquence basse', 'Alerte fréquence élevée',
    'Signal invalide', 'Surveillance basse', 'Surveillance haute'
  ];
  const etat = b[3];
  if (!Number.isInteger(etat) || etat < 0 || etat >= labels.length)
    return { errors: ['Etat inconnu'] };
  return { data: { bpm: b[0], hrv: (b[1] << 8) | b[2], etat, statut: labels[etat] } };
}
