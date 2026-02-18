## QuestionMCP — Remote User Interaction

**Always prefer your built-in `ask_user` tool first** when you need user input — the user is likely at the console and can respond directly.

Only use the `ask_user_remote` MCP tool from the `question-mcp` server when:
- The user has explicitly told you they are stepping away or will be AFK.
- The user has asked you to contact them via messaging (WhatsApp, SMS, Slack).
- You are running a long autonomous task and the user indicated they won't be monitoring the console.
- The user has not responded to your built-in `ask_user` prompt for a prolonged period (e.g., 5 minutes or more). This suggests they may have stepped away, so try reaching them via `ask_user_remote` instead.

Do **not** use `ask_user_remote` during normal interactive sessions where the user is actively chatting with you.

- If `ask_user_remote` returns an error saying no external channels are configured, fall back to your built-in `ask_user` tool to ask the user directly at the console.
- Use the `setup-guide` prompt from the `question-mcp` server to help the user configure messaging channels.
- Use `configure_channel` to save their credentials and `test_connection` to verify the setup.
