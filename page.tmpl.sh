
#
# Generates a static html page of the svg editor with the head every page has to carry
# (CSP with the hash of the importmap, fonts, shared styles, importmap, classic scripts).
#
# Purpose:
#   Pages are plain static html files, there is no templating at runtime. The head is the same on every page
#   and has to stay in sync with thirdparty.json (thirdparty.test.ts checks every page).
#   This script only saves retyping when a NEW case study page is started: the generated file is
#   then edited by hand like any other source file. It is never run by the build.
#
# Usage (from the project root):
#
#   /bin/bash page.tmpl.sh coords "Coordinates" body.html
#     creates coords.html with <title>Coordinates</title>, loading coords.css and coords.js,
#     with the content of body.html placed inside <body> after the shared header
#     refuses to overwrite an existing coords.html
#

set -e

SLUG="${1}"

TITLE="${2}"

BODY="${3}"

if [[ "${SLUG}" == "" || "${TITLE}" == "" || "${BODY}" == "" ]]; then

  echo "${0} error: usage: /bin/bash page.tmpl.sh <slug> <title> <file with body html>"

  exit 1
fi

if [[ -e "${SLUG}.html" ]]; then

  echo "${0} error: file >${SLUG}.html< already exists, not overwriting"

  exit 1
fi

if [[ ! -f "${BODY}" ]]; then

  echo "${0} error: body file BODY=>${BODY}< doesn't exist"

  exit 1
fi

cat > "${SLUG}.html" <<EOF
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${TITLE}</title>
    <!-- CSP: second layer of defence after sanitize (PLAN.md 4.1). The sha256 is the hash of the importmap below. -->
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self' 'sha256-bMda/c7ASbtrJt+W0zRw8OEymoOb6JfwXHUNUMnTND4='; style-src 'self' 'unsafe-inline' https://rsms.me; font-src 'self' https://rsms.me; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'"
    />
    <link rel="preconnect" href="https://rsms.me/" />
    <link rel="stylesheet" href="https://rsms.me/inter/inter.css" />
    <link rel="stylesheet" href="./gcp-css.css" />
    <link rel="stylesheet" href="./common.css" />
    <link rel="stylesheet" href="./${SLUG}.css" />
    <!-- npm packages are loaded as they are shipped, see thirdparty.json and PLAN.md section 2 -->
    <!-- prettier-ignore -->
    <script type="importmap">{"imports":{"dompurify":"./node_modules/dompurify/dist/purify.es.mjs","idiomorph":"./node_modules/idiomorph/dist/idiomorph.esm.js","polygon-clipping":"./node_modules/polygon-clipping/dist/polygon-clipping.esm.js","splaytree":"./node_modules/splaytree/dist/splaytree.js","robust-predicates":"./node_modules/robust-predicates/esm/orient2d.js"}}</script>
    <script src="./node_modules/lz-string/libs/lz-string.min.js"></script>
    <script type="module" src="./${SLUG}.js"></script>
  </head>
  <body class="iter">
    <header class="page-header" data-testid="page-header"></header>
$(cat "${BODY}")
  </body>
</html>
EOF

echo "${0}: created ${SLUG}.html"
