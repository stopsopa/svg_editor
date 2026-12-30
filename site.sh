
#
# Assembles directory _site/ - exactly the set of files published to GitHub Pages.
#
# Purpose:
#   The repository holds much more than what should be public (sources *.ts, tests, plan, notes, tools).
#   What ships is decided by one file: .deployignore (gitignore syntax, written as an allowlist),
#   read by gitignore.js (committed self-contained tool: paths in on stdin, not ignored paths out on stdout).
#   The same script is used locally (xx site) and by the pipeline, and e2e tests in the pipeline
#   run against _site/, so a file forgotten in .deployignore breaks a test instead of the live page.
#
#   Generated *.js are not in git: run the build first (xx build), this script does not transpile.
#
# Steps:
#   1. list project files (never entering node_modules, .git, __linked, _site, reports)
#   2. filter the list through: gitignore.js .deployignore
#   3. --list: print the list and stop
#   4. otherwise: recreate _site/, copy listed files keeping directories
#   5. copy third party files named in thirdparty.json to the same node_modules/... paths in _site/
#      (they are listed there, not in .deployignore - walking whole node_modules to pick few files makes no sense)
#   6. print summary
#
# Usage (from any directory):
#
#   /bin/bash site.sh --list
#     dry run: prints files which would be deployed (project files, then third party files), copies nothing
#
#   /bin/bash site.sh
#     assembles _site/
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac
_PWD="$(pwd)"

set -e
set -o pipefail

cd "${_DIR}"

TARGET="_site"

IGNOREFILE=".deployignore"

MODE="${1}"

if [[ "${MODE}" != "" && "${MODE}" != "--list" ]]; then

  echo "${0} error: unknown argument MODE=>${MODE}<, only --list is allowed"

  exit 1
fi

if [[ ! -f "${IGNOREFILE}" ]]; then

  echo "${0} error: file IGNOREFILE=>${IGNOREFILE}< doesn't exist"

  exit 1
fi

FILES="$(
  find . \
    \( -path ./node_modules -o -path ./.git -o -path ./__linked -o -path "./${TARGET}" -o -path ./playwright-report -o -path ./test-results \) -prune \
    -o -type f -print \
  | sed 's#^\./##' \
  | NODE_OPTIONS= node gitignore.js "${IGNOREFILE}" \
  | sort
)"

THIRDPARTY="$(NODE_OPTIONS= node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync("thirdparty.json", "utf8"));
const list = [...Object.values(data.importmap), ...data.scripts, ...(data.files || [])];
console.log(list.map((file) => file.replace(/^\.\//, "")).join("\n"));
')"

if [[ "${FILES}" == "" ]]; then

  echo "${0} error: nothing to deploy, list of files is empty, check IGNOREFILE=>${IGNOREFILE}<"

  exit 1
fi

if [[ "${MODE}" == "--list" ]]; then

  cat <<EEE
${FILES}
${THIRDPARTY}
EEE

  exit 0
fi

rm -rf "${TARGET}"

mkdir -p "${TARGET}"

COUNT="0"

while IFS="\n" read -r FILE; do

  mkdir -p "${TARGET}/$(dirname "${FILE}")"

  cp "${FILE}" "${TARGET}/${FILE}"

  COUNT="$((COUNT + 1))"
done <<< "${FILES}"

while IFS="\n" read -r FILE; do

  if [[ ! -f "${FILE}" ]]; then

    echo "${0} error: third party file FILE=>${FILE}< listed in thirdparty.json doesn't exist, run: pnpm install"

    exit 1
  fi

  mkdir -p "${TARGET}/$(dirname "${FILE}")"

  # -L: node_modules of pnpm are symlinks, copy the real file
  cp -L "${FILE}" "${TARGET}/${FILE}"

  COUNT="$((COUNT + 1))"
done <<< "${THIRDPARTY}"

# GitHub Pages: don't run jekyll over the artifact (it would drop node_modules directory)
touch "${TARGET}/.nojekyll"

SIZE="$(du -sh "${TARGET}" | cut -f1)"

cat <<EEE

${_0}: assembled ${TARGET}/
  files: ${COUNT}
  size : ${SIZE}

EEE
