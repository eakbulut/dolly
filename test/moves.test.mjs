/* Guards for the three rules at the top of src/dolly.css, plus doc drift.
   Everything here is derived from the stylesheet — no hardcoded move lists,
   so adding a move to the CSS and nowhere else is what makes these fail. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const source = read('../src/dolly.css');
const readme = read('../README.md');

/* The comments deliberately quote the anti-patterns ("never overflow:hidden"),
   so every check below runs against declarations only. */
const css = source.replace(/\/\*[\s\S]*?\*\//g, '');

/* Flatten the stylesheet into blocks. @keyframes bodies are kept whole;
   other at-rules (@media) are descended into, so no amount of nesting can
   hide a rule from a guard.

   `order` is the offset of the rule's opening brace in the flattened source,
   because equal-specificity rules are resolved by source order and nothing
   else. */
function blocks(src, within = [], base = 0) {
  const out = [];
  let prelude = '';
  for (let i = 0; i < src.length; ) {
    if (src[i] !== '{') { prelude += src[i++]; continue; }
    let depth = 1, j = i + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    const body = src.slice(i + 1, j - 1);
    const at = prelude.trim();
    const order = base + i;
    if (/^@keyframes\b/.test(at)) out.push({ keyframes: at.replace(/^@keyframes\s+/, ''), body, within, order });
    else if (at.startsWith('@')) out.push(...blocks(body, [...within, at], order + 1));
    else out.push({ selector: at, body, within, order });
    prelude = '';
    i = j;
  }
  return out;
}

const all = blocks(css);
const keyframes = all.filter((b) => b.keyframes);
const rules = all.filter((b) => b.selector);

const decls = (body) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':');
      return [d.slice(0, at).trim(), d.slice(at + 1).replace(/!important/, '').trim()];
    })
    .filter(([prop]) => prop);

/* move name -> animation-name, straight out of the [data-dolly="…"] rules */
/* animation-name is a LIST: `sequence` drives one stepped animation per axis
   so its sheet can be a grid. Map each move to every keyframes block it
   names, so the bijection below still catches an orphan on either side. */
const moves = new Map();
for (const rule of rules) {
  const name = rule.selector.match(/^\[data-dolly="([^"]+)"\]$/)?.[1];
  if (!name) continue;
  const animation = decls(rule.body).find(([p]) => p === 'animation-name')?.[1];
  if (!animation || animation === 'none') continue;
  const named = animation.split(',').map((n) => n.trim()).filter((n) => n && n !== 'none');
  if (named.length) moves.set(name, named);
}

/* exit name -> animation-name, out of the [data-dolly-exit="…"] rules. Exit
   names repeat entrance names on purpose, so they get their own map. */
const exits = new Map();
for (const rule of rules) {
  const name = rule.selector.match(/^\[data-dolly-exit="([^"]+)"\]$/)?.[1];
  if (!name) continue;
  const animation = decls(rule.body).find(([p]) => p === 'animation-name')?.[1];
  if (animation && animation !== 'none') exits.set(name, animation);
}

test('every move has keyframes and every keyframes block has a move', () => {
  const defined = [...new Set(keyframes.map((k) => k.keyframes))].sort();
  const referenced = [...new Set([...[...moves.values()].flat(), ...exits.values()])].sort();
  assert.deepEqual(referenced, defined, 'orphaned keyframes or a move pointing at nothing');

  /* An exit is `to` only: its start is the element as authored, which is
     what lets it sit untouched until it leaves. A `from` would hide it. */
  for (const [name, kf] of exits) {
    const body = keyframes.find((k) => k.keyframes === kf)?.body || '';
    const steps = [...body.matchAll(/([\w%.,\s]+)\{/g)].map((m) => m[1].trim());
    assert.deepEqual(steps, ['to'], `exit ${name} must have a single \`to\` keyframe`);
  }
});

test('no base rule hides an element — the hidden state lives in @keyframes only', () => {
  const hiding = { opacity: '0', visibility: 'hidden', display: 'none' };
  /* One narrow exception, and it must stay narrow. A decorative depth layer
     (data-dolly-plate) is not content: with no timeline it would park at
     opacity 1 with no translate, piling every plate at dead centre. Removing
     it restores the authored page, so hiding IS the correct degradation —
     but only inside a degradation block, and never for a move. */
  const degrading = (rule) =>
    rule.selector.includes('[data-dolly-plate]') &&
    rule.within.some((at) => /@supports\s+not|prefers-reduced-motion|print/.test(at));

  for (const rule of rules) {
    if (!rule.selector.includes('[data-dolly')) continue;
    if (degrading(rule)) continue;
    for (const [prop, value] of decls(rule.body)) {
      assert.notEqual(
        hiding[prop],
        value,
        `${rule.selector} sets ${prop}: ${value} outside @keyframes — unsupported browsers would render nothing`
      );
    }
  }
});

test('the animation shorthand is never used (it resets animation-timeline)', () => {
  const shorthand = css.match(/(?:^|[;{}\s])animation\s*:/);
  assert.equal(shorthand, null, 'use animation-* longhands');
});

test('overflow: hidden is never used (it creates a scroll container)', () => {
  for (const rule of rules) {
    for (const [prop, value] of decls(rule.body)) {
      if (prop.startsWith('overflow')) {
        assert.notEqual(value, 'hidden', `${rule.selector} — use overflow: clip`);
      }
    }
  }
  assert.ok(/overflow\s*:\s*clip/.test(css), 'clip is the approved form and should be in use');
});

/* Moves and exits, reduced motion and print: four separate promises, each
   checked on its own so losing one cannot hide behind another. */
test('reduced motion and print each turn every move and every exit off', () => {
  for (const [what, inQuery] of [['reduced motion', /prefers-reduced-motion\s*:\s*reduce/], ['print', /\bprint\b/]]) {
    for (const attr of ['[data-dolly]', '[data-dolly-exit]']) {
      assert.ok(rules.some((r) => r.within.length === 1 && inQuery.test(r.within[0]) &&
        r.selector.split(',').some((x) => x.trim() === attr) &&
        decls(r.body).some(([p, v]) => p === 'animation-name' && /^none( !important)?$/.test(v))),
      `${what} does not turn ${attr} off`);
    }
  }
});

/* `[data-dolly-range]` and `[data-dolly-ease]` are per-element overrides made
   of one attribute selector each, and every rule they have to beat is made of
   attribute selectors too — `[data-dolly-on="scene"]` sets a range, so does
   `[data-dolly="track"]`, and the beat group sets an easing. Specificity is
   therefore identical across all of them and source order is the entire
   mechanism. Move an override up the file, or append a new move rule below it,
   and the override stops overriding: no parse error, no warning, the knob
   documented in the README simply does nothing. */
const singleAttributeSelector = /^\[[^\]]+\](\s*,\s*\[[^\]]+\])*$/;

/* The ordering guards are gone with the rules they guarded. The invariant
   now is that every built-in default is reachable through the knob: if a
   rule sets animation-range to a bare value, the author's --dolly-range
   cannot override it and the knob silently does nothing for that move. */
test('every built-in animation-range is overridable through --dolly-range', () => {
  const offenders = rules
    .flatMap((rule) =>
      decls(rule.body)
        .filter(([prop, value]) => prop === 'animation-range' && !value.includes('var(--dolly-range'))
        .map(([, value]) => `${rule.selector} -> animation-range: ${value}`)
    );
  assert.deepEqual(
    offenders,
    [],
    'these hardcode a range, so --dolly-range is a no-op on them'
  );
});

test('the scene binding is scoped to a descendant of a scene', () => {
  const stray = rules.find((rule) => rule.selector === '[data-dolly-on="scene"]');
  assert.ok(
    !stray,
    'unscoped: a data-dolly-on="scene" outside a scene binds to a timeline that ' +
      'does not exist, holds the from state, and renders invisible forever'
  );
  const scoped = rules.find((rule) => rule.selector === '[data-dolly-scene] [data-dolly-on="scene"]');
  assert.ok(scoped, 'the scoped scene-binding rule is missing');
});

test('moves whose `to` is not the authored state turn off without a timeline', () => {
  /* Rule 1 holds for the entrances, whose `to` IS the element as authored.
     A keyframes block with an explicit `to`/100% breaks that: with no
     timeline, fill-mode:both lands the element on it. `track` parks a row
     -60% inside overflow:clip, which is the exact disappearance this
     library promises never happens. */
  /* Only a FINAL keyframe that hides or displaces is dangerous. `hold`
     ends at opacity 1 with an identity translate — that is the authored
     state, which is the whole point of rule 1. */
  /* A var() whose FALLBACK is the identity resolves to identity when the
     author sets nothing, which is the case this guard is about. */
  const unvar = (v) => v.replace(/var\(\s*--[\w-]+\s*,\s*([^()]*)\)/g, '$1').trim();
  const zero = (n) => /^-?0(px|deg|%|em|rem)?$/.test(n);
  const identity = (p, raw) => {
    const v = unvar(raw);
    if (p === 'opacity') return v === '1';
    if (p === 'translate') return v === 'none' || v.split(/\s+/).every(zero);
    if (p === 'scale') return v === 'none' || v.split(/\s+/).every((n) => n === '1');
    if (p === 'rotate')
      return v === 'none' || zero(v.split(/\s+/).pop() || '');   /* `y 0deg` too */
    if (p === 'filter') return /^(none|blur\(0\w*\)|brightness\(1\))$/.test(v);
    return false;
  };

  const explicitTo = keyframes
    .filter((k) => {
      const m = k.body.match(/(?:^|[;}\s])(?:to|100%)\s*\{([^}]*)\}/);
      return m && decls(m[1]).some(([p, v]) => !identity(p, v));
    })
    .map((k) => k.keyframes);

  const moveOf = (kf) =>
    rules
      .filter((r) => decls(r.body).some(([p, v]) => p === 'animation-name' && v.split(',').some((x) => x.trim() === kf)))
      .map((r) => {
        const exit = r.selector.match(/\[data-dolly-exit="([^"]+)"\]/)?.[1];
        return exit ? `exit:${exit}` : (r.selector.match(/\[data-dolly="([^"]+)"\]/) || [])[1];
      })
      .filter(Boolean)[0];

  const inSupportsNot = rules.filter((r) => r.within.some((a) => a.includes('@supports') && a.includes('not')));
  const guarded = inSupportsNot
    .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]));
  /* One bare [data-dolly-exit] rule turns every exit off at once. */
  if (inSupportsNot.some((r) => /(^|,)\s*\[data-dolly-exit\]\s*(,|$)/.test(r.selector) &&
      /animation-name\s*:\s*none\s*!important/.test(r.body))) {
    guarded.push(...[...exits.keys()].map((n) => `exit:${n}`));
  }

  const unguarded = explicitTo
    .map(moveOf)
    .filter(Boolean)
    /* progress parks on a full bar: visible and harmless. */
    .filter((move) => move !== 'progress' && !guarded.includes(move));

  assert.deepEqual(
    unguarded,
    [],
    'these land on an explicit `to` with no timeline — list them in the @supports not block'
  );
});

test('the README documents exactly the moves that ship', () => {
  const claimed = Number(readme.match(/\b(\d+) camera moves\b/)?.[1]);
  assert.equal(claimed, moves.size, 'the README move count disagrees with the stylesheet');

  /* Scoped to the Moves section on purpose. The knobs table names moves in its
     "Applies to" column, so an unscoped search counts `| `zoom` |` there as
     documentation and lets a move vanish from every move table unnoticed. */
  const movesSection = readme.match(/\n## Moves\n([\s\S]*?)\n## /)?.[1];
  assert.ok(movesSection, 'the README has no "## Moves" section to check against');

  const undocumented = [...moves.keys()].filter((name) => !movesSection.includes(`| \`${name}\` |`));
  assert.deepEqual(undocumented, [], 'missing from the README move tables');
});

/* agents.md is the file other people's agents read to write Dolly markup.
   A move missing from it is a move no assistant will ever suggest, which is a
   quieter failure than a missing README row and a more expensive one. Prose
   lists are allowed here — the check is only that the name appears as code. */
test('agents.md names every move that ships', () => {
  const agents = read('../agents.md');
  const shipped = new Set(
    rules
      .filter((r) => decls(r.body).some(([p]) => p === 'animation-name'))
      .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]))
  );
  const missing = [...shipped].filter((name) => !agents.includes(`\`${name}\``));
  assert.deepEqual(missing, [], 'missing from agents.md');
});

/* moves.html is the reference page: one card per move, each playing on its
   own view timeline. It is generated by scripts/build-moves.py, which aborts
   if a move is missing from its groups — this guard is the second half of
   that, catching a stale committed page that was never regenerated. */
test('the moves page has a live card for every move that ships', () => {
  const page = read('../moves.html');
  const shipped = [...new Set(
    rules
      .filter((r) => decls(r.body).some(([p]) => p === 'animation-name'))
      .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]))
  )];

  assert.deepEqual(
    shipped.filter((n) => !page.includes(`<article class="card" id="${n}">`)),
    [], 'moves.html is missing a card — rerun scripts/build-moves.py'
  );
  /* A card that names the move but never applies it is a screenshot, not a
     demo. Each card must actually carry the attribute. */
  assert.deepEqual(
    shipped.filter((n) => !page.includes(`data-dolly="${n}"`)),
    [], 'a card names a move it never applies'
  );
});

/* A clip-path with only one end written takes its other end from the
   element, whose clip-path is `none` unless something sets it, and `none` does
   not interpolate with inset() or circle(): the move swaps halfway instead of
   wiping. `reveal` shipped like that from the start. Every one-ended clip move
   needs a base clip-path of the same shape. */
test('clip wipes have an end state of the same shape to interpolate to', () => {
  const shapeOf = (v) => v.match(/^\s*(inset|circle|ellipse|polygon)\(/)?.[1];
  const steps = (body) => [...body.matchAll(/(from|to|\d+%)\s*\{([^}]*)\}/g)]
    .map((m) => ({ at: m[1], decls: decls(m[2]) }));
  const broken = [];
  const check = (attr, map) => {
    for (const [name, anims] of map) {
      for (const kf of [anims].flat()) {
        const body = keyframes.find((k) => k.keyframes === kf)?.body || '';
        const clips = steps(body).filter((st) => st.decls.some(([p]) => p === 'clip-path'));
        if (clips.length !== 1) continue;
        const shape = shapeOf(clips[0].decls.find(([p]) => p === 'clip-path')[1]);
        const sel = `[${attr}="${name}"]`;
        const base = rules.find((r) => !r.within.some((w) => /not \(|motion: reduce\)/.test(w)) &&
          r.selector.split(/,(?![^(]*\))/).some((x) => x.trim().replace(/:where\(:not\(.*$/, '') === sel) &&
          decls(r.body).some(([p, v]) => p === 'clip-path' && shapeOf(v) === shape));
        if (!base) broken.push(`${sel} (${kf})`);
      }
    }
  };
  check('data-dolly', moves);
  check('data-dolly-exit', exits);
  assert.deepEqual(broken, [], 'these clip moves swap instead of wiping');
});

/* Exits are documented in their own section, because every exit name is
   also an entrance name and would already "appear" in the move tables. */
test('the README documents every exit that ships', () => {
  const section = readme.match(/\n## Exits\n([\s\S]*?)(\n## |$)/)?.[1];
  assert.ok(section, 'the README has no "## Exits" section');
  const rows = [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]).sort();
  assert.deepEqual(rows, [...exits.keys()].sort(), 'the README exit table disagrees with the stylesheet');
});

test('agents.md documents every exit that ships', () => {
  const agents = read('../agents.md');
  const missing = [...exits.keys()].filter((n) => !agents.includes(`data-dolly-exit="${n}"`));
  assert.deepEqual(missing, [], 'missing from agents.md');
});

test('the moves page has a live card for every exit', () => {
  const page = read('../moves.html');
  const missing = [...exits.keys()].filter((n) => {
    const at = page.indexOf(`id="exit-${n}"`);
    const next = page.indexOf('<article', at + 1);
    return at < 0 || !page.slice(at, next < 0 ? undefined : next).includes(`data-dolly-exit="${n}"`);
  });
  assert.deepEqual(missing, [], 'moves.html is missing an exit card — rerun scripts/build-moves.py');
});

/* The index at the top of moves.html is generated from the same groups as
   the cards, so it cannot miss a move. What can break is a link. */
test('every link in the moves page index resolves', () => {
  const page = read('../moves.html');
  const nav = page.match(/<nav class="index"[\s\S]*?<\/nav>/)?.[0];
  assert.ok(nav, 'moves.html has no index');
  const ids = new Set([...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const dead = [...nav.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).filter((id) => !ids.has(id));
  assert.deepEqual(dead, [], 'index links with no card');
});

test('moves.html loads the shared tokens and no third-party fonts', () => {
  const page = read('../moves.html');
  assert.match(page, /<link rel="stylesheet" href="assets\/site\.css">/);
  assert.doesNotMatch(page, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
});

/* package.json drifted to "23 camera moves" while the library shipped 30.
   Three files now claim a count; all three are derived from one source. */
test('package.json agrees with the stylesheet on the move count', () => {
  const pkg = JSON.parse(read('../package.json'));
  const shipped = new Set(
    rules
      .filter((r) => decls(r.body).some(([p]) => p === 'animation-name'))
      .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]))
  );
  const claimed = Number((pkg.description.match(/(\d+) camera moves/) || [])[1]);
  assert.equal(claimed, shipped.size, 'package.json description has a stale move count');
});

/* The @supports-not block is the library's whole promise for the 13% of
   traffic with no scroll timelines: moves whose `to` is not the authored
   state must turn themselves OFF. Its selectors are (0,1,0) and so are the
   move rules, so whichever comes last wins — and the move rules come last.
   That shipped: seven of thirteen moves (beat, beat-in, iris, letter, mask,
   sequence, track) had their safety net silently defeated, and Act V's copy
   rendered at opacity 0 in Firefox 158. Caught by a console check, not by a
   test, which is why this exists. */
test('the no-timeline safety block cannot be overridden by a later move rule', () => {
  const supportsBlocks = blocks(css).filter(
    (b) => b.within.some((at) => /^@supports\s+not\s*\(animation-timeline/.test(at))
  );
  const guarded = supportsBlocks.filter((b) => /\[data-dolly(-exit)?(="|\])/.test(b.selector || ''));
  assert.ok(guarded.length > 0, 'no @supports-not block turning moves off — the promise is gone');

  for (const b of guarded) {
    const names = [...b.selector.matchAll(/\[data-dolly(?:-exit)?="([^"]+)"\]/g)].map((m) => m[1]);
    const decl = decls(b.body).find(([p]) => p === 'animation-name');
    assert.ok(decl, `@supports-not block for ${names.join(', ') || b.selector} sets no animation-name`);

    /* Either it wins by !important, or every move it names is declared
       nowhere after it. Anything else and the net is defeated.
       NB: decls() strips !important, so this reads the raw body. */
    const wins = /animation-name\s*:[^;]*!important/.test(b.body);
    if (!wins) {
      const laterNames = rules
        .filter((r) => r.order > b.order)
        .filter((r) => decls(r.body).some(([p]) => p === 'animation-name'))
        .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]));
      const defeated = names.filter((n) => laterNames.includes(n));
      assert.deepEqual(defeated, [],
        'these moves re-declare animation-name after the safety block, defeating it');
    }
  }
});

/* The social card said "31 moves" while the library shipped 34, and no test
   could see it because the claim lives in a PNG. scripts/make-og.py now
   stamps the count it rendered into a tEXt chunk, which is plain ASCII in
   the file, so this reads it back without an image library. */
test('the social card was rendered from the current move count', () => {
  const png = readFileSync(new URL('../assets/og-image.png', import.meta.url));
  const i = png.indexOf('dolly-moves');
  assert.ok(i > 0,
    'assets/og-image.png carries no move count — rerun scripts/make-og.py');

  /* tEXt chunk: keyword, NUL, then the value, to the end of the chunk. */
  const start = i + 'dolly-moves'.length + 1;
  const stamped = Number(png.subarray(start, start + 8).toString('ascii').match(/^\d+/)?.[0]);

  const shipped = new Set(
    rules
      .filter((r) => decls(r.body).some(([p]) => p === 'animation-name'))
      .flatMap((r) => [...r.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]))
  );
  assert.equal(stamped, shipped.size,
    'the social card is stale — rerun scripts/make-og.py');

  const j = png.indexOf('dolly-exits');
  assert.ok(j > 0, 'assets/og-image.png carries no exit count — rerun scripts/make-og.py');
  const exitsStamped = Number(png.subarray(j + 'dolly-exits'.length + 1, j + 'dolly-exits'.length + 9)
    .toString('ascii').match(/^\d+/)?.[0]);
  assert.equal(exitsStamped, exits.size, 'the social card has a stale exit count — rerun scripts/make-og.py');
});

test('the page binding is declared after every move that sets a range', () => {
  /* [data-dolly-on="page"] carries one attribute selector, exactly like a
     move rule, so nothing but source order decides which animation-range
     survives. Declared above a move, it silently hands that move's default
     range back — on a scroll timeline, where entry/cover mean nothing.
     The scene binding is safe by specificity (it is a descendant selector);
     this one is safe only by position, so position is what gets guarded. */
  const pageBinding = rules.find((r) => r.selector === '[data-dolly-on="page"]');
  assert.ok(pageBinding, 'the page binding rule has gone missing');

  const movesWithRange = rules
    .filter((r) => /^\[data-dolly="[^"]+"\]$/.test(r.selector))
    .filter((r) => decls(r.body).some(([p]) => p === 'animation-range'))
    .filter((r) => r.order > pageBinding.order)
    .map((r) => r.selector);

  assert.deepEqual(
    movesWithRange,
    [],
    'these are declared below [data-dolly-on="page"] and take their range back from it'
  );
});

/* What a move costs, read out of its keyframes: anything beyond these makes
   the browser draw the element again on every frame. */
const CHEAP = new Set(['opacity', 'transform', 'translate', 'scale', 'rotate']);
const frames = new Map(keyframes.map((k) => [k.keyframes, k.body]));
const animated = (names) => [...new Set([names].flat().flatMap((n) =>
  [...frames.get(n).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]).filter((prop) => !CHEAP.has(prop))))];
const heavyMoves = [...moves].filter(([, a]) => animated(a).length).map(([n]) => n);
const heavyExits = [...exits].filter(([, a]) => animated(a).length).map(([n]) => n);

/* People called the old homepage janky on phones. This is the budget that
   keeps the new one smooth: nearly everything on it moves by transform and
   opacity, two scenes pin, and six photos at most share one. */
test('the homepage stays inside its motion budget', () => {
  const page = read('../index.html');
  const site = read('../assets/site.css');
  const pageCss = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const allCss = (pageCss + '\n' + site).replace(/\/\*[\s\S]*?\*\//g, '');
  const markup = page.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
  const tags = [...markup.matchAll(/<[a-z][^>]*>/gi)].map((m) => m[0]);
  const count = (re) => tags.filter((t) => re.test(t)).length;
  const found = [];

  assert.equal(count(/<script/i), 0, 'the page says it has no JavaScript');
  assert.ok(count(/\sdata-dolly-scene[=\s>]/) <= 2, 'more than two pinned scenes');
  assert.ok(count(/data-dolly="fly"/) <= 6, 'more than six moving photos in the scene');

  const heavy = [];
  for (const tag of tags) {
    const move = tag.match(/\sdata-dolly="([^"]+)"/)?.[1];
    const exit = tag.match(/\sdata-dolly-exit="([^"]+)"/)?.[1];
    if (move && exit) found.push(`both data-dolly and data-dolly-exit on ${tag.slice(0, 40)}`);
    if (move && !moves.has(move)) found.push(`data-dolly="${move}" does not ship`);
    if (heavyMoves.includes(move)) heavy.push(move);
    if (heavyExits.includes(exit)) heavy.push(`${exit} exit`);
    if (/\sdata-dolly-depth/.test(tag)) found.push('data-dolly-depth filters a moving layer');
    if (/(src|href)="https:\/\/[^"]*\.(woff2?|webp|png|jpe?g|css)/.test(tag) && !/apple-touch-icon/.test(tag)) {
      found.push(`a third-party request: ${tag.slice(0, 60)}`);
    }
  }
  assert.deepEqual(heavy, ['reveal', 'draw'], 'the only heavy moves here are the play-once word and the line at the end');

  for (const rule of blocks(allCss).filter((b) => b.selector)) {
    for (const [prop, value] of decls(rule.body)) {
      if (/^(-webkit-)?(backdrop-)?filter$|^mix-blend-mode$|^will-change$/.test(prop)) {
        found.push(`${prop} on ${rule.selector}`);
      }
      if (prop.startsWith('animation')) found.push(`the page animates ${rule.selector} itself`);
      if (/overflow(-[xy])?/.test(prop) && /\bhidden\b/.test(value)) {
        found.push(`overflow: hidden on ${rule.selector} (use clip)`);
      }
      if (/\[data-dolly/.test(rule.selector) && ((prop === 'opacity' && value === '0') ||
          (prop === 'visibility' && value === 'hidden') || prop === 'clip-path')) {
        found.push(`page CSS hides ${rule.selector}`);
      }
    }
  }
  assert.deepEqual(found, [], 'the homepage broke its motion budget');

  assert.match(page, /<link rel="stylesheet" href="assets\/site\.css">/, 'the homepage does not load assets/site.css');

  /* The first screen leaves on scroll; the install line must also exist
     somewhere that never does. */
  const installs = [...markup.matchAll(/npm i @dollyjs\/core/g)].map((m) => m.index);
  const exitSpans = [];
  for (const m of markup.matchAll(/<([a-z]+)[^>]*\sdata-dolly-exit="[^"]+"[^>]*>/gi)) {
    let depth = 0, i = m.index;
    const re = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'gi');
    re.lastIndex = i;
    for (let t; (t = re.exec(markup)); ) { depth += t[1] ? -1 : 1; if (depth === 0) { exitSpans.push([i, t.index]); break; } }
  }
  assert.ok(installs.some((at) => !exitSpans.some(([a, b]) => at > a && at < b)),
    'every install line sits inside an exit; one has to stay put');
});

/* ---------- play once, timing, stagger ---------- */

const playRule = all.find((b) => b.within.some((w) => w.includes('animation-trigger')) &&
  decls(b.body ?? '').some(([p]) => p === 'animation-trigger'));
const playList = [...playRule.selector.matchAll(/\[data-dolly="([^"]+)"\]/g)].map((m) => m[1]);

/* Does the last keyframe leave the element hidden, moved or resized? */
const endsAway = (name) => [moves.get(name)].flat().some((k) => {
  const last = [...frames.get(k).matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /\bto\b|100%/.test(m[1])).pop();
  if (!last) return false;
  if (/opacity:\s*0\s*(;|$)|background/.test(last[2])) return true;
  /* translate: 0 0, translateZ(0) and rotateY(0deg) are where it was authored */
  const end = last[2].replace(/var\(--[\w-]+, ([^)]*)\)/g, '$1');
  return decls(end).some(([p, v]) => /^(transform|translate|rotate|scale)$/.test(p) && /[1-9]/.test(v) && v !== '1');
});

/* A move that finishes hidden or displaced would play once and be gone. */
test('data-dolly-play only covers moves that end as authored', () => {
  assert.ok(playList.length > 13);
  assert.deepEqual(playList.filter((n) => !moves.has(n)), [], 'the list names a move that does not ship');
  assert.deepEqual(playList.filter(endsAway), []);
  assert.ok(['beat', 'fly', 'track', 'drop', 'pass'].every(endsAway), 'endsAway stopped recognising these');
});

/* `entry 40%` alone ends the active range at entry 100%, and anything already
   further up the screen when the page loads stays hidden for good. */
test('the play trigger is wired up, and stays active until the element has left', () => {
  const d = Object.fromEntries(decls(playRule.body));
  const [, name, rest] = d['timeline-trigger'].match(/^(--[\w-]+) (.*)$/);
  assert.equal(d['animation-trigger'], `${name} play-once`, 'a trigger nobody fires leaves the element hidden');
  /* 0px: scroll-padding otherwise puts entry 100% out of a footer's reach */
  assert.match(rest, /^view\(var\(--dolly-axis, block\) 0px\) entry min\(100%, 60vh\) cover 100%$/);
  assert.equal(d['animation-timeline'], 'auto');
  assert.equal(d['animation-delay'], 'var(--dolly-wait, 0s)', 'staggered cards would all land at once');
  assert.ok(playRule.selector.includes(':not([data-dolly-on])'), 'scene and page moves keep their timeline');
});

test('the docs list the moves data-dolly-play works on', () => {
  const entrances = readme.split('Entrances. These resolve')[1].split('Continuous.')[0]
    .match(/^\| `([^`]+)`/gm).map((r) => r.slice(3, -1));
  const extra = playList.filter((n) => !entrances.includes(n));
  assert.deepEqual(entrances.filter((n) => !playList.includes(n)), []);
  for (const [file, doc] of [['README.md', readme], ['agents.md', read('../agents.md')]]) {
    const line = doc.match(/on the 13\s+entrances and on ([\s\S]*?)[.;]/)?.[1] ?? '';
    assert.deepEqual([...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort(), [...extra].sort(), file);
  }
});

/* Resolve var() for one element, given the custom properties set on it. */
const resolve = (value, vars) => {
  for (let at; (at = value.lastIndexOf('var(')) >= 0; ) {   /* the last one has none inside it */
    let end = at + 4;
    for (let depth = 1; depth; end++) depth += { '(': 1, ')': -1 }[value[end]] ?? 0;
    const [name, ...fallback] = value.slice(at + 4, end - 1).split(',');
    const set = vars[name.trim()];
    value = value.slice(0, at) + (set !== undefined && set !== 'initial' ? set : fallback.join(',').trim()) + value.slice(end);
  }
  return value;
};
const presets = Object.fromEntries(['early', 'middle', 'late', 'end'].map((v) => [v, Object.assign({},
  ...rules.filter((r) => r.selector.includes(`[data-dolly-when="${v}"]`)).map((r) => Object.fromEntries(decls(r.body))))]));
const staggerRule = rules.find((r) => r.selector === '[data-dolly-stagger] > [data-dolly]');
/* "entry calc(0% + min(2 * 6%, 1000%)) cover ..." -> [phase, number, phase, number] */
const staggered = (vars, i) => {
  const own = Object.fromEntries(decls(staggerRule.body));
  const all = { ...vars, '--dolly-i': String(i) };
  all['--dolly-offset'] = resolve(own['--dolly-offset'], all);
  const m = resolve(own['animation-range'], all).match(/^\s*(\w+) calc\((.*)\)\s+(\w+) calc\((.*)\)\s*$/);
  const sum = (x) => Function(`return ${x.replace(/%/g, '').replace(/min/g, 'Math.min')}`)();
  return [m[1], sum(m[2]), m[3], sum(m[4])];
};

test('data-dolly-when does what its table says, alone and in a stagger', () => {
  const plain = resolve(decls(rules.find((r) => r.selector === '[data-dolly]').body).find(([p]) => p === 'animation-range')[1], {});
  assert.ok(Object.values(presets.early).every((v) => v === 'initial'), '`early` is the default, so it only clears');
  for (const key of Object.keys(presets.end)) {
    for (const v of Object.keys(presets)) assert.ok(key in presets[v], `${v} leaves ${key} to an outer data-dolly-when`);
  }
  assert.equal(presets.end['--dolly-when'], 'entry 0% entry 100%', 'the last thing on a page only ever reaches entry 100%');
  assert.equal(presets.end['--dolly-inset'], '0px');
  for (const [v, vars] of Object.entries(presets)) {
    const [f, a, t, b] = staggered(vars, 0);
    assert.equal(`${f} ${a}% ${t} ${b}%`, v === 'early' ? plain.trim() : vars['--dolly-when'], `${v}: first card of a stagger`);
    let before = -1;
    for (let i = 0; i <= 8; i++) {
      const [, start, phase, end] = staggered(vars, i);
      assert.ok(start >= before && start < end, `${v}, card ${i}`);
      assert.ok(end <= (v === 'end' ? 100 : 90), `${v}: card ${i} ends at ${phase} ${end}%, on its way out`);
      before = start;
    }
  }
  const section = readme.split('## Timing')[1].split('\n## ')[0];
  assert.deepEqual([...section.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]).sort(), Object.keys(presets).sort());
});

/* Resolve the fallback cascade by hand: later rules win at equal specificity,
   which is how a row of three once had its middle card land last. */
test('stagger cascades in the documented order for every short row', () => {
  const order = (kind, n) => Array.from({ length: n }, (_, k) => {
    let i = 0, spec = -1;
    for (const r of rules.filter((b) => !b.within.length && /--dolly-i\s*:/.test(b.body))) {
      for (const sel of r.selector.split(',').map((x) => x.trim())) {
        const m = sel.match(/^\[data-dolly-stagger(?:="(\w+)")?\] > :nth-(last-)?child\((?:(n)\+?)?(\d*)\)$/);
        assert.ok(m, `unreadable stagger rule: ${sel}`);
        if (m[1] && m[1] !== kind) continue;
        const pos = m[2] ? n - k : k + 1;
        if (m[3] ? pos < Number(m[4] || 0) : pos !== Number(m[4])) continue;
        i = Number(decls(r.body).find(([p]) => p === '--dolly-i')[1]);
      }
    }
    return i;
  });
  for (let n = 2; n <= 8; n++) {
    const c = order('center', n), e = order('edges', n), d = order('', n);
    const mid = (n - 1) / 2;
    for (let k = 0; k < n - 1; k++) {
      assert.ok(d[k] < d[k + 1], `default, row of ${n}: ${d}`);
      if (k + 1 <= mid) assert.ok(c[k] > c[k + 1] && e[k] < e[k + 1], `row of ${n}: center ${c}, edges ${e}`);
    }
    assert.deepEqual([...c].reverse(), c);
    assert.deepEqual([...e].reverse(), e);
  }
});

/* Where CSS can count siblings the arithmetic does it instead. Evaluate it. */
test('stagger arithmetic: order, rows, and a short last row', () => {
  const at = (kind, count, perRow) => Array.from({ length: count }, (_, k) => {
    const selector = `[data-dolly-stagger${kind ? `="${kind}"` : ''}] > :nth-child(n)`;
    const r = rules.find((x) => x.selector === selector && x.within.some((w) => w.includes('sibling-index')));
    const vars = perRow ? { '--dolly-per-row': String(perRow) } : {};
    const own = Object.fromEntries(decls(r.body));
    for (const name of ['--dolly-col', '--dolly-n-1']) if (own[name]) vars[name] = `(${resolve(own[name], vars)})`;
    const js = resolve(own['--dolly-i'], vars).replace(/sibling-index\(\)/g, k + 1).replace(/sibling-count\(\)/g, count)
      .replace(/calc/g, '').replace(/round\(down,/g, 'floor(');
    return Function('min', 'max', 'mod', 'floor', `return ${js}`)(Math.min, Math.max, (a, b) => a % b, (a) => Math.floor(a));
  });
  assert.deepEqual(at('', 7, 4), [0, 1, 2, 3, 0, 1, 2]);
  assert.deepEqual(at('', 11), [0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);
  assert.deepEqual(at('center', 7, 4), [1, 0, 0, 1, 1, 0, 1]);
  assert.deepEqual(at('edges', 7, 4), [0, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual(at('center', 5), [2, 1, 0, 1, 2]);
  assert.deepEqual(at('edges', 5), [0, 1, 2, 1, 0]);
});

/* steps(1, jump-none) is invalid and takes the whole declaration with it. */
test('sequence steps by columns across and rows down, never a single step', () => {
  const rule = rules.find((r) => r.selector === '[data-dolly="sequence"]' && /steps/.test(r.body));
  const steps = [...rule.body.matchAll(/steps\(([^;]*?), jump-none\)/g)].map((m) => m[1]);
  assert.deepEqual(steps, ['max(2, var(--dolly-cols))', 'max(2, var(--dolly-rows))']);
});

test('--dolly-ease reaches every move but sequence', () => {
  const fixed = rules.flatMap((r) => decls(r.body)
    .filter(([p, v]) => p === 'animation-timing-function' && !v.includes('var(--dolly-ease')).map(() => r.selector));
  assert.deepEqual(fixed, ['[data-dolly="sequence"]']);
});

/* Focus holds the last frame, so a move that ends hidden or displaced has to
   drop its animation instead. */
test('keyboard focus shows an element finished', () => {
  const focus = (start) => rules.filter((r) => r.selector.startsWith(start) && !r.selector.includes('"reveal"'));
  for (const how of [':focus-visible', ':has(:focus-visible)']) {
    const [hold, drop] = focus(`[data-dolly]${how}`);
    for (const d of ['animation-timeline: auto', 'animation-duration: 0s', 'animation-delay: 0s']) {
      assert.ok(hold.body.includes(`${d} !important`), `${how}: ${d}`);
    }
    assert.match(drop.body, /animation-name: none !important/);
    const covered = (hold.selector.split(':not(')[1] + drop.selector);
    assert.deepEqual([...moves.keys()].filter((n) => endsAway(n) && !covered.includes(`"${n}"`)), []);
    assert.match(focus(`[data-dolly-exit]${how}`)[0].body, /animation-name: none !important/);
  }
});

/* inset(0) clips focus rings and anything positioned outside the box, so it
   may only be there while the wipe can run. */
test('wipes only clip while they can play', () => {
  const clips = rules.filter((r) => decls(r.body).some(([p, v]) => p === 'clip-path' && v === 'inset(0)'));
  assert.equal(clips.length, 2);
  for (const r of clips) {
    assert.ok(r.within.includes('@supports (animation-timeline: view())'));
    assert.ok(r.within.includes('@media screen and (prefers-reduced-motion: no-preference)'));
    assert.equal((r.selector.match(/:where\(:not\(:focus-visible, :has\(:focus-visible\)\)\)/g) ?? []).length, 2);
  }
});

/* ---------- what ships ---------- */

test('the minified file is current, and says the size we say', async () => {
  const { build } = await import('../scripts/minify.mjs');
  const { gzipSync } = await import('node:zlib');
  const min = read('../src/dolly.min.css');
  assert.equal(min, build(), 'src/dolly.min.css is stale: npm run build');
  const kb = (gzipSync(min, { level: 9 }).length / 1000).toFixed(1);
  assert.match(readme, new RegExp(`\\| Dolly \\| ${kb} kB CSS \\|`), `README size should be ${kb} kB`);
  assert.match(read('../index.html'), new RegExp(`${kb} kB gzipped`), `homepage size should be ${kb} kB`);
});

test('bundlers keep the stylesheet, and every export exists', () => {
  const pkg = JSON.parse(read('../package.json'));
  assert.deepEqual(pkg.sideEffects, ['**/*.css'], 'webpack drops a CSS import marked side-effect free');
  for (const file of Object.values(pkg.exports)) assert.ok(read('../' + file).length);
});

/* The cost table is the answer to every "it stutters" report. */
test('the README and agents.md name every heavy move', () => {
  const table = readme.split('These are heavier:')[1].split('\n\nIf a page')[0];
  const moveCells = [...table.matchAll(/^\| (.*?) \|/gm)].map((m) => m[1]).join(' ')
    .replace(/and the [^|]*? exits/g, '');
  assert.deepEqual([...moveCells.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort(), [...heavyMoves].sort());
  const n = moves.size - heavyMoves.length, e = exits.size - heavyExits.length;
  assert.ok(readme.includes(`${n} of the ${moves.size} moves, and ${e} of the ${exits.size} exits, only use`));
  const cost = read('../agents.md').split('## Cost')[1].split('\n## ')[0];
  assert.deepEqual([...heavyMoves, ...heavyExits].filter((m) => !cost.includes('`' + m + '`')), []);
});

/* deploy.yml rewrites these links to add a fingerprint, and copies by name. */
test('both pages link the minified file, and the deploy ships what they link', () => {
  const deploy = read('../.github/workflows/deploy.yml');
  for (const page of ['../index.html', '../moves.html']) {
    const html = read(page);
    assert.match(html, /<link rel="stylesheet" href="src\/dolly\.min\.css">/, page);
    for (const [, file] of html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)) {
      readFileSync(new URL('../' + file, import.meta.url));
    }
  }
  assert.match(deploy, /cp [^\n]*src\/dolly\.min\.css[^\n]* _site\/src\//);
});

/* Safari hands a registered integer over as 62.745 mid-animation, and
   counter-reset drops a fraction. Inside calc() it is rounded. */
test('count rounds the number before the counter sees it', () => {
  assert.match(css, /counter-reset:\s*dolly-n calc\(var\(--dolly-n\)\)/);
});
