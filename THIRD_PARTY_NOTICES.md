# Third-Party Notices

OuiP bundles or builds upon the following third-party software, fonts, and icon assets.

## Runtime

- **Electron** (`44.7.0`) — MIT License (with Chromium and third-party components). Full license texts are included in the distributed runtime as `LICENSE` and `LICENSES.chromium.html`. Source: https://www.electronjs.org/

## Icons

- **Lucide Icons** (`1.51.0`) — ISC License, Copyright (c) 2026 Lucide Icons and Contributors; Feather-derived icons under MIT License, Copyright (c) 2013-present Cole Bemis. Full license text is bundled in `app/renderer/icons-LICENSE.txt` (and embedded in exported viewer HTML pages). Source: https://lucide.dev/

## Bundled UI Components

- **sashimi UI** (`2.1.0`) — MIT License, Copyright (c) 2025 Yuto Hasegawa. Bundled unmodified as `app/share/sashimi/sui-bundle.css` (license in `app/share/sashimi/LICENSE`, version in `app/share/sashimi/VERSION`) and embedded in exported viewer HTML pages. Source: https://yuto-hasegawa.github.io/sashimi-ui

## Bundled Fonts

License texts (`LICENSE`) are bundled beside the font files under `app/renderer/fonts/` and `app/share/fonts/`.

- **Gen Interface JP** (`Variable` 0.9.0) — SIL Open Font License 1.1 (`OFL-1.1`). Font project: Gen Interface JP (https://github.com/yamatoiizuka/gen-interface-jp). The app bundles the variable font (`app/renderer/fonts/gen-interface-jp-variable/`). Exported viewer HTML pages and PNG images embed a subset of it (`app/share/fonts/`). The subset was made with `fontTools.subset` (one variable file covering weight 100–800 and optical size 8–32; ASCII, Latin-1, general punctuation, CJK punctuation, kana, fullwidth forms and JIS X 0208 level-1 kanji; `flavor="woff2"`).

## Production Node.js Dependencies

Bundled under `resources/app/node_modules/` with their original license files preserved:

- `isomorphic-git` (`1.43.3`) — MIT
- `clean-git-ref` (`2.0.1`) — Apache-2.0
- `crc-32` (`1.2.2`) — Apache-2.0
- `ieee754` (`1.2.1`) — BSD-3-Clause
- `inherits` (`2.0.4`), `once` (`1.4.0`), `wrappy` (`1.0.2`) — ISC
- `pako` (`1.0.11`) — `(MIT AND Zlib)`
- `sha.js` (`2.4.12`) — `(MIT AND BSD-3-Clause)`
- `abort-controller` (`3.0.0`), `async-lock` (`1.4.1`), `available-typed-arrays` (`1.0.7`), `base64-js` (`1.5.1`), `buffer` (`6.0.3`), `call-bind` (`1.0.9`), `call-bind-apply-helpers` (`1.0.2`), `call-bound` (`1.0.4`), `decompress-response` (`6.0.0`), `define-data-property` (`1.1.4`), `diff3` (`0.0.3`), `dunder-proto` (`1.0.1`), `es-define-property` (`1.0.1`), `es-errors` (`1.3.0`), `es-object-atoms` (`1.1.2`), `event-target-shim` (`5.0.1`), `events` (`3.3.0`), `for-each` (`0.3.5`), `function-bind` (`1.1.2`), `get-intrinsic` (`1.3.0`), `get-proto` (`1.0.1`), `gopd` (`1.2.0`), `has-property-descriptors` (`1.0.2`), `has-symbols` (`1.1.0`), `has-tostringtag` (`1.0.2`), `hasown` (`2.0.4`), `ignore` (`5.3.2`), `is-callable` (`1.2.7`), `is-typed-array` (`1.1.15`), `isarray` (`2.0.5`), `math-intrinsics` (`1.1.0`), `mimic-response` (`3.1.0`), `minimist` (`1.2.8`), `minimisted` (`2.0.1`), `pify` (`4.0.1`), `possible-typed-array-names` (`1.1.0`), `process` (`0.11.10`), `readable-stream` (`4.8.0`), `safe-buffer` (`5.2.1`), `set-function-length` (`1.2.2`), `simple-concat` (`1.0.1`), `simple-get` (`4.0.1`), `string_decoder` (`1.3.0`), `to-buffer` (`1.2.2`), `typed-array-buffer` (`1.0.3`), `which-typed-array` (`1.1.24`) — MIT
