"""
Texts → unit-length vectors (#962).

A pure function behind configuration: no database, no state, no idea what the
texts are. Provider, model and dimension come from `config` (`EMBED_*`), so a
switch (a local model, another API) changes this module and nothing that calls
it; the model id returned with every answer tells callers which rows to
re-embed after a switch.

Every vector is normalized here, whatever the provider: OpenAI already returns
unit length, but others (Qwen3 on DeepInfra, gemini-embedding-001) don't, and
one rule is cheaper than remembering which. See ctx
`961-embedding-model-selection/decision.md`.
"""

import logging
import math
import os
from typing import List, Optional, Protocol, Sequence, Tuple

from .. import config

logger = logging.getLogger(__name__)

# OpenAI refuses a single input over 8,191 tokens and fails the WHOLE request,
# so each text is cut first. A token is at least one character for any text
# we send, so a character cap is a safe stand-in for the token limit without a
# tokenizer.
MAX_CHARS_PER_TEXT = 8000
# Per provider request: OpenAI takes up to 2,048 inputs and 300k tokens.
# Characters again bound tokens from above.
MAX_INPUTS_PER_CALL = 2048
MAX_CHARS_PER_CALL = 300_000
# Vectors cross a JSON socket; 8 decimals keep the cosine exact to ~1e-8 and
# halve the reply.
DECIMALS = 8


class EmbedError(Exception):
    """A failure the caller can act on, with the contract's code:
    `not_configured`, `invalid` or `provider_error`."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Embedder(Protocol):
    model_id: str
    dimensions: int

    async def embed(
        self, texts: Sequence[str], input_type: str
    ) -> Tuple[List[List[float]], List[int]]:
        """Vectors in the order of `texts`, and the indices that were cut."""


def normalize(vector: Sequence[float]) -> List[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    if norm == 0:
        raise EmbedError("provider_error", "the provider returned a zero vector")
    return [round(x / norm, DECIMALS) for x in vector]


def prepare(texts: Sequence[str]) -> Tuple[List[str], List[int]]:
    """Cut over-long texts; refuse empty ones (the contract already does)."""
    out, truncated = [], []
    for i, text in enumerate(texts):
        if not isinstance(text, str) or not text.strip():
            raise EmbedError("invalid", f"text {i} is empty")
        if len(text) > MAX_CHARS_PER_TEXT:
            out.append(text[:MAX_CHARS_PER_TEXT])
            truncated.append(i)
        else:
            out.append(text)
    return out, truncated


def batches(texts: Sequence[str]) -> List[Tuple[int, List[str]]]:
    """(start index, texts) groups within the per-call input and size limits."""
    groups: List[Tuple[int, List[str]]] = []
    start, current, size = 0, [], 0
    for i, text in enumerate(texts):
        if current and (
            len(current) >= MAX_INPUTS_PER_CALL
            or size + len(text) > MAX_CHARS_PER_CALL
        ):
            groups.append((start, current))
            start, current, size = i, [], 0
        current.append(text)
        size += len(text)
    if current:
        groups.append((start, current))
    return groups


class OpenAIEmbedder:
    """OpenAI's embeddings API, asked for `dimensions` directly (Matryoshka
    truncation server-side, verified equal to cutting by hand in #961). OpenAI
    has no query/document modes, so `input_type` is ignored."""

    provider = "openai"

    def __init__(self, api_key: str, model: str, dimensions: int, client=None):
        import openai

        self.model = model
        self.dimensions = dimensions
        self.model_id = f"{self.provider}/{model}@{dimensions}"
        self.client = client or openai.AsyncOpenAI(
            api_key=api_key,
            timeout=config.EMBED_TIMEOUT_SECONDS,
            max_retries=config.EMBED_MAX_RETRIES,
        )

    async def embed(
        self, texts: Sequence[str], input_type: str = "document"
    ) -> Tuple[List[List[float]], List[int]]:
        prepared, truncated = prepare(texts)
        vectors: List[Optional[List[float]]] = [None] * len(prepared)
        for start, group in batches(prepared):
            try:
                response = await self.client.embeddings.create(
                    model=self.model, input=group, dimensions=self.dimensions
                )
            except Exception as error:  # the SDK's errors share no useful base
                raise EmbedError(
                    "provider_error", f"{type(error).__name__}: {error}"
                ) from error
            for item in response.data:
                vectors[start + item.index] = normalize(item.embedding)
        if any(v is None for v in vectors):
            raise EmbedError("provider_error", "the provider answered fewer vectors than texts")
        return vectors, truncated  # type: ignore[return-value]


def build_embedder() -> Embedder:
    """The configured embedder, or EmbedError("not_configured")."""
    provider = config.EMBED_PROVIDER
    if provider == "openai":
        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            raise EmbedError("not_configured", "OPENAI_API_KEY is not set for NOUS")
        return OpenAIEmbedder(api_key, config.EMBED_MODEL, config.EMBED_DIMENSIONS)
    raise EmbedError("not_configured", f"unknown EMBED_PROVIDER {provider!r}")
