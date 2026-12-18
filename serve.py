#!/usr/bin/env python3
"""Serve a prepared dist on localhost only, with browser WASM isolation."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.wasm':'application/wasm', '.mjs':'text/javascript'}
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy','same-origin')
        self.send_header('Cross-Origin-Embedder-Policy','require-corp')
        super().end_headers()

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=4173)
    ap.add_argument('--open', action='store_true')
    args=ap.parse_args()
    dist=Path(__file__).resolve().parent/'dist'
    if not (dist/'index.html').is_file():
        ap.exit(2,'dist is missing. Run npm run build or use the packaged build.\n')
    url=f'http://127.0.0.1:{args.port}/'
    with ThreadingHTTPServer(('127.0.0.1',args.port),partial(Handler,directory=dist)) as server:
        print(url,flush=True)
        if args.open:
            webbrowser.open(url)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
if __name__=='__main__': main()
