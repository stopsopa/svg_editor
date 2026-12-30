#
# Assembles _site/ - the exact set of files published on GitHub Pages.
#
# What ships is decided by .deployignore (gitignore syntax, written as an allowlist), read by gitignore.js.
# Files of npm packages needed by the browser are listed in thirdparty.json and copied to the same
# node_modules/... paths, so the same html and importmap work locally and when published.
# e2e tests in the pipeline run against _site/, so a file forgotten in .deployignore breaks a test, not the live page.
#
# Steps:
#   1. list files of the project (never entering node_modules, .git, __linked)
#   2. filter the list with .deployignore
#   3. copy the result and files from thirdparty.json to _site/
#
# Usage (from any directory, *.js have to be generated before: xx build):
#
#   /bin/bash site.sh
#     creates _site/ from scratch and prints number of files and size
#
#   /bin/bash site.sh list
#     only prints the files which would be copied, touches nothing
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

set -e
set -o pipefail

cd "${_DIR}"

if [[ "${1}" != "" && "${1}" != "list" ]]; then

  echo "${0} error: unknown argument >${1}<, only 'list' is allowed"

  exit 1
fi

FILES="$(find . \( -name node_modules -o -name .git -o -name __linked -o -name _site -o -name playwright-report -o -name test-results \) -prune -o -type f -print | sed 's|^\./||' | NODE_OPTIONS= node gitignore.js .deployignore | sort)"

THIRDPARTY="$(NODE_OPTIONS= node -e '
const list = JSON.parse(require("fs").readFileSync("thirdparty.json", "utf8"));
console.log([...Object.values(list.importmap), ...list.scripts].map((f) => f.replace("./", "")).join("\n"));
')"

ALL="${FILES}
${THIRDPARTY}"

if [[ "${1}" = "list" ]]; then

  echo "${ALL}"

  exit 0
fi

if [[ ! -f "index.js" ]]; then

  echo "${0} error: file >${_DIR}/index.js< doesn't exist, generate scripts first: xx build"

  exit 1
fi

rm -rf "${_DIR}/_site"

while IFS= read -r FILE; do

  mkdir -p "_site/$(dirname "${FILE}")"

  # -L: pnpm keeps packages behind symlinks
  cp -L "${FILE}" "_site/${FILE}"

done <<< "${ALL}"

cat <<EEE

_site/ assembled: $(find _site -type f | wc -l | tr -d ' ') files, $(du -sh _site | cut -f1 | tr -d ' ')

EEE
