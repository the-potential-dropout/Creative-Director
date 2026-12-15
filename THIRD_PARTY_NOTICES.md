# Third-party notices

Creative Director's own code is © 2026 The Potential Dropout, licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). The components below are made by others, keep their own licenses, and **are not** covered by the noncommercial license. Their authors don't endorse Creative Director.

## Bundled fonts (presets)

All six preset fonts are licensed under the **SIL Open Font License, Version 1.1** (<https://openfontlicense.org>). The full license and copyright notice for each is in `public/fonts/OFL-*.txt` and is shipped with the app. Fonts were taken from the Fontsource distribution (latin subset, regular weight).

| Font | Copyright | Reserved Font Name |
|---|---|---|
| Roboto | © 2011 The Roboto Project Authors | none |
| Merriweather | © 2024 The Merriweather Project Authors | "Merriweather" |
| Bebas Neue | © 2019 The Bebas Neue Project Authors | none |
| Pacifico | © 2018 The Pacifico Project Authors | none |
| Lobster | © 2010 The Lobster Project Authors | "Lobster" |
| Fira Mono | © 2012–2013 The Mozilla Corporation and Telefonica S.A. (see OFL-FiraMono.txt) | none |

Fonts that users make from these presets are Modified Versions under the OFL and must stay under the OFL with a different name.

## Bundled libraries

| Component | Used for | License |
|---|---|---|
| [opentype.js](https://github.com/opentypejs/opentype.js) | Reading and writing font files | MIT License, Copyright (c) 2020 Frederik De Bleser |
| [gifenc](https://github.com/mattdesl/gifenc) | Animated GIF export | MIT License, Copyright (c) 2017 Matt DesLauriers |
| [Capacitor](https://github.com/ionic-team/capacitor) core and Android runtime | Android app | MIT License, Copyright (c) 2017-present Drifty Co. |
| Capacitor Filesystem, Share, App and Browser plugins | Saving files, sharing, opening links in the Android app | MIT License, Copyright (c) 2020-present Ionic |
| [three.js](https://github.com/mrdoob/three.js) | 3D view and file loaders | MIT License, Copyright © 2010-present three.js authors |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | Pairing code for the drawing pad | MIT License, Copyright (c) 2009 Kazuhiko Arase |
| ONNX Runtime Web | Running the caption models | MIT License, Copyright (c) Microsoft Corporation |
| [Electron](https://github.com/electron/electron) | Desktop app | MIT License, Copyright (c) Electron contributors / GitHub Inc. |
| [serde, serde_json](https://github.com/serde-rs) and [Rayon](https://github.com/rayon-rs/rayon) | Desktop engine | MIT License (also offered under Apache 2.0) |
| [Vite](https://github.com/vitejs/vite) | Build tool (not shipped as a separate component) | MIT License, Copyright (c) 2019-present VoidZero Inc. and Vite contributors |

### MIT License (applies to the libraries above)

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### Components under other licenses

| Component | Used for | License |
|---|---|---|
| [Transformers.js](https://github.com/huggingface/transformers.js) | On-device speech recognition for captions | Apache License 2.0 |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) and its selfie segmentation model | On-device person detection (background removal, focus) | Apache License 2.0, Copyright Google LLC |
| [MathJax](https://github.com/mathjax/MathJax) and its fonts (New Computer Modern, STIX Two, Pagella, Fira) | Typesetting LaTeX | Apache License 2.0; the font designs also carry their own free font licenses (SIL OFL and GUST) |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | Reading and writing video files | Mozilla Public License 2.0. Used unmodified; source at the link |
| [Symphonia](https://github.com/pdeljanov/Symphonia) | Reading sound files in the desktop engine | Mozilla Public License 2.0. Used unmodified; source at the link |
| [Open CASCADE Technology](https://github.com/Open-Cascade-SAS/OCCT) through [occt-import-js](https://github.com/kovacsv/occt-import-js) | Opening STEP, IGES and BREP files | GNU Lesser General Public License 2.1 (Open CASCADE with its exception). Shipped unmodified as separate files in `cad/`, which you may replace with your own build. License texts are in `cad/license.*.txt`; source at the links |
| [Draco](https://github.com/google/draco) decoder | Compressed glTF models | Apache License 2.0 |

Apache License 2.0: <https://www.apache.org/licenses/LICENSE-2.0> · Mozilla Public License 2.0: <https://www.mozilla.org/MPL/2.0/> · LGPL 2.1: <https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html>

### Downloaded on request

| Component | Used for | License |
|---|---|---|
| Whisper speech-recognition models ([OpenAI Whisper](https://github.com/openai/whisper), ONNX conversions by Xenova on Hugging Face) | Caption packages (Fast, Balanced, Best) | MIT License |
| [FFmpeg](https://ffmpeg.org) as [ffmpeg.wasm core](https://github.com/ffmpegwasm/ffmpeg.wasm) | Optional converter for formats the device can't play | GNU General Public License 2.0 or later. A separate program, downloaded from jsDelivr only when you agree; it isn't included with Creative Director. Source at the links |

The desktop app can also use an FFmpeg that you installed yourself. It isn't included.

The Android build also includes AndroidX and other Android support libraries from Google under the Apache License 2.0 (<https://www.apache.org/licenses/LICENSE-2.0>).

## Services

| Service | Used for | Terms |
|---|---|---|
| GitHub and GitHub Pages | Hosting the website, source code and Android releases; update checks | GitHub's Terms of Service and Privacy Statement |
| Patreon | Optional donations (link only) | Patreon's Terms of Use and Privacy Policy |
