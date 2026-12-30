
#
# Keeps TypeScript transpilation of browser code running in watch mode, forever.
#
# Purpose:
#   Every [file].ts of the project is transpiled to [file].js next to it (native ESM for the browser),
#   according to tsconfig.build.json. Generated *.js are not in git, so without this script running
#   (or without one-off build) pages have nothing to load.
#
#   "tsc --watch" normally never ends, but when it does (crash, killed by accident, out of memory)
#   nothing would restart it and pages would silently keep running old *.js.
#   This script supervises it: the moment the watcher dies it is started again.
#   Same trick as dev.server.watch.sh in telazekah project: endless loop + marker in the command line
#   of the child process, by which stale processes are found with ps and killed before each start.
#
#   Marker here is the absolute path to tsconfig.build.json - it is visible in the command line
#   of tsc launcher and of the native compiler process it spawns, and it is unique for this project.
#   (tsc does not accept unknown arguments, so a custom --flag can't be used like it is for the server)
#
# Steps:
#   1. check node version against .nvmrc
#   2. kill watchers left from previous runs of this script
#   3. start tsc --watch in background and wait for it
#   4. when it exits: report, wait a second, go to 2
#   5. on ctrl+c / closing terminal: kill the watcher and exit
#
# Usage (from any directory, keep it running in its own terminal tab):
#
#   /bin/bash transpilation.sh
#     transpiles in watch mode, prints compiler output to the terminal, restarts watcher if it dies
#
#   ctrl+c
#     stops the watcher and the script
#
# See also: dev.sh - the same for static http server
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

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

cd "${_DIR}"

TSC="${_DIR}/node_modules/.bin/tsc"

# absolute path on purpose: it is the marker by which the watcher processes are found (see top comment)
FLAG="${_DIR}/tsconfig.build.json"

RESTART_DELAY="1"

if [[ ! -f "${TSC}" ]]; then

  echo "${0} error: typescript is not installed, file TSC=>${TSC}< doesn't exist, run: pnpm install"

  exit 1
fi

if [[ ! -f "${FLAG}" ]]; then

  echo "${0} error: tsconfig file FLAG=>${FLAG}< doesn't exist"

  exit 1
fi

NODE_EXPECTED="$(cat "${_DIR}/.nvmrc")"

NODE_CURRENT="$(node --version)"

if [[ "${NODE_CURRENT}" != "${NODE_EXPECTED}" ]]; then

  echo "${0} error: wrong node version NODE_CURRENT=>${NODE_CURRENT}<, .nvmrc expects NODE_EXPECTED=>${NODE_EXPECTED}<"

  exit 1
fi

function cleanup {
  # kills tsc launcher and the native compiler it spawned - both have FLAG in their command line
  pkill -f -- "${FLAG}" 1> /dev/null 2> /dev/null
}

function stop {
  trap - EXIT

  cleanup

  cat <<EEE

${YELLOW}${_0}: stopped${RESET}

EEE

  exit 0
}

trap cleanup EXIT

trap stop INT TERM HUP

while true; do

  cleanup

  cat <<EEE
${GREEN}
${_0}: starting typescript watcher
  ${TSC} -p ${FLAG} --watch
${RESET}
EEE

  NODE_OPTIONS= "${TSC}" -p "${FLAG}" --watch --preserveWatchOutput &

  PID="${!}"

  wait "${PID}"

  CODE="${?}"

  cat <<EEE
${RED}
${_0}: typescript watcher PID=>${PID}< ended with exit code CODE=>${CODE}<
restarting in ${RESTART_DELAY}s (ctrl+c to stop)
${RESET}
EEE

  sleep "${RESTART_DELAY}"
done
