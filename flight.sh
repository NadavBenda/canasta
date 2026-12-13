#!/data/data/com.termux/files/usr/bin/bash
# Flight mode: run the game on this phone; the other phone joins over this phone's hotspot.
cd "$(dirname "$0")"
command -v termux-wake-lock >/dev/null && termux-wake-lock
echo "=============================================="
echo " Nitsan opens in Chrome:"
ip -4 addr 2>/dev/null | awk '/inet /{split($2,a,"/"); if (a[1]!="127.0.0.1") print "   http://" a[1] ":8473"}'
echo " You open: http://localhost:8473"
echo " (no address above? turn on the hotspot and run again,"
echo "  or Nitsan uses the gateway/router IP from his Wi-Fi details + :8473)"
echo "=============================================="
exec node server.js
