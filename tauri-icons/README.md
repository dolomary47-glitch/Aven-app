# AVEN App Icon Kit (Tauri v2 Ready)

Generated directly from AVEN's `BrandMark` geometry for crisp scaling across Windows, macOS, and Linux.

## Files Included

| File | Size | Purpose |
|---|---|---|
| `icon.png` | `1024×1024` | Primary dark squircle icon with transparent outer safe margin |
| `icon-square.png` | `1024×1024` | Full-bleed square dark icon (best input for `tauri icon` adaptive masks) |
| `icon-light.png` | `1024×1024` | Light-edition squircle variant |
| `app-icon.svg` | Vector | Editable dark squircle master SVG |
| `app-icon-square.svg` | Vector | Editable full-bleed square master SVG |
| `app-icon-light.svg` | Vector | Editable light squircle master SVG |
| `512x512.png`, `256x256.png`, `128x128@2x.png`, `128x128.png`, `32x32.png` | Multi-size | Pre-rendered PNG sizes for Linux / Tauri bundles |
| `icon.ico` | Multi-res (`16`–`256`) | Windows executable & taskbar icon |

## Generate All Tauri v2 Platform Icons (including macOS `.icns`)

Once Tauri v2 is initialized in `src-tauri/`, run one command from the project root:

```bash
# Recommended (Tauri generates .icns, .ico, Store tiles, and all PNGs automatically)
npx tauri icon tauri-icons/icon.png

# Or if you prefer Tauri to apply its own platform corner masks:
npx tauri icon tauri-icons/icon-square.png
```
