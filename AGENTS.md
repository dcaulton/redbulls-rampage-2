# Agent instructions — redbulls-rampage-2

The canon is `docs/context/08_AGENT_WORKFLOW.md`. This file is the short list of things agents keep
getting wrong in this repo. Every item is a requirement, not a preference.

## 1. A packet is not finished until it is branched, committed, pushed and PR'd

Never end a turn with finished code still sitting in the working tree, and never end with "say the
word if you want a PR". When a packet's code is done and its gates have been run, do all five steps,
in this order:

1. **Branch** `task/<PACKET-ID>-<kebab-slug>` (08:199, D-814). Create it from the newest `main`. If
   the packet stacks on a packet that is not merged yet, branch from that packet's branch and say so
   in the PR. Never commit packet work onto another packet's branch; never commit to `main` (08:215).
2. **Commit** with conventional commits matching the existing history, subject suffixed
   `[<PACKET-ID>]`. No "while I was here" edits — those become a follow-up packet (08:223).
3. **Run the gates** the packet's Definition of Done asks for, and keep the real output.
4. **Push**: `git push -u origin <branch>`.
5. **Open the PR**: base `main`, title `<PACKET-ID>: <packet title>`, body = the filled template
   (§2). Agents never merge their own PR (08:426).

If a step cannot be done, name the step and the reason in the same message. A missing tool, a missing
credential, a red gate — all reported, none skipped quietly.

**Known gap on this machine:** there is no `gh` CLI and no `GITHUB_TOKEN` in the environment, so an
agent cannot create the PR itself. Push the branch anyway, then hand over in the same message:

- the compare link `https://github.com/dcaulton/redbulls-rampage-2/compare/main...<branch>?expand=1`
- the complete PR body (§2)

Installing `gh` or providing a token is the fix for this; until then, "PR opened" is never claimed.

## 2. Always write the PR body — never hand back a template

Suggesting "use the PR template" is a failure, and so is describing a PR in prose instead of writing
it. Fill `.github/pull_request_template.md` and put the **finished text in the reply**, in one fenced
`markdown` block, ready to paste. Keep every heading in template order and replace every placeholder.

| Heading | How it gets filled |
| --- | --- |
| Packet ID | the ID plus `docs/packets/<PACKET-ID>.md` |
| Objective | 1–3 sentences from the packet |
| Owned paths | the packet's owned paths that the diff actually touched |
| No-touch confirmation | ticked only after reading `git diff --name-only main...HEAD` |
| Context change requests | `none`, or doc + section + change + why — `docs/context/**` is never edited |
| Cross-workstream / shared-interface requests | `none`, or the request + owning workstream (`packages/shared/**` is Architecture-owned) |
| Acceptance tests run | one row per gate: command and the result that was actually observed |
| Smoke evidence | what was run and what was seen; files attached for visible changes (08:178) |
| Definition of done | tick what is true; leave unticked what is not, and say why next to it |
| Notes / open questions | flag, do not decide (08:388) |

Body rules:

- A gate that was not run says **not run**. Never write `pass` for something that was not executed.
- Any file outside the packet's owned paths is listed as a deviation under no-touch confirmation —
  never folded in silently.
- Screenshots and videos cannot be attached by an agent: state what evidence is missing so the human
  can add it.

## 3. Packet paperwork ships with the packet

Before the PR, update `docs/packets/<PACKET-ID>.md` (verification record, gate results, Definition of
done ticks) and the packet's row in `PACKETS.md`, matching what earlier packets do. Keep the reply's
own summary short: what shipped, which commands verified it, what is still open.

## 4. Scratch files stay out of the tree

Shell output on this machine is often swallowed by the terminal, so the reliable move is
`… > /tmp/<name>.txt` and read it back. Doing that is fine; **where it lands is a repo-shape rule**
(D-773), and a plan that keeps its greps in `docs/` looks like documentation and is not.

1. Command output, greps, diffs and probes are written to `/tmp/<packet-or-wave>-<what>.txt` — never
   into `docs/`, never into the repo root, never into a packet's owned paths.
2. Nothing under `docs/` is produced by a shell redirect, ever. A document is written; a probe is
   captured.
3. A `/tmp` file may be **quoted** in a PR — the excerpt, not the path as if it were a deliverable — and
   the quote names the command that produced it.
4. A file whose only reader was the agent is a **deviation** on the next PR that touches it: list it
   under no-touch confirmation and delete it in the follow-up packet. Do not fold it into the diff that
   finds it.

This is agent operation, not canon: `docs/context/08_AGENT_WORKFLOW.md` already governs the workflow
(08:199-223) and stays unedited. **Falsifier:** a PR diff that adds `tmp/`, a `.log`, a `notes.md`, or a
`docs/**/*.txt` capture — the rule was read and ignored.
