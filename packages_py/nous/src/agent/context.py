"""What the user is looking at right now, as a few lines of prompt.

Hybrid by design, and the split is the whole point:

  * The **selection is always on**, because deixis is the core interaction.
    "What is this?" and "how does that relate?" are unanswerable without it,
    and a user who has to name what they are already pointing at is not really
    conversing with the graph.
  * The **bulk is never injected**, because environments routinely hold
    hundreds of facts and grow as the conversation goes on. Pasting them into
    every turn would crowd out the reasoning they are supposed to support. An
    agent that wants them can ask (`get_environment_facts`).

So the header stays around fifty tokens and says only what the agent could not
otherwise know: what is selected, how much is loaded, how wide the scope is,
and what moved since the user last spoke.
"""

from typing import Any, Optional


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

    def header(self, scope: Optional[Any] = None) -> str:
        """The environment header for this turn, advancing the checkpoint."""
        diff = self.tracker.diff_since(self._marker)
        # Advance only after reading: everything up to here has now been
        # reported, and reporting it twice would have the agent announce the
        # same cone load on every subsequent turn.
        self._marker = self.tracker.checkpoint()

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

        lines.append(f"Environment: {len(self.tracker.fact_uids)} facts loaded")

        if scope is not None:
            visible = getattr(scope, "visible_collections", None) or []
            lines.append(f"Collections you can see: {len(visible)}")

        # Always stated, even when nothing moved. Silence would leave the agent
        # to guess whether it simply was not told, and "did anything change?"
        # is a question users ask directly.
        lines.append(f"Since the user's last message: {diff.summary()}")

        return "\n".join(lines)
