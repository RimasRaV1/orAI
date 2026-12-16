# How much work does orAI do behind other windows?

A maximized window can cover the entire desktop work area while the menu bar and Dock remain visible. In this test, macOS still reported both wallpaper windows as visible. The previous renderer kept drawing on both screens. With the Beta 2 changes, both stopped drawing and the sound kept playing.

## Both desktops covered, sound on

| Measurement | Before | After |
| --- | ---: | ---: |
| Scene frames across both displays | 369 | 0 |
| WebGL draw calls | 923 | 0 |
| Animation frame callbacks | 780 | 0 |
| CPU time as a percentage of one core | 55.18% | 3.86% |
| Combined physical memory footprint | 980.66 MiB | 486.35 MiB |

These figures come from one Apple M4 Pro Mac running macOS 27.2.1. We used instrumented local builds of the renderer before and after the change, with the same drizzle preset and audio enabled. Results vary with hardware, display layout, weather and how long a wallpaper has been visible.

## What happens when the wallpaper comes back?

| Test | Result after the change |
| --- | ---: |
| Primary desktop visible, sound on | 29.87 fps |
| 30% of the primary work area exposed after a pause | 30.00 fps |
| Full screen covered, including system bars | 0 fps |
| Both work areas covered, clear weather, sound off | 0 fps, 0.78% CPU, 405.13 MiB |
| Simulated display sleep notification | 0 fps |
| Simulated wake notification | 30.05 fps |

The target is 30 fps. Short measurement windows and the display clock can shift the observed rate slightly. The silent run used a separate clear-weather preset, so its CPU and memory figures cannot isolate the cost of audio.

## How we measured

- **Displays.** The primary scene rendered at 3600 x 2338 pixels. The secondary display was 3440 x 1440 pixels. Two windows, each 1720 x 1410 points, covered the secondary work area from startup. The primary desktop started visible, was covered, then partially revealed. Starting covered let the new renderer skip GPU setup on the secondary display. This contributed to the memory difference.
- **Rendering.** We counted main framebuffer draws, all WebGL `drawArrays` calls and `requestAnimationFrame` callbacks across two consecutive samples totaling about six seconds after coverage settled. Multiple rendering passes can contribute to one frame. These counts measure drawing work. We did not measure system-wide GPU utilization.
- **CPU and memory.** We sampled the native test process and the four WebKit processes it started using `proc_pid_rusage`. CPU is the change in combined user and system time over 5.30 seconds, divided by elapsed time. Memory is the sum of `ri_phys_footprint` at the end of that interval. Both samples were taken while the work areas were covered.
- **Audio.** The Web Audio context stayed in the running state. Its clock advanced from 10.192 to 13.491 seconds between two covered samples. Both had a nonzero signal. The test muted speaker output after the measurement point.

## How visibility works

orAI listens for window visibility, Space, lock and sleep changes. When the menu bar or Dock keeps a wallpaper window visible to macOS, orAI also checks whether ordinary windows together cover the usable desktop. The check runs locally about every 0.3 seconds while a wallpaper could be visible. It stops when the system reports all wallpaper windows hidden or the screen is locked or asleep.

The check uses window rectangles. A transparent region inside a window or an unusual window shape can affect the result. A visible gap in the work area normally keeps the animation running. orAI does not capture screen images, save the window list or send it over the network.

## Check the behavior on your Mac

1. Turn on sound with **Groti atmosferą** and use **Esc** to return to the desktop.
2. Cover the desktop with a maximized window or two tiled windows. Leave only the system bars showing. Wait at least four seconds for temporary buffers to be released.
3. Listen for continued sound. Uncover part of the desktop and check that motion resumes. With multiple displays, try covering just one.
4. To check the scheduling and window geometry from a source checkout, run the following commands on macOS after `npm ci`.

```sh
npm test
swiftc -swift-version 6 macos/Sources/WindowCoverage.swift tests/WindowCoverageTests.swift -o /tmp/orai-window-tests
/tmp/orai-window-tests
```

[Back to orAI](../README.md) · [Release history](../CHANGELOG.md)
