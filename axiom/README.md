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

Choose how many particles to simulate. 262,144 suits a desktop graphics card; start with 131,072 on integrated graphics. The seed is in the URL (`#seed12345`). The default speed, Max, measures your graphics card and runs as many steps of the law as fit in each frame.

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
* a bond. Two particles with free valence that come close enough become bonded. A bond is an energy well around a preferred separation. Its depth is set by the difference in the two particles' affinities, and it fades smoothly to nothing at its edge. Forming a bond releases the depth of the well as motion of the pair; pulling out of it costs exactly that. Forming is agreed by both particles.

**Fusion.** Two particles whose cores are squeezed together harder than a barrier proportional to Z₁·Z₂ may fuse, with a small chance per step, like tunnelling. They become one particle of type Z₁ + Z₂ and release the mass that vanished as heat. The binding table peaks at Z = 7, so fusing beyond that would cost energy and does not happen.

**Heat and light.** Heat is just how fast a particle moves relative to its neighbours, or, for a particle with almost no neighbours, relative to the matter flowing around it. When two particles with open space around them meet, part of their relative energy leaves as light. Light spreads outward and is absorbed by particles that face it, which pushes them slightly and warms them. Every exchange of heat acts on a pair of neighbours with equal and opposite pushes: cooling slows a pair's relative motion, and absorbed light and fusion energy arrive as a push between the pair. So heat and light never create momentum or spin. Nothing moves faster than light.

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

## Speed

The law and the particle count are untouched. What changed is how the GPU does the work:

* **Particles are kept in spatial order.** Every 8 steps the particle buffers are re-sorted into the order of the neighbour grid, and bond indices are remapped to match. Particles that interact then sit next to each other in memory. Each particle carries a permanent ID beside its type, so selection and inspection survive the re-sort.
* **The far field is computed per grid cell, not per particle.** Gravity and light from everything beyond a particle's own neighbourhood are computed once for each occupied cell, as a value plus its gradient. A particle reads those and its 36 nearest cells instead of walking about 324 cells of the pyramid.
* **Less fixed overhead.** The neighbour hash table is sized to the particle count, block sums are folded into the passes that read them, bucket counts are read without atomics, and light tallies are spread over 64 counters instead of one.
* **Lighter neighbour reads.** Each step keeps a compact 16-byte copy of every particle's position and type. A neighbour check reads that first and touches the full record only for particles actually within reach; each hash bucket is visited once.
* **The far field is refreshed every 8 steps** (0.24 time units), down from every 4. Gravity and light change far more slowly than that.
* **Max speed** packs as many steps into each frame as the graphics card finishes in about 14 ms, down to a single step on slow cards so the view stays responsive, and each frame goes to the GPU as one submission.

Measured on a software GPU (SwiftShader), same seed, before → after:

| Particles | Phase | ms per step |
|---|---|---|
| 32,768 | diffuse clouds | 210.8 → 54.1 (3.9×) |
| 32,768 | after collapse | 228.7 → 66.5 (3.4×) |
| 131,072 | diffuse clouds | 364.6 → 235.4 (1.5×) |

Dense matter is the expensive case. Inside a crushed star core each particle touches about 40 neighbours, and the law requires every one of those interactions. Finer neighbour cells were tried and measured slower (1, 2 and 3 cells per reach: 179, 221 and 291 ms per step for a 65,536-particle dense core), so the grid stays at one cell per reach.

Physics totals stayed equivalent: bonds, heat and type counts matched closely, and fusions varied only as much as two runs of a chaotic system do. The gain on a real graphics card is not measured; the spatial re-sort mostly helps memory behaviour, which matters more on real hardware than in the emulator. Run `node tools/bench.js` to time it yourself (`"profile":true` times each pass).

## Honest notes

These are modelling choices made so a browser can run hundreds of thousands of particles. They apply to every particle everywhere; none is aimed at a particular outcome.

* **Two dimensions.** Gravity falls off as 1/r² (like a 3D world seen edge-on). Light falls off as 1/r, which is what conserves energy in 2D.
* **Gravity and light are summed through a grid pyramid**, like a Barnes–Hut tree: fine nearby, coarse far away. Within a few particle widths, gravity is smoothed. Beyond a particle's own neighbourhood, the field is a first-order expansion about its grid cell.
* **Light is shaded and conserved.** A particle receives less light the more particles lie between it and the source. The total absorbed in a step is scaled so it never exceeds the total emitted. Without that cap, dense matter absorbed more light than existed and ran away.
* **Particles that drift past the edge of the simulated region are lost.**
* **Fusion is chancy.** A deep enough collision only fuses with a small chance per step. Without that, each fusion's energy (twice the barrier) set off its neighbours and whole clouds detonated at once.
* **Nothing moves faster than light** (10 particle widths per unit time). This doubles as the speed that sets how hard light pushes.
* **Time advances in small fixed steps** (symplectic Euler). Energy is not conserved exactly, only to within a drift the lab bench measures. Anything with a sudden jump in it pumps energy in through the step size, which is why a bond fades out smoothly instead of snapping.
* **Instruments only read.** They copy the particles off the GPU every second or two and measure: clumps (connected dense regions), bonded structures (with a shape signature, so identical copies can be counted), heat, light and fusion. Their thresholds decide what gets a journal line, never what happens. The GPU also writes the position of each fusion into a small log for them; nothing in the law reads it.

## Controls

| | |
|---|---|
| Drag, WASD, arrows | Travel |
| Wheel, Q E, pinch | Zoom from the whole universe to single particles |
| Click a clump | Select and follow it; "Zoom in" takes you down to its surface |
| Click a particle (zoomed in) | Inspect it and the structure it belongs to |
| Space, 1 2 3 4 | Pause, or 2 / 8 / 32 steps of the law per frame, or Max |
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
| `tools/probe.html`, `tools/probe.js` | Headless runs that print what the instruments see (and can save screenshots). |
| `tools/bench.html`, `tools/bench.js` | Timing and per-pass profiling. |
| `tools/matter.html`, `tools/matter.js` | The lab bench: states of matter, energy, momentum and spin checks (`matter-results.json`). |
