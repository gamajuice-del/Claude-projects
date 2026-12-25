# Crabstellation

A stereoscopic, 360 degree VR game for a phone in a headset (or in your hand). You are a crab. You build a sand castle that starts at 20 cm and does not stop at space.

No build step. It is plain ES modules, with three.js and MediaPipe kept in `vendor/`.

```
npm start        # http://localhost:8080
npm test         # hand solver and economy tests
npm run test:play   # plays the real game with simulated hands (needs Playwright, and npm start running)
```

A phone only gives a page its camera and motion sensors over HTTPS, so host the folder on any HTTPS static host to play on a phone.

## How to play

| | Hands (camera) | No camera, in a headset | In your hand |
|---|---|---|---|
| Build | Fist to scoop, open over the altar | Look at the altar | Tap the altar |
| Perfect brick | Let go when the ring is gold | Knock the headset | Tap when the ring is gold |
| Fight | Punch, or throw sand and shells | Look at the enemy | Tap the enemy |
| Shield | Raise both open hands | Look up at the wave | Press and hold |
| Tidal blast | Hold palms together, then push | X or Y on a gamepad | Blast button, or two-finger tap |
| Stun nearby enemies | Clap | | |

Finish castle pieces, buy upgrades from Barnaby, beat three bosses, then board the rocket shell. Leaving a world is a molt: the castle resets, you gain pearls, and a new planet opens. The first six worlds are hand made and the rest are generated, without end.

## How the hands work

`src/hands/worker.js` finds 21 points per hand in each camera frame. `src/hands/solver.js` turns them into steady claws:

1. fits a full 3D pose to the points, so distance is measured and not guessed
2. works in the room, not on the screen, so turning your head does not drag your hands
3. filters noise and predicts ahead to hide camera delay
4. keeps left and right apart even when the model mixes them up
5. reads grip with hysteresis, so a grab does not flicker

A camera cannot see a hand that is outside its picture. When that happens the solver carries the hand on along its path, keeps it within arm's reach, remembers where it was relative to your body, and holds on to whatever it was holding until the hand is seen again.

## Layout

`src/core` maths, `src/hands` tracking and claws, `src/vr` head tracking and stereo rendering, `src/gfx` world and shaders, `src/audio` synthesised sound, `src/game` rules, enemies, quests, travel and panels. All art and sound is generated in code. three.js is MIT, MediaPipe and its hand model are Apache 2.0, Fredoka is under the SIL Open Font License.
