# Falcon Dashboard

Dashboard is an optional plugin that adds Home to Falcon. Home shows recent imports, Quick Access, and library folders. Folder cards use up to four images as covers.

## Home Dashboard Comparison

The left image shows Eyestetix's original Falcon build from PR 24. The right image shows the plugin inside Falcon on Ubuntu X11. Both captures use a 1600 × 1027 window and a copy of the same 47-item library. The original shows six thumbnails per row, and the plugin shows eight. Both start with the same artwork in the same order. The plugin screenshot also shows the selected item in the inspector. [Original proposal](https://github.com/Eyestetix/falcon/tree/8635af301bbe64cc469bbef076a44b986224c1ef) · [Recent items at a comparable size in WebKit](docs/screenshots/pr24-home-comparison.png)

![Two native Falcon windows. The original Home has six recent items per row. The optional Home plugin has eight and shows Quick Access below.](docs/screenshots/pr24-native-home.webp)

The next image shows the plugin inside Falcon on macOS. The Preview library contains 47 items and four Quick Access folders. The wider window fits more thumbnails per row. The sidebar and inspector belong to Falcon.

![The Mac app with Home selected, recent imports, four Quick Access cards, two library folders, and the inspector.](docs/screenshots/falcon-home-macos.png)

## Installation

Falcon needs a development build with **Plugins → Import Local Project…**. The public Falcon v0.1.4 release predates the plugin host.

Extract the project first if you download it as a ZIP file. In Falcon, open **Plugins**, select **Import Local Project…**, and choose the `dashboard` folder that contains `manifest.json`.

On a supported desktop, select **Home** above **All** in the sidebar or select **Dashboard** from **Plugins**. To open the plugin in its own window, use **Plugins** → **Open in New Window** → **Dashboard**. On native Wayland, Dashboard opens in its own window.

To use Dashboard in Eagle, open **Plugin** → **Developer options...** → **Import Local Project** and choose the same `dashboard` folder. Select **Dashboard** in the Plugin panel to open its window. Eagle 4.0 Build 22 or later supplies smart-folder results. [Eagle Plugin API](https://developer.eagle.cool/plugin-api/api/smart-folder)

Falcon remembers the source folder. To update the plugin, replace the files in that folder and restart Falcon. To move the project, remove it with **Remove Local Project**, then import the folder at its new location.

## Home Settings

Select the gear on Home to set the thumbnail size, recent item count, and folder card size. The settings also control section visibility, item counts, file names, and the folder cover style.

Select an asset, then right-click a folder card to use that asset as its Home cover. Right-click a Quick Access card to set it as the Home Hero. The menu can also restore automatic covers and the automatic Hero. Dashboard saves those choices for each library.

## Development

Edit the HTML, CSS, and JavaScript in `dashboard/`. Run `node --test tests/dashboard.test.cjs` from the project root. The plugin uses a local HTML entry point and the host's window plugin API.

## Credit and License

Dashboard ports Eyestetix's Home design and behavior from Falcon PR 24. The reference branch ends at commit `8635af30`. [Original Home Dashboard proposal](https://github.com/Eyestetix/falcon/tree/8635af301bbe64cc469bbef076a44b986224c1ef)

You may use the project under either license. [MIT license](LICENSE-MIT) · [Apache License 2.0](LICENSE-APACHE)
