# Falcon Dashboard

Dashboard is an optional window plugin for Falcon. It shows recent imports, pinned folders, and folder covers. Select a folder card to open that folder in Falcon.

## Installation

Keep this project in a folder on your computer. If you downloaded a ZIP file, extract it first. In Falcon, open **Plugins**, select **Import Local Project…**, and choose the `dashboard` folder that contains `manifest.json`. Select **Dashboard** from the Plugins menu. Falcon remembers the source folder after restart.

To update Dashboard, close its window, replace the files in the same folder, and open Dashboard again. To move it, use **Remove Local Project** in Falcon and import the folder at its new location.

## Development

Edit the HTML, CSS, and JavaScript in `dashboard/`. Run `node --test tests/dashboard.test.cjs` from the project root. The plugin uses a local HTML entry point and the host's window plugin API.

## Credit and License

Dashboard adapts Eyestetix's design for recent imports, pinned folders, and mosaic covers. It began in Falcon commit `8b770817`. [Original Dashboard proposal](https://github.com/Eyestetix/falcon/tree/8635af301bbe64cc469bbef076a44b986224c1ef)

You may use the project under either license. [MIT license](LICENSE-MIT) · [Apache License 2.0](LICENSE-APACHE)
