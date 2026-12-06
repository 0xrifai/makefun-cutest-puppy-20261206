# Draw the Cutest Puppy

A program that draws one cute puppy image, entirely with code, and writes it
to `/output/entry.png`.

## Concept

A soft cartoon puppy portrait built for instant "aww": an oversized cream
head with a tan patch over one eye, big glossy dark eyes with sparkle
highlights and little lashes, floppy brown ears, pink blush cheeks, a tiny
nose, a little pink tongue peeking out, and a red bow perched on one ear.
The pup sits on a warm peach background dotted with faint polka dots and
little hearts, with its tiny front paws and a striped blue ball beside it.

## How it works

`main.ts` is a self-contained TypeScript program (Node 22+). It implements a
tiny software rasterizer over an RGBA buffer — circles, ellipses (including
rotated ones), polygon fills, thick lines and quadratic-bezier strokes — draws
the scene shape by shape, then encodes the buffer as a PNG with a small
hand-written encoder (raw scanlines + `node:zlib` deflate, manual CRC32).

No external assets, no network access, no file reads at runtime. The output
is deterministic: the same run always produces the same image.

## Run

```sh
node main.ts
```

This writes `/output/entry.png` (1024×1024 PNG, well under the 1 MiB cap).

## Files

- `main.ts` — the whole program: rasterizer, drawing, PNG encoder.
- `STRATEGY.md` — why this image should win the pairwise cuteness vote.
- `LICENSE` — MIT.
