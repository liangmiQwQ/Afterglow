[private]
default:
    @just --list

# Fetch the pinned Chromium release, restore Afterglow and sync dependencies.
setup:
    @python3 scripts/afterglow.py setup

# Build the development app incrementally in out/Local.
build:
    @python3 scripts/afterglow.py build

# Try the single-window, two-profile prototype with fresh data.
prototype mode="": build
    @python3 scripts/space_prototype.py {{ if mode == "" { "" } else { quote(mode) } }}

# Build the standalone app with ThinLTO and Mac ARM64 PGO in out/Release.
release:
    @python3 scripts/afterglow.py release

# Package a standalone Afterglow.app in a drag-to-install disk image.
dmg app output="release/Afterglow.dmg":
    @python3 -B scripts/dmg.py {{ quote(app) }} {{ quote(output) }}

# Build and check the Vite+ interface with Chromium's generated bindings.
ui:
    @python3 scripts/afterglow.py ui

# Build and run the native browser and popup regression tests.
native:
    @python3 scripts/afterglow.py native

# Export local Chromium changes to the numbered patch series.
save:
    @python3 scripts/afterglow.py save

# Move to the current Mac stable release or a specified Chromium tag.
upgrade version="":
    @python3 scripts/afterglow.py upgrade {{ quote(version) }}
