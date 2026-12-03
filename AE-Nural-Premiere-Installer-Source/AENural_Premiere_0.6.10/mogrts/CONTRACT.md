# AE Nural MOGRT Contract

The Premiere companion can use any After Effects MOGRT that exposes these controls.
Names are matched case-insensitively and common aliases are supported.

Required:

- `Caption Text`: the visible caption text.

Recommended:

- `Word Timing JSON`: compact JSON containing caption-relative word start/end times.
- `Highlight Mode`: `0` none, `1` active word, `2` active word box, `3` caption box.
- `Text Color`
- `Accent Color`
- `Box Color`

Optional:

- `Pop Strength`
- `Box Padding`
- `Glow`
- `Vertical Position`

One MOGRT instance represents one full caption. Word highlighting must be rendered
inside that instance. A template must not require one Premiere clip per word.
