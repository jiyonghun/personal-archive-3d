"""Build the offline HTML from the same web assets served by Docker."""
import base64
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
web = root / "web"
imports = {"three": "three.module.js", "three/addons/controls/OrbitControls.js": "OrbitControls.js"}
urls = {
    name: "data:text/javascript;base64," + base64.b64encode((web / "vendor" / file).read_bytes()).decode()
    for name, file in imports.items()
}
html = (web / "index.html").read_text()
html = re.sub(r'<script type="importmap">.*?</script>', '<script type="importmap">' + json.dumps({"imports": urls}) + '</script>', html, flags=re.S)
html = html.replace('<link rel="stylesheet" href="styles.css">', '<style>' + (web / 'styles.css').read_text() + '</style>')
html = html.replace('<script type="module" src="app.js"></script>', '<script type="module">' + (web / 'app.js').read_text() + '</script>')
html += '\n<!-- Three.js MIT License\n' + (web / "vendor/THREE-LICENSE.txt").read_text() + '\n-->\n'
output = root / "dist" / "archive.html"
output.parent.mkdir(exist_ok=True)
output.write_text(html)
print(output)
