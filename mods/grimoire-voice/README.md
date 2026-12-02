# grimoire-voice

Talk with Claude on a Mac. Each reply ends with a short paragraph written to be heard, and the Mac reads it aloud. It is optional, and Mac only: grimoire works the same without it.

**Your voice never leaves your Mac. Listening and speaking both run on it, and only your words reach Claude, as when you type.**

This release reads replies aloud. Answering by voice comes next.

## Commands

The command is `/talk`, not `/voice`, because Claude Code has a built-in `/voice` command.

| Command | What |
| --- | --- |
| `/talk read` | Voice on in this session, read-only: Claude's replies are spoken, the microphone stays off. |
| `/talk off` | Voice off in this session. |
| `/talk` | Says whether voice is on, and the commands. |

Voice is per session: turning it on in one session leaves the others as they are.

## What is spoken

- **The 🔊 paragraph.** While voice is on, Claude is asked to end each reply with one paragraph that starts with 🔊: two to four short spoken sentences, no paths, code, symbols or lists. A question is said with Claude's recommendation and the choices. Only that paragraph is spoken; the rest of the reply stays on screen.
- **Left out of speech:** code (blocks and spans), file paths, links' addresses, tables and markdown.
- **A reply without a 🔊 paragraph:** its first 400 characters are spoken, cleaned the same way. An empty reply says nothing.
- **Never spoken:** a subagent's turn, or a turn you interrupted.
- **Typing a prompt stops the voice.** So does a newer reply, and `/talk off`.

The voice is the Mac's own (`say`), with the voice set in System Settings.

Claude is told about voice in two ways. A system section asks for the 🔊 paragraph while voice is on, and a conversation keeps the system prompt it started with. So turning voice on or off also leaves Claude a note, and the change holds from the next reply.

## Requirements

- **macOS 14 or later.** On another system, or in a session that runs on another machine (a cloud session, or a terminal attached to one), `/talk` says why and turns nothing on.
- **The Xcode Command Line Tools**, to build the listener on your Mac (answering by voice).
- **`uv`**, for the natural voice (Kokoro). Without it, the Mac's voice.

## Install

At the prompt of a session, with grimoire's marketplace added:

```
/plugin install grimoire-voice@grimoire
```

## Develop

From this folder, with a `claude` of 2.1.334 or later (older ones reject the current mod API):

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

`hooks/voice.ts` holds what is said and what Claude is told, as plain functions. `hooks/register.tsx` holds the hooks. `types/index.d.ts` holds the values the mod keeps for the session.
