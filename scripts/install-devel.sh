#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
uuid=drivesync-devel@drivesync-org.github.io
extensions="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
destination="$extensions/$uuid"
mkdir -p "$extensions"
staging=$(mktemp -d "$extensions/.drivesync-devel.XXXXXX")
trap 'rm -rf "$staging"' EXIT HUP INT TERM
cp -r "$root/extension.js" "$root/prefs.js" "$root/metadata.json" "$root/stylesheet.css" "$root/provider" "$root/downloads" "$root/locale" "$root/icons" "$root/schemas" "$staging/"
python3 - "$staging/metadata.json" "$uuid" <<'PY'
import json
import sys
from pathlib import Path

path = Path(sys.argv[1])
metadata = json.loads(path.read_text())
metadata["uuid"] = sys.argv[2]
metadata["name"] += " (Devel)"
# Keep the preferences separate from the production extension.
schema = metadata["settings-schema"]
metadata["settings-schema"] += "-devel"
source = path.parent / "schemas" / f"{schema}.gschema.xml"
text = source.read_text().replace(schema, metadata["settings-schema"])
text = text.replace("/extensions/drivesync/", "/extensions/drivesync-devel/")
source.with_name(f"{schema}-devel.gschema.xml").write_text(text)
source.unlink()
path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False) + "\n")
PY
glib-compile-schemas --strict "$staging/schemas"
mkdir -p "$destination"
cp -r "$staging/." "$destination/"
echo "Installed $uuid in $destination"
echo "Enable it with: gnome-extensions enable $uuid"
echo "On Wayland, log out and back in to load or update the extension."
