// IDs follow the mobile brush definitions and the 9x8 thumbnail sheet.
// The Mega note is featured first in All, outside the three subject groups.
export const categories = ["All", "Animals", "Nature", "Objects"] as const;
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

export const figures = [
  { id: 65, name: "Mega note", category: "All" as const },
  ...names.map((name, i) => ({ id: i + 1, name, category: subject(i + 1) })),
];

export function figuresIn(category: Category) {
  return category === "All" ? figures : figures.filter((figure) => figure.category === category);
}
