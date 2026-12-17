"""The embedder behind `nous.ai/embed` (#962).

What callers rely on: one unit-length vector per text, in the texts' order,
whatever order and batching the provider uses; over-long texts cut and
reported rather than failing the batch; and failures that say which kind they
are, so Archivist can tell "no key" from "try later".
"""

import math
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from src.services import embedder as embedder_module
from src.services.embedder import (
    EmbedError,
    MAX_CHARS_PER_TEXT,
    OpenAIEmbedder,
    batches,
    build_embedder,
    normalize,
    prepare,
)


def fake_client(make_vector=lambda text: [3.0, 4.0], reverse=False):
    """An AsyncOpenAI stand-in that answers each call, optionally out of order."""
    calls = []

    async def create(model, input, dimensions):
        calls.append(list(input))
        data = [
            SimpleNamespace(index=i, embedding=make_vector(text))
            for i, text in enumerate(input)
        ]
        if reverse:
            data.reverse()
        return SimpleNamespace(data=data)

    client = SimpleNamespace(embeddings=SimpleNamespace(create=AsyncMock(side_effect=create)))
    return client, calls


@pytest.mark.asyncio
async def test_normalizes_every_vector_to_unit_length():
    client, _ = fake_client()
    e = OpenAIEmbedder("k", "text-embedding-3-large", 2, client=client)
    vectors, truncated = await e.embed(["car", "automobile"])
    assert vectors == [[0.6, 0.8], [0.6, 0.8]]
    assert truncated == []


@pytest.mark.asyncio
async def test_keeps_the_texts_order_when_the_provider_answers_out_of_order():
    client, _ = fake_client(make_vector=lambda text: [float(len(text)), 1.0], reverse=True)
    e = OpenAIEmbedder("k", "m", 2, client=client)
    vectors, _ = await e.embed(["a", "bbb"])
    assert vectors[0] == normalize([1.0, 1.0])
    assert vectors[1] == normalize([3.0, 1.0])


@pytest.mark.asyncio
async def test_splits_large_requests_and_reassembles_them(monkeypatch):
    monkeypatch.setattr(embedder_module, "MAX_INPUTS_PER_CALL", 2)
    client, calls = fake_client(make_vector=lambda text: [float(text), 1.0])
    e = OpenAIEmbedder("k", "m", 2, client=client)
    vectors, _ = await e.embed(["1", "2", "3", "4", "5"])
    assert calls == [["1", "2"], ["3", "4"], ["5"]]
    assert vectors == [normalize([float(n), 1.0]) for n in range(1, 6)]


def test_batches_stay_under_the_character_budget(monkeypatch):
    monkeypatch.setattr(embedder_module, "MAX_CHARS_PER_CALL", 10)
    groups = batches(["aaaa", "bbbb", "cccc", "dddddddddddd"])
    assert [g for _, g in groups] == [["aaaa", "bbbb"], ["cccc"], ["dddddddddddd"]]
    assert [s for s, _ in groups] == [0, 2, 3]


@pytest.mark.asyncio
async def test_cuts_an_over_long_text_and_reports_it():
    client, calls = fake_client()
    e = OpenAIEmbedder("k", "m", 2, client=client)
    long = "x" * (MAX_CHARS_PER_TEXT + 500)
    _, truncated = await e.embed(["car", long])
    assert truncated == [1]
    assert len(calls[0][1]) == MAX_CHARS_PER_TEXT


def test_refuses_an_empty_text_as_invalid():
    with pytest.raises(EmbedError) as caught:
        prepare(["car", "   "])
    assert caught.value.code == "invalid"


@pytest.mark.asyncio
async def test_a_provider_failure_is_a_provider_error():
    client = SimpleNamespace(
        embeddings=SimpleNamespace(create=AsyncMock(side_effect=TimeoutError("slow")))
    )
    e = OpenAIEmbedder("k", "m", 2, client=client)
    with pytest.raises(EmbedError) as caught:
        await e.embed(["car"])
    assert caught.value.code == "provider_error"


def test_names_the_model_with_provider_and_dimension():
    client, _ = fake_client()
    e = OpenAIEmbedder("k", "text-embedding-3-large", 1536, client=client)
    assert e.model_id == "openai/text-embedding-3-large@1536"


def test_without_a_key_it_is_not_configured(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr(embedder_module.config, "EMBED_PROVIDER", "openai")
    with pytest.raises(EmbedError) as caught:
        build_embedder()
    assert caught.value.code == "not_configured"


def test_an_unknown_provider_is_not_configured(monkeypatch):
    monkeypatch.setattr(embedder_module.config, "EMBED_PROVIDER", "nobody")
    with pytest.raises(EmbedError) as caught:
        build_embedder()
    assert caught.value.code == "not_configured"


def test_a_zero_vector_is_a_provider_error():
    with pytest.raises(EmbedError) as caught:
        normalize([0.0, 0.0])
    assert caught.value.code == "provider_error"


def test_normalized_vectors_have_unit_norm():
    v = normalize([0.1, -2.5, 7.0, 0.003])
    assert math.isclose(math.sqrt(sum(x * x for x in v)), 1.0, abs_tol=1e-7)
