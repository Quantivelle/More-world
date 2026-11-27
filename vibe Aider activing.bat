@echo off
if not defined GEMINI_API_KEY (
  echo Please set GEMINI_API_KEY in your environment before running Aider.
  pause
  exit /b 1
)
aider --model gemini/gemini-3.8-flash
pause
