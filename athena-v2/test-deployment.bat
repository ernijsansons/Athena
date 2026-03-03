@echo off
REM Athena V2 - Deployment Verification Tests (Windows)
REM Run this after deploying all services

echo ============================================
echo Athena V2 - Deployment Verification Tests
echo ============================================
echo.

REM Configuration - UPDATE THESE
set SUBDOMAIN=YOUR_SUBDOMAIN
set ADMIN_SECRET=YOUR_ADMIN_SECRET

set BASE_URL_CORE=https://athena-core.%SUBDOMAIN%.workers.dev

echo Testing athena-core health...
curl -s %BASE_URL_CORE%/health
echo.
echo.

echo Testing list agents...
curl -s %BASE_URL_CORE%/api/v2/agents -H "Authorization: Bearer %ADMIN_SECRET%"
echo.
echo.

echo Testing list tasks...
curl -s %BASE_URL_CORE%/api/v2/tasks -H "Authorization: Bearer %ADMIN_SECRET%"
echo.
echo.

echo Testing create task...
curl -s -X POST %BASE_URL_CORE%/api/v2/tasks ^
  -H "Content-Type: application/json" ^
  -H "Authorization: Bearer %ADMIN_SECRET%" ^
  -d "{\"description\":\"Test task from Windows\",\"priority\":5,\"department\":\"research\"}"
echo.
echo.

echo ============================================
echo Tests complete! Check output above.
echo ============================================
pause
