@echo off
rem Bilancio Familiare - avvio del server sul PC di casa.
rem La prima volta esegui:  pip install -r server\requirements.txt
cd /d "%~dp0server"
python -m uvicorn main:app --host 0.0.0.0 --port 8321
