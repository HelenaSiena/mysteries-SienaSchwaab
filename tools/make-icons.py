"""Gera icon.svg e icon-maskable.svg com as letras em curvas (não dependem de fonte instalada).
Uso: python3 tools/make-icons.py /caminho/Inter-ExtraBold.otf
Depois, exportar os PNGs de icons/ a partir dos SVGs (192 e 512 px)."""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

font = TTFont(sys.argv[1])
glyphs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
CAP = font['OS/2'].sCapHeight / upm


def text(s, cx, cy, size, spacing=0.0):
    """Texto centralizado em (cx, cy), pela altura das maiúsculas."""
    k = size / upm
    widths = [glyphs[cmap[ord(c)]].width * k for c in s]
    x = cx - (sum(widths) + spacing * size * (len(s) - 1)) / 2
    y = cy + CAP * size / 2
    pen = SVGPathPen(glyphs, lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    for c, w in zip(s, widths):
        glyphs[cmap[ord(c)]].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        x += w + spacing * size
    return pen.getCommands()


def icon(scale, radius):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <clipPath id="c"><rect width="512" height="512" rx="{radius}"/></clipPath>
    <radialGradient id="g" cx="50%" cy="46%" r="60%"><stop offset="0" stop-color="#5c0f18"/><stop offset="1" stop-color="#0a0a0f"/></radialGradient>
    <linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a0a11"/><stop offset="1" stop-color="#12090d"/></linearGradient>
    <pattern id="t" width="72" height="72" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="72" height="72" fill="#f5c518"/><rect width="36" height="72" fill="#17130a"/></pattern>
  </defs>
  <g clip-path="url(#c)">
    <rect width="512" height="512" fill="url(#g)"/>
    <rect x="-60" y="20" width="632" height="38" fill="url(#t)" transform="rotate(-7 256 39)"/>
    <rect x="-60" y="454" width="632" height="38" fill="url(#t)" transform="rotate(5 256 473)"/>
    <g transform="translate(256 256) scale({scale}) rotate(-4) translate(-256 -256)">
      <rect x="112" y="108" width="288" height="232" rx="12" fill="url(#f)" stroke="#e0202e" stroke-width="14"/>
      <rect x="129" y="125" width="254" height="198" rx="4" fill="none" stroke="#e0202e" stroke-width="5"/>
      <path d="{text('M', 256, 230, 206)}" fill="#000"/>
      <path d="{text('M', 256, 224, 206)}" fill="#f3ece0"/>
      <rect x="168" y="318" width="176" height="78" rx="10" fill="#f5a623" stroke="#0a0a0f" stroke-width="8"/>
      <path d="{text('S&S', 256, 357, 62, 0.03)}" fill="#111"/>
    </g>
  </g>
</svg>
'''


open('icon.svg', 'w').write(icon(1.12, 96))
open('icon-maskable.svg', 'w').write(icon(1.0, 0))
