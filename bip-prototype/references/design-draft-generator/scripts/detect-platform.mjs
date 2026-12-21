export function detectPlatform(env = process.env) {
  if (env.BIP_PLATFORM === "codex" || env.BIP_PLATFORM === "workbuddy" || env.BIP_PLATFORM === "claude-code") {
    return env.BIP_PLATFORM;
  }
  if (env.CLAUDE_PROJECT_DIR) return "claude-code";
  if (env.CODEBUDDY_PROJECT_DIR || env.CODEBUDDY_SESSION_ID) return "workbuddy";
  if (env.CODEX_HOME) return "codex";
  return "generic";
}
