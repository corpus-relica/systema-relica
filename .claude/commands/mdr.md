# Claude MDR Creation Command

To create an MDR, tell me:

```
/mdr <topic>
```

I will then:
1. Search the codebase for relevant context about this topic
2. Ask you specific questions about the decision
3. Create a concise MDR based on your answers

The MDR will only contain:
- What you actually decided
- Why you decided it
- Any code/references that exist
- Trade-offs you explicitly mention

No speculation, no made-up alternatives, just documentation of actual decisions.

## Example

```
/mdr point-in-time representation
```

Then I'll ask:
- What decision did you make about this?
- Why this approach?
- What trade-offs did you accept?
- Any existing code that shows this?