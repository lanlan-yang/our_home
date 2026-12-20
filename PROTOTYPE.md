# Nature-First Town Map Prototype

> **Throwaway prototype.** This branch compares three compact, nature-first town compositions and a 2D fallback renderer. It saves no state.

## Question

Which peaceful landscape makes streams, flower fields, rice paddies, groves, bridges, windmills, pavilions, and scattered cabins feel like a place to decompress on both desktop and portrait phones—while keeping one collision and navigation model for `ply2d` 2.5D and ordinary 2D rendering?

## Run

```powershell
npm install
npm run dev
```

Open <http://127.0.0.1:4177/?variant=A>. Use the bottom pill or left/right arrow keys to switch layouts. To try on a phone connected to the same LAN:

```powershell
npm run dev -- --host 0.0.0.0
```

Then open `http://<computer-lan-ip>:4177/?variant=A` on the phone.

## Layouts

- **A — Streamside flower fields:** a winding stream cuts diagonally through the town, flower fields sit west and south, rice plots and a windmill sit east, and two wooden bridges connect cabins scattered on both banks.
- **B — Rice paddies and woodland cabins:** three rice paddies and a gentle stream dominate the center, cabins sit in groves along both banks, and three bridges connect southern flower fields, a pavilion, and a windmill.
- **C — Flower-sea creek bends:** large flower seas surround a creek with several bends, two ponds, three bridges, a windmill, a pavilion, benches, reeds, rocks, lanterns, and ten cabins tucked into clearings.

Shared nature elements include animated streams, shallow ponds, sand banks, plank bridges, flower fields in four palettes, row-patterned rice paddies, green/blossom/pine/golden trees, windmills, pavilions, benches, reeds, rocks, and lanterns. A live minimap shows the full composition, houses, landmarks, bots, player, and current camera window.

All three use the same 20-unit navigation grid, continuous obstacle collision, player/bot movement rules, click-to-path behavior, WASD, on-screen joystick, and follow camera. The top-right controls switch between `ply2d` 2.5D and ordinary 2D fallback and can show the blocked/walkable navigation cells.

## What to judge

1. Does this finally feel like a beautiful, decompressing place rather than a functional town layout?
2. Which landscape—A, B, C, or a mix—best matches “stream, flower sea, trees, rice fields”?
3. Are the flower fields, rice paddies, stream banks, bridges, and groves balanced rather than formulaic?
4. Does walking through the landscape feel inviting on desktop and portrait phone?
5. Does the minimap help without becoming the main event?
6. Does ordinary 2D fallback preserve the same mood, paths, and collision?
7. Which specific elements should be amplified or removed?

No networking, accounts, persistence, production art, or final content is included.
