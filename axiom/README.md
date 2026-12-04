# AXIOM

**One kind of thing. One law. Everything else is what happens.**

AXIOM is a space exploration game in which nothing is scripted except the particles and the law they follow. There is no code for stars, planets, surfaces, atmospheres, molecules or life. The universe begins as a few turning clouds of particles; whatever forms after that, the particles made.

This is the third version. The first had separate hand-written models for stars, planetary surfaces and a polymer "life" layer, each tuned until it gave the results I wanted. That was procedural generation dressed up as physics, so it was thrown away. The second ran the particle law below in two dimensions. This one runs the same law in three.

## Running it

AXIOM runs on the GPU through WebGPU: a current Chrome or Edge, Safari 26 or later, or Firefox 141 or later on Windows. Serve the folder and open it:

```
cd axiom
python3 -m http.server 8000
# open http://localhost:8000
```

Choose how many particles to simulate. 131,072 suits a desktop graphics card; on a laptop or integrated graphics start with 32,768 or 65,536. A 3D step costs three to five times as much as a 2D step with the same number of particles. The seed is in the URL (`#seed12345`). The default speed, Max, measures your graphics card and runs as many steps of the law as fit in each frame, starting from one.

If AXIOM says the browser gave it no graphics card, the graphics driver has usually crashed or reset earlier, and the browser has switched WebGPU off until it is restarted. Close every browser window and open it again; if that does not help, check `chrome://gpu`.

## The whole law

Everything hand-written about reality is in [`src/laws.js`](src/laws.js) (types and constants) and the force pass of [`src/sim.js`](src/sim.js) (how they apply).

**Particles.** Eight types, in three-dimensional space. A type is only six numbers:
* a charge number Z,
* a valence (how many bonds it can hold),
* a bonding affinity,
* a size,
* a stickiness,
* how strongly it absorbs light.

Mass comes from Z and one nuclear binding table.

**Between any two particles, one force law:**
* gravity, falling off as 1/r²;
* a soft repulsive core;
* a weak attraction out to 2.5 particle widths, set by both particles' stickiness;
* a bond. Two particles with free valence that come close enough become bonded. A bond is an energy well around a preferred separation. Its depth is set by the difference in the two particles' affinities, and it fades smoothly to nothing at its edge. Forming a bond releases the depth of the well as motion of the pair; pulling out of it costs exactly that. Forming is agreed by both particles.

**Fusion.** Two particles whose cores are squeezed together harder than a barrier proportional to Z₁·Z₂ may fuse, with a small chance per step, like tunnelling. They become one particle of type Z₁ + Z₂ and release the mass that vanished as heat. The binding table peaks at Z = 7, so fusing beyond that would cost energy and does not happen.

**Heat and light.** Heat is just how fast a particle moves relative to its neighbours, or, for a particle with almost no neighbours, relative to the matter flowing around it. When two particles with open space around them meet, part of their relative energy leaves as light. Light spreads outward, falling off as 1/r², and is absorbed by particles that face it, which pushes them slightly and warms them. Every exchange of heat acts on a pair of neighbours with equal and opposite pushes: cooling slows a pair's relative motion, and absorbed light and fusion energy arrive as a push between the pair. So heat and light never create momentum or spin. Nothing moves faster than light.

## What emerged in testing

These are from one headless run of a 16,384-particle cloud on a software GPU, to step 8,000 (`node tools/probe.js '{"N":16384,"seed":1,"clouds":1,"spread":1,"reports":[400,800,1500,2500,3500,5000,6500,8000],"draw":true}'`). Nothing was written for any of them.

| | |
|---|---|
| ![A disk with a hot body](docs/1-collapse.png) | ![Two bodies merging](docs/2-merging.png) |
| Step 800: the turning cloud has fallen into a flattened disk. A hot body of 6,245 particles has formed at its centre and is fusing, with smaller clumps beside it. | Step 2,500: two glowing bodies touch and merge into one of about 9,000 particles. |
| ![A star in a disk](docs/3-star-disk.png) | ![The star up close](docs/4-star-close.png) |
| Step 8,000: one round star at the centre of a disk of hot gas, with a few small cold clumps around it. | Up close: a dense, glowing ball with a bonded network of heavy atoms inside it and small clumps drifting nearby. |

| Step | What the instruments see | Fusions in that stretch | Mean heat |
|---|---|---|---|
| 400 | A body of 2,675 particles, core heat 1.2, light 1,860 | 19 | 0.38 |
| 800 | A body of 6,245 and one of 970 | 359 | 0.87 |
| 1,500 | Bodies of 6,228 and 2,790 | 547 | 1.07 |
| 2,500 | They have merged: 9,045 particles, heat 1.8 throughout, light 1,230 | 1,049 | 1.29 |
| 3,500 | A dense core of 5,194 (core heat 3.0) beside a body of 2,780; the first small cold clump | 1,473 | 1.67 |
| 5,000 | One star of 7,143 (core heat 3.0, light 1,240) and two cold clumps | 1,163 | 2.00 |
| 6,500 | The star has shrunk to 5,322 particles in radius 9 (core heat 5.2); three cold clumps | 1,029 | 2.68 |
| 8,000 | 4,765 particles in radius 8, core heat 6.7, outer 3.2, light 1,230; four cold clumps of 25 to 70 particles at heat 0.03 to 0.05 | 449 | 3.27 |

The star shone at a steady level from step 2,500 to 8,000 while it contracted and heated up. It burned about two thirds of its Aether, making 2,769 Nobilon, 2,199 Kyrin, 919 Vyre, 195 Tazine and the first few Quarsite and Maxium. Inside it, a bonded network of up to 3,035 atoms formed, mostly Kyrin and Vyre, packed tightly enough to stay bonded even at that heat. About half of all particles ended up in a hot gas disk around the star.

Compared with 2D: the same cloud in 2D had not fused at all by step 800, broke into four similar bodies instead of one dominant one, and its bodies stayed dim. In 3D, gravity draws matter together far more tightly, so a body of a few thousand particles is already deep enough to fuse.

What did not happen in this run:
* **No settled star.** Fusion has been slowing since step 3,500 while the star keeps shrinking and heating; its particles are packed beyond touching distance. Whether it settles, flares or keeps collapsing is not known yet.
* **No planets.** The cold clumps are tens of particles, rocks rather than worlds.
* **Nothing that copies itself.** The bonded structures are networks and small molecules.

The full-size universe (131,072 particles or more) needs a real graphics card, and its performance there is untested.

## Lab bench

`node tools/matter.js` tests the law itself rather than the universe. Results are in [`tools/matter-results.json`](tools/matter-results.json). It asks three questions.

**Is energy conserved?** Each material is sealed in a ball with no gravity and no radiation, and its total energy is tracked for 1,600 steps. The largest drift is +0.036 energy units per particle, for Kyrin, the type that forms the most bonds. Most materials drift by less than 0.01. (The original 2D law lost up to 0.14 per particle, from bond formation.)

**Are momentum and spin conserved?** A whole 16,384-particle cloud, starting at rest, is run for 1,200 steps:

| | Momentum (from 0) | Spin |
|---|---|---|
| Radiation off | 0 → 496 | 2,587,168 → 2,582,653 (−0.17%) |
| Radiation on | 0 → 491 | 2,587,168 → 2,567,191 (−0.77%) |

The total motion of the cloud is about 68,000, so the momentum change is under 1% of it. With gravity switched off, momentum and spin are conserved exactly; the remaining change comes from the approximations in summing gravity (see the honest notes). Light also carries some momentum and spin away.

**What states of matter exist?** Each material is held at a set temperature by a heat bath and watched for whether it stays together and whether its particles keep changing neighbours. The bath is a lab instrument: it is switched on only on the bench and is never part of the universe's law. Heats tested: 0.01, 0.03, 0.08, 0.15, 0.3, 0.6 and 1.2.

| Material | Solid at | Soft or liquid at | Gas from |
|---|---|---|---|
| Aether | 0.01 | 0.03 (soft), 0.08 (liquid) | 0.15 |
| Nobilon | 0.01 | 0.03 (soft) | 0.08 |
| Kyrin, Vyre, Tazine, Quarsite, Maxium | up to 0.08 | 0.15 (soft) | 0.3 |
| Xenith | up to 0.08 | 0.15 (liquid) | 0.3 |
| Ae:Vy 2:1 | up to 0.03 | 0.08 (soft), 0.15 (liquid) | 0.3 |
| Ithqo mix | up to 0.03 | 0.08 (soft) | 0.15 |
| Rispha mix | up to 0.08 | 0.15 (soft), 0.3 (liquid) | 0.6 |

In 2D most materials went straight from solid to gas between heats 0.08 and 0.15. In 3D the same materials hold together at 0.15 while their particles move past one another, and several are liquid there. A particle in 3D has more neighbours holding on to it, so matter stays condensed to higher temperatures. The liquid range is still narrow: one tested step wide.

One measurement is still crude: the heat of a particle in a very thin gas is measured against the average flow of matter in its grid cell, which includes the particle itself, so thin gas reads cooler than it is. This affects only the heat readout, not the motion.

## Speed

The law and the particle count are untouched by any of this:

* **Particles are kept in spatial order.** Every 8 steps the particle buffers are re-sorted into the order of the neighbour grid, and bond indices are remapped to match. Particles that interact then sit next to each other in memory. Each particle carries a permanent ID beside its type, so selection and inspection survive the re-sort.
* **The far field is computed per grid cell, not per particle.** Gravity and light from everything beyond a particle's neighbourhood are computed once for each occupied cell, as a value plus its gradient. A particle reads those and the 216 nearest cells instead of walking the pyramid.
* **Less fixed overhead.** The neighbour hash table is sized to the particle count, block sums are folded into the passes that read them, bucket counts are read without atomics, and light tallies are spread over 64 counters.
* **Lighter neighbour reads.** Each step keeps a compact 16-byte copy of every particle's position and type. A neighbour check reads that first and touches the full record only for particles within reach.
* **The far field is refreshed every 8 steps.** It is built from where everything will be halfway through those 8 steps (each position projected along its velocity), so the pull a particle uses is centred in time on it.
* **Max speed** packs as many steps into each frame as the graphics card finishes in about 14 ms, down to a single step on slow cards, and each frame goes to the GPU as one submission.

Measured on a software GPU (SwiftShader), seed 1:

| Particles | Phase | 2D ms per step | 3D ms per step |
|---|---|---|---|
| 32,768 | diffuse clouds | 54 | 165 |
| 32,768 | after collapse | 66 | 314 |
| 131,072 | diffuse clouds | 235 | 675 |

Dense matter is the expensive case. In a crushed 3D core each particle touches over 100 neighbours, and the law requires every one of those interactions: the force pass is about 85% of a step once bodies have formed. Run `node tools/bench.js` to time it yourself (`"profile":true` times each pass).

## Honest notes

These are modelling choices made so a browser can run hundreds of thousands of particles. They apply to every particle everywhere; none is aimed at a particular outcome.

* **The world is a cube 1,024 particle widths across.** Particles that drift past its edge are lost.
* **Gravity and light are summed through a grid pyramid**, like a Barnes–Hut tree: the finest cells are 8 particle widths across, coarser further away. Within a few particle widths, gravity is smoothed. Each cell's mass acts from its centre of mass, which is why momentum is conserved only to within about 1% in a collapsing cloud.
* **The far field is refreshed every 8 steps**, from positions projected to the middle of that window. Without the projection, each particle kept the pull from where it had been, which leaned forward along curved paths and spun bodies up by about 1% every 800 steps. With it, spin holds to 0.2%.
* **Light is shaded and conserved.** A particle receives less light the more particles lie between it and the source. The total absorbed in a step is scaled so it never exceeds the total emitted.
* **Open space is counted.** A particle radiates in proportion to how open its surroundings are; one with 32 or more neighbours within reach (about a third of a fully packed neighbourhood) counts as enclosed.
* **Fusion is chancy.** A deep enough collision only fuses with a small chance per step. Without that, each fusion's energy (twice the barrier) set off its neighbours and whole clouds detonated at once.
* **Nothing moves faster than light** (10 particle widths per unit time). This doubles as the speed that sets how hard light pushes.
* **Time advances in small fixed steps** (symplectic Euler). Energy is not conserved exactly, only to within a drift the lab bench measures. Anything with a sudden jump in it pumps energy in through the step size, which is why a bond fades out smoothly instead of snapping.
* **Instruments only read.** They copy the particles off the GPU every second or two and measure: clumps (connected dense regions), bonded structures (with a shape signature, so identical copies can be counted), heat, light and fusion. Their thresholds decide what gets a journal line, never what happens. The GPU also writes the position of each fusion into a small log for them; nothing in the law reads it.

## Controls

| | |
|---|---|
| Drag, arrow keys | Turn the view around its centre |
| Right-drag, Shift-drag, WASD, R F | Travel: slide the view, fly forward and back, rise and sink |
| Wheel, Q E, pinch | Zoom, toward the cursor, from the whole universe to single particles |
| Click a clump | Select and follow it (G toggles following); "Zoom in" takes you down to its surface |
| Click a particle (zoomed in) | Inspect it and the structure it belongs to |
| Space, 1 2 3 4 | Pause, or 2 / 8 / 32 steps of the law per frame, or Max |
| H, T, B | Heat lens, type lens, bonds on or off |
| M | Back to the whole universe |

Up close, particles between the eye and the point you are looking at are left out, so they don't fill the screen.

## Files

| File | Role |
|---|---|
| `src/laws.js` | Particle types and the constants of the law. |
| `src/sim.js` | The law on the GPU: neighbour grid, gravity and light pyramid, force pass, bond and fusion agreements. |
| `src/genesis.js` | Initial clouds. The starting state, not a law. |
| `src/view.js` | Draws particles and bonds straight from the GPU buffers, with the camera. |
| `src/observe.js`, `src/observe-worker.js` | Instruments. Read-only. |
| `src/game.js`, `index.html` | Camera controls, panels, journal. |
| `tools/probe.html`, `tools/probe.js` | Headless runs that print what the instruments see (and can save screenshots). |
| `tools/bench.html`, `tools/bench.js` | Timing and per-pass profiling. |
| `tools/matter.html`, `tools/matter.js` | The lab bench: states of matter, energy, momentum and spin checks (`matter-results.json`). |
