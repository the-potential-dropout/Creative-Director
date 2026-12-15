# Creative Director: Accessibility statement

**Effective:** December 15, 2026 · **Version:** 2

We want Creative Director to be usable by as many people as possible. We aim to follow the **Web Content Accessibility Guidelines (WCAG) 2.2, level AA**, where that's possible for a drawing tool. Creative Director **partially conforms**: some parts aren't fully accessible yet, and drawing itself is a visual, pointer-based activity.

## What we've done

- **Keyboard:** every button and control can be reached with the keyboard, with a visible focus outline. There's a "Skip to the editor" link, and shortcuts for tools (B, P, E, F, G, S, A, L, R, O, I, H), frames (← →, N, Ctrl+D, Ctrl+C, Ctrl+V), playback (Enter), undo/redo (Ctrl+Z / Ctrl+Y) and saving (Ctrl+S). In the Video tab: Space plays, S splits, Delete removes, ← → move a frame (Shift for a second), + and − zoom the timeline, and Ctrl+Z / Ctrl+Y undo and redo. The 3D view moves with the arrow keys and W A S D.
- **Screen readers:** controls have text labels, tabs and lists use standard roles, and status messages are announced.
- **Touch and stylus:** large touch targets, pinch to zoom, pen pressure, and a "Pen only" mode that ignores your palm.
- **Layouts for phones, tablets and desktops**, in portrait and landscape.
- **Display preferences:** respects "reduce motion" and Windows high-contrast (forced colors) mode, and text can be zoomed by the browser.
- **Color:** onion skin uses two distinct colors plus position (before/after), and the interface uses high-contrast text.

## Known limitations

- The drawing canvas and glyph editor are images, so screen readers can't describe what you've drawn.
- Drawing, editing points and drawing glyph outlines need a pointer (mouse, touch or stylus). There's no keyboard-only way to draw.
- Moving and trimming clips by dragging has a keyboard alternative: select the clip and type its times in the side panel. Reordering main-track clips has buttons.
- Maths overlays, 3D views and drawings in a video are pictures, so describe them in your voice-over, captions or description.
- Color pickers rely on the browser's or Android's built-in picker, whose accessibility varies.
- Some contrast in the canvas guides and onion skin is intentionally faint.
- Exported GIFs and videos don't include captions or text alternatives automatically. Use text overlays in the Video tab, and add captions or alt text yourself when you publish.
- The Video tab preview and the Pixel Art and Colors previews are images; screen readers get the controls, colour codes and names, but not a description of the picture.

## Photosensitivity

Animations can flash. See the photosensitive seizure warning in the [Disclaimers](DISCLAIMER.md).

## Feedback

If something is hard to use, email **thepotentialdropout@gmail.com** with what you were trying to do, your device and browser, and any assistive technology you use. We'll try to help and to fix it, but Creative Director is a free, independent project, and we can't promise a fix or a timeline.

## Legal note

This statement describes our goals and the current state of the app. It isn't a warranty or a promise of conformance with any standard or law. See the [Terms of Use](TERMS.md).
