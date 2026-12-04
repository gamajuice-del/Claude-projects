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

These are from one headless run of a 16,384-particle cloud on a software GPU, to step 8,000 (`node tools/probe.js '{"N":16384,"seed":1,"clouds":1,"spread":1,"reports":[800,2000,3500,5000,6500,8000],"draw":true}'`). Nothing was written for any of them.

| | |
|---|---|
| ![A web of filaments](docs/1-filaments.png) | ![A ring with an empty centre](docs/2-ring.png) |
| Step 800: the cloud is still cool and has drawn itself into a web of filaments. Bonds come and go (Ky₃Qs₂Mx₂XnAe₅ is the largest structure). Nothing has fused yet. | Step 2,000: the web has fallen together into a ring. The densest parts are hot enough for the first 81 fusions. |
| ![Four separate bodies](docs/3-bodies.png) | ![One body up close](docs/4-layered-body.png) |
| Step 8,000: four round bodies of 2,100 to 2,750 particles, each with a few small companions. | Up close, each body is layered: a hot core of heavy atoms (Maxium red, Xenith green, Vyre blue, Kyrin dark) under a cooler envelope of Nobilon and Aether. |

Fusion inside the bodies keeps them hot for thousands of steps:

| Steps | Fusions in that stretch | Mean heat at the end | Core / outer heat of the four big bodies at the end |
|---|---|---|---|
| 0 – 800 | 0 | 0.10 | (no bodies yet) |
| 800 – 2,000 | 81 | 0.34 | (two clumps, 0.4–0.5 / 0.3–0.5) |
| 2,000 – 3,500 | 533 | 0.53 | 0.6–0.9 / 0.35–0.55 |
| 3,500 – 5,000 | 807 | 0.71 | 0.8–1.1 / 0.3–0.55 |
| 5,000 – 6,500 | 605 | 0.76 | 0.9–1.2 / 0.35–0.6 |
| 6,500 – 8,000 | 430 | 0.77 | 0.8–1.2 / 0.25–0.5 |

By step 8,000 about a third of the Aether has been burned. Fusion has made 1,745 Nobilon, 665 Kyrin and 46 Vyre.

Before the law was corrected (see "Lab bench" below), the same cloud collapsed by step 800, fused 3,000 times by step 2,000, and was dark by step 3,500. Part of that fast burn was energy that bonding created from nothing.

What did not happen in these runs:
* **No bright star.** The bodies fuse and stay hot, but most of that heat stays inside them: their light output is low, and the fusion rate has been falling slowly since step 5,000. Clouds in the full-size universe are four to eight times larger, with deeper gravity, but I have not been able to run one this long.
* **No liquids to speak of.** See the lab bench.
* **Nothing that copies itself.** The bonded structures are networks and small molecules.

The full-size universe (262,144 particles or more) needs a real graphics card, and its performance there is untested.

## Lab bench

`node tools/matter.js` tests the law itself rather than the universe. Results are in [`tools/matter-results.json`](tools/matter-results.json). It asks three questions.

**Is energy conserved?** Each material is sealed in a box with no gravity and no radiation, and its total energy is tracked for 1,600 steps. Under the original law, hot Kyrin and Quarsite lost up to 0.12 energy units per particle, and the Rispha mixture 0.14. Bond formation was the leak. Now no material drifts by more than 0.02 per particle.

**Are momentum and spin conserved?** A whole cloud is run for 1,200 steps and its total momentum and spin are measured. Under the original law, radiation removed 15% of the cloud's spin, because cooling simply slowed each particle down. Now heat moves only between pairs:

| | Momentum | Spin |
|---|---|---|
| Radiation off | 1,120 → 1,116 | 5,968,079 → 5,976,309 |
| Radiation on | 1,120 → 1,095 | 5,968,081 → 5,975,386 |

The remaining change is small against the cloud's total motion (about 54,000 in momentum), and light really does carry some momentum away.

**What states of matter exist?** Each material is held at a set temperature by a heat bath and watched for whether it stays together, and whether its particles keep changing neighbours. The bath is a lab instrument: it is switched on only on the bench and is never part of the universe's law.

Heats tested: 0.01, 0.03, 0.08, 0.15, 0.3, 0.6 and 1.2.

| Material | Solid at | Soft or liquid at | Gas from |
|---|---|---|---|
| Aether | 0.01 | 0.03 (soft) | 0.08 |
| Nobilon | 0.01 | 0.03 (liquid, half of it evaporating) | 0.08 |
| Kyrin, Vyre, Tazine, Maxium | up to 0.08 | | 0.15 |
| Quarsite | up to 0.08 | 0.15 (soft) | 0.3 |
| Xenith | up to 0.03 | 0.08 (soft) | 0.15 |
| Ae:Vy 2:1, Ithqo mix | 0.01 | 0.03 (soft) | 0.08 |
| Rispha mix | up to 0.08 | 0.15 (soft) | 0.3 |

Samples right at a boundary can land on either side from one run to the next.

Heat now breaks bonds: in Kyrin gas, the share of particles in bonds falls from 0.9 at heat 0.15 to none at 0.6. Under the original law, Kyrin stayed fully bonded even at heat 1.2. But liquids are marginal. Most materials go straight from solid to gas, and where something in between appears it occupies a narrow band of temperature and is evaporating. Two-dimensional matter has a narrow liquid range in real physics too, and the attraction between particles here is weak next to their bonds.

One measurement is still crude: the heat of a particle in a very thin gas is measured against the average flow of matter in its grid cell, which includes the particle itself, so very thin gas reads cooler than it is. This affects only the heat readout, not the motion.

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
