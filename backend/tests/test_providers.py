import json

import httpx
import pytest

from app.models.entities import Provider
from app.providers.anthropic_client import AnthropicAdapter
from app.providers.base import ChatMessageInput, ProviderError
from app.providers.openai_compat import OpenAICompatibleAdapter
from app.providers.registry import check_judge_bias_warning, resolve_model_ref


async def test_openai_list_models_and_capabilities() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/models"
        assert request.headers["Authorization"] == "Bearer sk-test"
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "gpt-4o"},
                    {"id": "text-embedding-3-small"},
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = OpenAICompatibleAdapter(
            base_url="https://api.openai.com/v1",
            api_key="sk-test",
            client=client,
        )
        models = await adapter.list_models()

    assert [m.id for m in models] == ["gpt-4o", "text-embedding-3-small"]
    assert models[0].capabilities == ["chat", "judge"]
    assert models[1].capabilities == ["embedding"]


async def test_ollama_falls_back_to_api_tags() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/models":
            return httpx.Response(404)
        if request.url.path == "/api/tags":
            return httpx.Response(
                200,
                json={
                    "models": [
                        {"name": "llama3.3:70b"},
                        {"name": "nomic-embed-text:latest"},
                    ]
                },
            )
        return httpx.Response(500)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = OpenAICompatibleAdapter(
            base_url="http://localhost:11434",
            is_ollama=True,
            client=client,
        )
        models = await adapter.list_models()

    assert [m.id for m in models] == ["llama3.3:70b", "nomic-embed-text:latest"]
    assert models[1].capabilities == ["embedding"]


async def test_openai_embed_and_chat_complete_and_stream() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/embeddings":
            return httpx.Response(
                200,
                json={
                    "data": [
                        {"index": 1, "embedding": [0.3, 0.4]},
                        {"index": 0, "embedding": [0.1, 0.2]},
                    ]
                },
            )
        if request.url.path == "/v1/chat/completions":
            body = json.loads(request.content.decode("utf-8"))
            if body.get("stream"):
                sse = (
                    b'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'
                    b'data: {"choices":[{"delta":{"content":"world [1]"}}]}\n\n'
                    b"data: [DONE]\n\n"
                )
                return httpx.Response(200, content=sse)
            return httpx.Response(
                200,
                json={
                    "model": "gpt-4o",
                    "choices": [{"message": {"content": "Answer [1]"}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                },
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = OpenAICompatibleAdapter(
            base_url="https://api.openai.com/v1",
            api_key="sk-test",
            client=client,
        )
        vecs = await adapter.embed(["first", "second"], model="text-embedding-3-small")
        assert vecs == [[0.1, 0.2], [0.3, 0.4]]

        comp = await adapter.chat_complete(
            [ChatMessageInput(role="user", content="Hi")],
            model="gpt-4o",
        )
        assert comp.content == "Answer [1]"
        assert comp.total_tokens == 15

        tokens: list[str] = []
        async for chunk in adapter.chat_stream(
            [ChatMessageInput(role="user", content="Hi")],
            model="gpt-4o",
        ):
            tokens.append(chunk)
        assert "".join(tokens) == "Hello world [1]"


async def test_anthropic_adapter_chat_and_stream() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-api-key"] == "sk-ant-123"
        if request.url.path == "/v1/models":
            return httpx.Response(
                200,
                json={"data": [{"id": "claude-3-7-sonnet", "display_name": "Claude 3.7 Sonnet"}]},
            )
        if request.url.path == "/v1/messages":
            body = json.loads(request.content.decode("utf-8"))
            assert body["system"] == "Be grounded."
            if body.get("stream"):
                sse = (
                    b'data: {"type":"content_block_delta","delta":{"text":"Cited "}}\n\n'
                    b'data: {"type":"content_block_delta","delta":{"text":"[1]"}}\n\n'
                )
                return httpx.Response(200, content=sse)
            return httpx.Response(
                200,
                json={
                    "model": "claude-3-7-sonnet",
                    "content": [{"type": "text", "text": "Grounded answer"}],
                    "usage": {"input_tokens": 12, "output_tokens": 8},
                },
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = AnthropicAdapter(
            base_url="https://api.anthropic.com",
            api_key="sk-ant-123",
            client=client,
        )
        models = await adapter.list_models()
        assert models[0].id == "claude-3-7-sonnet"

        msgs = [
            ChatMessageInput(role="system", content="Be grounded."),
            ChatMessageInput(role="user", content="Summarize"),
        ]
        res = await adapter.chat_complete(msgs, model="claude-3-7-sonnet")
        assert res.content == "Grounded answer"
        assert res.total_tokens == 20

        streamed: list[str] = []
        async for tok in adapter.chat_stream(msgs, model="claude-3-7-sonnet"):
            streamed.append(tok)
        assert "".join(streamed) == "Cited [1]"

        with pytest.raises(NotImplementedError):
            await adapter.embed(["hello"], model="claude-3-7-sonnet")


def test_registry_model_ref_and_bias_warning() -> None:
    providers = [
        Provider(
            id="prov-1",
            name="OpenAI",
            type="openai",
            base_url="https://api.openai.com/v1",
            api_key_encrypted="",
            api_key_masked="sk-...1234",
            status="connected",
            models=[],
        )
    ]
    prov, model_id = resolve_model_ref(providers, "openai/gpt-4o")
    assert prov.id == "prov-1"
    assert model_id == "gpt-4o"

    with pytest.raises(ProviderError):
        resolve_model_ref(providers, "anthropic/claude-3-7-sonnet")

    local_prov, local_model = resolve_model_ref([], "local/grounded-local-384")
    assert local_prov.type == "local"
    assert local_model == "grounded-local-384"

    assert check_judge_bias_warning("openai/gpt-4o", "openai/gpt-4o-mini") is not None
    assert check_judge_bias_warning("openai/gpt-4o", "anthropic/claude-3-7-sonnet") is None


async def test_local_builtin_embeddings_and_whisper_filtering() -> None:
    from app.providers.registry import build_adapter

    adapter = build_adapter("local", "local://builtin")
    vecs = await adapter.embed(
        ["GPU memory bandwidth and tensor cores", "GPU memory bandwidth"],
        model="grounded-local-384",
    )
    assert len(vecs) == 2
    assert len(vecs[0]) == 384

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "llama-3.3-70b-versatile"},
                    {"id": "whisper-large-v3"},
                    {"id": "playai-tts"},
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        groq = OpenAICompatibleAdapter(
            base_url="https://api.groq.com/openai/v1",
            api_key="gsk-test",
            client=client,
        )
        models = await groq.list_models()

    assert [m.id for m in models] == ["llama-3.3-70b-versatile"]
