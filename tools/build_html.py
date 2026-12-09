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
app = (web / "app.js").read_text()
for module in ("landing-sky", "plan-ui", "library", "analysis-ui", "source-ui", "quiz-ui", "taste-ui"):
    name = "archive-" + module
    asset = module + ".js"
    urls[name] = "data:text/javascript;base64," + base64.b64encode((web / asset).read_bytes()).decode()
    app = app.replace("'./" + asset + "'", "'" + name + "'")
html = (web / "index.html").read_text()
html = re.sub(r'<script type="importmap">.*?</script>', '<script type="importmap">' + json.dumps({"imports": urls}) + '</script>', html, flags=re.S)
html = re.sub(r'<link rel="stylesheet" href="([\w.-]+\.css)">',
              lambda match: '<style>' + (web / match[1]).read_text() + '</style>', html)
html, entries = re.subn(r'<template id="file-launcher">.*?</template>\s*<script type="module" id="app-entry">.*?</script>',
                        lambda _: '<script type="module">' + app + '</script>', html, flags=re.S)
if entries != 1:
    raise ValueError("오프라인 HTML에 앱을 포함할 진입점을 찾을 수 없습니다.")
html += '\n<!-- Three.js MIT License\n' + (web / "vendor/THREE-LICENSE.txt").read_text() + '\n-->\n'
output = root / "dist" / "archive.html"
output.parent.mkdir(exist_ok=True)
output.write_text(html)
print(output)
