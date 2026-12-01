#!/bin/bash
# WebGPU needs a secure context: serve on localhost.
cd "$(dirname "$0")" && echo "http://localhost:8765/index.html" && python3 -m http.server 8765 --bind 127.0.0.1
