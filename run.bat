@echo off
setlocal
cd /d "%~dp0"

if not exist backend\.env (
    echo Missing backend\.env. Copy backend\.env.example to backend\.env and configure it first.
    exit /b 1
)
if not exist backend\vendor\autoload.php (
    echo Backend dependencies are missing. Run: cd backend ^&^& composer install
    exit /b 1
)
if not exist frontend\node_modules\next\package.json (
    echo Frontend dependencies are missing. Run: npm --prefix frontend install
    exit /b 1
)

npx --yes concurrently --kill-others --names API,FRONTEND --prefix-colors blue,magenta "php backend\artisan serve --host=127.0.0.1 --port=8000" "npm --prefix frontend run dev -- --hostname 127.0.0.1 --port 3000"
