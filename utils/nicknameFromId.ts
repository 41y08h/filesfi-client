const ADJECTIVES = [
  "Amber",
  "Aqua",
  "Brisk",
  "Bright",
  "Calm",
  "Clear",
  "Cloud",
  "Cobalt",
  "Copper",
  "Coral",
  "Crisp",
  "Dawn",
  "Dusk",
  "Emerald",
  "Frost",
  "Golden",
  "Harbor",
  "Jade",
  "Lucky",
  "Maple",
  "Misty",
  "Noble",
  "Pixel",
  "Polar",
  "Prism",
  "Quiet",
  "River",
  "Ruby",
  "Silver",
  "Solar",
  "Spark",
  "Star",
  "Swift",
  "Terra",
  "Velvet",
  "Wild",
];

const NOUNS = [
  "Badger",
  "Bear",
  "Breeze",
  "Cedar",
  "Comet",
  "Condor",
  "Crane",
  "Dolphin",
  "Eagle",
  "Falcon",
  "Finch",
  "Fox",
  "Gale",
  "Hawk",
  "Heron",
  "Jay",
  "Koala",
  "Lark",
  "Lynx",
  "Otter",
  "Owl",
  "Panda",
  "Puffin",
  "Raven",
  "Robin",
  "Seal",
  "Sparrow",
  "Swan",
  "Tiger",
  "Wren",
  "Wolf",
  "Zephyr",
];

/**
 * Deterministically maps an internal numeric peer ID to a friendly two-word
 * nickname so every device always has a readable name even before server metadata
 * arrives or when talking to a signaling node without nickname assignment.
 */
export default function nicknameFromId(id: number): string {
  const n = Math.abs(Math.trunc(id)) || 1;
  const hash = ((n * 2654435761) >>> 0) % (ADJECTIVES.length * NOUNS.length);
  const adj = ADJECTIVES[Math.floor(hash / NOUNS.length)];
  const noun = NOUNS[hash % NOUNS.length];
  return `${adj} ${noun}`;
}
