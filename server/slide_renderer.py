"""A local Impress converter. Only its Unix socket is shared with the web service."""
import os
from pathlib import Path
import signal
import socketserver
import subprocess
import tempfile

SOCKET = "/run/archive-slides/render.sock"
MAX_INPUT = 20 * 1024**2
MAX_PDF = 64 * 1024**2


def convert(raw, directory):
    source = directory / "slides.pptx"
    source.write_bytes(raw)
    profile = (directory / "profile").as_uri()
    pdf_filter = 'pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}'
    with subprocess.Popen(["soffice", "-env:UserInstallation="+profile, "--headless", "--norestore",
                           "--convert-to", pdf_filter, "--outdir", str(directory), str(source)],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True) as process:
        try:
            code = process.wait(timeout=45)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            raise
    output = source.with_suffix(".pdf")
    if code or not output.is_file() or output.stat().st_size > MAX_PDF:
        raise ValueError("preview unavailable")
    return output.read_bytes()


class RenderRequest(socketserver.StreamRequestHandler):
    timeout = 55

    def handle(self):
        try:
            raw = self.rfile.read(MAX_INPUT+1)
            if not raw or len(raw)>MAX_INPUT:
                return
            with tempfile.TemporaryDirectory() as work:
                self.wfile.write(convert(raw, Path(work)))
        except (OSError, ValueError, subprocess.SubprocessError):
            # The client retains the slide's searchable text and the original file.
            return


if __name__ == "__main__":
    os.umask(0o077)
    Path(SOCKET).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(SOCKET, RenderRequest) as server:
        server.serve_forever()
