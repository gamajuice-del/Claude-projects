# AXIOM

**Do not program what exists. Program what makes existence possible.**

AXIOM is a space exploration game built on procedural *emergence* instead of procedural generation. Nothing in it describes a planet, a mountain, an ocean, an atmosphere, a compound or a creature. The code describes eight kinds of atom and a handful of physical laws; the universe you fly through is whatever those laws make of a few uneven, slowly turning gas clouds.

## Running it

The game is a static web page. Serve the folder and open it:

```
cd axiom
python3 -m http.server 8000
# open http://localhost:8000
```

World surfaces run in Web Workers, one per spare CPU core, so every watched world keeps evolving whether or not you are looking at it. Opening `index.html` straight from disk also works. Browsers block workers on `file://`, so the worlds then share the page's thread and run more slowly.

The seed is in the URL (`#seed12345`). The same seed gives the same cosmos. Surfaces can drift between runs because each machine gives them a different amount of CPU time.

## Controls

| In space | |
|---|---|
| W / ↑, A D / ← →, S / ↓ | Thrust, turn, brake. Shift boosts. |
| Click, Tab, G | Choose a target, cycle targets, autopilot to it. |
| L | Land on the nearby world. |
| M, wheel, + − | Universe map, zoom. |
| 1 2 3 4 | Time warp 1×, 4×, 16×, 64×. |
| Survey | Every watched world at a glance; click to fly there. |

| On a surface | |
|---|---|
| A D, W / Space, S | Steer, fire the jet, descend. |
| Mouse / click / wheel | Scan a cell, pin it, zoom. |
| B, H, C, V | Lenses: life, heat, compounds, plain sight. |
| T | Take off. |

## What is written down (the axioms)

Everything hand-written about reality lives in [`src/laws.js`](src/laws.js), plus the integrators that apply it:

* **Eight atoms** (Ae, No, Ky, Vy, Tz, Qs, Mx, Xn) with mass, packed volume, bonding affinity, valence, reflectance and radioactive decay.
* **Bonds**: a bond's energy grows with the affinity difference of its two atoms; extra bonds on one link hold a fraction of that. Every reaction must climb an activation barrier.
* **Cohesion**: how strongly neighbouring molecules hold each other, from polarity, bulk, unfilled bonds and metallic sharing. This alone decides every melting and boiling point.
* **Gravity** (Barnes-Hut N-body), **contact** (touching parcels merge, keeping momentum, spin and heat), **fusion** above a mass threshold (light atoms into heavier ones, fast for heavy stars), **collapse** of spent heavy cores (which forges the heaviest atoms and scatters them).
* **Light**: starlight boils light atoms off small, close bodies; on surfaces it is absorbed by whatever it reaches and can split gas molecules. **Heat** radiates to space through whatever gas lies above, conducts, and rises from the interior.
* **Polymer chemistry**: in liquid touching backbone atoms (valence 3 or more), chains of 16 kinds of monomer assemble at random. When two chains touch they briefly join, and each monomer acts on the joined chain: it moves one of two binding sites, nudges a monomer to its neighbouring kind, templates one site onto the other, or loops while a site is non-null. One monomer lowers the activation barrier of nearby chemistry. This is a chemical reading of the BFF instruction set from *Computational Life* (Agüera y Arcas et al., 2024).

## What is not written down

No list of compounds: the 742 possible molecules are enumerated from valence rules and every property is computed. Nothing places planets, layers, seas, air, ice, weather or volcanoes. Nothing makes a polymer copy itself, eat or survive. If a sequence happens to template itself onto its partner, more of it exists afterwards, and that's all.

## What emerges

From the same eight atoms and the laws above, a run of the simulation produces:

* **Stars and systems.** Clouds fragment into several stars each. Heavier stars burn hotter and bluer and die sooner. Some swell into giants, some fade, and the heaviest collapse and scatter heavy atoms into later generations of bodies.
* **Differentiated worlds.** Starlight strips light atoms from close, small bodies. Inner worlds end up rocky and metal-rich (for example `Ky7 Vy14 Tz3 Qs26 Mx45 Xn5`), outer ones stay gas giants (`Ae52 No30 …`), and everything in between occurs.
* **Surfaces.** Dense matter sinks and light matter rises. Compounds form wherever the energy allows. The outcomes include seas of Ae₂Vy, KyVy₂ or liquid Vy, envelopes of No and Ae₂, frozen volatiles, day–night temperature swings, greenhouse warming, photolysis in the upper air and the slow escape of light gas.
* **Weather.** Vapour condenses in cold upper air and falls as drops or flakes; the instruments call it rain or snow only because that's what they measure.
* **Self-copying strands.** In one in-browser test (seed 2, 16× warp, nothing seeded), the first lineage of identical strands appeared on the world Phaceuls about one minute in and reached 380 copies. Within six minutes, five worlds carried copying lineages that mutated, competed and displaced one another. On Ceelsal, the dominant family shares the core `[<,}],+..+*******..+,]}`: seven catalyst monomers, the only monomer that can harvest chemical energy. Other worlds stay sterile: they dried out, froze, or simply never hit on a copier. Emergence is chance-driven, which is the point.

You can reproduce these with the headless tools:

```
node tools/cosmos-run.js <seed> <steps>                 # what the clouds become
node tools/surface-run.js <seed> <cosmosSteps> <ticks> [world]   # one world's surface over time
```

## Honest notes on approximations

The goal is genuine emergence at a cost a browser can pay, so some things are compressed or coarse-grained. Each of these is a modelling choice; none decides an outcome.

* **A surface is a 256 × 128 cross-section** from the top of the mantle to space, wrapping around the world. Each cell is one parcel of matter; a world's cells start out drawn from its bulk composition by mass.
* **The accretion era is compressed.** When a surface model starts, the same reaction law runs over the young material for a few passes while the heat those reactions release is assumed radiated away. Without this, every world spends its first hundred thousand ticks as a magma ocean.
* **Gas parcels hold less heat** than packed parcels, because they are mostly empty space. As a side effect, condensation releases heat and evaporation absorbs it.
* **A liquid parcel can carry up to 8 dissolved strands.** Strands drift, react with neighbours and break down with heat and hard light. Thermal agitation lends a dissolved strand a little energy each tick, and a joined pair needs an activation threshold before it reacts.
* **Not every world gets a surface model.** Up to 22 worlds, chosen for starlight and mass, are simulated continuously. Any other world gets a model the moment you land on it, formed from its current composition.
* **Time.** The universe clock runs as fast as your machine allows at the chosen warp; busy worlds can lag behind it.
* **Decoration.** The distant starfield and the ship are not simulated. The ship rides along with whichever body it is close to, so you can land without fighting orbital mechanics.

## Files

| File | Role |
|---|---|
| `src/laws.js` | The axioms: atoms, bond and cohesion laws, molecule enumeration, light. |
| `src/cosmos.js` | Gravity, contact, fusion, stellar death, photo-evaporation. |
| `src/surface.js` | The surface automaton: light, radiation, conduction, phases, motion, reactions, decay, impacts. |
| `src/life.js` | Polymer assembly, drift, breakdown and the joined-chain reaction. |
| `src/observe.js` | Instruments: measurements and journal thresholds. Never changes the simulation. |
| `src/host.js`, `src/worker.js` | Keep surfaces running in workers (or on the page). |
| `src/universe.js` | Ties the cosmos to the surfaces and the journal. |
| `src/render.js`, `src/game.js`, `index.html` | Drawing, controls, panels. |
| `tools/*.js` | Headless runs for checking what emerges. |
