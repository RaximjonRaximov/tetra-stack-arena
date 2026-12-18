# 🟪 Tetra Stack Arena

A guideline-style falling-block puzzle game in the browser, with a **Node.js/Express backend that replays every submitted game frame by frame** before the score goes on a leaderboard. You can watch the top runs as replays.

![stack](https://img.shields.io/badge/HTML5-Canvas-a855f7) ![audio](https://img.shields.io/badge/Web%20Audio-synth-22d3ee) ![node](https://img.shields.io/badge/Node.js-Express-3c873a) ![tests](https://img.shields.io/badge/tests-13%20passing-brightgreen)

## Features

**Gameplay engine** (`public/engine.js`, shared by the browser and the server)
- **SRS rotation** with the full JLSTZ and I wall-kick tables
- **7-bag randomiser** (seeded mulberry32), 5-piece preview and **hold**
- **T-spin detection** with the 3-corner rule, including T-spin mini
- Guideline scoring: Single/Double/Triple/Tetris, T-spins, **back-to-back ×1.5**, **combos** and **perfect clear** bonuses, plus soft/hard drop points
- Guideline gravity curve up to 20G, a 0.5 s **lock delay** with up to 15 move resets, and lock-out/block-out top-out
- Fully **deterministic and frame-based** at 60 fps, so the same seed and inputs always give the same game

**Modes**: Marathon (150 lines, the level goes up every 10) · Sprint 40L (fastest time) · **Daily Challenge** (everyone gets the same piece sequence today) · Ultra 2:00

**Client**
- Adjustable **DAS / ARR / soft-drop speed** (including instant), ghost piece, screen shake
- Canvas renderer with glossy blocks, line-clear flashes, particles and floating "T-SPIN DOUBLE · BACK-TO-BACK" callouts
- Web Audio sound effects synthesised in code (no audio files)
- **AI attract mode**: on the menu, a built-in bot (El-Tetris / Dellacherie heuristics, `public/ai.js`) plays live in the background
- Touch controls on mobile, pause on blur, a 3-2-1 countdown

**Backend & anti-cheat**
- `POST /api/games`: the **server chooses the seed**, so players can't fish for a good sequence
- `POST /api/scores`: the client sends its key presses. The server **replays them with the same engine** and accepts the score only if the result matches, the game ended, and it didn't finish faster than real time
- One entry per player per board (a new run replaces it only if it's better), separate daily boards, stored **replays** for the top 25
- JSON file storage with atomic writes

## Run it

```bash
git clone https://github.com/RaximjonRaximov/tetra-stack-arena.git
cd tetra-stack-arena
npm install
npm start            # http://localhost:3000
npm test             # 13 tests: engine + API
```

Docker:

```bash
docker build -t tetra-stack-arena .
docker run -p 3000:3000 -v tetra-data:/data tetra-stack-arena
```

Environment: `PORT` (default 3000), `DATA_FILE` (default `./data/db.json`).

## Controls

| Key | Action |
| --- | --- |
| ← → | Move (DAS/ARR) |
| ↓ | Soft drop |
| Space | Hard drop |
| ↑ / X | Rotate right |
| Z / Ctrl | Rotate left |
| C / Shift | Hold |
| Esc / P | Pause |
| R | Restart |
| M | Mute |

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/modes` | Game modes |
| POST | `/api/games` | `{ mode }` → `{ gameId, seed, day }` |
| POST | `/api/scores` | `{ gameId, name, inputs: [[frame, "LC"]...], endFrame, claimed: { score, lines } }`: replayed and verified |
| GET | `/api/leaderboard?mode=&day=&limit=` | Leaderboard (Sprint ranks by frames, the rest by score) |
| GET | `/api/replays/:id` | Seed + inputs for a top run |
| GET | `/api/players/:name` | Player stats |
| GET | `/api/stats` | Global totals (verified/rejected games, lines, players) |

Input codes: `L` left, `R` right, `D` soft drop, `H` hard drop, `C` rotate right, `W` rotate left, `X` hold.

## Project layout

```
server.js            Express API, replay verification, leaderboards
src/store.js         JSON persistence (debounced, atomic)
public/engine.js     Deterministic game engine (UMD, also used by the server)
public/ai.js         Placement-search bot (attract mode + tests)
public/render.js     Canvas renderer and effects
public/audio.js      Web Audio sound effects
public/app.js        Game loop, input handling, menus, replays
test/                node:test engine and API tests
```

## License
MIT
