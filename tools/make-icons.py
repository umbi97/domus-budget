#!/usr/bin/env python3
"""Generate the app icons and the dark-theme logo from the brand sources.

Run from the repository root, after any change to docs/brand/:

    python tools/make-icons.py

Pillow is a *development* dependency and is deliberately absent from
server/requirements.txt: nothing at runtime reads these files, they are
committed as PNGs. Install it only if you need to regenerate:

    pip install Pillow

Two things here are not obvious.

First, `purpose: "any"` and `purpose: "maskable"` cannot be the same file.
The source is an iOS-style squircle with its rounded corners already baked in
and the corners transparent. Android applies its *own* mask on top, so feeding
it that image gives a rounded shape inside a rounded shape, with the corners
showing through. A maskable icon has to bleed to all four edges instead, and
keep everything that matters inside a centred safe circle of radius 0.40 * size.
So the two purposes get two files, built differently from the same source.

Second, the plate can be rebuilt exactly rather than approximated. It is a
linear gradient, and sampling the four edge midpoints of the source shows it
runs dark at bottom-left to light at top-right:

    top    (212,4)   #293E6B        right  (419,212) #273967
    bottom (212,419) #122649        left   (4,212)   #11244C

Opposite edges are near-identical along one diagonal and clearly different
along the other, which makes the colour a function of (x - y) alone.

That formula also does more than fill corners. Pasting the whole squircle onto
a fresh plate leaves the source's own bevel highlight showing as a hairline
ring (a 99/765 step at the rim, well inside the area a circular launcher mask
keeps). So the maskable build does not paste the squircle at all: it derives an
alpha mask of "how far is this pixel from the plate it sits on", keeps only the
artwork, and floats that over a rebuilt plate. The rim disappears, and the only
steps left in the flat area are the artwork's own antialiasing.
"""

from PIL import Image, ImageFilter
import colorsys
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRAND = os.path.join(ROOT, 'docs', 'brand')
ICONS = os.path.join(ROOT, 'webapp', 'icons')

# The two ends of the plate gradient, measured from the source's edge midpoints.
DARK = (0x11, 0x24, 0x4a)   # bottom-left
LIGHT = (0x29, 0x3e, 0x6b)  # top-right

# Ink for the wordmark on a dark page. GitHub's dark canvas is #0d1117, where
# the source navy #102848 sits at 1.29:1 and is effectively invisible; this is
# 15.5:1 on the same background.
INK_ON_DARK = (0xe9, 0xee, 0xf6)

# How much of the maskable canvas the artwork occupies. The artwork's furthest
# opaque non-plate pixel is 167.1px from centre on the 424px source; at 0.90 on
# a 512 canvas that becomes 181.6px against a 204.8px safe radius, so 11%
# clearance under the tightest mask a launcher can apply.
MASKABLE_INSET = 0.90

# Separating artwork from plate. Distances are the sum of the per-channel gaps
# from the reconstructed plate colour, out of 765. The artwork sits far away —
# the sage house is ~194, the gold coin ~500 — while the squircle's bevel
# highlight is only ~45, so a floor of 80 drops the rim and keeps everything
# real. ART_RMAX is the belt to that braces: nothing beyond 167.1px from centre
# is artwork, so anything further out is plate whatever its colour says.
ART_LO, ART_HI = 80, 150
ART_RMAX = 175.0


def plate(size):
    """The source's own backdrop, rebuilt full-bleed at any size."""
    img = Image.new('RGB', (size, size))
    px = img.load()
    span = 2 * (size - 1)
    for y in range(size):
        for x in range(size):
            t = (x - y + size - 1) / span
            px[x, y] = tuple(
                round(DARK[i] + t * (LIGHT[i] - DARK[i])) for i in range(3)
            )
    return img


def any_purpose(src, size, out):
    """Straight resize: keeps the squircle and its transparent corners."""
    src.resize((size, size), Image.LANCZOS).save(out)
    print(f'  {os.path.relpath(out, ROOT)}  {size}x{size}  (any)')


def artwork_only(src):
    """The source with its plate and squircle rim masked out, leaving the house,
    coin and arrow on transparency."""
    w, h = src.size
    px = src.load()
    cx = cy = (w - 1) / 2
    span = 2 * (w - 1)
    mask = Image.new('L', (w, h))
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            if math.hypot(x - cx, y - cy) > ART_RMAX:
                continue
            r, g, b, a = px[x, y]
            t = (x - y + w - 1) / span
            d = sum(
                abs(c - (DARK[i] + t * (LIGHT[i] - DARK[i])))
                for i, c in enumerate((r, g, b))
            )
            if d <= ART_LO:
                continue
            v = 255 if d >= ART_HI else round((d - ART_LO) / (ART_HI - ART_LO) * 255)
            mp[x, y] = round(v * (a / 255))
    out = src.copy()
    # A slight blur keeps the recovered edges as soft as the original's.
    out.putalpha(mask.filter(ImageFilter.GaussianBlur(0.8)))
    return out


def full_bleed(art, size, out, inset=MASKABLE_INSET):
    """Opaque, plate to all four edges, artwork inset for the safe circle."""
    art_px = round(size * inset)
    scaled = art.resize((art_px, art_px), Image.LANCZOS)
    base = plate(size)
    base.paste(scaled, ((size - art_px) // 2,) * 2, scaled)
    base.save(out)
    print(f'  {os.path.relpath(out, ROOT)}  {size}x{size}  (full bleed)')


def logo_for_dark(src, out):
    """Repaint the navy family only; the gold coin and sage house read fine on
    both themes and are left alone. Alpha is preserved, so the antialiasing
    that shaped the letterforms still does."""
    img = src.copy()
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v < 0.55 and (s < 0.18 or 0.5 < h < 0.75):
                px[x, y] = (*INK_ON_DARK, a)
    img.save(out)
    print(f'  {os.path.relpath(out, ROOT)}  dark-theme wordmark')


def main():
    icon = Image.open(os.path.join(BRAND, 'domus-appicon.png')).convert('RGBA')
    logo = Image.open(os.path.join(BRAND, 'domus-logo.png')).convert('RGBA')

    print('icons:')
    any_purpose(icon, 192, os.path.join(ICONS, 'icon-192.png'))
    any_purpose(icon, 512, os.path.join(ICONS, 'icon-512.png'))

    art = artwork_only(icon)
    full_bleed(art, 512, os.path.join(ICONS, 'icon-maskable-512.png'))
    # iOS ignores alpha and composites on black, so the home screen icon has to
    # be opaque or the corners come out black under Apple's own rounding.
    full_bleed(art, 180, os.path.join(ICONS, 'icon-180.png'))

    print('logo:')
    logo_for_dark(logo, os.path.join(BRAND, 'domus-logo-dark.png'))

    print('\nNew files under webapp/ must also be added to SHELL in webapp/sw.js.')


if __name__ == '__main__':
    main()
