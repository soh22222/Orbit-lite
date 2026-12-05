#!/bin/bash
# Double-click this file in Finder (macOS) to start Orbit Lite.
# The first time, it asks you to paste your Slack tokens and saves them to .env.

cd "$(dirname "$0")" || exit 1

pause_and_exit() {
  read -r -n 1 -p "Press any key to close."
  exit "${1:-1}"
}

export NVM_DIR="$HOME/.nvm"
if ! command -v node >/dev/null 2>&1 && [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again."
  pause_and_exit 1
fi

[ -f .env ] || cp .env.example .env

if grep -q "your-bot-token\|your-app-token" .env; then
  echo ""
  echo "First run: paste your Slack tokens (Cmd+V), then press Enter after each."
  echo ""
  read -r -p "1) SLACK_APP_TOKEN (starts with xapp-): " APP
  read -r -p "2) SLACK_BOT_TOKEN (starts with xoxb-): " BOT
  read -r -p "3) ANTHROPIC_API_KEY (optional, press Enter to skip): " AIKEY
  APP="${APP//[[:space:]]/}"
  BOT="${BOT//[[:space:]]/}"
  AIKEY=$(printf '%s' "$AIKEY" | grep -o 'sk-ant-[A-Za-z0-9_-]*' | tail -n 1)
  case "$APP" in xapp-*) ;; *) echo "The first token should start with xapp-. Run this again."; pause_and_exit 1 ;; esac
  case "$BOT" in xoxb-*) ;; *) echo "The second token should start with xoxb-. Run this again."; pause_and_exit 1 ;; esac
  case "$AIKEY" in ""|sk-ant-*) ;; *) echo "The Anthropic key should start with sk-ant-. Skipping it for now."; AIKEY="" ;; esac
  printf 'SLACK_BOT_TOKEN=%s\nSLACK_APP_TOKEN=%s\nANTHROPIC_API_KEY=%s\n' "$BOT" "$APP" "$AIKEY" > .env
  chmod 600 .env
  echo "Saved to .env. Starting Orbit Lite..."
fi

# Clear an Anthropic key that is clearly not one (for example a Slack token pasted by mistake).
if grep -q "^ANTHROPIC_API_KEY=." .env && ! grep -qE "^ANTHROPIC_API_KEY=sk-ant-[A-Za-z0-9_-]+$" .env; then
  echo "The saved Anthropic key doesn't look right (it should start with sk-ant-)."
  grep -v "^ANTHROPIC_API_KEY=" .env > .env.tmp && echo "ANTHROPIC_API_KEY=" >> .env.tmp && mv .env.tmp .env
  chmod 600 .env
fi

if grep -q "^ANTHROPIC_API_KEY=$" .env; then
  echo ""
  echo "/tone and Check tone need an Anthropic API key (console.anthropic.com > API keys)."
  read -r -p "Paste it now, or press Enter to skip: " AIKEY
  # Keep only the key itself, even if other text was pasted with it.
  AIKEY=$(printf '%s' "$AIKEY" | grep -o 'sk-ant-[A-Za-z0-9_-]*' | tail -n 1)
  case "$AIKEY" in ""|sk-ant-*) ;; *) echo "That doesn't start with sk-ant-, so it was not saved."; AIKEY="" ;; esac
  if [ -n "$AIKEY" ]; then
    grep -v "^ANTHROPIC_API_KEY=" .env > .env.tmp && echo "ANTHROPIC_API_KEY=$AIKEY" >> .env.tmp && mv .env.tmp .env
    chmod 600 .env
    echo "Saved."
  fi
fi

if [ ! -d node_modules ]; then
  npm install || pause_and_exit 1
fi
npm start
pause_and_exit $?
