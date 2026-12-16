# orAI release history

## [1.0.0-beta.2](https://github.com/gedasmeskunas-AI/orAI/releases/tag/v1.0.0-beta.2) - 2026-12-16

### Wallpaper and sound

- Cover the desktop with one maximized window or several tiled windows and the wallpaper stops drawing. Reveal any part of the work area to resume the scene at up to 30 fps. Sound keeps playing if you turned it on.
- Each display pauses independently. A visible second display keeps receiving weather updates while the primary display is covered.
- The wallpaper and controls now share a 30 fps limit. Locking the Mac or putting the display to sleep pauses rendering automatically. These defaults replace the two optional menu switches.

### Resource use

- A display that starts covered waits to load shaders and landscape textures until it becomes visible.
- While hidden, the app pauses the scene, replay, CSS animations, clock and mixer meters. After four seconds it releases temporary render buffers while keeping the last landscape frame.
- The app skips intermediate updates to hidden secondary displays and sends the latest weather when they resume. Live weather refreshes continue while sound is on or another display is visible.
- The renderer keeps a steady drawing schedule across different refresh rates and skips missed frames after a pause.

In a two-display test with sound playing, the covered wallpaper drew zero frames. Average CPU use fell from 55.18% to 3.86% of one core. The combined physical memory footprint fell from 980.66 to 486.35 MiB. [Test setup, measurements and limits](docs/performance.md)

[Compare changes with Beta 1](https://github.com/gedasmeskunas-AI/orAI/compare/v1.0.0-beta.1...v1.0.0-beta.2)

## [1.0.0-beta.1](https://github.com/gedasmeskunas-AI/orAI/releases/tag/v1.0.0-beta.1) - 2026-12-16

First public macOS beta with a live weather wallpaper, ambient sound, a mixer, a forecast and weather simulations.
