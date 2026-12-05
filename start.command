#!/bin/bash
# Double-click this file in Finder (macOS) to start Orbit Lite.
# First run: it opens .env so you can paste your tokens. Save, then double-click again.

cd "$(dirname "$0")" || exit 1

export NVM_DIR="$HOME/.nvm"
if ! command -v node >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again."
  read -r -n 1 -p "Press any key to close."
  exit 1
fi

[ -f .env ] || cp .env.example .env

if grep -q "your-bot-token\|your-app-token" .env; then
  echo ""
  echo "Paste your Slack tokens into the .env file that just opened:"
  echo "  SLACK_BOT_TOKEN  (xoxb-...)  from OAuth & Permissions"
  echo "  SLACK_APP_TOKEN  (xapp-...)  from Basic Information > App-Level Tokens"
  echo "Save it, then double-click start.command again."
  open -e .env
  exit 0
fi

[ -d node_modules ] || npm install
npm start
