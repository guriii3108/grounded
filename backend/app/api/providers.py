import uuid
from typing import Annotated, Any, cast

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import encrypt_secret, mask_secret
from app.models.entities import ModelRoleSetting, Provider
from app.providers.base import DiscoveredModel
from app.providers.registry import (
    adapter_from_model,
    build_adapter,
    check_judge_bias_warning,
)
from app.schemas.providers import (
    CapabilityLiteral,
    ModelRolesSchema,
    ModelRolesUpdateRequest,
    ProviderCreateRequest,
    ProviderModelSchema,
    ProviderProbeRequest,
    ProviderProbeResponse,
    ProviderResponse,
    ProviderStatusLiteral,
    ProviderTestResponse,
    ProviderTypeLiteral,
)

router = APIRouter(tags=["providers"])

DEFAULT_ROLES = {
    "chat": "openai/gpt-4o",
    "embedding": "local/grounded-local-384",
    "judge": "anthropic/claude-3-7-sonnet",
}


def _serialize_models(models: list[DiscoveredModel]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for m in models:
        item: dict[str, Any] = {
            "id": m.id,
            "name": m.name,
            "capabilities": list(m.capabilities),
        }
        if m.context_window is not None:
            item["contextWindow"] = m.context_window
        result.append(item)
    return result


def _merge_models(
    primary: list[dict[str, Any]],
    extra: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Merge discovered and manually registered models by unique model id."""
    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in [*primary, *extra]:
        mid = str(item.get("id") or "").strip()
        if not mid or mid in seen:
            continue
        seen.add(mid)
        merged.append(dict(item))
    return merged


def _to_model_schemas(raw_models: list[dict[str, Any]]) -> list[ProviderModelSchema]:
    schemas: list[ProviderModelSchema] = []
    for item in raw_models:
        caps = cast(list[CapabilityLiteral], item.get("capabilities") or ["chat"])
        schemas.append(
            ProviderModelSchema(
                id=str(item["id"]),
                name=str(item.get("name") or item["id"]),
                capabilities=caps,
                context_window=item.get("contextWindow"),
            )
        )
    return schemas


def _to_provider_response(provider: Provider) -> ProviderResponse:
    models = _to_model_schemas(provider.models)
    return ProviderResponse(
        id=provider.id,
        name=provider.name,
        type=cast(ProviderTypeLiteral, provider.type),
        base_url=provider.base_url,
        api_key_masked=provider.api_key_masked,
        status=cast(ProviderStatusLiteral, provider.status),
        latency_ms=provider.latency_ms,
        models_count=len(models),
        models=models,
    )


@router.get("/providers", response_model=list[ProviderResponse], response_model_by_alias=True)
async def list_providers(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ProviderResponse]:
    """List all configured providers without ever exposing encrypted or raw API keys."""
    rows = (await db.execute(select(Provider).order_by(Provider.created_at.asc()))).scalars().all()
    return [_to_provider_response(row) for row in rows]


@router.post("/providers/probe", response_model=ProviderProbeResponse, response_model_by_alias=True)
async def probe_provider(payload: ProviderProbeRequest) -> ProviderProbeResponse:
    """Test an unsaved provider endpoint and discover available models."""
    adapter = build_adapter(
        provider_type=payload.type,
        base_url=payload.base_url,
        api_key=payload.api_key,
    )
    result = await adapter.test_connection()
    models = _to_model_schemas(_serialize_models(result.models))
    return ProviderProbeResponse(
        success=result.success,
        latency_ms=result.latency_ms,
        models=models,
        error=result.error,
    )


@router.post(
    "/providers",
    response_model=ProviderResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def create_provider(
    payload: ProviderCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ProviderResponse:
    """Create a provider with Fernet-encrypted credentials and optional model discovery."""
    raw_key = payload.api_key.strip()
    encrypted_key = encrypt_secret(raw_key, settings.encryption_key) if raw_key else ""
    masked_key = mask_secret(raw_key)

    models_data: list[dict[str, Any]] = []
    if payload.models:
        models_data = [
            m.model_dump(by_alias=True, exclude_none=True) for m in payload.models
        ]

    status_value: ProviderStatusLiteral = "untested"
    latency_ms: int | None = None

    if payload.auto_discover:
        adapter = build_adapter(
            provider_type=payload.type,
            base_url=payload.base_url,
            api_key=raw_key,
        )
        test_res = await adapter.test_connection()
        latency_ms = test_res.latency_ms
        if test_res.success:
            status_value = "connected"
            if test_res.models:
                models_data = _merge_models(_serialize_models(test_res.models), models_data)
        else:
            status_value = "error" if raw_key or payload.type == "ollama" else "untested"

    provider = Provider(
        id=f"prov-{uuid.uuid4().hex[:12]}",
        name=payload.name.strip(),
        type=payload.type,
        base_url=payload.base_url.strip().rstrip("/"),
        api_key_encrypted=encrypted_key,
        api_key_masked=masked_key,
        status=status_value,
        latency_ms=latency_ms,
        models=models_data,
    )
    db.add(provider)
    await db.commit()
    await db.refresh(provider)
    return _to_provider_response(provider)


@router.post(
    "/providers/{provider_id}/test",
    response_model=ProviderTestResponse,
    response_model_by_alias=True,
)
async def test_provider(
    provider_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ProviderTestResponse:
    """Test an existing provider connection and refresh discovered models."""
    provider = await db.get(Provider, provider_id)
    if provider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    adapter = adapter_from_model(provider, settings.encryption_key)
    result = await adapter.test_connection()

    provider.latency_ms = result.latency_ms
    provider.status = "connected" if result.success else "error"
    if result.success and result.models:
        provider.models = _merge_models(
            _serialize_models(result.models),
            list(provider.models or []),
        )

    await db.commit()
    await db.refresh(provider)

    models = _to_model_schemas(provider.models)
    return ProviderTestResponse(
        success=result.success,
        latency_ms=result.latency_ms,
        status=cast(ProviderStatusLiteral, provider.status),
        models_count=len(models),
        models=models,
        error=result.error,
    )


@router.delete("/providers/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_provider(
    provider_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Delete a configured provider."""
    provider = await db.get(Provider, provider_id)
    if provider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    await db.delete(provider)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/providers/{provider_id}/models",
    response_model=ProviderResponse,
    response_model_by_alias=True,
)
async def add_provider_model(
    provider_id: str,
    payload: ProviderModelSchema,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ProviderResponse:
    """Manually register or update a model on an existing provider."""
    provider = await db.get(Provider, provider_id)
    if provider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    existing = [dict(m) for m in (provider.models or []) if m.get("id") != payload.id]
    existing.append(payload.model_dump(by_alias=True, exclude_none=True))
    provider.models = existing
    await db.commit()
    await db.refresh(provider)
    return _to_provider_response(provider)


async def _load_roles_map(db: AsyncSession) -> dict[str, str]:
    rows = (await db.execute(select(ModelRoleSetting))).scalars().all()
    roles = dict(DEFAULT_ROLES)
    for row in rows:
        roles[row.role] = row.model_ref
    return roles


@router.get("/settings/roles", response_model=ModelRolesSchema)
async def get_model_roles(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ModelRolesSchema:
    """Return global default model bindings for chat, embedding, and judge roles."""
    roles = await _load_roles_map(db)
    warning = check_judge_bias_warning(roles["chat"], roles["judge"])
    return ModelRolesSchema(
        chat=roles["chat"],
        embedding=roles["embedding"],
        judge=roles["judge"],
        warning=warning,
    )


@router.put("/settings/roles", response_model=ModelRolesSchema)
async def update_model_roles(
    payload: ModelRolesUpdateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ModelRolesSchema:
    """Update global model role bindings."""
    updates = {
        k: v
        for k, v in {
            "chat": payload.chat,
            "embedding": payload.embedding,
            "judge": payload.judge,
        }.items()
        if v is not None and v.strip()
    }
    for role_name, model_ref in updates.items():
        existing = await db.get(ModelRoleSetting, role_name)
        if existing is None:
            db.add(ModelRoleSetting(role=role_name, model_ref=model_ref.strip()))
        else:
            existing.model_ref = model_ref.strip()

    await db.commit()
    roles = await _load_roles_map(db)
    warning = check_judge_bias_warning(roles["chat"], roles["judge"])
    return ModelRolesSchema(
        chat=roles["chat"],
        embedding=roles["embedding"],
        judge=roles["judge"],
        warning=warning,
    )
