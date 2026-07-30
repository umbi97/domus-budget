@echo off
rem Household Ledger - start the server (Windows).
rem First time:  pip install -r server\requirements.txt
rem
rem 0.0.0.0 so phones on the home Wi-Fi can reach it.
rem
rem One worker, deliberately: the failed-pairing counter and the session-touch
rem throttle in main.py are in-process state. A second worker would halve the
rem effective brute-force limit on access codes.
cd /d "%~dp0server"
python -m uvicorn main:app --host 0.0.0.0 --port 8321
