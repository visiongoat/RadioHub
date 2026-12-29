// Brush IDs are shared with the mobile player. The note and listening ear
// have reserved IDs, independent of how the gallery groups its figures.
export const categories = ["All", "Radio", "Animals", "Nature", "Objects"] as const;
export type Category = (typeof categories)[number];

const names = [
  "Butterfly",
  "Whirlpool",
  "Pinwheel",
  "Swallow",
  "Koi",
  "Fern",
  "Hummingbird",
  "Jellyfish",
  "Water lily",
  "Dolphin",
  "Manta ray",
  "Dragonfly",
  "Seahorse",
  "Peacock",
  "Turtle",
  "Octopus",
  "Cat",
  "Owl",
  "Whale",
  "Flamingo",
  "Rabbit",
  "Deer",
  "Fox",
  "Crab",
  "Swan",
  "Seashell",
  "Bat",
  "Elephant",
  "Starfish",
  "Snail",
  "Bee",
  "Sea lion",
  "Bonsai",
  "Maple",
  "Peaks",
  "Wave",
  "Mushroom",
  "Pine cone",
  "Dandelion",
  "Storm",
  "Saturn",
  "Crescent",
  "Comet",
  "Snowflake",
  "Flame",
  "Cactus",
  "Palm tree",
  "Droplet",
  "Sailboat",
  "Umbrella",
  "Coffee",
  "Balloon",
  "Guitar",
  "Bicycle",
  "Harp",
  "Paper plane",
  "Hourglass",
  "Headphones",
  "Crown",
  "Gramophone",
  "Kite",
  "Mask",
  "Drum",
  "Book",
];

function subject(id: number): Category {
  if (id >= 49) return "Objects";
  if (id >= 33 || [2, 3, 6, 9].includes(id)) return "Nature";
  return "Animals";
}

export const radioSheetStart = 66;
const radioNames = [
  "Listening ear",
  "Studio microphone",
  "Broadcast tower",
  "Pocket radio",
  "Studio monitor",
  "Mixing desk",
  "Cassette",
  "Turntable",
  "Reel-to-reel",
  "VU meter",
  "Sound wave",
  "Satellite dish",
  "Satellite",
  "Stage microphone",
  "Megaphone",
  "World radio",
];

export const figures = [
  { id: 65, name: "Mega note", category: "All" as const },
  ...names.map((name, i) => ({ id: i + 1, name, category: subject(i + 1) })),
  ...radioNames.map((name, i) => ({ id: radioSheetStart + i, name, category: "Radio" as const })),
];

export function figuresIn(category: Category) {
  return category === "All" ? figures : figures.filter((figure) => figure.category === category);
}
