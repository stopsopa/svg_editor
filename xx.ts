// github edit  : https://github.com/stopsopa/xx/edit/main/templates/xx.ts

// in order to run any xx command with custom export env var:
// (shopt -s expand_aliases; export ENVFILE=.env.ci; xx "docker up")

// 🚀 -
// ✅ -
// ⚙️  -
// 🗑️  -
// 🛑 -
// to call other xx commands from inside any xx command use:
//    shopt -s expand_aliases && source ~/.bashrc
// after that just do:
//   xx <command_name>
const S = "\\";
const GRAY = "\x1b[38;5;244m",
  BLACK = "\x1b[30m",
  RED = "\x1b[31m",
  GREEN = "\x1b[32m",
  YELLOW = "\x1b[33m",
  BLUE = "\x1b[34m",
  MAGENTA = "\x1b[35m",
  CYAN = "\x1b[36m",
  WHITE = "\x1b[37m",
  BOLD = "\x1b[1m",
  REVERSE = "\x1b[7m",
  RESET = "\x1b[0m";

const enter = `printf '\n${GREEN}Press Enter to continue (any other key exits)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ -n "$k" ]&&exit 0;`;

const esc = `printf '\n${GREEN}Press any key to continue (Esc to exit)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ "$k" = "$(printf '\\033')" ]&&exit 0;`;

type Command = {
  // required. Shell script, written to xx_generated.sh and executed with /bin/bash
  command: string;
  // default: name of the command. Shown under the menu for the selected row
  description?: string;
  // default: false = run straight away
  // true = ask "Run command?" first (XX_CONFIRM=false skips the question)
  confirm?: boolean;
  // default: false = executed with /bin/bash as a separate process
  // true = sourced in the current shell (cd, export, source venv/bin/activate stay after it ends)
  source?: boolean;
  // default: 0. Lower goes first: negative = top, positive = bottom
  // commands with the same order stay in the order of this file
  order?: number;
};

type Commands = Record<string, Command>;

type Ctx = {
  // arguments given after the name of the command: xx <name> [args]
  args: string[];
  // directory xx was called in. The script of the command is executed there,
  // also when this file lives somewhere else (xx --config <path>, XX_CONFIG)
  cwd: string;
  // absolute path of this file
  configPath: string;
  // absolute path of the directory of this file, to reach files living next to it:
  //   command: `/bin/bash "${ctx.configDir}/xx/tool.sh" "\${@}"`
  configDir: string;
};

export default (setup: Commands, ctx: Ctx): Commands => {
  return {
    help: {
      command: `
set -e
export NODE_OPTIONS=""

cat <<EEE

  🐙 GitHub: $(git ls-remote --get-url origin | awk '{\$1=\$1};1' | tr -d '\\n' | sed -E 's/git@github\\.com:([^/]+)\\/(.+)\\.git/https:\\/\\/github.com\\/\\1\\/\\2/g')

  while working keep these two running, each in its own terminal tab:
    xx dev          server        http://localhost:4439
    xx "dev watch"  typescript -> javascript

  pages:
    http://localhost:4439/                 editor
    http://localhost:4439/dashboard.html   all case studies

  PLAN.md describes everything

EEE
`,
      description: `what is this project and how to work with it`,
    },
    [`dev`]: {
      command: `
/bin/bash dev.sh
`,
      description: `static server on http://localhost:4439, restarted when it dies  [dev.sh]`,
    },
    [`dev watch`]: {
      command: `
/bin/bash transpilation.sh
`,
      description: `typescript in watch mode, restarted when it dies  [transpilation.sh]`,
    },
    [`build`]: {
      command: `
set -e
./node_modules/.bin/tsc -p tsconfig.build.json
echo "build: done"
`,
      description: `transpile all browser *.ts to *.js next to them`,
    },
    [`type`]: {
      command: `
set -e
./node_modules/.bin/tsc -p tsconfig.json
echo "type: ok"
`,
      description: `typecheck of the entire codebase`,
    },
    [`test`]: {
      command: `
set -e
NODE_OPTIONS= node --test "*.test.ts"
`,
      description: `unit tests`,
    },
    [`e2e`]: {
      command: `
set -e
./node_modules/.bin/tsc -p tsconfig.build.json
./node_modules/.bin/playwright test "\${@}"
`,
      description: `browser tests, headed. Arguments go to playwright: xx e2e bezier.e2e.ts -g "adds anchor"`,
    },
    [`site`]: {
      command: `
/bin/bash site.sh
`,
      description: `assemble _site/ exactly as it is published (run xx build first)  [site.sh]`,
    },
    [`site:list`]: {
      command: `
/bin/bash site.sh list
`,
      description: `only list files which would be published, controlled by .deployignore`,
    },
    [`style:check`]: {
      command: `
set -e
./node_modules/.bin/prettier --config prettier.config.ts --check .
      `,
      confirm: false,
    },
    [`style:fix`]: {
      command: `
set -e

cat <<EEE

./node_modules/.bin/prettier --config prettier.config.ts --write .

EEE
./node_modules/.bin/prettier --config prettier.config.ts --write .
`,
      confirm: false,
    },
    [`style:list`]: {
      command: `
set -e
./node_modules/.bin/prettier --config prettier.config.ts --list-different .
`,
      confirm: false,
    },
    ...setup,
  };
};
