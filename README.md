# Christmas Snow Globe

An interactive HD-2D Christmas scene built with Three.js, packaged as a standalone React + Vite project. Free and open source from [Talizen Motion](https://motion.talizen.com/templates/christmas-snow-globe).

[Live demo](https://qftc8klvk2tu.site.creght.cn/play/xmas) · [Source](https://github.com/talizen/christmas-snow-globe)

![Christmas Snow Globe](https://fsu.creght.com/site/2121561300969459712/1796276175210__cover.jpg)

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

`npm run build` produces `dist/`, which can be hosted by any static host. `npm run preview` serves the production build locally. No platform account, API keys or backend are required.

## Features

- Animated tree-building entrance, snowy village, ice reflections, bloom and depth of field.
- Clickable gifts, two customizable characters and shared character actions.
- Editable neon greeting with four embedded fonts and six colors.
- Upload your own photos and drag them onto the tree.
- Dusk/night lighting, backgrounds, snowfall and rendering-quality controls.
- Orbit, pan and zoom the camera; walk with WASD or arrow keys.
- Photo mode with desktop/mobile aspect ratios and image export.

The original configuration panel is in **Chinese**. Press **I** to replay the entrance, **C** for photo mode, **T** for rotation, **R** to reset the camera and **H** to toggle help. Use the right-side panel to decorate the scene.

## Embed in React

Copy `src/ChristmasScene.jsx`, `src/lib/`, and the scene CSS into your app; install `three@0.167.1`. Render `<ChristmasScene />` inside a container with an explicit height. The component cleans up its animation frames, listeners and renderer on unmount. Browser APIs are used inside the effect, so server rendering can render the empty container.

## Customize

- `src/lib/demos/xmas/config.js`: default gifts, characters, greeting and scene settings.
- `panel.js`: configuration labels and controls.
- `xmas.js`, `paint.js`, `props.js`: procedural world, materials and objects.
- `intro.js`: entrance choreography.
- `hd/`: rendering and post-processing code.

URL options include `?intro=1` (play entrance), `?ui=0` (hide controls), `?time=night`, `?snow=0`, and `?res=360` (render width). Settings are stored in browser localStorage under `xmas.cfg`; user photos use `xmas.photo.*`. Photos stay in the browser and are not uploaded to a server. Clear these keys to reset your local scene. WebGL and a modern browser are required; use the economy preset on slower devices.

## License

Project code: [MIT](LICENSE), including commercial use. Keep the copyright and license notice when redistributing. Embedded fonts: SIL Open Font License 1.1, with full notices in [licenses/](licenses/) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). User photographs are not included.
