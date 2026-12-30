
#
# Keeps local static http server (server.ts) running, forever.
#
# Purpose:
#   Pages of this project are static html loading native ESM modules, which browsers load only over http.
#   server.ts serves the project root. It is started with "node --watch", so it reloads itself
#   when server.ts is edited - but when the process dies completely (crash, killed by accident)
#   nothing would start it again. This script supervises it: the moment the server dies it is started again.
#   Same trick as dev.server.watch.sh in telazekah project: endless loop + marker argument (--FLAG)
#   in the command line of the child process, by which stale processes are found with ps and killed
#   before each start.
#
#   This script does NOT transpile TypeScript - run transpilation.sh next to it in another terminal tab.
#
# Steps:
#   1. check node version against .nvmrc
#   2. kill servers left from previous runs of this script
#   3. check if the port is free (somebody else's process on that port is an error, not something to kill)
#   4. start server in background and wait for it
#   5. when it exits: report, wait a second, go to 2
#   6. on ctrl+c / closing terminal: kill the server and exit
#
# Usage (from any directory, keep it running in its own terminal tab):
#
#   /bin/bash dev.sh
#     serves project on http://localhost:4439, restarts the server if it dies
#
#   PORT=8080 /bin/bash dev.sh
#     the same on port 8080
#
#   HOST=0.0.0.0 /bin/bash dev.sh
#     reachable from other machines in the network
#
#   ctrl+c
#     stops the server and the script
#
# See also: transpilation.sh - the same for typescript watcher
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

export PORT="${PORT:-4439}"

export HOST="${HOST:-localhost}"

PROJECT_NAME="svg_editor"

# marker passed as an argument to the server process, by which it is found with ps and killed (see top comment)
FLAG="${PROJECT_NAME}_dev_server_watch_sh_${PORT}"

RESTART_DELAY="1"

if [[ ! -f "${_DIR}/server.ts" ]]; then

  echo "${0} error: file >${_DIR}/server.ts< doesn't exist"

  exit 1
fi

NODE_EXPECTED="$(cat "${_DIR}/.nvmrc")"

NODE_CURRENT="$(node --version)"

if [[ "${NODE_CURRENT}" != "${NODE_EXPECTED}" ]]; then

  echo "${0} error: wrong node version NODE_CURRENT=>${NODE_CURRENT}<, .nvmrc expects NODE_EXPECTED=>${NODE_EXPECTED}<"

  exit 1
fi

function cleanup {
  pkill -f -- "--${FLAG}" 1> /dev/null 2> /dev/null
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

  # give killed server a moment to release the port
  sleep 0.3

  PORT_OWNER="$(lsof -nP -iTCP:"${PORT}" -sTCP:LISTEN 2> /dev/null)"

  if [[ "${PORT_OWNER}" != "" ]]; then

    cat <<EEE
${RED}
${0} error: port PORT=>${PORT}< is already used by another process:

${PORT_OWNER}

stop that process or choose another port: PORT=8080 /bin/bash ${_0}
${RESET}
EEE

    exit 1
  fi

  cat <<EEE
${GREEN}
${_0}: starting static server
  node --watch server.ts --${FLAG}
${RESET}
EEE

  NODE_OPTIONS= node --watch server.ts "--${FLAG}" &

  PID="${!}"

  wait "${PID}"

  CODE="${?}"

  cat <<EEE
${RED}
${_0}: server PID=>${PID}< ended with exit code CODE=>${CODE}<
restarting in ${RESTART_DELAY}s (ctrl+c to stop)
${RESET}
EEE

  sleep "${RESTART_DELAY}"
done
