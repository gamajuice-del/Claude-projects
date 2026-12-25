// All numbers live here, with no rendering, so a bot can play the whole game in milliseconds (see test/unit).
import { planet, zone, ZONES } from './planets.js'; import { clamp } from '../core/math.js';
const st10 = (l) => Math.pow(2, Math.floor(l / 10));
export const UPS = [
  { id: 'str', name: 'Claw Strength', icon: 'claw', base: 8, g: 1.47, max: 9999, eff: (l) => (1 + l) * st10(l), txt: (l) => `Bricks x${short((1 + l) * st10(l))}`, tip: 'Bigger bricks. Doubles every 10 levels.' },
  { id: 'mix', name: 'Wet Sand Mix', icon: 'drop', base: 60, g: 2.15, max: 9999, eff: (l) => Math.pow(1.24, l), txt: (l) => `Height x${short(Math.pow(1.24, l))}`, tip: 'Denser sand stacks higher.' },
  { id: 'crew', name: 'Crab Crew', icon: 'crew', base: 45, g: 1.42, max: 200, eff: (l) => l, txt: (l) => `${l} worker${l === 1 ? '' : 's'}`, tip: 'Hard-hatted crabs build while you play, and while you sleep.' },
  { id: 'cspd', name: 'Crew Snacks', icon: 'snack', base: 220, g: 1.95, max: 40, eff: (l) => Math.pow(1.16, l), txt: (l) => `Crew speed x${short(Math.pow(1.16, l))}`, tip: 'A fed crab is a fast crab.' },
  { id: 'mag', name: 'Shell Magnet', icon: 'magnet', base: 90, g: 1.85, max: 9999, eff: (l) => Math.pow(1.15, l), txt: (l) => `Shells x${short(Math.pow(1.15, l))}`, tip: 'More shells from everything.' },
  { id: 'luck', name: 'Lucky Barnacle', icon: 'luck', base: 260, g: 2.0, max: 22, eff: (l) => 0.03 + 0.015 * l, txt: (l) => `${(3 + 1.5 * l).toFixed(1)}% golden bricks`, tip: 'Golden bricks are worth ten.' },
  { id: 'combo', name: 'Rhythm', icon: 'combo', base: 180, g: 1.85, max: 32, eff: (l) => 2 + 0.25 * l, txt: (l) => `Combo up to x${(2 + 0.25 * l).toFixed(2)}`, tip: 'Keep building without a pause.' },
  { id: 'pinch', name: 'Power Pinch', icon: 'punch', base: 70, g: 1.6, max: 9999, eff: (l) => 1 + 0.45 * l, txt: (l) => `Damage ${short(1 + 0.45 * l)}`, tip: 'Punches, snips and throws hit harder.' },
  { id: 'wall', name: 'Sea Wall', icon: 'wall', base: 130, g: 1.8, max: 30, eff: (l) => 1 / (1 + 0.35 * l), txt: (l) => `Damage taken -${Math.round((1 - 1 / (1 + 0.35 * l)) * 100)}%`, tip: 'Waves and raiders do less harm.' },
  { id: 'gun', name: 'Coconut Cannon', icon: 'cannon', base: 1500, g: 2.6, max: 12, eff: (l) => l, txt: (l) => `${Math.min(4, l)} cannon${l === 1 ? '' : 's'}, power ${l}`, tip: 'Fires at anything that threatens the castle.' },
  { id: 'twin', name: 'Twin Scoop', icon: 'twin', base: 4000, g: 2.8, max: 10, eff: (l) => 0.1 * l, txt: (l) => `${10 * l}% to place two`, tip: 'Sometimes one scoop is two bricks.' },
];
export const PERKS = [
  { id: 'shell', name: 'Ancient Shell', base: 2, g: 2.0, max: 60, txt: (l) => `All height x${short(Math.pow(2, l))}`, tip: 'Doubles all height, forever.' },
  { id: 'start', name: 'Muscle Memory', base: 2, g: 2.1, max: 12, txt: (l) => `Start with ${l * 6} Strength, ${l * 2} Crew`, tip: 'Remember who you were.' },
  { id: 'greed', name: 'Hoarder', base: 3, g: 2.0, max: 40, txt: (l) => `Shells x${short(Math.pow(1.6, l))}`, tip: 'Shells love you back.' },
  { id: 'ghost', name: 'Ghost Claw', base: 6, g: 2.6, max: 6, txt: (l) => (l ? `Builds a brick every ${(7 / l).toFixed(1)}s` : 'A third claw that builds by itself'), tip: 'A third claw that builds by itself.' },
  { id: 'night', name: 'Night Shift', base: 4, g: 2.2, max: 5, txt: (l) => `Offline crew at ${25 + 25 * l}%`, tip: 'The crew works harder while you are away.' },
  { id: 'fren', name: 'Golden Hour', base: 5, g: 2.3, max: 8, txt: (l) => `Frenzy lasts ${12 + 3 * l}s`, tip: 'Longer Golden Tide.' },
  { id: 'reach', name: 'Long Arms', base: 3, g: 2.0, max: 6, txt: (l) => `Reach +${l * 25}%`, tip: 'Grab things from further away.' },
];
export const RELICS = [
  ['ember', 'Ember Urchin', 0, 'Damage +20%', 'dmg', 0.2], ['pail', 'Rusty Pail', 0, 'Bricks +15%', 'pow', 0.15], ['whistle', 'Foreman Whistle', 0, 'Crew speed +15%', 'crew', 0.15], ['purse', 'Mermaid Purse', 0, 'Shells +20%', 'shells', 0.2], ['fork', 'Bent Fork', 0, 'Shells +15%', 'shells', 0.15], ['cork', 'Lucky Cork', 0, 'Golden chance +1%', 'luck', 0.01],
  ['metro', 'Coral Metronome', 1, 'Combo lasts +1s', 'ctime', 1], ['lens', 'Tide Lens', 1, 'Perfect window +20%', 'perf', 0.2], ['anchor', 'Heart Anchor', 1, 'Damage taken -15%', 'def', 0.15], ['drum', 'Storm Drum', 1, 'Frenzy fills +25% faster', 'fill', 0.25], ['spade', 'Silver Spade', 1, 'Bricks +50%', 'pow', 0.5],
  ['crown', 'Drowned Crown', 2, 'All height x1.5', 'mul', 1.5], ['conch', 'Echo Conch', 2, 'Crew speed +80%', 'crew', 0.8], ['pearl', 'Moon Pearl', 2, 'Molting gives +25% pearls', 'pearl', 0.25],
  ['star', 'Fallen Star', 3, 'All height x3', 'mul', 3], ['heart', 'Heart of the Tide', 3, 'Golden bricks worth double', 'gold', 1],
].map(([id, name, rarity, txt, k, v]) => ({ id, name, rarity, txt, k, v }));
export const RARITY = [['Common', '#9fd8e8'], ['Rare', '#5ab4ff'], ['Epic', '#d07aff'], ['Legendary', '#ffc23a']];
const SF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc'];
function short(n) { if (n < 100) return String(Math.round(n * 100) / 100); if (n < 1000) return String(Math.round(n)); const e = Math.min(SF.length - 1, Math.floor(Math.log10(n) / 3)), m = n / Math.pow(1000, e); return m >= 1000 ? n.toExponential(1).replace('+', '') : (m >= 100 ? m.toFixed(0) : m.toFixed(1)) + SF[e]; }
export { short };

export const fresh = () => ({ v: 1, planet: 0, H: 0.2, runBest: 0.2, best: 0.2, shells: 0, pearls: 0, allPearls: 0, dust: 0, molts: 0, up: {}, perk: {}, relic: {}, modules: 0, allModules: 0, bricks: 0, kills: 0, perfects: 0, bestCombo: 0, bosses: {}, zones: 0, known: 2, integrity: 1, skin: 'coral', skins: ['coral'], ach: {}, tut: 0, quest: 0, bubs: {}, time: 0, last: Date.now(), chests: 0, stars: 0, daily: 0 });
export class Economy {
  constructor(s) { this.s = { ...fresh(), ...s }; this.combo = 0; this.comboT = 0; this.meter = 0; this.frenzy = 0; this.cache(); }
  lv(id) { return this.s.up[id] || 0; } pk(id) { return this.s.perk[id] || 0; }
  relic(k, mul = false) { let r = mul ? 1 : 0; for (const x of RELICS) if (x.k === k) { const n = this.s.relic[x.id] || 0; if (mul) r *= Math.pow(x.v, n); else r += x.v * n; } return r; }
  cache() { const p = (this.p = planet(this.s.planet)); this.mul = p.mult * Math.pow(2, this.pk('shell')) * (1 + 0.1 * this.s.allPearls) * this.relic('mul', true); this.power = UPS[0].eff(this.lv('str')) * UPS[1].eff(this.lv('mix')) * (1 + this.relic('pow')); this.shellMul = UPS[4].eff(this.lv('mag')) * Math.pow(1.6, this.pk('greed')) * (1 + this.relic('shells')); }
  get brick() { return 0.035 * this.power * this.mul * (this.wet ?? 1); }                         // metres for one plain brick
  get shellPer() { return 2.2 * Math.pow(this.power, 0.8) * this.shellMul; }      // shells for one plain brick
  get dmg() { return UPS[7].eff(this.lv('pinch')) * (1 + this.relic('dmg')); } get def() { return UPS[8].eff(this.lv('wall')) * Math.max(0.2, 1 - this.relic('def')); }
  get luck() { return UPS[5].eff(this.lv('luck')) + this.relic('luck'); } get comboMax() { return UPS[6].eff(this.lv('combo')); } get comboTime() { return 6 + 0.1 * this.lv('combo') + this.relic('ctime'); }
  get comboMul() { return Math.min(this.comboMax, 1 + this.combo * 0.05); } get twin() { return UPS[10].eff(this.lv('twin')); } get frenzyLen() { return 12 + 3 * this.pk('fren'); }
  get crewRate() { return UPS[2].eff(this.lv('crew')) * 0.055 * UPS[3].eff(this.lv('cspd')) * (1 + this.relic('crew')) + (this.pk('ghost') ? this.pk('ghost') / 7 : 0); } // bricks per second
  get mps() { return this.crewRate * this.brick * this.health; } get health() { return 0.5 + 0.5 * this.s.integrity; }
  cost(u) { const l = this.lv(u.id); return Math.ceil(u.base * Math.pow(u.g, l)); } pcost(u) { return Math.ceil(u.base * Math.pow(u.g, this.pk(u.id))); }
  bulk(u, n) { let c = 0, l = this.lv(u.id), k = 0; for (; k < n && l + k < u.max; k++) c += Math.ceil(u.base * Math.pow(u.g, l + k)); return { cost: c, n: k }; }
  canBuy(u, n = 1) { const b = this.bulk(u, n); return b.n > 0 && this.s.shells >= b.cost; }
  buy(u, n = 1) { const b = this.bulk(u, n); if (!b.n || this.s.shells < b.cost) return false; this.s.shells -= b.cost; this.s.up[u.id] = this.lv(u.id) + b.n; this.cache(); return true; }
  buyPerk(u) { const c = this.pcost(u); if (this.pk(u.id) >= u.max || this.s.pearls < c) return false; this.s.pearls -= c; this.s.perk[u.id] = this.pk(u.id) + 1; this.cache(); return true; }
  /** quality: 0 lob, 1 normal, 2 perfect. fuse: material multiplier */
  place({ quality = 1, fuse = 1, rng = Math.random } = {}) {
    this.combo++; this.comboT = this.comboTime; this.s.bestCombo = Math.max(this.s.bestCombo, this.combo); const gold = rng() < this.luck || this.frenzy > 0, q = [0.6, 1, 2][quality], g = gold ? 10 * (1 + this.relic('gold')) * (this.frenzy > 0 ? 0.4 : 1) : 1, n = rng() < this.twin ? 2 : 1, m = this.comboMul * q * g * fuse * n; const h = this.brick * m * this.health, sh = this.shellPer * Math.pow(m, 0.8);
    this.add(h); this.s.shells += sh; this.s.bricks += n; if (quality === 2) this.s.perfects++; this.s.integrity = Math.min(1, this.s.integrity + 0.03); let full = false; if (this.frenzy <= 0) { this.meter += (quality === 2 ? 0.036 : 0.02) * (1 + this.relic('fill')); if (this.meter >= 1) { this.meter = 0; this.frenzy = this.frenzyLen; full = true; } } return { h, shells: sh, gold, twin: n > 1, frenzy: full, mult: m };
  }
  module() { this.s.modules++; this.s.allModules++; const h = this.brick * 5 * this.comboMul * this.health, sh = this.shellPer * 6; this.add(h); this.s.shells += sh; return { h, shells: sh }; }
  add(h) { this.s.H += h; this.s.runBest = Math.max(this.s.runBest, this.s.H); this.s.best = Math.max(this.s.best, this.s.H); }
  reward(k) { const v = this.shellPer * k; this.s.shells += v; return v; }
  tick(dt) { this.s.time += dt; if (this.comboT > 0 && (this.comboT -= dt) <= 0) { this.combo = 0; } if (this.frenzy > 0) this.frenzy = Math.max(0, this.frenzy - dt); const r = this.crewRate * dt; if (r > 0) { this.add(this.brick * r * this.health); this.s.shells += this.shellPer * r * 0.6; } this.s.integrity = Math.min(1, this.s.integrity + dt * 0.004); }
  hurt(k) { const d = k * this.def; this.s.integrity = Math.max(0, this.s.integrity - d); return d; }
  offline(sec) { sec = Math.min(sec, 3600 * 12); if (sec < 60 || !this.crewRate) return null; const e = (0.25 + 0.25 * this.pk('night')) * this.crewRate * sec, h = this.brick * e, sh = this.shellPer * e * 0.6; this.add(h); this.s.shells += sh; return { sec, h, shells: sh }; }
  get goalK() { return clamp(Math.log(this.s.H / 0.2) / Math.log(this.p.goal / 0.2)); } get canMolt() { return this.s.H >= this.p.goal; }
  get pearlGain() { if (!this.canMolt) return 0; return Math.floor(4 * Math.pow(1 + Math.log10(this.s.H / this.p.goal), 1.5) * Math.pow(1 + this.s.planet, 1.7) * (1 + this.relic('pearl'))); }
  dustCost() { return 2 + Math.floor(this.s.known * 1.5); }
  discover() { const c = this.dustCost(); if (this.s.dust < c) return null; this.s.dust -= c; return planet(this.s.known++); }
  canTravel(i) { return i < this.s.known && this.s.allPearls + this.pearlGain >= planet(i).cost; }
  molt(to) { const g = this.pearlGain; if (!g || !this.canTravel(to)) return 0; const s = this.s; s.pearls += g; s.allPearls += g; s.molts++; s.planet = to; s.H = 0.2; s.runBest = 0.2; s.shells = 0; s.modules = 0; s.zones = 0; s.bosses = {}; s.q = null; s.integrity = 1; s.up = {}; const k = this.pk('start'); if (k) { s.up.str = 6 * k; s.up.crew = 2 * k; } this.combo = 0; this.meter = 0; this.frenzy = 0; this.cache(); return g; }
  rollRelic(minR = 0, rng = Math.random) { const w = [60, 28, 10, 2], L = RELICS.filter((r) => r.rarity >= minR); let t = L.reduce((a, r) => a + w[r.rarity] / L.filter((x) => x.rarity === r.rarity).length, 0) * rng(); for (const r of L) { t -= w[r.rarity] / L.filter((x) => x.rarity === r.rarity).length; if (t <= 0) return this.gain(r); } return this.gain(L[0]); }
  gain(r) { this.s.relic[r.id] = (this.s.relic[r.id] || 0) + 1; this.cache(); return r; }
}
export { ZONES, zone };
