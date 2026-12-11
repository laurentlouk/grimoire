# A tiny TrueType font for grimoire's Sigma web capture fixture: each lowercase letter a filled box.
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

def box(width, height):
    pen = TTGlyphPen(None)
    pen.moveTo((50, 0)); pen.lineTo((50, height)); pen.lineTo((width - 50, height)); pen.lineTo((width - 50, 0)); pen.closePath()
    return pen.glyph()

def empty():
    return TTGlyphPen(None).glyph()

letters = [chr(c) for c in range(ord('a'), ord('z') + 1)]
order = ['.notdef', 'space'] + letters
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap({32: 'space', **{ord(l): l for l in letters}})
glyphs = {'.notdef': box(500, 700), 'space': empty(), **{l: box(600, 500) for l in letters}}
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({name: (600 if name in letters else 500 if name == '.notdef' else 300, 0) for name in order})
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupNameTable({'familyName': 'Fixture', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
fb.setupPost()
fb.save(sys.argv[1])
