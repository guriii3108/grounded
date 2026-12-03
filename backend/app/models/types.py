from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import JSON, Text
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator, TypeEngine

JSONVariant: TypeEngine[Any] = JSON().with_variant(JSONB(), "postgresql")
TSVectorVariant: TypeEngine[str] = Text().with_variant(TSVECTOR(), "postgresql")


class EmbeddingVector(TypeDecorator[list[float]]):
    """Portable vector column: pgvector on Postgres, JSON array on SQLite tests."""

    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> TypeEngine[Any]:
        if dialect.name == "postgresql":
            return dialect.type_descriptor(Vector())
        return dialect.type_descriptor(JSON())

    def process_bind_param(
        self, value: list[float] | None, dialect: Dialect
    ) -> list[float] | None:
        return value

    def process_result_value(
        self, value: Any, dialect: Dialect
    ) -> list[float] | None:
        if value is None:
            return None
        return [float(x) for x in value]
