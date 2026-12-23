#!/usr/bin/env bash
# Builds the test page (GitHub Pages) into a folder:  web/build.sh [_site]
# Then serve it, for example:  python3 -m http.server -d _site
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-_site}

libs=$(mktemp -d)
trap 'rm -rf "$libs"' EXIT
# pdf.js: the version that ships with the Foundry release in module.json's "verified"
npm install --prefix "$libs" --no-save --no-audit --no-fund --ignore-scripts \
    pdfjs-dist@6.5.438 handlebars@4.7.10 @fortawesome/fontawesome-free@7.3.1

mkdir -p "$out/web" "$out/vendor/fontawesome/css" "$out/scripts/pdfjs/build"
cp -r scripts styles lang module.json LICENSE "$out/"
cp web/*.mjs web/web.css "$out/web/"
cp web/index.html "$out/index.html"
cp "$libs"/node_modules/pdfjs-dist/legacy/build/pdf{,.worker}.min.mjs "$out/scripts/pdfjs/build/"
mv "$out/scripts/pdfjs/build/pdf.min.mjs" "$out/scripts/pdfjs/build/pdf.mjs"
mv "$out/scripts/pdfjs/build/pdf.worker.min.mjs" "$out/scripts/pdfjs/build/pdf.worker.mjs"
cp "$libs/node_modules/handlebars/dist/handlebars.runtime.min.js" "$out/vendor/"
cp "$libs/node_modules/@fortawesome/fontawesome-free/css/all.min.css" "$out/vendor/fontawesome/css/"
cp -r "$libs/node_modules/@fortawesome/fontawesome-free/webfonts" "$out/vendor/fontawesome/"
# Compiled here, so the page doesn't need to allow eval
node "$libs/node_modules/handlebars/bin/handlebars" templates/importer.hbs -e none -f "$out/vendor/template.js"
