#!/bin/sh
# Renders each diagram here twice, for the site's light and dark schemes, into
# docs/assets/diagrams. Pages show one or the other with #only-light and
# #only-dark. Run it after changing a .d2 file, and commit the SVGs: the site's
# build doesn't run d2.
#
# The look lives here, not in the .d2 files: grey lines, graphite text, no
# background. A .d2 file marks containers with `class: zone` and at most one
# thing with `class: accent`, which comes out violet.
set -eu
cd "$(dirname "$0")"
out=../docs/assets/diagrams

# style <text> <muted text> <line> <zone line> <node fill> <accent>
style() {
  cat <<D2
classes: {zone; accent}
style.fill: transparent
**.style: {font-color: "$1"; stroke: "$3"; fill: "$5"; stroke-width: 1; bold: false; font-size: 14}
**: {&class: zone; style: {fill: transparent; stroke: "$4"; font-color: "$2"}}
**: {&class: accent; style: {stroke: "$6"; font-color: "$6"}}
(** -> **)[*].style: {stroke: "$3"; font-color: "$2"; stroke-width: 1; font-size: 13}
(** <-> **)[*].style: {stroke: "$3"; font-color: "$2"; stroke-width: 1; font-size: 13}
(** -> **)[*]: {&class: accent; style: {stroke: "$6"; font-color: "$6"; fill: transparent}}
D2
}

# --scale 1 keeps each SVG at its own size, rather than stretched to the page.
for f in *.d2; do
  n=${f%.d2}
  { style "#2e2e33" "#6e6e78" "#a1a1aa" "#d4d4d8" "#f7f7f8" "#6d4fd8"; cat "$f"; } |
    d2 --theme 1 --pad 24 --scale 1 - "$out/$n.light.svg"
  { style "#e4e4e7" "#a1a1aa" "#71717a" "#3f3f46" "#26262c" "#b397f3"; cat "$f"; } |
    d2 --theme 1 --pad 24 --scale 1 - "$out/$n.dark.svg"
done
