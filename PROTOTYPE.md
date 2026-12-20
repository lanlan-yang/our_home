# Avatar Identity Prototype

> **Throwaway prototype.** This branch compares three avatar identity systems on the selected A “溪畔花田” map. It saves no state.

## Question

How should v0.1 let a small group of friends recognize each other on desktop and portrait phones—over stream, grass, flower fields, and trees—while keeping names, chat bubbles, movement, and the ordinary 2D fallback readable?

## Run

```powershell
npm install
npm run dev
```

Open <http://127.0.0.1:4178/?variant=A>. Use the bottom pill or left/right arrow keys to switch identity systems. To try on a phone connected to the same LAN:

```powershell
npm run dev -- --host 0.0.0.0
```

Then open `http://<computer-lan-ip>:4178/?variant=A` on the phone.

## Identity systems

- **A — Color blocks:** one shared compact body, clear main clothing colors, strong outline, and a bright chest stripe. Simplest and easiest to render, but most dependent on color perception.
- **B — Headwear silhouettes:** shared base clothing with distinct straw hat, rabbit ears, flower crown, headphones, cap, bow, bucket hat, and sprout. Names and bubbles sit above the taller silhouettes.
- **C — Outfit silhouettes:** full cozy roles—gardener, fisher, painter, hiker, tea master, cook, musician, and flower keeper—with hats, aprons, backpacks, tools, and other small props. Most expressive, but potentially harder to read at phone scale.

The selected map remains **A · 溪畔花田** in all variants. The expandable “身份对照表 · 9 人” lists all eight friends plus the player and the distinguishing feature for the active system. All three systems keep the same map collision, click path, WASD, joystick, minimap, chat bubble, and `ply2d` 2.5D / ordinary 2D render switch.

## What to judge

1. Over grass, stream, and flower fields, which system lets you recognize friends fastest?
2. On a portrait phone, are the silhouettes still distinct without opening the roster?
3. Do A’s colors, B’s headwear, or C’s full outfits feel most like “our own small town”?
4. Do names and chat bubbles remain clear with the taller hats?
5. Does ordinary 2D fallback preserve the same identifying trait?
6. Which system should be the base, and which features from others should be borrowed—for example, a simple base body plus selectable headwear?
7. What should be fixed for everyone, what should each resident choose once, and what should remain out of v0.1?

No skins shop, face sculpting, outfit mixing system, networking, accounts, persistence, or production art is included.
