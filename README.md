![Only Blood: the title, bleeding, over the way out of the skull](web/img/share.jpg)

# Only Blood

You are inside a living body, and it is filling with blood. Climb from the heel to the top of the skull. Fall too far and you go all the way back down.

**[Play it in your browser](https://nearbycoder.github.io/only-blood/)**

The name is also the tech stack. The game is written in [Blood](https://blood-lang.org/), a new programming language, and compiled to one WebAssembly file with no host imports. JavaScript and GLSL draw what the Blood code decides.

| | |
|---|---|
| ![The gut](docs/shot-2.jpg) | ![The heart](docs/shot-4.jpg) |
| ![The brain, with an eye watching](docs/shot-5.jpg) | Ten regions: heel, shin, knee, thigh, gut, viscera, lungs, heart, throat, brain. Each body is generated from a blood type and four hex digits, such as `O− 4F2A`. Get out, and the next body is bloodier. |

## Controls

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Move | WASD or arrows | Left stick | Left thumb |
| Look | Mouse | Right stick | Right thumb |
| Jump, and again in the air | Space | A or RB | Button |
| Sprint | Shift | X, RT or left stick click | Push the stick to its edge |
| Pause | Esc or P | Start | Pause button |

Jump on the heartbeat to go higher. Severed arteries throw you when they spurt. Heart valves shut on the beat. A short fall can be caught, but one longer than about ten metres cannot.

Settings has a practice mode, and a switch for less shake and flashing.

## What is simulated

| | How | Where |
|---|---|---|
| Heart and circulation | Closed loop of four elastic chambers and four valves at 2 kHz. The ECG, blood pressure, heart sounds and pulse wave all come from it. | [`physio.blood`](core/physio.blood) |
| Organs | Signed distance fields, used both to build the meshes and to collide with them. They breathe, beat, squeeze and twitch. | [`anatomy.blood`](core/anatomy.blood), [`body.blood`](core/body.blood) |
| Loose blood | Up to 7,200 SPH particles that collide with the organs and with you, on their own thread | [`fluid.blood`](core/fluid.blood) |
| Rising blood | A damped wave surface that takes every splash | [`sea.blood`](core/sea.blood) |
| Blood on the walls, the visor and the title | A thin-film flow solver on the GPU | [`shaders.js`](web/js/shaders.js), [`title.js`](web/js/title.js) |
| Climber | Controller in equal substeps of at most 1/120 s, with procedural animation | [`player.blood`](core/player.blood), [`rig.blood`](core/rig.blood) |

All sound is synthesised in the browser. There are no recorded sounds, models or image textures.

It is a game, not a medical model. The pressures are in a healthy range, but the anatomy is arranged for climbing.

## Run it

The compiled WebAssembly is in the repo, so any static server works:

```sh
python3 -m http.server -d web 8000
```

Then open <http://localhost:8000>. You need WebGL 2 with float render targets, which current desktop browsers have.

## Change the Blood code

You need [Blood 0.0.19](https://github.com/anomalyco/blood/releases/tag/v0.0.19), Clang 16 or newer, and `wasm-ld`. If the last two are not on your `PATH`, set `BLOOD_CC` and `BLOOD_WASM_LD`. Blood is pre-release, so other versions may not compile this code.

```sh
tools/build.sh                      # core/*.blood -> web/wasm/only_blood.wasm
(cd core && blood test --release)   # unit tests
node tools/climb.mjs 40 0,1,3       # a bot climbs 120 bodies, to prove they can be finished
```

`core/abi.blood` and `web/js/core.js` are the two halves of the interface between Blood and the browser. Change them together.

Pushing to `main` runs all of the above and deploys `web/` to GitHub Pages.

## Licence

[MIT](LICENSE). The fonts in `web/fonts` are under the SIL Open Font License, included next to them.
