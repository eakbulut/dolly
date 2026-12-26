---
name: Dolly
description: Scroll animations in plain CSS, shown as bands of flat colour with very large type that does what it says.
colors:
  cream: "#FFF0D6"
  tomato: "#CC321E"
  plum: "#4B1231"
  blue: "#213F94"
  teal: "#0E5A54"
  ink: "#1D0E12"
  pink: "#F7B4AE"
  gold: "#FFC857"
  well: "#F3DDB8"
  soft: "#6A4A45"
typography:
  hero:
    fontFamily: "Jost, Jost Fallback, sans-serif"
    fontSize: "clamp(5rem, 21vw, 24rem)"
    fontWeight: 700
    lineHeight: 0.92
    letterSpacing: "-0.055em"
  move-word:
    fontFamily: "Jost, Jost Fallback, sans-serif"
    fontSize: "27vw"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.055em"
  section:
    fontFamily: "Jost, Jost Fallback, sans-serif"
    fontSize: "clamp(min(2.6rem, 13vw), 7vw, 7rem)"
    fontWeight: 700
    lineHeight: 0.92
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Jost, Jost Fallback, sans-serif"
    fontSize: "clamp(1.0625rem, .95rem + .45vw, 1.375rem)"
    fontWeight: 400
    lineHeight: 1.45
  code:
    fontFamily: "Azeret Mono, Azeret Mono Fallback, ui-monospace, monospace"
    fontSize: ".82em"
    fontWeight: 400
rounded:
  all: "3px"
spacing:
  gutter: "clamp(20px, 5vw, 80px)"
components:
  install-command:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    typography: "{typography.code}"
    rounded: "{rounded.all}"
  button:
    textColor: "currentColor"
    rounded: "{rounded.all}"
  card:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.all}"
  code-well:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.all}"
---

# Design system: Dolly

## The idea

The page is the demo. Each band is one flat colour with one enormous word in
it, and the word performs the move it names: `push` comes at you, `swing` turns
like a door. The page ends with "dolly" written in one pen stroke as you scroll.

Everything else stays out of the way: one typeface, one corner radius, one
button style.

## Colour

Tokens are in `assets/site.css`. Whole sections are filled with tomato, plum,
blue, teal or ink, and neighbours never share a colour. Type on them is cream.

- Pink is for code and labels on plum, blue, teal and ink. It fails contrast on
  tomato (3:1), so use cream there.
- Gold is for the drawn line only.
- Cream on tomato is 4.6:1. That is the tightest pair, so type on tomato is
  always cream.
- Cards are cream with ink type, `soft` for secondary type and `well` behind code.

## Type

Jost for everything, Azeret Mono for code. Both are self-hosted Latin subsets
with metric-matched fallbacks, so nothing moves when they load. Keep the
`size-adjust` overrides when adding a weight.

Display type is 700, tightly tracked, sentence case. Text sizes are in `rem` so
a reader's own text size works; only the giant words are sized to the screen.
Both pages have to survive 200% text on a 390px phone.

## Layout

- Homepage: hero, four move bands, a pinned photo scene, the sideways list of all
  34 names, play once, three steps, the pinned signature. A call to action
  turns up about every two screens.
- Moves page: a header, an index of every move, then one colour field per group
  with the moves on cream cards. Column counts are explicit, never auto-fit, and
  picked so no card is alone on its row on a wide screen.
- Clip with `overflow: clip`, never `hidden`.
- No shadows, gradients, glass or outlines for decoration.

## Motion

Motion comes only from Dolly's attributes, never from page CSS.

- Moves are timed to play across the middle of the screen, where people look.
- The homepage has a budget, held by `the homepage stays inside its motion
  budget` in `test/moves.test.mjs`: at most two pinned scenes, six moving
  photos, and two heavier moves, screens apart (the play-once word and
  the drawn line). No filters, no blend modes, no
  `will-change`.
- Heavier moves on the moves page are tagged on their cards.

With motion off or unsupported, both pages have to look finished: scenes
collapse, the photos sit in a grid, and one line near the top says why nothing
is moving.

## Words

Short, plain and a bit dry. Say what a thing does. No slogans, no riddles.
