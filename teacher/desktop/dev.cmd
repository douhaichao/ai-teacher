@echo off
setlocal
pushd "%~dp0"
cargo run --locked --manifest-path "%~dp0Cargo.toml" -- %*
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%
