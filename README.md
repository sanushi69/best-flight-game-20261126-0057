[![make.fun](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/c/best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/sanushi69/best-flight-game-20261126-0057/rank.svg)](https://make.fun/c/best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/sanushi69/best-flight-game-20261126-0057/reward.svg)](https://make.fun/c/best-flight-game-20261126-0057)

# Skyline Courier

A complete, original flight game for the [make.fun "Make the best flight game" bounty](https://make.fun/c/best-flight-game-20261126-0057). It plays offline in a desktop browser from static files — no build step, no network request.

You are a courier pilot over Coral Bay at golden hour: sea to the east, a mountain ridge to the west, a river valley, a lit-up city grid, and one runway home. Fly three sorties — **Ring Run** (8 rings down the coast), **Island Hop** (3 long beacon legs), and **Storm Sprint** (6 low rings, 180 seconds, gusts) — then land on runway 09. Throttle, pitch, roll and fuel all matter: fly too slow and the wing stalls, fly too hard into the ground and the sortie ends.

## Controls

- **W / S** or **↑ / ↓** — pitch (climb / dive)
- **A / D** or **← / →** — roll and turn
- **Shift / Ctrl** — throttle up / down
- **Mouse** — steer by pointer position
- **G** — landing gear, **B** — brakes, **P** — pause, **M** — mute, **R** — restart

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library.
