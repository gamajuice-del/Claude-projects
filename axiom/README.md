# AXIOM

**One kind of thing. One law. Everything else is what happens.**

AXIOM is a space exploration game in which nothing is scripted except the particles and the law they follow. There is no code for stars, planets, surfaces, atmospheres, molecules or life. The universe begins as a few turning clouds of particles; whatever forms after that, the particles made.

This is the second version. The first had separate hand-written models for stars, planetary surfaces and a polymer "life" layer, each tuned until it gave the results I wanted. That was procedural generation dressed up as physics, so it was thrown away.

## Running it

AXIOM runs on the GPU through WebGPU: a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows. Serve the folder and open it:

```
cd axiom
python3 -m http.server 8000
# open http://localhost:8000
```

Choose how many particles to simulate. 262,144 suits a desktop graphics card; start with 131,072 on integrated graphics. The seed is in the URL (`#seed12345`).

## The whole law

Everything hand-written about reality is in [`src/laws.js`](src/laws.js) (types and constants) and the force pass of [`src/sim.js`](src/sim.js) (how they apply).

**Particles.** Eight types. A type is only six numbers:
* a charge number Z,
* a valence (how many bonds it can hold),
* a bonding affinity,
* a size,
* a stickiness,
* how strongly it absorbs light.

Mass comes from Z and one nuclear binding table.

**Between any two particles, one force law:**
* gravity;
* a soft repulsive core;
* a weak attraction out to 2.5 particle widths, set by both particles' stickiness;
* a bond. Two particles with free valence that come close enough become bonded. A bond pulls them to a preferred separation and stores energy set by the difference in their affinities. It breaks if stretched past that energy. Forming and breaking are agreed by both particles.

**Fusion.** Two particles whose cores are squeezed together harder than a barrier proportional to Z₁·Z₂ may fuse, with a small chance per step, like tunnelling. They become one particle of type Z₁ + Z₂ and release the mass that vanished as heat. The binding table peaks at Z = 7, so fusing beyond that would cost energy and does not happen.

**Heat and light.** Heat is just how fast a particle moves relative to its neighbours. Hot particles with open space around them radiate. Radiated energy spreads outward and is absorbed by particles that face it, which warms them and pushes them slightly. Nothing moves faster than light.

## What emerged in testing

These are from headless runs of one 16,384-particle cloud on a software GPU (`node tools/probe.js`). Nothing was written for any of them.

| | |
|---|---|
| ![The cloud collapsing and heating](docs/1-collapse.png) | ![A ring with an empty centre](docs/2-ring.png) |
| Step 800: the cloud collapses. Bonds form (Ae₂, QsAe, KyAe…), and collisions heat it until particles begin to fuse. | Step 2,000: light from the hot, fusing matter pushes outward harder than gravity pulls inward and clears the centre. The ring starts to break into lobes. |
| ![Four separate bodies](docs/3-fragments.png) | ![One body up close](docs/4-layered-body.png) |
| Step 3,500: four separate bodies of 2,000 to 3,900 particles orbit one another, linked by thin filaments. | Up close, one body is layered. A core of heavy atoms (Mx red, Xn green, Vy blue, Ky dark), held by a 435-particle bonded network, sits under an envelope of Nobilon and Aether. |

What did not happen in these runs:
* **No sustained star.** Fusion peaked and then faded as the clumps radiated heat faster than fusion replaced it; by step 3,500 they were dark. Clouds in the full-size universe are four to eight times larger, with deeper gravity, but I have not been able to run one long enough to see whether they sustain fusion.
* **Nothing that copies itself.** The bonded structures are networks and small molecules.

The full-size universe (262,144 particles or more) needs a real graphics card, and its performance there is untested.

## Honest notes

These are modelling choices made so a browser can run hundreds of thousands of particles. They apply to every particle everywhere; none is aimed at a particular outcome.

* **Two dimensions.** Gravity falls off as 1/r² (like a 3D world seen edge-on). Light falls off as 1/r, which is what conserves energy in 2D.
* **Gravity and light are summed through a grid pyramid**, like a Barnes–Hut tree: fine nearby, coarse far away. Within a few particle widths, gravity is smoothed.
* **Light is shaded and conserved.** A particle receives less light the more particles lie between it and the source. The total absorbed in a step is scaled so it never exceeds the total emitted. Without that cap, dense matter absorbed more light than existed and ran away.
* **Particles that drift past the edge of the simulated region are lost.**
* **Fusion is chancy.** A deep enough collision only fuses with a small chance per step. Without that, each fusion's energy (twice the barrier) set off its neighbours and whole clouds detonated at once.
* **Nothing moves faster than light** (10 particle widths per unit time). This doubles as the speed that sets how hard light pushes.
* **Instruments only read.** They copy the particles off the GPU every second or two and measure: clumps (connected dense regions), bonded structures (with a shape signature, so identical copies can be counted), heat, light and fusion. Their thresholds decide what gets a journal line, never what happens.

## Controls

| | |
|---|---|
| Drag, WASD, arrows | Travel |
| Wheel, Q E, pinch | Zoom from the whole universe to single particles |
| Click a clump | Select and follow it; "Zoom in" takes you down to its surface |
| Click a particle (zoomed in) | Inspect it and the structure it belongs to |
| Space, 1 2 3 4 | Pause, or 2 / 8 / 24 / 64 steps of the law per frame |
| H, T, B | Heat lens, type lens, bonds on or off |
| M | Back to the whole universe |

## Files

| File | Role |
|---|---|
| `src/laws.js` | Particle types and the constants of the law. |
| `src/sim.js` | The law on the GPU: neighbour grid, gravity and light pyramid, force pass, bond and fusion agreements. |
| `src/genesis.js` | Initial clouds. The starting state, not a law. |
| `src/view.js` | Draws particles and bonds straight from the GPU buffers. |
| `src/observe.js`, `src/observe-worker.js` | Instruments. Read-only. |
| `src/game.js`, `index.html` | Camera, panels, journal. |
| `tools/probe.html`, `tools/probe.js` | Headless runs that print what the instruments see. |
