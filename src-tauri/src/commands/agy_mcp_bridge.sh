# Auxin's MCP server for agy (agy_mcp.rs): stdio <-> Auxin's local Streamable HTTP server.
# Auxin starts each agy chat with AUXIN_MCP_URL/AUXIN_MCP_TOKEN set; this inherits them.
[ -n "$AUXIN_MCP_URL" ] && [ -n "$AUXIN_MCP_TOKEN" ] || { echo "auxin: Auxin's tools only work in agy chats started from Auxin" >&2; exit 1; }
h=$(mktemp) || exit 1
trap 'rm -f "$h"' EXIT
s=
# ponytail: one message at a time, a slow tool call holds up the next; fine for 3 read-only tools.
while IFS= read -r m || [ -n "$m" ]; do
  set -- -sS -D "$h" "$AUXIN_MCP_URL" -H "Authorization: Bearer $AUXIN_MCP_TOKEN" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream"
  [ -n "$s" ] && set -- "$@" -H "Mcp-Session-Id: $s"
  # Replies come as plain JSON or as SSE `data:` lines.
  curl "$@" --data-binary "$m" | sed -n -e '/^{/p' -e 's/^data: *\([^ ].*\)/\1/p'
  [ -n "$s" ] || s=$(sed -n 's/^[Mm][Cc][Pp]-[Ss]ession-[Ii][Dd]: *//p' "$h" | tr -d '\r')
done
