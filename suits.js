// ─────────────────────────────────────────────────────────────
//  Suit timeline data. Edit freely: order here = order on the timeline.
//
//  img     → path to the picture. Suits whose file doesn't exist yet are
//            left off the timeline until you add it.
//  glow    → colour of the glow, the podium ring and the timeline needle.
//  shape   → 'suit' (default), 'bulky' (Hulkbuster) or 'doom'.
// ─────────────────────────────────────────────────────────────
const rileyModel = 'assets/models/grant-riley/scene.gltf';
window.SUITS = [
  { id: 'mk01', model: 'assets/models/mk01/scene.gltf', license: 'CC BY-NC-SA 4.0', mark: 'MK 1',     name: 'Mark 1',      film: 'Iron Man',                    year: 2008,
    line: 'Built in a cave from scrap and missile parts.',
    img: 'assets/suits/mk01.webp', glow: '#c8873a',
    colors: { body: '#5d6062', trim: '#8a8c88', eyes: '#ffcf73' } },

  { id: 'mk02', model: 'assets/models/light/scene.gltf', mark: 'MK 2',    name: 'Mark 2',     film: 'Iron Man',                    year: 2008,
    line: 'The silver prototype. First real flight.',
    img: 'assets/suits/mk02.webp', glow: '#8fb8d6',
    colors: { body: '#b9bfc5', trim: '#e3e6e9', eyes: '#bfe8ff' } },

  { id: 'mk03', model: rileyModel, finish: 'mark3', license: 'CC BY-NC 4.0', mark: 'MK 3',   name: 'Mark 3',    film: 'Iron Man',                    year: 2008,
    line: 'Red and gold. The one that started it all.',
    img: 'assets/suits/mk03.webp', glow: '#d23b2f',
    colors: { body: '#b3202a', trim: '#d9a93a', eyes: '#cfeeff' } },



  { id: 'mk05', mark: 'MK 5',     name: 'Mark 5',      film: 'Iron Man 2',                  year: 2010,
    line: 'A whole suit folded into a briefcase.',
    img: 'assets/suits/mk05.webp', glow: '#c9ced3',
    colors: { body: '#b8bcc0', trim: '#a3232b', eyes: '#cfeeff' } },

  { id: 'mk06', mark: 'MK 6',    name: 'Mark 6',     film: 'Iron Man 2',                  year: 2010,
    line: 'A new element, and a triangle reactor.',
    img: 'assets/suits/mk06.webp', glow: '#e04a3a', reactor: 'triangle',
    colors: { body: '#b61d26', trim: '#d4a238', eyes: '#d6f3ff' } },

  { id: 'mk07', model: 'assets/models/mk07/scene.gltf', mark: 'MK 7',   name: 'Mark 7',    film: 'The Avengers',                year: 2012,
    line: 'Deployed mid-fall above Stark Tower.',
    img: 'assets/suits/mk07.webp', glow: '#ff5a3a', reactor: 'triangle',
    colors: { body: '#a8111c', trim: '#c9a24a', eyes: '#d6f3ff' } },

  { id: 'mk42', model: 'assets/models/mk42.glb', mark: 'MK 42',  name: 'Mark 42',   film: 'Iron Man 3',                  year: 2013,
    line: 'Modular pieces that fly to him on command.',
    img: 'assets/suits/mk42.webp', glow: '#e7b23f',
    colors: { body: '#c99a2e', trim: '#a81c24', eyes: '#d6f3ff' } },



  { id: 'mk44', model: 'assets/models/mk44/scene.gltf', mark: 'MK 44',  name: 'Hulkbuster',  film: 'Avengers: Age of Ultron',     year: 2015,
    line: 'Heavy backup for one very angry friend.',
    img: 'assets/suits/mk44.webp', glow: '#f05b2c', shape: 'bulky',
    colors: { body: '#a3121c', trim: '#c9a24a', eyes: '#d6f3ff' } },

  { id: 'mk46', mark: 'MK 46',  name: 'Mark 46',   film: 'Captain America: Civil War',  year: 2016,
    line: 'Sleeker armour for a team split in two.',
    img: 'assets/suits/mk46.webp', glow: '#c8342f',
    colors: { body: '#8e1a1f', trim: '#c79a3a', eyes: '#d6f3ff' } },

  { id: 'mk47', mark: 'MK 47', name: 'Mark 47',  film: 'Spider-Man: Homecoming',      year: 2017,
    line: 'Flown remotely while mentoring a kid from Queens.',
    img: 'assets/suits/mk47.webp', glow: '#d93a3a',
    colors: { body: '#9c0f1c', trim: '#d9dde1', eyes: '#d6f3ff' } },

  { id: 'mk50', model: 'assets/models/mk50.glb', mark: 'MK 50',     name: 'Mark 50',      film: 'Avengers: Infinity War',      year: 2018,
    line: 'Nanotech. The whole suit lives in the reactor.',
    img: 'assets/suits/mk50.webp', glow: '#4fb8ff',
    colors: { body: '#7f0f17', trim: '#c48a2c', eyes: '#9fe0ff' } },

  { id: 'mk85', model: 'assets/models/mk85/scene.gltf',  mark: 'MK 85', name: 'Mark 85',  film: 'Avengers: Endgame',           year: 2019,
    line: 'The last Iron Man suit.',
    img: 'assets/suits/mk85.webp', glow: '#f2b84a',
    colors: { body: '#8d1d1f', trim: '#d4a64a', eyes: '#ffe2a8' } },

  { id: 'doom', shape: 'doom', model: 'assets/models/doom.glb', mark: 'Doom', name: 'Doctor Doom',
    film: 'Avengers: Doomsday', year: 2026, line: 'Victor von Doom', glow: '#49f09c',
    colors: {body:'#096740', trim:'#042917', eyes:'#8affe0'} },
];

window.MODEL_CREDITS = {
  mk01: 'Nathang30',
  mk03: 'Grant Riley',
  mk02: 'El_Scrubster',
  mk07: 'benjamin.borromeo',
  mk44: 'Ahad4940',
  mk42: 'Joe Nicolas',
  mk50: '3D Resource',
  mk85: 'LLIypuk',
  doom: 'Little Cammie',
};

// Logo filenames relative to assets/logos, keyed by film slug.
// Artwork from https://www.marvel.com/movies
window.MOVIE_LOGOS = {
  "avengers-doomsday": "avengers-doomsday.webp",
  "avengers-endgame": "avengers-endgame.webp",
  "avengers-infinity-war": "avengers-infinity-war.webp",
  "spider-man-homecoming": "spider-man-homecoming.webp",
  "captain-america-civil-war": "captain-america-civil-war.webp",
  "avengers-age-of-ultron": "avengers-age-of-ultron.webp",
  "the-avengers": "the-avengers.webp",
  "iron-man-2": "iron-man-2.webp",
  "iron-man-3": "iron-man-3.webp",
  "iron-man": "iron-man.webp"
};
