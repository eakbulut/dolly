#!/usr/bin/env python3
"""Regenerate assets/og-image.png, the social card.

    python3 scripts/make-og.py

The move and exit counts are READ FROM src/dolly.css, never typed here. The
card once said "31 moves" while the library shipped 34, which is the kind of
thing nobody notices until it is the image on a link somebody posts.

The card is the homepage's first screen: the headline on tomato, with the
drawn line from assets/dolly-word.svg as the signature. Jost is the variable
font from a local google/fonts checkout (one `wght` axis); set DOLLY_JOST to
use another copy.
"""

import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
CSS = os.path.join(ROOT, 'src', 'dolly.css')
OUT = os.path.join(ROOT, 'assets', 'og-image.png')
FONT = os.environ.get('DOLLY_JOST') or os.path.expanduser(
    '~/Library/Fonts/fonts/ofl/jost/Jost[wght].ttf')

W, H = 1200, 630
TOMATO, CREAM, GOLD = (204, 50, 30), (255, 240, 214), (255, 200, 87)   # site.css

SS = 3  # supersample: Pillow has no antialiasing on shapes


def count(attr):
    """Count the moves (or exits) the stylesheet actually ships."""
    css = re.sub(r'/\*[\s\S]*?\*/', '', open(CSS, encoding='utf-8').read())
    names = set()
    for m in re.finditer(r'\[' + attr + r'="([^"]+)"\]([^{]*)\{([^}]*)\}', css):
        if 'animation-name' in m.group(3):
            names.add(m.group(1))
    return len(names)


def font(size, weight):
    f = ImageFont.truetype(FONT, size * SS)
    f.set_variation_by_axes([weight])   # Jost has one axis: wght
    return f


def tracked(d, x, y, text, f, fill, em):
    """Text with letter-spacing in em, which Pillow does not do itself."""
    x *= SS
    for a, b in zip(text, text[1:] + ' '):
        d.text((x, y * SS), a, font=f, fill=fill, anchor='ls')
        x += d.textlength(a + b, font=f) - d.textlength(b, font=f) + em * f.size


def signature(d, x, y, scale):
    """The one-stroke word, drawn as a run of round dabs along its curves."""
    svg = open(os.path.join(ROOT, 'assets', 'dolly-word.svg'), encoding='utf-8').read()
    path = re.search(r'\sd="M([^"]+)"', svg).group(1)
    n = [float(v) for v in re.findall(r'-?\d+\.?\d*', path)]
    assert set(re.findall(r'[A-Za-z]', path)) == {'C'}, 'expected one move and absolute curves'
    p, r = (n[0], n[1]), 16 * scale / 2 * SS
    for k in range(2, len(n), 6):
        a, b, c = (n[k], n[k + 1]), (n[k + 2], n[k + 3]), (n[k + 4], n[k + 5])
        for t in (q / 60 for q in range(61)):
            u = 1 - t
            px, py = (u**3 * p[i] + 3 * u * u * t * a[i] + 3 * u * t * t * b[i] + t**3 * c[i] for i in (0, 1))
            cx, cy = (x + (px - 180) * scale) * SS, (y + (py - 55) * scale) * SS
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GOLD)
        p = c


def main():
    if not os.path.exists(FONT):
        sys.exit(f'Jost not found at {FONT}\n'
                 'Point DOLLY_JOST at a copy of Jost[wght].ttf from google/fonts.')

    moves, exits = count('data-dolly'), count('data-dolly-exit')

    im = Image.new('RGB', (W * SS, H * SS), TOMATO)
    d = ImageDraw.Draw(im)
    tracked(d, 58, 230, 'Go on,', font(236, 700), CREAM, -.05)
    tracked(d, 58, 432, 'scroll.', font(236, 700), CREAM, -.05)
    tracked(d, 66, 536, f'{moves} scroll moves and {exits} exits', font(38, 500), CREAM, 0)
    tracked(d, 66, 582, 'in one CSS file', font(38, 500), CREAM, 0)
    signature(d, 800, 318, .49)

    im = im.resize((W, H), Image.LANCZOS)

    # Stamp the counts into the file's metadata. A test cannot read type out
    # of a PNG, but it can read a tEXt chunk, so this is what makes the card
    # guardable at all.
    meta = PngImagePlugin.PngInfo()
    meta.add_text('dolly-moves', str(moves))
    meta.add_text('dolly-exits', str(exits))

    tmp = OUT + '.tmp'
    im.save(tmp, 'PNG', optimize=True, pnginfo=meta)
    os.replace(tmp, OUT)
    print(f'wrote {OUT} — {moves} moves, {exits} exits, {os.path.getsize(OUT) // 1024} kB')


if __name__ == '__main__':
    main()
