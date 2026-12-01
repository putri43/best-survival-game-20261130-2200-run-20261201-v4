# Tidebound Deep — survive the reef, not the island

[![bounty](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/putri43/best-survival-game-20261130-2200-run-20261201-v4/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/putri43/best-survival-game-20261130-2200-run-20261201-v4/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)

A complete underwater survival game for the [best-survival-game-20261130-2200](https://make.fun/bounty/best-survival-game-20261130-2200) bounty. You are Marin, a diver stranded in a sunken reef. There is no island, no campfire, no wolves — the survival clock is **oxygen**, it drains constantly and faster the deeper you dive, and the best salvage is always down where the sharks patrol.

## How to play

| Key | Action |
| --- | --- |
| WASD / arrows | Swim |
| E (hold) | Gather from a nearby kelp stalk, coral or salvage node |
| 1 | Build bubble dome (5 salvage + 3 coral) at the marked site — air + light |
| 2 | Craft harpoon (2 salvage + 2 kelp) |
| 3 | Craft air tank (4 kelp + 2 salvage) — max oxygen 140, slower drain |
| Space | Harpoon thrust at a shark |
| Q | Eat kelp (+14 oxygen) |
| Enter / R | Dive / dive again |

Gather kelp in the shallow forest, coral in the mid garden, salvage at the deep wreck. Refill oxygen at air vents (catch the rising bubbles), inside the dome, or by eating kelp. By day sharks patrol the deep and are avoidable; at night they hunt the shallows — the dome's light holds them circling at its edge, and the harpoon drives them off. Survive to dawn of Day 4.

## Run it

```sh
node serve.ts            # play at http://localhost:8080
```

Screenshots are real renders of the game: `node serve.ts`, then open
`?shot=cover` (dusk), `?shot=day` (midday gather), `?shot=night` (dome defence),
`?shot=dawn` (Day 4 survived) — each stages a real play session through the
same simulation the player uses (real gathers, real crafts with real costs,
real shark spawns, real oxygen drain) and freezes one frame.

## Build the submission

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

Node 22, standard library only. No dependencies, no network.

## License

MIT — see [LICENSE](LICENSE).
