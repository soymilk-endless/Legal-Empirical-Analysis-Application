"""Prepare offline, independently subsettable Chinese report fonts.

Requires Python and fonttools. Pass a directory containing NotoSerifSC.ttf
and NotoSansSC.ttf (Google Fonts variable TTFs, ofl/notoserifsc and
ofl/notosanssc), and one with LiberationSerif-{Regular,Bold}.ttf v2.1.5.
The originals and their licenses are listed in public/Report-fonts.txt.
The installed app only needs the two WOFFs. It never downloads fonts.
"""
from pathlib import Path
import argparse
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable


def build(cjk, latin, heading, destination):
    weight = 700 if heading else 400
    font = TTFont(cjk, recalcTimestamp=False)
    west = TTFont(latin, recalcTimestamp=False)
    assert not (font["OS/2"].fsType & 2 or west["OS/2"].fsType & 2)
    main = font.getGlyphSet(location={"wght": weight})
    other = west.getGlyphSet()
    alphabet = {}
    shapes = {}
    metrics = {}
    cache = {}
    # Generate simple outlines, without shared components, hints or variation
    # programs. This permits copying glyphs without dependencies at export.
    def add(source, name):
        if (source, name) in cache:
            return cache[source, name]
        glyphs = other if source is west else main
        scale = 1000 / source["head"].unitsPerEm
        glyph = glyphs[name]
        pen = DecomposingRecordingPen(glyphs)
        glyph.draw(pen)
        out = TTGlyphPen(None)
        pen.replay(TransformPen(out, (scale,0,0,scale,0,0)))
        shape = out.glyph()
        shape.recalcBounds({})
        key = ".notdef" if not shapes else "g" + str(len(shapes))
        shapes[key] = shape
        assert not shape.isComposite()
        metrics[key] = (round(glyph.width * scale), getattr(shape, "xMin", 0))
        cache[source, name] = key
        return key
    add(font, ".notdef")
    names = font.getBestCmap()
    extra = west.getBestCmap()
    for char in sorted(set(names) | set(extra)):
        if char < 32 or 0x7f <= char < 0xa0 or 0xe000 <= char < 0xf900 or char >= 0xf0000:
            continue
        western = char in extra and (char < 0x530 or char not in names or 0x2070 <= char <= 0x22ff)
        alphabet[char] = add(west, extra[char]) if western else add(font, names[char])
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(list(shapes))
    fb.setupCharacterMap(alphabet, allowFallback=True)
    cmap = fb.font["cmap"].tables
    if not any(table.format == 12 for table in cmap):
        record = CmapSubtable.newSubtable(12)
        record.platformID, record.platEncID, record.language = 3, 10, 0
        record.cmap = alphabet
        cmap.append(record)
    fb.setupGlyf(shapes)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-220)
    family = "Legal Research " + ("Hei" if heading else "Song")
    name = family.replace(" ","")
    fb.setupNameTable({
        "familyName":family, "styleName":"Regular", "fullName":family,
        "psName":name,"uniqueFontIdentifier":name+" 1.0","version":"Version 1.0",
        "copyright":font["name"].getDebugName(0) + "\n" + west["name"].getDebugName(0),
        "licenseDescription":"SIL Open Font License, Version 1.1",
        "licenseInfoURL":"https://openfontlicense.org/",
    })
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-220, usWinAscent=1100,
                usWinDescent=310, usWeightClass=weight, fsType=0)
    fb.setupPost(keepGlyphNames=False)
    fb.font["head"].created = fb.font["head"].modified = 3786912000
    fb.font.recalcTimestamp = False
    fb.font.flavor = "woff"
    fb.save(destination)
    print(destination, len(shapes), "glyphs", len(alphabet), "code points", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cjk",type=Path)
    parser.add_argument("latin",type=Path)
    parser.add_argument("--only", choices=["song","hei"])
    args = parser.parse_args()
    src = Path(__file__).resolve().parents[1] / "src"
    if args.only != "song":
        build(args.cjk/"NotoSansSC.ttf",args.latin/"LiberationSerif-Bold.ttf",True,src/"print-hei.woff")
    if args.only != "hei":
        build(args.cjk/"NotoSerifSC.ttf",args.latin/"LiberationSerif-Regular.ttf",False,src/"print-song.woff")
