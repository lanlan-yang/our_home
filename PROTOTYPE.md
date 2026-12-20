# Town Map and Movement Prototype

> **Throwaway prototype.** This branch compares three compact town layouts and a 2D fallback renderer. It saves no state.

## Question

Which compact town composition makes public space, walking routes, ten cabin plots, landmarks, and social encounters easiest to understand on desktop and portrait phones—while keeping one collision and navigation model for `ply2d` 2.5D and ordinary 2D rendering?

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

- **A — Ring plaza:** a central fountain plaza, ring road, four short diagonal spokes, ten cabins around the ring, a pond, and a clear single center.
- **B — Main street:** one strong east-west high street, a central square, five cabins north and five south with short lanes, a clock/notice landmark, and a pond pocket.
- **C — Three pocket gardens:** three linked pocket parks with clustered cabins, two ponds, and branching routes instead of one dominant center.

All three use the same 20-unit navigation grid, continuous obstacle collision, player/bot movement rules, click-to-path behavior, WASD, on-screen joystick, follow camera, and landmark/name/bubble scale. The top-right controls switch between `ply2d` 2.5D and ordinary 2D fallback and can show the blocked/walkable navigation cells.

## What to judge

1. Can you understand the town within a few seconds and predict where paths lead?
2. Do the public center, cabin plots, landmarks, and pond/trees feel like one compact place rather than a level map?
3. Are click paths and direct input equally comfortable on desktop and portrait phone?
4. Do ten cabins create enough encounter density without becoming visual noise?
5. Does the same path/collision model remain readable in ordinary 2D fallback?
6. Which composition should v0.1 keep, and which landmarks should be borrowed from the others?

No networking, accounts, persistence, production art, or final content is included.
