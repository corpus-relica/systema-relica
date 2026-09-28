"""What the user is looking at right now, as context for the model.

The header opens the user's message each turn (`NOUSAgent.run(context=...)`),
not the system prompt: it changes every turn, and the system prompt is cached,
so it has to stay the same bytes.

**#989's shape, reversed deliberately.** #989 kept the header to about
fifty tokens — selection always on, bulk contents never injected, an agent that
wanted them could ask (`get_environment_facts`). The reasoning was that
environments routinely hold hundreds of facts and pasting them into every turn
would crowd out the reasoning they support.

That was right while the environment was the *user's view*. It is wrong now
that the environment is the agent's **working memory** (ADR-027): a working
memory it has to make a tool call to read is not one, and the tool call is a
round trip on every turn that needs to know what is loaded — which, for a graph
assistant, is most of them.

**And #995's first shape, revised.** #995 sent the full contents once, on the
first turn, and literal diffs after. That asked the model to replay every
change since the baseline to know what was loaded, which models do unreliably
over a long conversation. Now:

  * **The current contents, every turn**, up to `MAX_INLINE_FACTS`. Earlier
    turns' copies are cut to one line by the shortening hook, so only the
    latest is in view, and with caching the re-send is cheap.
  * **Above the cutoff, a count** and a pointer to `get_environment_facts`.
  * **A short diff from the second turn on**, for attribution only: rows are
    listed only when the contents are not.

Attribution is load-bearing rather than decorative: the agent must not report
its own loads back as though the user had made them, and it can only avoid that
if the difference reaches it.
"""

from typing import Any, Optional

# Above this many facts the environment is not written out in full. About 25k
# tokens of rendered facts: small enough to re-send every turn at little cost,
# large enough for any working set a person assembles by hand. A cone load is
# the usual way past it, and past it the model is better served by reading on
# demand than by carrying the whole of it in every call.
MAX_INLINE_FACTS = 300


class TurnContext:
    """Per-user conversational state that is not the message history.

    Holds the checkpoint marking where the user's previous turn ended, which is
    what makes "since your last message" mean anything. Kept next to the
    tracker rather than inside it: the tracker records the environment's whole
    history, and where a given conversation last looked is not its business.
    """

    def __init__(self, tracker):
        self.tracker = tracker
        self._marker = tracker.checkpoint()
        # Whether this conversation has had a turn yet. On the first there is
        # no "since the user's last message" to report. One TurnContext per
        # user per process; a NOUS restart drops it along with the conversation
        # (MemorySaver is deliberately non-durable, #989).
        self._started = False

    def header(self, scope: Optional[Any] = None) -> str:
        """The environment header for this turn, advancing the checkpoint.

        **The current contents, every turn**, rather than a baseline once and
        diffs after. A model has no memory between calls: from diffs it has to
        replay every change since the baseline to know what is loaded, which
        is exactly where it goes wrong — a removal ten messages back, a fact
        added, removed and added again. Shown the current contents, it just
        reads them. The shortening hook (`results.shrink_hook`) cuts earlier
        turns' copies to one line, so only the latest is ever in view.

        The diff stays, shorter, because attribution does not come from a
        snapshot: the agent must not report its own loads as the user's.
        """
        diff = self.tracker.diff_since(self._marker)
        # Advance only after reading: everything up to here has now been
        # reported, and reporting it twice would have the agent announce the
        # same cone load on every subsequent turn.
        self._marker = self.tracker.checkpoint()
        total = len(self.tracker.facts)
        show_contents = total <= MAX_INLINE_FACTS

        lines = ["# Right now"]

        if self.tracker.selected_entity_uid:
            lines.append(
                f"Selected entity: {self.tracker.selected_entity_uid} "
                f"(this is what \"this\" refers to)"
            )
        else:
            lines.append("Selected entity: none")

        if self.tracker.selected_fact_uid:
            lines.append(f"Selected fact: {self.tracker.selected_fact_uid}")

        # Stated on every turn even though the contents and the diff both imply
        # it. "Nothing changed" and "nothing is loaded" are very different
        # states, and the diff says nothing at all about size when it is empty.
        lines.append(f"Environment: {len(self.tracker.facts)} facts loaded")

        if scope is not None:
            visible = getattr(scope, "visible_collections", None) or []
            lines.append(f"Collections you can see: {len(visible)}")

        if self._started:
            lines.append("")
            lines.append("## What changed since the user's last message")
            # Always stated, even when nothing moved. Silence would leave the
            # agent to guess whether it simply was not told, and "did anything
            # change?" is a question users ask directly. Rows are listed only
            # when the contents below are not: otherwise they are a second copy.
            lines.append(diff.render(enumerate_facts=not show_contents))
        self._started = True

        lines.append("")
        # "As of this message": the agent's own loads during the turn land in
        # the next message's copy, and the tool results say what they changed.
        lines.append("## Your working memory (as of this message)")
        if show_contents:
            lines.append(self.tracker.render_contents())
        else:
            lines.append(
                f"{total} facts are loaded, too many to list here. Call "
                f"get_environment_facts to read them, or suggest unloading "
                f"what is no longer needed."
            )

        return "\n".join(lines)
