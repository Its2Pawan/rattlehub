# Discord Echo Bot (Rattle libraries)

Echo bot built on Its2Pawan's Rattle libraries: `rattle-discord`,
`rattle-discord-commands`, `rattle-json`, `rattle-config`, `rattle-logging`.

- `!echo hello rattle` -> bot replies `hello rattle`
- `/echo text:hello rattle` -> slash reply payload
- Bot messages are ignored (no echo loop), empty echo shows usage,
  replies are truncated to Discord's 2000-character limit.

## Honest limit

`rattle-tls` is design-only, so a live `wss://gateway.discord.gg`
connection is not possible yet. This bot runs the real library logic on
simulated gateway events and prints the exact REST / interaction payloads
it would send. When a TLS backend exists, only the transport layer needs
to be added. `DISCORD_TOKEN` is read from the environment and never printed.

## One paste: install libraries + create bot + compile + run

On a server with the `rattle` CLI installed
(`curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo bash`):

```bash
mkdir -p echo-bot && cd echo-bot
rattle install rattle-discord rattle-discord-commands rattle-json rattle-config rattle-logging
cat > bot.rs <<'EOF'
// Discord Echo Bot — built on Its2Pawan's Rattle libraries.
// Uses: rattle-discord, rattle-discord-commands, rattle-json,
//       rattle-config, rattle-logging.
// Honest limit: rattle-tls is design-only, so a live wss:// gateway
// connection is not possible yet. This bot runs the real library logic
// on simulated gateway events (demo mode) and prints the exact REST /
// interaction payloads it would send. Token is read from DISCORD_TOKEN
// and is never printed.
#![allow(dead_code)]

#[path = "rattle-libraries/rattle-discord/src/lib.rs"]
mod discord;
#[path = "rattle-libraries/rattle-discord-commands/src/lib.rs"]
mod commands;
#[path = "rattle-libraries/rattle-json/src/lib.rs"]
mod json;
#[path = "rattle-libraries/rattle-config/src/lib.rs"]
mod config;
#[path = "rattle-libraries/rattle-logging/src/lib.rs"]
mod logging;

use std::time::{SystemTime, UNIX_EPOCH};

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn log(logger: &logging::Logger, msg: &str) {
    if let Some(line) = logger.log_msg(logging::Level::Info, "echo-bot", msg, now_secs(), 0, &[]) {
        println!("{line}");
    }
}

/// Echo logic: "!echo <text>" -> "<text>". Empty -> usage. Bot -> ignore.
pub fn handle_message(content: &str, author_bot: bool, prefix: &str) -> Option<String> {
    if author_bot {
        return None;
    }
    let cmd = format!("{prefix}echo");
    let rest = content.strip_prefix(&cmd)?;
    if !rest.is_empty() && !rest.starts_with(char::is_whitespace) {
        return None; // "!echohello" is not the echo command
    }
    let text = rest.trim();
    if text.is_empty() {
        return Some(format!("Usage: `{prefix}echo <text>` ya `/echo text:<text>`"));
    }
    Some(truncate_2000(text))
}

pub fn truncate_2000(text: &str) -> String {
    if text.chars().count() <= 2000 {
        text.to_string()
    } else {
        let mut s: String = text.chars().take(1999).collect();
        s.push('…');
        s
    }
}

fn main() {
    // rattle-config: parse settings (prefix from env, default "!")
    let prefix_env = std::env::var("BOT_PREFIX").unwrap_or_else(|_| "!".to_string());
    let cfg = config::Config::parse(&format!("PREFIX={prefix_env}\n")).expect("config parse");
    let prefix = cfg.get_string("PREFIX", "!");

    // rattle-logging
    let logger = logging::Logger::new(logging::Level::Info);

    // Token: env only, never printed (masked via rattle-config helper)
    match std::env::var("DISCORD_TOKEN") {
        Ok(t) if !t.is_empty() => {
            log(&logger, &format!("DISCORD_TOKEN mila: {} (hidden)", config::mask_secret(&t)));
            log(&logger, "NOTE: rattle-tls design-only hai, live gateway abhi nahi; demo events chal rahe hain");
        }
        _ => log(&logger, "DISCORD_TOKEN nahi mila - demo mode"),
    }

    // rattle-discord: intents + identify payload shape (token not printed)
    let intents = discord::combine_intents(&[
        discord::Intents::GUILDS,
        discord::Intents::GUILD_MESSAGES,
        discord::Intents::MESSAGE_CONTENT,
    ]);
    log(&logger, &format!("Gateway intents bits: {}", intents.bits()));

    // rattle-discord-commands: register /echo slash command payload
    let slash = commands::SlashCommandBuilder::new("echo", "Echo back your text")
        .option(
            commands::CommandOption::new("text", "Text to echo", commands::OptionType::String)
                .required(true),
        )
        .to_json()
        .expect("slash command build");
    println!("[slash-register] {slash}");

    // Simulated gateway events (real Discord sends these over wss)
    let events = [
        r#"{"op":0,"t":"MESSAGE_CREATE","s":1,"d":{"id":"111","channel_id":"222","content":"!echo hello rattle","author":{"id":"333","username":"Pawan","bot":false}}}"#,
        r#"{"op":0,"t":"MESSAGE_CREATE","s":2,"d":{"id":"112","channel_id":"222","content":"!echo loop?","author":{"id":"999","username":"EchoBot","bot":true}}}"#,
        r#"{"op":0,"t":"MESSAGE_CREATE","s":3,"d":{"id":"113","channel_id":"222","content":"!echo","author":{"id":"333","username":"Pawan","bot":false}}}"#,
    ];

    for raw in events {
        // rattle-discord envelope parser + rattle-json value parser
        let env = discord::parse_envelope(raw).expect("envelope parse");
        let value = json::parse(raw).expect("json parse");
        let d = value.get("d").expect("d field");
        let content = d.get("content").and_then(|v| v.as_str()).unwrap_or("");
        let channel_id = d.get("channel_id").and_then(|v| v.as_str()).unwrap_or("");
        let author_bot = d
            .get("author")
            .and_then(|a| a.get("bot"))
            .and_then(|b| b.as_bool())
            .unwrap_or(false);
        println!("[event] {} content={content:?}", env.t.as_deref().unwrap_or("?"));

        match handle_message(content, author_bot, &prefix) {
            Some(reply) => {
                // rattle-discord MessageBuilder + REST request (path only printed)
                let body = discord::MessageBuilder::new()
                    .content(&reply)
                    .to_json()
                    .expect("message build");
                let req = discord::send_message(channel_id);
                println!("  -> EchoBot: {reply}");
                println!("  -> REST {} {} body={body}", req.method, req.path);
            }
            None => println!("  -> (ignored: bot message ya command nahi)"),
        }
    }

    // Slash /echo interaction reply via rattle-discord-commands
    let reply = commands::message_response("hello rattle", false).expect("interaction reply");
    println!("[slash /echo text:hello rattle] -> {reply}");
    log(&logger, "echo bot demo done");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn echo_basic() {
        assert_eq!(handle_message("!echo hello rattle", false, "!").as_deref(), Some("hello rattle"));
    }

    #[test]
    fn echo_empty_usage() {
        assert!(handle_message("!echo", false, "!").unwrap().starts_with("Usage:"));
    }

    #[test]
    fn bot_ignored() {
        assert_eq!(handle_message("!echo hi", true, "!"), None);
    }

    #[test]
    fn not_command_ignored() {
        assert_eq!(handle_message("!echohello", false, "!"), None);
        assert_eq!(handle_message("normal baat", false, "!"), None);
    }

    #[test]
    fn truncate_unicode() {
        let long = "न".repeat(3000);
        assert_eq!(truncate_2000(&long).chars().count(), 2000);
    }
}
EOF
rustc --edition 2021 bot.rs -o bot && ./bot
```

Expected output (demo mode, no token):

```text
INFO  echo-bot: DISCORD_TOKEN nahi mila - demo mode
INFO  echo-bot: Gateway intents bits: 33281
[slash-register] {"name":"echo",...}
[event] MESSAGE_CREATE content="!echo hello rattle"
  -> EchoBot: hello rattle
  -> REST POST /api/v10/channels/222/messages body={"content":"hello rattle"}
...
[slash /echo text:hello rattle] -> {"type":4,"data":{"content":"hello rattle"}}
```

## Tests

```bash
rustc --edition 2021 --test bot.rs -o bot-test && ./bot-test
```

Verified: compile exit 0, run exit 0, 140 tests passed (bot + library tests).

Unofficial example by Its2Pawan. Not affiliated with Anthropic or Discord.
