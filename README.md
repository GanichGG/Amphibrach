<p align="center">
  <img src="resources/icon.png" width="72" alt="">
</p>

<h1 align="center">Amphibrach</h1>

<p align="center">A desktop video editor that works like a design tool: frames and layers on a canvas, clips on a timeline.</p>

<p align="center">
  <a href="https://github.com/GanichGG/Amphibrach/releases"><img src="https://img.shields.io/github/v/release/GanichGG/Amphibrach?include_prereleases&label=release&style=flat&labelColor=1b1b1b&color=d8bb89" alt="Latest release"></a>
  <a href="https://github.com/GanichGG/Amphibrach/releases"><img src="https://img.shields.io/github/downloads/GanichGG/Amphibrach/total?label=downloads&style=flat&labelColor=1b1b1b&color=d8bb89" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/platform-Windows-d8bb89?style=flat&labelColor=1b1b1b&logo=windows&logoColor=white" alt="Platform: Windows">
  <a href="https://github.com/GanichGG/Amphibrach/issues"><img src="https://img.shields.io/badge/feedback-issues-d8bb89?style=flat&labelColor=1b1b1b&color=d8bb89" alt="Feedback"></a>
</p>

<p align="center">
  <img src="docs/screenshot.webp" alt="Amphibrach editor: a video frame on the canvas with layers, properties and the timeline">
</p>

> **Beta.** Expect bugs and changes, and keep copies of important projects.

## Download

Get the Windows installer from [Releases](https://github.com/GanichGG/Amphibrach/releases) (Windows 10/11, x64).

The installer is not signed yet, so Windows SmartScreen shows a warning: click **More info**, then **Run anyway**.

## Features

**Canvas**
- Frames in any size, with presets for vertical, wide and square video
- Shapes, vectors, text and images as layers
- Masks, cropping, auto layout, components and shared styles

**Timeline**
- Multiple video, overlay and audio tracks
- Split, trim, ripple delete, markers and snapping
- Transitions, speed curves, keyframes and motion curves
- Captions from SRT or VTT files

**Video and audio**
- Chroma key, color adjustments and filters
- Reverse, stabilization and freeze frame
- Voice recording, noise reduction and loudness evening

**Projects**
- A home screen with every project, search and favorites
- Autosave with earlier versions to go back to
- MP4 export in H.264, H.265 or AV1

The interface is available in English and Russian.

## Shortcuts

| Keys | Action |
| --- | --- |
| `Space` | Play or pause |
| `Ctrl+K` | Split at the playhead |
| `Shift+Del` | Ripple delete |
| `M` | Add a marker |
| `Shift+A` | Add auto layout |
| `Ctrl+Alt+M` | Use as mask |
| `Ctrl+N` | New project |
| `Ctrl+S` | Save |
| `Ctrl+Shift+H` | All projects |

## Development

Built with Electron, React and TypeScript. You need [Node.js](https://nodejs.org) and [FFmpeg](https://ffmpeg.org) (a full build, for stabilization and all export codecs).

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds into `out/` |
| `npm run dist` | Builds the Windows installer into `release/` |

In development FFmpeg is taken from `PATH`. Before `npm run dist`, put `ffmpeg.exe` into `resources/ffmpeg/` so that it ships with the installer; it is not stored in the repository.

```
src/
  main/       Electron main process: files, projects, FFmpeg
  preload/    Bridge between the app and the interface
  renderer/   Interface: canvas, timeline, panels
```

## Third-party software

The installer includes [FFmpeg](https://ffmpeg.org), distributed under the [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html).

## Feedback

If something gets in your way, [open an issue](https://github.com/GanichGG/Amphibrach/issues).
