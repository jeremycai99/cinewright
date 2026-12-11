# Pixel pack

A cosy pixel-art game look for videos whose characters speak only in text boxes (M8.4c).

| | |
|---|---|
| Art grid | 480x270 art pixels shown at 4x (`pixel.scale`, `pixel.art_width`, `pixel.art_height`), nearest-neighbour. |
| Aspect | Landscape only: the 16:9 art grid and the dialogue box do not fit a portrait frame. |
| Palette | A night-navy reading surface with warm cream text and a gold accent; scenes bring their own warm ramps. |
| Dialogue | At most 12 words on 2 lines, typed at 30 ms a character (`dialogue.box`); a voiceless line holds 1000 ms plus 333 ms per word (`dialogue.read`). |
| Type | The components' own 5x7 pixel font for boxes and labels; Fredoka (OFL-1.1) as the fallback for other components. |
| Rules | [rules.md](rules.md). |
