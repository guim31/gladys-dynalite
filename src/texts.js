// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface. German says "du", Spanish "usted". Brands are not translated.
// -----------------------------------------------------------------------------

// Feature and device names, in the `language` of the configuration. They are
// frozen in Gladys once a device is created.
export const NAMES = {
  en: {
    area: (n) => `Area ${n}`,
    channel: (n) => `Channel ${n}`,
    preset: 'Preset',
    light: 'Light',
    brightness: 'Brightness',
    switch: 'Switch',
    cover: 'Blind',
    presetOption: (n) => `Preset ${n}`,
    on: 'On',
    off: 'Off',
  },
  fr: {
    area: (n) => `Zone ${n}`,
    channel: (n) => `Canal ${n}`,
    preset: 'Préréglage',
    light: 'Éclairage',
    brightness: 'Luminosité',
    switch: 'Interrupteur',
    cover: 'Volet',
    presetOption: (n) => `Préréglage ${n}`,
    on: 'Allumé',
    off: 'Éteint',
  },
  de: {
    area: (n) => `Bereich ${n}`,
    channel: (n) => `Kanal ${n}`,
    preset: 'Preset',
    light: 'Licht',
    brightness: 'Helligkeit',
    switch: 'Schalter',
    cover: 'Rollladen',
    presetOption: (n) => `Preset ${n}`,
    on: 'An',
    off: 'Aus',
  },
  es: {
    area: (n) => `Zona ${n}`,
    channel: (n) => `Canal ${n}`,
    preset: 'Preajuste',
    light: 'Luz',
    brightness: 'Brillo',
    switch: 'Interruptor',
    cover: 'Persiana',
    presetOption: (n) => `Preajuste ${n}`,
    on: 'Encendido',
    off: 'Apagado',
  },
};

/** An error whose message is shown in red by Gladys, in the user's language. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the address of the Dynalite gateway in the configuration.',
    fr: "Saisissez l'adresse de la passerelle Dynalite dans la configuration.",
    de: 'Gib die Adresse des Dynalite-Gateways in der Konfiguration ein.',
    es: 'Introduzca la dirección de la pasarela Dynalite en la configuración.',
  },
  invalidHost: {
    en: 'The gateway address is not valid: enter an IP address or a host name.',
    fr: "L'adresse de la passerelle n'est pas valide : saisissez une adresse IP ou un nom d'hôte.",
    de: 'Die Gateway-Adresse ist ungültig: Gib eine IP-Adresse oder einen Hostnamen ein.',
    es: 'La dirección de la pasarela no es válida: introduzca una dirección IP o un nombre de host.',
  },
  unreachable: {
    en: 'The Dynalite gateway does not answer: check its address, its port and the network.',
    fr: 'La passerelle Dynalite ne répond pas : vérifiez son adresse, son port et le réseau.',
    de: 'Das Dynalite-Gateway antwortet nicht: Prüfe Adresse, Port und Netzwerk.',
    es: 'La pasarela Dynalite no responde: compruebe su dirección, su puerto y la red.',
  },
};

export const INIT_FAILED = {
  en: 'The Dynalite integration could not start: see its logs.',
  fr: "L'intégration Dynalite n'a pas pu démarrer : consultez ses journaux.",
  de: 'Die Dynalite-Integration konnte nicht starten: Sieh dir ihre Protokolle an.',
  es: 'La integración Dynalite no pudo iniciarse: consulte sus registros.',
};

export const FAILURE = {
  notConnected: {
    en: 'The Dynalite gateway is not connected.',
    fr: "La passerelle Dynalite n'est pas connectée.",
    de: 'Das Dynalite-Gateway ist nicht verbunden.',
    es: 'La pasarela Dynalite no está conectada.',
  },
  notArea: {
    en: 'Choose a Dynalite area (a device with a preset selector).',
    fr: 'Choisissez une zone Dynalite (un appareil avec un sélecteur de préréglage).',
    de: 'Wähle einen Dynalite-Bereich (ein Gerät mit Preset-Auswahl).',
    es: 'Elija una zona Dynalite (un dispositivo con un selector de preajuste).',
  },
  badPreset: {
    en: 'The preset must be a whole number from 1 to 255.',
    fr: 'Le préréglage doit être un nombre entier de 1 à 255.',
    de: 'Das Preset muss eine ganze Zahl von 1 bis 255 sein.',
    es: 'El preajuste debe ser un número entero de 1 a 255.',
  },
  badFade: {
    en: 'The fade must be 0 to 1310 seconds.',
    fr: 'Le fondu doit durer de 0 à 1310 secondes.',
    de: 'Die Überblendung muss 0 bis 1310 Sekunden dauern.',
    es: 'El fundido debe durar de 0 a 1310 segundos.',
  },
};

const list = (items) => items.join(', ');

/** Report of the "Test the connection" action. */
export function checkMessage({ host, port, answered, total, seen, unknown, errors }) {
  const parts = {
    en: [`Connected to ${host}:${port}. ${answered} of ${total} areas answered.`],
    fr: [`Connecté à ${host}:${port}. ${answered} zones sur ${total} ont répondu.`],
    de: [`Verbunden mit ${host}:${port}. ${answered} von ${total} Bereichen haben geantwortet.`],
    es: [`Conectado a ${host}:${port}. Respondieron ${answered} de ${total} zonas.`],
  };
  if (seen.length > 0) {
    parts.en.push(`Seen on the bus: areas ${list(seen)}.`);
    parts.fr.push(`Vu sur le bus : zones ${list(seen)}.`);
    parts.de.push(`Auf dem Bus gesehen: Bereiche ${list(seen)}.`);
    parts.es.push(`Visto en el bus: zonas ${list(seen)}.`);
  }
  if (unknown.length > 0) {
    parts.en.push(`Not described: ${list(unknown)}.`);
    parts.fr.push(`Non décrites : ${list(unknown)}.`);
    parts.de.push(`Nicht beschrieben: ${list(unknown)}.`);
    parts.es.push(`No descritas: ${list(unknown)}.`);
  }
  if (errors.length > 0) {
    parts.en.push(`Ignored in the areas: ${errors.join('; ')}.`);
    parts.fr.push(`Ignoré dans les zones : ${errors.join('; ')}.`);
    parts.de.push(`In den Bereichen ignoriert: ${errors.join('; ')}.`);
    parts.es.push(`Ignorado en las zonas: ${errors.join('; ')}.`);
  }
  return Object.fromEntries(Object.entries(parts).map(([lang, text]) => [lang, text.join(' ')]));
}

/** The connection failure of the check, with the address tried. */
export function unreachableMessage(host, port) {
  return {
    en: `No answer from the Dynalite gateway at ${host}:${port}: check its address, its port and the network.`,
    fr: `Pas de réponse de la passerelle Dynalite à ${host}:${port} : vérifiez son adresse, son port et le réseau.`,
    de: `Keine Antwort vom Dynalite-Gateway unter ${host}:${port}: Prüfe Adresse, Port und Netzwerk.`,
    es: `Sin respuesta de la pasarela Dynalite en ${host}:${port}: compruebe su dirección, su puerto y la red.`,
  };
}

/** The check reached the gateway, but no area answered and the bus stayed silent. */
export function noAnswerMessage(host, port) {
  return {
    en: `Connected to ${host}:${port}, but no area answered and nothing was seen on the bus: check the area numbers.`,
    fr: `Connecté à ${host}:${port}, mais aucune zone n'a répondu et rien n'a été vu sur le bus : vérifiez les numéros des zones.`,
    de: `Verbunden mit ${host}:${port}, aber kein Bereich hat geantwortet und auf dem Bus war nichts zu sehen: Prüfe die Bereichsnummern.`,
    es: `Conectado a ${host}:${port}, pero ninguna zona respondió y no se vio nada en el bus: compruebe los números de las zonas.`,
  };
}

/** Widget toast: a preset was selected. */
export function presetSelected(name) {
  return {
    en: `${name} selected`,
    fr: `${name} sélectionné`,
    de: `${name} ausgewählt`,
    es: `${name} seleccionado`,
  };
}
