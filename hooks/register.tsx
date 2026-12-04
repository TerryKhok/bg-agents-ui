// Animated band + pane for Claude Code's default subagents (Explore, Plan,
// general-purpose, forks, workflow agents, background tasks...).
// Drawing style and pixel crabs adapted from savvy-progress (MIT, johnnyvizz).
// savvy-* agents are left to savvy-progress so nothing is drawn twice.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Band, Look, Run } from '../types'

const runs = atom({ plugin: 'bg-agents-ui', key: 'runs' } as const, [])
const band = atom({ plugin: 'bg-agents-ui', key: 'band' } as const, { batchStart: 0, isHidden: true })
const now = atom({ plugin: 'bg-agents-ui', key: 'now' } as const, 0)

const PANE = 'bg-agents'
const BATCH_GRACE_MS = 3000
const ACCENT = '#5aa9e6'
const DONE = '#5fbf8f'
const CLAY = '#D97757'
// The shell color of the crab being drawn; crab() sets it before each drawing.
let SHELL = CLAY
const INK = '#1F1E1D'
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"

const isSavvy = (type: string): boolean => type.replace(/^[^:]*:/, '').startsWith('savvy-')

// ---------------------------------------------------------------------------
// A random look per run: costume, accent and shell color, rolled once at spawn
// and stored with the run so it stays the same across redraws and reloads.

const COSTUME_NAMES = [
  'fable', 'heavy', 'careful', 'medium', 'light', 'explore',
  'wizard', 'ninja', 'robot', 'painter', 'dj', 'knight',
  'samurai', 'viking', 'cowboy', 'marine', 'miner', 'vampire', 'alchemist', 'ghost',
  'other',
]

// What each costume is called on the design sheet.
const COSTUME_TITLES: Record<string, string> = {
  fable: 'Astronaut',
  heavy: 'Detective',
  careful: 'Engineer',
  medium: 'Chef',
  light: 'Racer',
  explore: 'Pirate',
  wizard: 'Wizard',
  ninja: 'Ninja',
  robot: 'Robot',
  painter: 'Painter',
  dj: 'DJ',
  knight: 'Knight',
  samurai: 'Samurai',
  viking: 'Viking',
  cowboy: 'Cowboy',
  marine: 'Space marine',
  miner: 'Miner',
  vampire: 'Vampire',
  alchemist: 'Alchemist',
  ghost: 'Ghost buddy',
  other: 'Plain',
}
const ACCENTS = ['#7F77DD', '#D85A30', '#BA7517', '#378ADD', '#1D9E75', '#C2408A', '#2E9EA8', '#8A6E3B']
const SHELLS = ['#D97757', '#E0705F', '#E8A27C', '#C25E3F', '#D9787F', '#D98A3F', '#CC6E4E']

const pick = <T,>(list: readonly T[], seed: number): T => list[seed % list.length] as T

// FNV-1a over the id and spawn time, so the roll also varies where randomness is not offered.
const seedOf = (s: string): number => {
  let h = 0x811c9dc5
  for (const ch of s) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193)
  return h >>> 0
}

const lookFrom = (s: number): Look => ({ costume: pick(COSTUME_NAMES, s), color: pick(ACCENTS, s >>> 3), body: pick(SHELLS, s >>> 7) })

const rollLook = (key: string): Look => lookFrom((seedOf(key) ^ Math.floor(Math.random() * 2 ** 31)) >>> 0)

// Runs stored before looks existed get a stable one from their id.
const lookOf = (r: Run): Look => r.look ?? lookFrom(seedOf(r.id))

// ---------------------------------------------------------------------------
// Numbers.

type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

const sumTokens = (u: Usage): number =>
  (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)

const windowOf = (model: string): number => (/haiku/i.test(model) ? 200_000 : 1_000_000)

const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id.replace(/^claude-/, '').replace(/\[.*\]$/, '') || '—'
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? '.' + minor : ''}`
}

const fmtTokens = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`)
const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
const elapsed = (r: Run, at: number): number => (r.endedAt ?? Math.max(at, r.startedAt)) - r.startedAt
const ctxOf = (r: Run): number => (r.contextMax ? Math.min(100, Math.round((r.contextTokens / r.contextMax) * 100)) : 0)

const totals = (list: Run[], at: number) => ({
  tokens: list.reduce((s, r) => s + r.tokens, 0),
  time: list.length ? Math.max(...list.map(r => r.endedAt ?? Math.max(at, r.startedAt))) - Math.min(...list.map(r => r.startedAt)) : 0,
})

// ---------------------------------------------------------------------------
// SVG helpers.

const xml = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
const charEm = (ch: string): number => (/[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-Zmw@%]/.test(ch) ? 0.72 : 0.56)
const textWidth = (s: string, size: number): number => [...s].reduce((w, ch) => w + charEm(ch) * size, 0)
const fitText = (s: string, size: number, maxW: number): string => {
  if (textWidth(s, size) <= maxW) return s
  let out = ''
  for (const ch of s) {
    if (textWidth(out + ch + '…', size) > maxW) break
    out += ch
  }
  return out + '…'
}
const noise = (x: number, y: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}

type Fill = (x: number, y: number, w: number, h: number, c: string, cls?: string) => void

const stamp = (f: Fill, x: number, y: number, rows: string[], map: Record<string, string>, cls?: string): void =>
  rows.forEach((row, dy) => [...row].forEach((ch, dx) => map[ch] && f(x + dx, y + dy, 1, 1, map[ch] ?? '', cls)))

const crabBody = (f: Fill, armFront = 0, armCls?: string): void => {
  f(7, 10, 16, 12, SHELL)
  f(3, 14, 4, 4, SHELL)
  f(23, 14 + armFront, 4, 4, SHELL, armCls)
  f(9, 12, 2, 2, INK)
  f(19, 12, 2, 2, INK)
  f(7, 22, 2, 4, SHELL, 'la')
  f(17, 22, 2, 4, SHELL, 'la')
  f(11, 22, 2, 4, SHELL, 'lb')
  f(21, 22, 2, 4, SHELL, 'lb')
}

const CRAB_CSS = `<style>
.run .la{animation:st .5s steps(1) infinite}.run .lb{animation:st .5s steps(1) infinite -.25s}
.run .bd{animation:bob .5s steps(1) infinite -.125s}
.run g{transform-box:fill-box}
@keyframes st{50%{transform:translateY(-1px)}}@keyframes bob{50%{transform:translateY(1px)}}
.c-fable.run{animation:float 1s ease-in-out infinite}
.c-fable.run .la,.c-fable.run .lb,.c-fable.run .bd{animation:none}
.c-fable.run .ant{animation:blink 1s steps(1) infinite}
.c-fable.run .star{animation:blink .5s steps(1) infinite -.25s}
@keyframes float{50%{transform:translateY(-2px)}}@keyframes blink{50%{opacity:.15}}
.c-heavy.run .it{animation:scan 1s steps(1) infinite}
.c-heavy.run .gl{animation:blink 1s steps(1) infinite -.5s}
@keyframes scan{25%{transform:translate(-1px,1px)}50%{transform:translate(-2px,2px)}75%{transform:translate(-1px,1px)}}
.c-careful.run .it{transform-origin:100% 100%;animation:twist .5s ease-in-out infinite}
@keyframes twist{50%{transform:rotate(-35deg)}}
.c-medium.run .pan{transform-origin:0 50%;animation:tilt 1s ease-in-out infinite}
.c-medium.run .egg{animation:flip 1s ease-in-out infinite}
@keyframes tilt{20%,40%{transform:rotate(-12deg)}}@keyframes flip{30%{transform:translateY(-5px) scaleY(-1)}60%{transform:translateY(0)}}
.c-light.run .la{animation-duration:.25s}.c-light.run .lb{animation-duration:.25s;animation-delay:-.125s}
.c-light.run .flag{transform-origin:0 50%;animation:wave .25s steps(1) infinite}
@keyframes wave{50%{transform:skewY(-12deg) scaleX(.85)}}
.c-explore.run .it{transform-origin:50% 100%;animation:fence .5s ease-in-out infinite}
@keyframes fence{50%{transform:rotate(25deg)}}
.c-wizard.run .it{transform-origin:0 100%;animation:twist .5s ease-in-out infinite}
.c-wizard.run .spark{animation:blink .5s steps(1) infinite}
.c-ninja.run .tail{transform-origin:100% 50%;animation:wave .25s steps(1) infinite}
.c-ninja.run .spin{transform-origin:50% 50%;animation:spin .5s steps(4) infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.c-robot.run .ant{animation:blink 1s steps(1) infinite}
.c-robot.run .scan{animation:sweep 1s steps(5) infinite}
.c-robot.run .blk{animation:blink .5s steps(1) infinite}
@keyframes sweep{to{transform:translateX(10px)}}
.c-painter.run .it{animation:dab .5s ease-in-out infinite}
@keyframes dab{50%{transform:translate(-2px,2px)}}
.c-dj.run .bd{animation-duration:.25s}
.c-dj.run .note{animation:rise 1s linear infinite}.c-dj.run .note2{animation:rise 1s linear infinite -.5s}
@keyframes rise{from{transform:translateY(2px);opacity:1}to{transform:translateY(-4px);opacity:0}}
.c-knight.run .it{transform-origin:50% 100%;animation:fence .5s ease-in-out infinite}
.c-samurai.run .it{transform-origin:0 100%;animation:twist .5s ease-in-out infinite}.c-samurai.run .flash{animation:blink .5s steps(1) infinite}
.c-viking.run .shield{animation:bash .5s steps(1) infinite}
@keyframes bash{50%{transform:translateX(-1px)}}
.c-cowboy.run .spin{transform-origin:50% 50%;animation:spin 1s steps(4) infinite}
.c-marine.run .flash{animation:blink .25s steps(1) infinite}
.c-miner.run .it{transform-origin:100% 100%;animation:twist .5s ease-in-out infinite}.c-miner.run .beam{animation:blink 1.5s steps(1) infinite}
.c-vampire.run .cape{transform-origin:50% 100%;animation:flap .5s steps(1) infinite}
@keyframes flap{50%{transform:scaleY(1.3)}}
.c-alchemist.run .bub{animation:rise 1s linear infinite}.c-alchemist.run .bub2{animation:rise 1s linear infinite -.5s}
.c-ghost.run .ghost{animation:float 1s ease-in-out infinite}
@media (prefers-reduced-motion: reduce){.run,.run g{animation:none!important}}
</style>`

const COSTUMES: Record<string, (f: Fill, t: string) => void> = {
  fable: (f, t) => {
    crabBody(f)
    f(6, 7, 18, 1, '#E6E8EE'); f(5, 8, 1, 14, '#E6E8EE'); f(24, 8, 1, 14, '#E6E8EE'); f(6, 22, 18, 1, '#C9CCD2')
    f(6, 8, 18, 14, 'rgba(169,214,245,.32)'); f(8, 9, 2, 1, '#fff'); f(8, 10, 1, 2, '#fff')
    f(14, 4, 2, 3, '#C9CCD2'); f(14, 2, 2, 2, t, 'ant'); f(13, 18, 4, 2, t)
    f(27, 3, 1, 3, '#F5C542', 'star'); f(26, 4, 3, 1, '#F5C542', 'star')
  },
  heavy: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 3, ['......bbbbbb......', '....bbcbbcbbbb....', '...bbbbbbbbbbbb...', '..bcbbcbbcbbcbbb..', '.bbbbbbbbbbbbbbbb.', 'dddddddddddddddddd'], { b: '#7A4A26', c: '#A0703F', d: '#5A3519' })
    f(6, 9, 18, 1, t)
    stamp(f, 23, 1, ['.kkk.', 'k...k', 'k...k', 'k...k', '.kkk.'], { k: '#3A3A3C' }, 'it')
    f(24, 2, 3, 3, 'rgba(169,214,245,.7)', 'it'); f(25, 6, 1, 4, '#7A4A26', 'it'); f(24, 2, 1, 1, '#fff', 'gl')
  },
  careful: (f, t) => {
    crabBody(f)
    stamp(f, 6, 4, ['.....yyyyyyyy.....', '...yyyyyhhyyyyy...', '..yyyyyyhhyyyyyy..', '..yyyyyyhhyyyyyy..', '.yyyyyyyhhyyyyyyy.', 'dddddddddddddddddd'], { y: '#F5C542', h: '#FBE08A', d: '#C99A1E' })
    f(13, 5, 4, 2, t)
    stamp(f, 0, 10, ['.s.s', 'sss.', '.s..', '.s..'], { s: '#8E929A' }, 'it')
  },
  medium: (f, t) => {
    crabBody(f, -4, 'pan')
    stamp(f, 6, 0, ['........lll.......', '.......lllll......', '.wwwwgwwwwwwgwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwgwwwwwggwwwww', '.wwwwgwwwwwggwwwww', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.'], { w: '#F4F3EE', l: '#F7F6F2', g: '#D2D1C8', b: t, d: '#B45F43' })
    f(22, 8, 7, 2, '#4A4A48', 'pan'); f(26, 10, 1, 1, '#4A4A48', 'pan'); f(24, 7, 3, 1, '#F5B731', 'egg')
  },
  light: (f, t) => {
    crabBody(f, -4)
    stamp(f, 6, 5, ['....rrrrrrrrrr....', '..rrrrrrwwrrrrrr..', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.kkkkkkkkkkkkkkkkr'], { r: t, w: '#F8F6F1', k: INK })
    f(25, 1, 1, 9, '#8E929A')
    stamp(f, 26, 1, ['wkwk', 'kwkw', 'wkwk'], { w: '#F8F6F1', k: INK }, 'flag')
  },
  explore: f => {
    crabBody(f)
    stamp(f, 5, 3, ['.kk..............kk.', '.kkk....kkkk....kkk.', '..kkkkkkkwwkkkkkkk..', '..kkkkkkkkkkkkkkkk..', '.gggggggggggggggggg.'], { k: '#55514C', w: '#F8F6F1', g: '#F5C542' })
    f(7, 11, 11, 1, INK); f(18, 11, 4, 3, INK)
    f(27, 6, 1, 9, '#C9CCD2', 'it'); f(26, 15, 3, 1, '#7A4A26', 'it')
  },
  // Wizard: a starry pointed hat; the wand waves and its spark blinks.
  wizard: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 1, ['........tt........', '.......tttt.......', '......ttsttt......', '.....tttttttt.....', '....tttttttttt....', '...ttttttsttttt...', '..tttttttttttttt..', '.tttttttttttttttt.', 'dddddddddddddddddd'], { t, s: '#F5C542', d: '#3B2F5C' })
    f(27, 4, 1, 7, '#7A4A26', 'it')
    stamp(f, 26, 1, ['.y.', 'yyy', '.y.'], { y: '#F5C542' }, 'spark')
  },
  // Ninja: a headband whose tails flutter; the shuriken spins.
  ninja: (f, t) => {
    crabBody(f, -4)
    // Slate hood (light enough to read on a dark background), wide headband, eyes left clear.
    stamp(f, 6, 4, ['.....hhhhhhhh.....', '...hhllhhhhhhhhh..', '..hhlhhhhhhhhhhhh.', '.hhhhhhhhhhhhhhhhh', 'aaaaaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaaaaa', '.hhhhhhhhhhhhhhhh.'], { h: '#5B6B93', l: '#8592B8', a: t })
    stamp(f, 1, 7, ['tt...', '.ttt.', '..ttt'], { t }, 'tail')
    stamp(f, 24, 2, ['..g..', '.ggg.', 'ggkgg', '.ggg.', '..g..'], { g: '#AEB3BB', k: INK }, 'spin')
  },
  // Robot: an antenna that blinks, a visor with a sweeping light, a chest panel.
  robot: (f, t) => {
    crabBody(f)
    f(14, 5, 2, 5, '#8E929A'); f(13, 3, 4, 2, t, 'ant')
    f(8, 11, 14, 3, '#2B2F36')
    f(9, 12, 2, 1, t, 'scan')
    f(12, 17, 6, 3, '#8E929A'); f(13, 18, 1, 1, '#F5C542', 'blk'); f(16, 18, 1, 1, t)
  },
  // Painter: a beret, a palette in one claw, a brush that dabs in the other.
  painter: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 7, 5, ['.......n......', '..bbbbbbbbbb..', '.bbbbbbbbbbbbb', 'bbbbbbbbbbbbbb'], { b: t, n: t })
    f(27, 3, 1, 8, '#7A4A26', 'it'); f(26, 1, 3, 2, '#C2408A', 'it')
    stamp(f, 0, 18, ['.pppp.', 'pprpbp', 'ppgpyp', '.ppp..'], { p: '#E8D5B0', r: '#D0453F', b: '#378ADD', g: '#1D9E75', y: '#F5C542' })
  },
  // DJ: headphones; bobs at double pace while notes float up.
  dj: (f, t) => {
    crabBody(f)
    stamp(f, 6, 5, ['....kkkkkkkkkk....', '..kk..........kk..', '.k..............k.'], { k: '#8E929A' })
    f(5, 8, 3, 5, t); f(22, 8, 3, 5, t)
    stamp(f, 26, 2, ['.tt', '.t.', 'tt.'], { t }, 'note')
    stamp(f, 1, 4, ['.tt', '.t.', 'tt.'], { t }, 'note2')
  },
  // Knight: a plumed helmet and a shield; the sword swings.
  knight: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 3, ['........pp........', '.......pppp.......', '....ssssssssss....', '...shssssssssss...', '..shssssssssssss..', '..ssssssssssssss..', '..ssssssssssssss..'], { p: t, s: '#C9CCD2', h: '#E6E8EE' })
    f(26, 0, 1, 9, '#E6E8EE', 'it'); f(24, 9, 5, 1, '#F5C542', 'it'); f(26, 10, 1, 2, '#7A4A26', 'it')
    stamp(f, 0, 13, ['.aaa.', 'aayaa', 'ayyya', 'aayaa', '.aaa.', '..a..'], { a: t, y: '#F5C542' })
  },
  // Samurai: a kabuto with a gold crest; the katana swings and flashes.
  samurai: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 1, ['.g..............g.', '..g............g..', '...g....rr....g...', '....gggrrrrggg....', '...rrrrrrrrrrrr...', '..rrrrrrrrrrrrrr..', '.rrrrrrrrrrrrrrrr.', 'dddddddddddddddddd', 'dd..............dd'], { g: '#F5C542', r: t, d: '#5A2A2A' })
    f(27, 1, 1, 9, '#E6E8EE', 'it'); f(26, 10, 3, 1, '#F5C542', 'it'); f(27, 11, 1, 2, '#7A4A26', 'it')
    f(27, 0, 1, 1, '#FFFFFF', 'flash'); f(26, 1, 1, 1, '#FFFFFF', 'flash')
  },
  // Viking: a horned helmet, braids, a round shield that bashes.
  viking: (f, t) => {
    crabBody(f)
    stamp(f, 5, 3, ['h..................h', 'hh................hh', '.hh...ssssssss...hh.', '..hhssssssssssssshh.', '...ssssssssssssss...', '...sslsssssssssss...', '..bbbbbbbbbbbbbbbb..'], { h: '#EFE6CF', s: '#AEB3BB', l: '#D8DBE0', b: '#7A4A26' })
    f(6, 10, 1, 5, '#E39A3F'); f(23, 10, 1, 4, '#E39A3F')
    stamp(f, 0, 12, ['.aaaa.', 'aabbaa', 'abyyba', 'abyyba', 'aabbaa', '.aaaa.'], { a: t, b: '#7A4A26', y: '#F5C542' }, 'shield')
  },
  // Cowboy: a wide-brim hat, a bandana, a lasso that spins overhead.
  cowboy: (f, t) => {
    crabBody(f, -4)
    stamp(f, 4, 3, ['.......bbbbbbbb.......', '......bbbbbbbbbb......', '......bbbbbbbbbb......', '......tttttttttt......', 'bbbbbbbbbbbbbbbbbbbbbb', '.bbbbbbbbbbbbbbbbbbbb.'], { b: '#A0693A', t })
    f(8, 15, 14, 2, t); f(14, 17, 2, 1, t)
    stamp(f, 22, 0, ['.rrrr.', 'r....r', 'r....r', '.rrrr.'], { r: '#D9B77A' }, 'spin')
    f(25, 4, 1, 6, '#D9B77A')
  },
  // Space marine: an armored helmet with a glowing visor; the blaster flashes.
  marine: (f, t) => {
    crabBody(f)
    stamp(f, 5, 3, ['....aaaaaaaaaaaa....', '..aaaaaaaaaaaaaaaa..', '.aaaaaaaaaaaaaaaaaa.', '.aaavvvvvvvvvvvvaaa.', '.aaavvwvvvvvvvvvaaa.', '.aaaaaaaaaaaaaaaaaa.', '..dddddddddddddddd..'], { a: t, v: '#F5A623', w: '#FFE2A8', d: '#6B6F78' })
    f(5, 10, 3, 3, t); f(22, 10, 3, 3, t)
    f(24, 13, 5, 2, '#6B6F78'); f(25, 15, 1, 2, '#6B6F78')
    f(29, 12, 1, 4, '#F5C542', 'flash')
  },
  // Miner: a helmet with a flickering headlamp; the pickaxe swings.
  miner: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 10, 0, ['..yyyyyy..', '...yyyy...', '....yy....'], { y: 'rgba(255,243,176,.55)' }, 'beam')
    stamp(f, 6, 3, ['.....oooooooo.....', '...oooooooooooo...', '..ooooooolloooooo.', '..ooooooolloooooo.', '.ooooooooooooooooo', 'dddddddddddddddddd'], { o: t, l: '#FFF3B0', d: '#5A3519' })
    f(27, 3, 1, 8, '#7A4A26', 'it')
    stamp(f, 23, 1, ['.sssss.', 's.....s'], { s: '#AEB3BB' }, 'it')
  },
  // Vampire: slicked hair with a widow's peak, a red-lined cape whose collar flaps.
  vampire: (f, t) => {
    f(3, 9, 4, 13, t); f(23, 9, 4, 13, t)
    crabBody(f)
    stamp(f, 7, 6, ['...hhhhhhhhhh...', '.hhhhhllhhhhhhh.', 'hhhhhhhhhhhhhhhh', 'hhhhhhhhhhhhhhhh', '.......hh.......'], { h: '#4A4266', l: '#7A719E' })
    f(12, 16, 1, 1, '#FFFFFF'); f(17, 16, 1, 1, '#FFFFFF')
    stamp(f, 3, 5, ['c..', 'cc.', 'ccc', 'ccc'], { c: '#4A4266' }, 'cape')
    stamp(f, 24, 5, ['..c', '.cc', 'ccc', 'ccc'], { c: '#4A4266' }, 'cape')
  },
  // Alchemist: goggles up on the forehead, a bubbling flask held high.
  alchemist: (f, t) => {
    crabBody(f, -4)
    f(7, 9, 16, 1, '#7A4A26')
    stamp(f, 8, 6, ['bbbb...bbbb', 'bggb...bggb', 'bbbb...bbbb'].map(r => r.padEnd(11, '.')), { b: '#7A4A26', g: 'rgba(169,214,245,.9)' })
    stamp(f, 23, 3, ['..gg..', '..gg..', '.gggg.', 'gllllg', 'gllllg', '.gggg.'], { g: '#C9CCD2', l: t })
    f(25, 1, 1, 1, t, 'bub'); f(26, 0, 1, 1, t, 'bub2')
  },
  // Ghost buddy: a plain crab with a little ghost friend floating beside it.
  ghost: (f, t) => {
    crabBody(f)
    stamp(f, 22, 0, ['..ggg..', '.ggggg.', 'gwkgwkg', 'ggggggg', 'ggggggg', 'g.g.g.g'], { g: t, w: '#FFFFFF', k: INK }, 'ghost')
  },
  other: f => crabBody(f),
}

const crab = (x: number, y: number, look: Look, isWalking: boolean, scale = 1.1, dim = false): string => {
  const groups = new Map<string, string[]>([['bd', []]])
  const f: Fill = (cx, cy, w, h, c, cls = 'bd') => {
    if (!groups.has(cls)) groups.set(cls, [])
    groups.get(cls)?.push(`<rect x="${cx}" y="${cy}" width="${w}" height="${h}" fill="${c}"/>`)
  }
  SHELL = look.body
  ;(COSTUMES[look.costume] ?? COSTUMES.other ?? (() => undefined))(f, look.color)
  SHELL = CLAY
  const group = (cls: string) => `<g class="${cls}">${(groups.get(cls) ?? []).join('')}</g>`
  const props = [...groups.keys()].filter(k => k !== 'bd' && k !== 'la' && k !== 'lb')
  const body = `<g class="bd">${(groups.get('bd') ?? []).join('')}${props.map(group).join('')}</g>`
  return `<g transform="translate(${x},${y}) scale(${scale})" opacity="${dim ? 0.45 : 1}" shape-rendering="crispEdges"><g class="c-${look.costume}${isWalking ? ' run' : ''}">${body}${group('la')}${group('lb')}</g></g>`
}

// ---------------------------------------------------------------------------
// The band above the prompt: crabs of the batch, then a dithered bar.

const H = 24
const BAR_H = 16
const CELL = 3

const bandSvg = (batch: Run[], W: number): string => {
  const done = batch.filter(r => r.status !== 'running').length
  const running = batch.length - done
  const total = batch.length
  const ratio = total ? done / total : 0
  const isFinished = running === 0
  const color = isFinished ? DONE : ACCENT

  // Up to 6 crabs, running ones first.
  const ordered = [...batch.filter(r => r.status === 'running'), ...batch.filter(r => r.status !== 'running')]
  const shown = ordered.slice(0, 6)
  const crabs = shown.map((r, i) => crab(i * 24, 0, lookOf(r), r.status === 'running', 0.85, r.status !== 'running')).join('')
  const crabsW = shown.length * 24 + (ordered.length > shown.length ? 22 : 0)
  const more = ordered.length > shown.length ? `<text class="m" x="${shown.length * 24 + 2}" y="${H / 2 + 4}" font-family="${FONT}" font-size="11">+${ordered.length - shown.length}</text>` : ''

  const kind = batch.every(r => r.isBackground) ? 'Background agents' : 'Subagents'
  const title = fitText(kind, 13, 150)
  const titleX = crabsW + 8
  const BAR_X = Math.round(titleX + textWidth(title, 13) + 12)
  const BAR_W = Math.max(60, W - BAR_X - 44)
  const fillW = Math.round(BAR_W * ratio)
  const runW = total ? Math.round((BAR_W * (done + running)) / total) : 0
  const rows = Math.floor(BAR_H / CELL)

  const dots: string[] = []
  const cols = Math.floor(fillW / CELL)
  for (let c = 0; c < cols; c++) {
    const density = 0.35 + 0.6 * Math.pow(c / Math.max(1, cols), 1.2)
    for (let r = 0; r < rows; r++) if (noise(c, r) < density) dots.push(`<rect class="t${Math.floor(noise(r, c) * 4)}" x="${c * CELL + 1}" y="${r * CELL + 1}" width="2" height="2"/>`)
  }
  // Running work: a faint shimmering layer over the rest of the bar.
  const faint: string[] = []
  for (let c = cols; c < Math.floor(runW / CELL); c++) {
    for (let r = 0; r < rows; r++) if (noise(c + 7, r + 3) < 0.22) faint.push(`<rect class="t${Math.floor(noise(r + 5, c) * 4)}" x="${c * CELL + 1}" y="${r * CELL + 1}" width="1.7" height="1.7"/>`)
  }
  const ticks: string[] = []
  for (let i = 1; i < total; i++) {
    const x = Math.round((BAR_W * i) / total)
    if (x > fillW + 4) ticks.push(`<rect x="${x}" y="${BAR_H / 2 - 4}" width="1.5" height="8" rx="0.75"/>`)
  }
  const label = isFinished ? 'Done' : `${running} running · ${done}/${total}`
  const pillW = Math.round(18 + label.length * 6.4)
  const pillX = Math.max(0, Math.min(BAR_W - pillW, fillW - pillW))
  const y0 = (H - BAR_H) / 2

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>
.t{fill:#1f1f1f}.m{fill:#8a8a8a}.k{fill:#e4e4e2}.tk{fill:#b4b4b0}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.m{fill:#9a9a9a}.k{fill:#2c2c2c}.tk{fill:#5a5a5a}}
.t0,.t1,.t2,.t3{animation:tw ${isFinished ? 3.2 : 2.2}s ease-in-out infinite}
.t1{animation-duration:2.8s;animation-delay:-.7s}.t2{animation-duration:1.9s;animation-delay:-1.3s}.t3{animation-duration:3.3s;animation-delay:-.4s}
@keyframes tw{0%,100%{opacity:1}50%{opacity:${isFinished ? 0.8 : 0.3}}}
@media (prefers-reduced-motion: reduce){.t0,.t1,.t2,.t3{animation:none}}
</style>${CRAB_CSS}
<defs><clipPath id="c"><rect x="0" y="0" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/></clipPath></defs>
${crabs}${more}
<text class="t" x="${titleX}" y="${H / 2 + 4.5}" font-family="${FONT}" font-size="13" font-weight="500">${xml(title)}</text>
<g transform="translate(${BAR_X},${y0})">
<rect class="k" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/>
<g clip-path="url(#c)"><g fill="${color}">${dots.join('')}</g><g fill="${color}" opacity="0.45">${faint.join('')}</g><g class="tk">${ticks.join('')}</g></g>
<rect x="${pillX}" width="${pillW}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${color}"/>
<text x="${pillX + pillW / 2}" y="${BAR_H / 2 + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="#ffffff">${xml(label)}</text>
</g>
<text class="m" x="${W - 4}" y="${H / 2 + 4.5}" text-anchor="end" font-family="${FONT}" font-size="12.5" font-variant-numeric="tabular-nums">${Math.round(ratio * 100)}%</text>
</svg>`
}

// ---------------------------------------------------------------------------
// The pane: one row per run.

const PANE_CSS = `<style>
.t{fill:#1f1f1f}.s{fill:#6b6b68}.m{fill:#9a9a96}.k{fill:#ecebe8}.ln{stroke:#e4e4e1}.tile{fill:#f4f3f0}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.s{fill:#a8a8a4}.m{fill:#7d7d79}.k{fill:#2c2c2b}.ln{stroke:#333331}.tile{fill:#262625}}
.live{animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.3}}
.scan{animation:sc 1.4s linear infinite}@keyframes sc{from{transform:translateX(-40px)}to{transform:translateX(100%)}}
@media (prefers-reduced-motion: reduce){.live,.scan{animation:none}}
</style>`

const svg = (W: number, Hh: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}">${PANE_CSS}${CRAB_CSS}${body}</svg>`

const statusMark = (x: number, y: number, status: string, color: string): string => {
  if (status === 'running') return `<circle class="live" cx="${x}" cy="${y}" r="3.5" fill="${color}"/>`
  if (status === 'done') return `<path d="M${x - 5} ${y}l3.5 3.5 6.5-7" fill="none" stroke="#3B9C5F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  return `<path d="M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8" stroke="#D0453F" stroke-width="1.8" stroke-linecap="round"/>`
}

const headerSvg = (W: number, t: ReturnType<typeof totals>): string => {
  const gap = 6
  const tw = (W - gap) / 2
  const tile = (i: number, k: string, v: string) =>
    `<rect class="tile" x="${i * (tw + gap)}" y="0" width="${tw}" height="40" rx="8"/>
<text class="s" x="${i * (tw + gap) + 9}" y="16" font-family="${FONT}" font-size="11">${k}</text>
<text class="t" x="${i * (tw + gap) + 9}" y="33" font-family="${FONT}" font-size="15" font-weight="600" font-variant-numeric="tabular-nums">${v}</text>`
  return svg(W, 44, `${tile(0, 'Tokens', fmtTokens(t.tokens))}${tile(1, 'Time', fmtTime(t.time))}`)
}

const runSvg = (W: number, r: Run, at: number): string => {
  const look = lookOf(r)
  const ctx = ctxOf(r)
  const textW = W - 42 - 22
  const tags = [modelName(r.model)]
  if (r.isBackground) tags.push('background')
  if (r.isWorkflow) tags.push('workflow')
  if (r.status === 'failed') tags.push('error')
  const stats = `ctx ${ctx}% · ${fmtTokens(r.contextTokens)}  ${fmtTime(elapsed(r, at))}`
  const fillW = Math.round(textW * (r.status === 'done' ? 1 : ctx / 100))
  // A running row gets a light sweep across its bar, so it reads as alive even at low context.
  const sweep =
    r.status === 'running'
      ? `<clipPath id="b${xml(r.id).replace(/[^\w]/g, '')}"><rect x="42" y="55" width="${textW}" height="4" rx="2"/></clipPath><g clip-path="url(#b${xml(r.id).replace(/[^\w]/g, '')})"><rect class="scan" x="42" y="55" width="40" height="4" fill="${look.color}" opacity="0.5"/></g>`
      : ''
  return svg(
    W,
    66,
    `${crab(0, 14, look, r.status === 'running')}
<text class="t" x="42" y="18" font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(r.description || r.type, 13, textW))}</text>
<text x="42" y="34" font-family="${FONT}" font-size="11"><tspan fill="${look.color}">${xml(r.type.replace(/^[^:]*:/, ''))}</tspan><tspan class="s">  ${xml(tags.join('  ·  '))}</tspan></text>
<text class="s" x="${42 + textW}" y="49" text-anchor="end" font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${stats}</text>
<rect class="k" x="42" y="55" width="${textW}" height="4" rx="2"/><rect x="42" y="55" width="${fillW}" height="4" rx="2" fill="${r.status === 'done' ? DONE : look.color}"/>${sweep}
${statusMark(W - 8, 16, r.status, look.color)}
<line class="ln" x1="0" y1="65.5" x2="${W}" y2="65.5"/>`,
  )
}

// ---------------------------------------------------------------------------
// Design sheet: every costume walking, then the shell and accent palettes.

const SHEET = 'crab-sheet'
// The accent each costume shows on the sheet.
const SHEET_ACCENT: Record<string, string> = {
  fable: '#7F77DD', heavy: '#D85A30', careful: '#BA7517', medium: '#378ADD', light: '#1D9E75', explore: '#55514C',
  wizard: '#7F77DD', ninja: '#D0453F', robot: '#2E9EA8', painter: '#C2408A', dj: '#378ADD', knight: '#1D9E75',
  samurai: '#C23A3A', viking: '#8A6E3B', cowboy: '#D0453F', marine: '#4F7F4A', miner: '#E07B39', vampire: '#B0243A', alchemist: '#2E9EA8', ghost: '#8FB8F0',
  other: '#888780',
}

const sheetSvg = (W: number): { source: string; height: number } => {
  const cellW = 92
  const cellH = 92
  const cols = Math.max(1, Math.floor(W / cellW))
  const rows = Math.ceil(COSTUME_NAMES.length / cols)
  const gridH = rows * cellH
  const swatchY = gridH + 14
  const height = swatchY + 64
  const cells = COSTUME_NAMES.map((name, i) => {
    const x = (i % cols) * cellW
    const y = Math.floor(i / cols) * cellH
    const look: Look = { costume: name, color: SHEET_ACCENT[name] ?? '#888780', body: CLAY }
    return `<rect class="tile" x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${cellH - 4}" rx="10"/>
${crab(x + (cellW - 30 * 1.9) / 2, y + 8, look, true, 1.9)}
<text class="t" x="${x + cellW / 2}" y="${y + cellH - 10}" text-anchor="middle" font-family="${FONT}" font-size="11.5" font-weight="600">${xml(COSTUME_TITLES[name] ?? name)}</text>`
  })
  const swatches = (label: string, colors: readonly string[], y: number) =>
    `<text class="s" x="0" y="${y + 12}" font-family="${FONT}" font-size="11">${label}</text>` +
    colors.map((c, i) => `<rect x="${56 + i * 20}" y="${y + 1}" width="16" height="16" rx="4" fill="${c}"/>`).join('')
  const source = svg(W, height, `${cells.join('')}${swatches('Shells', SHELLS, swatchY)}${swatches('Accents', ACCENTS, swatchY + 26)}`)
  return { source, height }
}

async function openSheet($: EngineInterface): Promise<string> {
  const opened = await $.ui.open({ id: SHEET, title: 'Crab designs' })
  return opened.isPlaced ? `Crab designs opened: ${COSTUME_NAMES.length} costumes.` : `Crab designs not placed: ${opened.reason}`
}

const bar = (pct: number, width: number): string => {
  const filled = Math.round((width * pct) / 100)
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled))
}
const GLYPH: Record<string, string> = { running: '●', done: '✓', failed: '✗' }

// The costume's prop, for places that draw text only (the session rail).
const PROP_EMOJI: Record<string, string> = {
  fable: '🚀',
  heavy: '🔍',
  careful: '🔧',
  medium: '🍳',
  light: '🏁',
  explore: '🏴‍☠️',
  wizard: '🪄',
  ninja: '🥷',
  robot: '🤖',
  painter: '🎨',
  dj: '🎧',
  knight: '🗡️',
  samurai: '🏯',
  viking: '🪓',
  cowboy: '🤠',
  marine: '🪖',
  miner: '⛏️',
  vampire: '🦇',
  alchemist: '⚗️',
  ghost: '👻',
}

const bar5 = (pct: number): string => {
  const n = Math.max(1, Math.round(pct / 20))
  return '▰'.repeat(n) + '▱'.repeat(5 - n)
}

// Closes the pane only when it is really on screen; otherwise (re)opens it and
// says why when the surface would not place it.
async function togglePane($: EngineInterface): Promise<string> {
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  if (pane?.isPlaced) {
    await $.ui.close({ id: PANE })
    return 'Subagents panel closed.'
  }
  if (pane) await $.ui.close({ id: PANE })
  const at = await $.clock.now()
  await update($, now, () => at)
  const opened = await $.ui.open({ id: PANE, title: 'Subagents' })
  if (opened.isPlaced) return 'Subagents panel opened.'
  const why = `Subagents panel not placed: ${opened.reason}`
  $.ui.log(why)
  $.ui.toast(why)
  return why
}

// ---------------------------------------------------------------------------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // The Session panel was removed; close one left open from before.
    if ((await $.ui.panes()).some(p => p.id === 'session-rail')) await $.ui.close({ id: 'session-rail' })
    await $.command.register({ name: 'bg-agents', description: 'Show or hide the animated panel of default subagents and background tasks; "widget" opens it minimized, to drag into the session rail; "crabs" shows the crab designs' })
    $.clock.every(1000, () => {
      void (async () => {
        const list = await read($, runs)
        if (!list.some(r => r.status === 'running')) return
        const at = await $.clock.now()
        // Safety net: settle runs the engine says have ended (or no longer lists).
        const live = new Map((await $.agent.list()).map(a => [a.id, a.status]))
        const ended = (id?: string, startedAt = at): 'done' | 'failed' | null => {
          if (!id) return null
          const s = live.get(id)
          // A missing id counts as ended only after a grace period, in case the list lags a spawn.
          if ((s === undefined && at - startedAt > 5000) || s === 'completed') return 'done'
          if (s === 'failed' || s === 'killed') return 'failed'
          return null
        }
        if (list.some(r => r.status === 'running' && ended(r.agentId, r.startedAt))) {
          await update($, runs, rs =>
            rs.map(r => {
              const verdict = r.status === 'running' ? ended(r.agentId, r.startedAt) : null
              return verdict ? { ...r, status: verdict, endedAt: r.endedAt ?? at } : r
            }),
          )
        }
        await update($, now, () => at)
      })()
    })
    return started
  })

  on('command.run', { command: 'bg-agents' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'crabs' || arg === 'crab') return { text: await openSheet($) }
    if (arg === 'crabs export') {
      // The sheet as one animated SVG file, for a README or a design doc.
      const path = `${(await $.session.cwd()).replace(/[\\/]+$/, '')}/crab-sheet.svg`
      await $.fs.write(path, sheetSvg(560).source)
      return { text: `Crab design sheet written to ${path}` }
    }
    if (arg !== 'widget') return { text: await togglePane($) }
    // Reopen minimized: a request the desktop may ignore; the person drags it into the rail.
    if ((await $.ui.panes()).some(p => p.id === PANE)) await $.ui.close({ id: PANE })
    const at = await $.clock.now()
    await update($, now, () => at)
    const opened = await $.ui.open({ id: PANE, title: 'Subagents', placement: 'widget' })
    return {
      text: opened.isPlaced
        ? 'Subagents panel opened as a widget: drag it into the session rail.'
        : `Subagents widget not placed: ${opened.reason}`,
    }
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined || isSavvy(e.subagentType)) return started

    const at = await $.clock.now()
    const prev = await read($, runs)
    // A new batch starts when nothing of ours is running. It reaches back a few
    // seconds so agents spawned together (each seeing "nothing running" before
    // the others are stored) all land in the same batch.
    if (!prev.some(r => r.status === 'running')) await update($, band, () => ({ batchStart: at - BATCH_GRACE_MS, isHidden: false }))
    else await update($, band, b => ({ ...b, isHidden: false }))

    const run: Run = {
      id: started.agentId ?? (e.tool_use_id || `run-${at}`),
      agentId: started.agentId,
      type: e.subagentType,
      description: e.description,
      model: started.model,
      isBackground: e.background,
      isWorkflow: e.workflow !== undefined,
      status: 'running',
      startedAt: at,
      contextTokens: 0,
      contextMax: windowOf(started.model),
      tokens: 0,
      steps: 0,
      look: rollLook(`${started.agentId ?? e.tool_use_id}:${at}`),
    }
    await update($, runs, list => [...list.filter(r => r.id !== run.id), run].slice(-100))
    await update($, now, () => at)
    return started
  })

  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const agentId = e.agentId
    const usage = result.usage
    if (!agentId || !usage) return result
    const model = usage.model || e.model
    await update($, runs, list =>
      list.map(r =>
        r.agentId !== agentId
          ? r
          : {
              ...r,
              model,
              contextTokens: sumTokens(usage),
              contextMax: windowOf(model),
              tokens: r.tokens + sumTokens(usage),
              steps: r.steps + 1,
            },
      ),
    )
    return result
  })

  // Fires whenever an agent ends, a hand-back included (turn.complete may not):
  // the authoritative end of a run.
  on('agent.report', async ($, e, next) => {
    const result = await next(e)
    const at = await $.clock.now()
    await update($, runs, list =>
      list.map(r =>
        r.agentId !== e.agentId ? r : { ...r, status: e.status === 'completed' ? 'done' : 'failed', endedAt: r.endedAt ?? at },
      ),
    )
    await update($, now, () => at)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const agentId = e.agentId
    if (agentId) {
      const at = await $.clock.now()
      await update($, runs, list =>
        list.map(r => {
          if (r.agentId !== agentId) return r
          const fallback = r.steps === 0 && e.usage
          return {
            ...r,
            // agent.report may already have settled it; keep that verdict.
            status: r.status !== 'running' ? r.status : e.reason === 'answer' ? 'done' : 'failed',
            endedAt: r.endedAt ?? at,
            ...(fallback && e.usage
              ? { model: e.usage.model || r.model, tokens: sumTokens(e.usage) }
              : {}),
          }
        }),
      )
      await update($, now, () => at)
    }
    return next(e)
  })

  // Each agent's row in the session rail's Background tasks (desktop) and the
  // agent list under the prompt (terminal): one line of text, so the crab is an
  // emoji with its rolled costume, tinted by its rolled accent.
  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const r = (await read($, runs)).find(x => x.agentId === e.props.id)
    if (!r || e.props.isHidden) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const look = lookOf(r)
    const at = Math.max(await read($, now), r.startedAt)
    const meter = r.status === 'done' ? '▰▰▰▰▰' : bar5(ctxOf(r))
    return (
      <Box>
        <Text>🦀{PROP_EMOJI[look.costume] ?? ''} </Text>
        <Text bold>{r.description || r.type}</Text>
        <Text color={look.color}> {r.type.replace(/^[^:]*:/, '')}</Text>
        <Text dimColor> · </Text>
        <Text color={r.status === 'done' ? DONE : r.status === 'failed' ? 'red' : look.color}>{meter}</Text>
        <Text dimColor>
          {' '}
          {fmtTokens(r.tokens)} · {fmtTime(elapsed(r, at))} {GLYPH[r.status]}
        </Text>
      </Box>
    )
  })

  // A row in the desktop app's right-click menu, wherever it opens.
  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    const { Button } = $.ui.resolve(e)
    return <Button key="bg-open-menu" onPress={() => void togglePane($)}>🦀 Open Subagents panel</Button>
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const b: Band = await read($, band)
    if (e.props.hasSurvey) return next(e)
    const batch = (await read($, runs)).filter(r => r.startedAt >= b.batchStart)

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui

    // Nothing to show (or dismissed): a small button that opens the panel.
    if (b.isHidden || batch.length === 0) {
      return (
        <Box flexDirection="row">
          <Button key="bg-launch" label="🦀 Subagents" plain onPress={() => void togglePane($)} />
        </Box>
      )
    }
    const running = batch.filter(r => r.status === 'running').length
    const crewButton = <Button key="bg-open" label={`×${batch.length}`} plain onPress={() => void togglePane($)} />
    const dismiss = <Button key="bg-dismiss" label="✕" plain role="dismiss" onPress={() => update($, band, p => ({ ...p, isHidden: true }))} />

    if ('Svg' in ui) {
      const { Svg } = ui
      const width = Math.max(200, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 96))
      return (
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Svg source={bandSvg(batch, width)} alt={`Subagents: ${running} running, ${batch.length - running} of ${batch.length} done`} width={width} height={H} />
          {crewButton}
          {dismiss}
        </Box>
      )
    }

    const done = batch.length - running
    const w = Math.max(6, Math.min(30, (e.props.bodyColumns || 80) - 50))
    return (
      <Box flexDirection="row" gap={1}>
        <Text color={running ? ACCENT : DONE}>●</Text>
        <Text>Subagents</Text>
        <Text color={running ? ACCENT : DONE}>{bar((done / batch.length) * 100, w)}</Text>
        <Text bold>{running ? `${running} running · ${done}/${batch.length}` : 'Done'}</Text>
        {crewButton}
        {dismiss}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: SHEET }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    if ('Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(200, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      const sheet = sheetSvg(W)
      return <Svg source={sheet.source} alt={`${COSTUME_NAMES.length} crab costumes, walking`} width={W} height={sheet.height} />
    }
    return (
      <Box flexDirection="column">
        {COSTUME_NAMES.map(n => (
          <Text key={n}>
            🦀{PROP_EMOJI[n] ?? ''} {COSTUME_TITLES[n] ?? n}
          </Text>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const list = await read($, runs)
    const at = Math.max(await read($, now), ...list.map(r => r.startedAt), 0)
    const running = list.filter(r => r.status === 'running').reverse()
    const finished = list.filter(r => r.status !== 'running').reverse()
    const t = totals(list, at)

    if (e.surface === 'desktop' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(240, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      // Minimized to a widget (e.g. dragged into the session rail): a glance only,
      // the latest batch's crabs and bar; clicks may not reach it there.
      if (e.props.placement === 'widget') {
        const b: Band = await read($, band)
        const batch = list.filter(r => r.startedAt >= b.batchStart)
        const shown = batch.length ? batch : list.slice(-6)
        if (shown.length === 0) return <Text dimColor>No subagents yet.</Text>
        return <Svg source={bandSvg(shown, W)} alt={`Subagents: ${running.length} running`} width={W} height={H} />
      }
      return (
        <Box flexDirection="column">
          <Svg source={headerSvg(W, t)} alt={`${fmtTokens(t.tokens)} tokens, ${fmtTime(t.time)}`} width={W} height={44} />
          {list.length === 0 && <Text dimColor>No subagents yet.</Text>}
          {running.length > 0 && <Text dimColor>Running · {running.length}</Text>}
          {running.map(r => (
            <Svg key={r.id} source={runSvg(W, r, at)} alt={`${r.description}: running`} width={W} height={66} />
          ))}
          {finished.length > 0 && <Text dimColor>Finished · {finished.length}</Text>}
          {finished.map(r => (
            <Svg key={r.id} source={runSvg(W, r, at)} alt={`${r.description}: ${r.status}`} width={W} height={66} />
          ))}
        </Box>
      )
    }

    const cols = Math.max(24, e.props.bodyColumns || 40)
    const barW = Math.max(6, Math.min(20, cols - 34))
    const row = (r: Run) => (
      <Box key={r.id} flexDirection="column" marginBottom={1}>
        <Box flexDirection="row" gap={1}>
          <Text color={lookOf(r).color}>▣</Text>
          <Text bold wrap="truncate-end">{r.description || r.type}</Text>
          <Text color={r.status === 'failed' ? 'red' : r.status === 'done' ? 'green' : ACCENT}>{GLYPH[r.status]}</Text>
        </Box>
        <Text dimColor wrap="truncate-end">
          {'  '}
          {r.type} · {modelName(r.model)}
          {r.isBackground ? ' · background' : ''}
        </Text>
        <Text wrap="truncate-end">
          {'  '}
          <Text color={lookOf(r).color}>{bar(r.status === 'done' ? 100 : ctxOf(r), barW)}</Text>
          <Text dimColor>
            {' '}ctx {ctxOf(r)}% {fmtTime(elapsed(r, at))}
          </Text>
        </Text>
      </Box>
    )
    return (
      <Box flexDirection="column">
        <Text dimColor>
          {fmtTokens(t.tokens)} tokens · {fmtTime(t.time)}
        </Text>
        {list.length === 0 && <Text dimColor>No subagents yet.</Text>}
        {running.map(row)}
        {finished.map(row)}
      </Box>
    )
  })
}
