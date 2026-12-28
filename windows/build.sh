#!/usr/bin/env bash
# Builds SDR-Console.exe: Windows 10 / 11, 64 bit, with the pages of v3 inside. Works on Linux, macOS and Windows (Git Bash); needs Go 1.26+, or an older one that downloads it by itself.
#   bash windows/build.sh   ->  windows/dist/SDR-Console.exe
set -euo pipefail
cd "$(dirname "$0")"
version=$(sed -n 's/^| Version | \([0-9.]*\) |$/\1/p' ../v3/README.md)
[ -n "$version" ] || { echo 'no version in v3/README.md' >&2; exit 1; }

# go:embed only takes files from this folder. Not the tests, the tools and the start files: the program replaces those
rm -rf app dist
mkdir -p app dist
cp -R ../v3/index.html ../v3/handleiding.html ../v3/css ../v3/data ../v3/img ../v3/js app/

# icon, version and manifest -> rsrc_windows_amd64.syso, which go build adds by itself
go run github.com/tc-hib/go-winres@v0.3.3 make --arch amd64 --product-version "$version" --file-version "$version"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags '-s -w -H windowsgui' -o dist/SDR-Console.exe .
ls -l dist/SDR-Console.exe
