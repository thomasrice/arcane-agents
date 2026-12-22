# Custom maps and avatars

Your own artwork lives in `~/.config/arcane-agents/assets/`, which mirrors the bundled `assets/` folder:

```text
~/.config/arcane-agents/assets/
  characters/
    <avatar>/          Sprites, plus optional voice-lines/
  maps/
    <map>.json         Size and spawn area
    <map>.logic.json   Background, walls, and overlays
    <map>.png          Background image
```

Updating Arcane never touches this folder. A file here takes priority over the bundled file with the same path. Restart Arcane after changing it.

## Maps

1. Put the background image in `maps/`, for example `maps/castle.png`. A 4:3 image of 2560×1920 pixels matches the bundled map.
2. Create `maps/castle.json`:

   ```json
   {
     "name": "Castle",
     "width": 40,
     "height": 30,
     "tileSize": 32,
     "spawnArea": { "x1": 17, "y1": 13, "x2": 22, "y2": 18 }
   }
   ```

   `width` and `height` are in tiles. The image is stretched to `width × tileSize` by `height × tileSize` world pixels, so keep the same proportions. Characters are about two tiles tall. New Characters appear inside `spawnArea`, given in tiles.
3. Create `maps/castle.logic.json`. This is enough to start:

   ```json
   { "backgroundImage": "castle.png" }
   ```
4. Select it in `~/.config/arcane-agents/config.yaml`, then restart:

   ```yaml
   map: castle
   ```

### Walls and overlays

To stop Characters walking through walls, open the mask editor at `http://127.0.0.1:7600/map-mask-editor.html?autoload=0`. Load your image, match the grid to your map, and paint:

- **Collision** for tiles Characters cannot enter
- **Occlusion** for scenery drawn over Characters, such as roofs and treetops
- **Flames** for flickering light

Download the JSON, save it as `maps/castle.logic.json`, and check that `backgroundImage` names your image. The path is relative to the `maps` folder, and the image must be inside it.

If a map's files are missing or invalid, Arcane logs the reason and shows the default map.

## Avatars

Create `characters/<avatar>/` with these files, all 64×64 PNGs:

- `rotations/south.png`, `east.png`, `north.png`, and `west.png`
- `animations/walk/<direction>/0.png`, `1.png`, and so on; at least `south/0.png` is required
- `animations/working/0.png`, `1.png`, and so on

A complete avatar joins the random selection straight away and can be pinned to a shortcut. A folder with the name of a bundled avatar replaces it completely, including its voice lines, once all the required sprites are there.

Optional voice clips go in `characters/<avatar>/voice-lines/` as MP3 files. A folder containing only `voice-lines/` adds clips to the bundled avatar of the same name. The [character sprite reference](../assets/characters/README.md) lists the clip names and animation details.

Arcane serves only images (PNG, WebP, JPEG, and GIF), MP3, and JSON files from your assets folder.
