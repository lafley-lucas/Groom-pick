@echo off
REM Wrapper for Windows Task Scheduler — runs Tier A batch_eval with venv + UTF-8.
REM Logs everything to scan_outputs\tier_a_run.log so a headless run is debuggable.
setlocal
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0.."
if not exist scan_outputs mkdir scan_outputs
echo === run started %DATE% %TIME% === >> scan_outputs\tier_a_run.log
".venv\Scripts\python.exe" "scripts\batch_eval.py" "scan_inputs" --pace 5 --out "scan_outputs\tier_a_full.csv" >> scan_outputs\tier_a_run.log 2>&1
echo === run ended %DATE% %TIME% (exit=%ERRORLEVEL%) === >> scan_outputs\tier_a_run.log
endlocal
