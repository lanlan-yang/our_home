# Town View and Movement Prototype

> **Throwaway prototype.** This branch compares views, cameras, and desktop/mobile controls. It is not production code and saves no state.

## Question

Which town view, camera, and movement model feels clearest and most comfortable for the same small group on both desktop and mobile?

## Run

```powershell
npm install
npm run dev
```

Open <http://127.0.0.1:4174/?variant=A>. Use the bottom pill or left/right arrow keys to switch variants. To try on a phone connected to the same LAN:

```powershell
npm run dev -- --host 0.0.0.0
```

Then open `http://<computer-lan-ip>:4174/?variant=B` on the phone.

## Variants

- **A — Fixed angled diorama:** no camera movement, whole compact town at once, click/touch destination plus WASD.
- **B — Smooth top-down follow:** zoomed-in scrolling town, camera follows the player, on-screen joystick plus WASD.
- **C — Ply2D Sprite Stack follow:** low-resolution 2.5D scene with depth sorting, outlines, and shadows, camera follows the player, joystick plus WASD.

All variants use the same compact town layout, ten cabins, a pond, trees, one player, and eight moving friends. The top-right readout exposes FPS, viewport, logical canvas size, entity count, camera mode, and active input family.

## What to judge

1. Can you tell where you are and where you can go within a few seconds?
2. Does movement feel controllable rather than slippery or cramped?
3. Can you recognize friends and read their names on a phone without the scene becoming noise?
4. Which view makes cabins and public space feel most like a place you want to stay in?
5. Where does Ply2D’s CPU-rendered 2.5D look help, and where does its resolution or cost hurt?

No persistence, collisions beyond the prototype obstacles, networking, accounts, or publishing are implemented.
