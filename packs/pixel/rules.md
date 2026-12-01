# Pixel pack rules

A cosy pixel-art game look (M8.4c). Characters talk in text boxes; nothing is narrated. Agents cite these rules as `pack:pixel@<version>#<rule id>`.

## Color

### `color.warm_ramps` Warm ramps, no pure black

Every material uses 4 to 5 tones of one warm, saturated ramp; shadows shift toward teal and highlights toward yellow. Outlines are a dark warm brown, never pure black.

### `color.box_contrast` The box is the reading surface

Dialogue text sits only on the dialogue box's fill, in the box's text colour; never put text straight on a busy scene.

## Type

### `type.pixel_font` One pixel font

Boxes, signs and labels use the pack's 5x7 pixel font at whole multiples of the pixel scale. Fredoka is only the fallback for components that do not draw pixel text.

### `type.short_boxes` Short boxes

A box holds at most 12 words on at most 2 lines; split a longer thought into two boxes.

## Layout

### `layout.art_grid` Whole art pixels

Everything sits on the 480x270 art grid and is shown at the pixel scale with nearest-neighbour scaling. Positions and camera moves are whole art pixels; nothing is scaled smoothly.

### `layout.box_bottom` The box at the bottom

The dialogue box spans the bottom of the frame; keep the speaker and the thing they talk about above it.

## Density

### `density.one_speaker` One speaker at a time

One box on screen at a time; the next speaker's box replaces the last.

### `density.read_time` Time to read

A voiceless line holds for the reading time (`dialogue.read`); never cut a box before it is read.

## Motion

### `motion.walk_not_zoom` Walk, do not zoom

Move between places by walking the camera along a path or cutting through a door, never by zooming.

### `motion.frame_swaps` Frame swaps

Characters animate by swapping drawn frames (idle, talk, gesture, walk), not by tweening their shapes.

## Transition

### `transition.door_fade` Door fades

Going through a door is a short step fade to black and back; other cuts are hard cuts.

## Sound

### `sound.no_voices` Music and game sounds only

No voices: background music, a typing blip per character, and game sound effects.

### `sound.blips` One blip per character

Each character's typing blip has its own pitch, so a viewer can tell who is talking.
