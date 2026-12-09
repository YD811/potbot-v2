# Solana Garden: art that is still missing, and prompts for it

> Superseded: the full art set landed in `apps/web/public/garden-v2/` (three species and the generic flower, every stage and condition). See "Art" in `docs/long-tail/garden.md`. The prompts below are kept for adding new species later; the file layout they describe is the old one.

Each Garden Pot grows its own flower species (`species` in `apps/web/src/lib/garden/config.ts`).
Art lives in `apps/web/public/garden-v2/<species>/stage-{1..6}-{healthy|rising|frozen|wilting}.webp`.
A species with no files is drawn with the original purple set (`public/garden-v1/`), and a missing
condition is drawn as the species' healthy plant with a CSS effect. So new files can be dropped in
one by one: add their names to `SPECIES_ART` in `apps/web/src/lib/garden/state.ts`, nothing else changes.

## What exists

| Species | Pot | Files | Source |
|---|---|---|---|
| purple | DeFi | 6 stages × 4 conditions | `public/garden-v1/` (original Garden set) |
| coral | Memes | 6 stages, healthy only | home-page Garden art (`public/garden/full/coral-*.webp`) |
| blue | AI | 6 stages, healthy only | home-page Garden art |
| pink | Gaming | 6 stages, healthy only | home-page Garden art |

## What is missing

| Species | Pot | Missing |
|---|---|---|
| succulent | DePIN | all 24 (placeholder: purple set) |
| sunflower | Real-world assets | all 24 (placeholder: purple set) |
| tulip | Payments | all 24 (placeholder: purple set) |
| lotus | Liquid staking | all 24 (placeholder: purple set) |
| coral, blue, pink | Memes, AI, Gaming | rising, frozen, wilting for each stage: 18 per species (placeholder: healthy + CSS effect) |

## Format (same for every file)

- Canvas 512 × 768 px, transparent background, WebP (plus a PNG copy if it is used in a share image).
- The terracotta pot is identical in every image: same size, same position, its front between
  about 67% and 97% of the canvas height, horizontally centred. Only the plant changes.
- No text, no label on the pot, no ground, no shadow on the floor, no frame.

## Base style prompt

Use this for every image, then add one species line and one stage line, and for conditions one
condition line. Give the generator one existing image as a style reference
(`public/garden-v1/stage-4-healthy.webp` or `public/garden/full/blue-4.png`).

> Soft 3D illustration of a single potted plant, clean product-render look, smooth matte surfaces,
> gentle studio lighting from the upper left, subtle ambient occlusion, no hard shadows. A plain
> round terracotta pot with a thick rim, warm orange-brown, filled with dark soil, centred in the
> lower third of a tall 2:3 frame. Fresh green stem and leaves with visible soft veins. Transparent
> background. No text, no logo, no extra objects. Same pot, same camera, same scale in every image
> of the set.

## Species lines

- **succulent** (DePIN): `The plant is a rosette succulent (echeveria) with thick teal-green leaves; from stage 4 it sends up a stalk with small coral-orange bell flowers.`
- **sunflower** (RWA): `The plant is a sunflower: a sturdy stem, broad heart-shaped leaves, a golden-yellow flower head with a dark brown centre.`
- **tulip** (Payments): `The plant is a tulip: smooth lance-shaped leaves rising from the soil, a cup-shaped sky-blue flower on a straight stem.`
- **lotus** (Liquid staking): `The plant is a lotus: round flat leaves on thin stems, a layered violet-white flower with a yellow centre.`
- **coral / blue / pink** (existing): `Same five-petal flower as the reference image, petals in coral red / sky blue / soft pink.`

## Stage lines (size)

1. `Stage 1, seedling: two small leaves just above the soil, no flower.`
2. `Stage 2, sprout: a short stem with four leaves, no flower.`
3. `Stage 3, bud: a taller stem with six leaves and one closed bud.`
4. `Stage 4, bloom: one open flower, plant about as tall as the pot.`
5. `Stage 5, full bloom: three open flowers and buds, plant about one and a half times the pot.`
6. `Stage 6, tree: a small bushy tree with many flowers, filling the upper two thirds of the frame.`

## Condition lines

- healthy: no extra line.
- rising: `The plant looks vigorous: leaves lifted, colours a little more saturated, three or four tiny golden sparkles around the flowers.`
- frozen: `The plant is covered in a thin layer of frost: pale, desaturated blue-green leaves, small ice crystals on the edges, a few snowflakes in the air.`
- wilting: `The plant is wilting: stem leaning to the left, leaves drooping and turning yellow-brown at the edges, petals faded and one fallen on the soil.`

## Order of work

1. succulent, sunflower, tulip, lotus: stage 1 to 6, healthy (24 images). This removes every placeholder species.
2. The same four in rising, frozen, wilting (72 images).
3. rising, frozen, wilting for coral, blue, pink (54 images).
