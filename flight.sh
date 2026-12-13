#!/data/data/com.termux/files/usr/bin/bash
# Flight mode: run the game on this phone; the other phone joins over this phone's hotspot.
cd "$(dirname "$0")"
command -v termux-wake-lock >/dev/null && termux-wake-lock
echo "=============================================="
echo " Nitsan opens in Chrome:"
node -e "for (const [n, a] of Object.entries(require('os').networkInterfaces())) for (const x of a) if (x.family === 'IPv4' && !x.internal) console.log('   http://' + x.address + ':8473   (' + n + ')')"
echo " You open: http://localhost:8473"
echo " (no address above? turn on the hotspot and run again,"
echo "  or Nitsan uses the gateway/router IP from his Wi-Fi details + :8473)"
echo "=============================================="
HOST=0.0.0.0 exec node server.js
