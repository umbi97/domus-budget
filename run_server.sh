#!/bin/sh
# Household Ledger - start the server (Linux, macOS).
# First time:  pip install -r server/requirements.txt
#
# 0.0.0.0 so phones on the home Wi-Fi can reach it.
#
# One worker, deliberately: the failed-pairing counter and the session-touch
# throttle in main.py are in-process state. A second worker would halve the
# effective brute-force limit on access codes.
cd "$(dirname "$0")/server" || exit 1
exec python3 -m uvicorn main:app --host 0.0.0.0 --port 8321
