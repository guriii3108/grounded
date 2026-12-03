"""Initial Grounded schema with pgvector and FTS support.

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-12-03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "providers",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("base_url", sa.String(length=512), nullable=False),
        sa.Column("api_key_encrypted", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "api_key_masked",
            sa.String(length=64),
            nullable=False,
            server_default="local-no-key",
        ),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="untested"),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column(
            "models",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "model_roles",
        sa.Column("role", sa.String(length=24), primary_key=True),
        sa.Column("model_ref", sa.String(length=256), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "collections",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("active_embedding_model", sa.String(length=256), nullable=False),
        sa.Column("documents_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("chunks_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_indexed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "collection_indexes",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "collection_id",
            sa.String(length=64),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("chunk_size", sa.Integer(), nullable=False, server_default="512"),
        sa.Column("chunk_overlap", sa.Integer(), nullable=False, server_default="64"),
        sa.Column("embedding_model", sa.String(length=256), nullable=False),
        sa.Column("dimension", sa.Integer(), nullable=False, server_default="1536"),
        sa.Column("doc_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("chunk_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_collection_indexes_collection_id", "collection_indexes", ["collection_id"])

    op.create_table(
        "documents",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "collection_id",
            sa.String(length=64),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=512), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("pages", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("chunks_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="queued"),
        sa.Column("progress_percent", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("storage_path", sa.String(length=1024), nullable=True),
        sa.Column("source_url", sa.String(length=1024), nullable=True),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_documents_collection_id", "documents", ["collection_id"])

    op.create_table(
        "chunks",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "index_id",
            sa.String(length=64),
            sa.ForeignKey("collection_indexes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "document_id",
            sa.String(length=64),
            sa.ForeignKey("documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("page", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("chunk_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("embedding", Vector(), nullable=True),
        sa.Column("tsv", postgresql.TSVECTOR(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_chunks_index_id", "chunks", ["index_id"])
    op.create_index("ix_chunks_document_id", "chunks", ["document_id"])
    op.create_index("ix_chunks_index_doc", "chunks", ["index_id", "document_id"])
    op.create_index("ix_chunks_tsv", "chunks", ["tsv"], postgresql_using="gin")

    op.create_table(
        "pipeline_configs",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("chunk_size", sa.Integer(), nullable=False, server_default="512"),
        sa.Column("chunk_overlap", sa.Integer(), nullable=False, server_default="64"),
        sa.Column("embedding_model", sa.String(length=256), nullable=False),
        sa.Column("retrieval_mode", sa.String(length=24), nullable=False, server_default="hybrid"),
        sa.Column("top_k", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("score_threshold", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("chat_model", sa.String(length=256), nullable=False),
        sa.Column("temperature", sa.Float(), nullable=False, server_default="0.1"),
        sa.Column(
            "system_prompt_template",
            sa.String(length=120),
            nullable=False,
            server_default="Grounded-Strict-v1",
        ),
        sa.Column("is_locked", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "conversations",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "collection_id",
            sa.String(length=64),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "title",
            sa.String(length=256),
            nullable=False,
            server_default="Grounded Chat",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_conversations_collection_id", "conversations", ["collection_id"])

    op.create_table(
        "messages",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "conversation_id",
            sa.String(length=64),
            sa.ForeignKey("conversations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("citations", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("retrieved_chunks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("tokens", sa.Integer(), nullable=True),
        sa.Column("is_not_found", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_messages_conversation_id", "messages", ["conversation_id"])

    op.create_table(
        "test_sets",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column(
            "collection_id",
            sa.String(length=64),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source", sa.String(length=24), nullable=False, server_default="manual"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_test_sets_collection_id", "test_sets", ["collection_id"])

    op.create_table(
        "test_cases",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "test_set_id",
            sa.String(length=64),
            sa.ForeignKey("test_sets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("expected_answer", sa.Text(), nullable=False),
        sa.Column("source_chunk_id", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("doc_name", sa.String(length=512), nullable=False, server_default=""),
        sa.Column("page", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("snippet", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_test_cases_test_set_id", "test_cases", ["test_set_id"])

    op.create_table(
        "eval_runs",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column(
            "collection_id",
            sa.String(length=64),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "test_set_id",
            sa.String(length=64),
            sa.ForeignKey("test_sets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "config_id",
            sa.String(length=64),
            sa.ForeignKey("pipeline_configs.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("config_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("judge_model", sa.String(length=256), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="queued"),
        sa.Column("progress_percent", sa.Integer(), nullable=True),
        sa.Column("recall_at_k", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("mrr", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("faithfulness", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("answer_relevance", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("p95_latency_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("token_cost_usd", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_eval_runs_collection_id", "eval_runs", ["collection_id"])
    op.create_index("ix_eval_runs_test_set_id", "eval_runs", ["test_set_id"])

    op.create_table(
        "eval_results",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "eval_run_id",
            sa.String(length=64),
            sa.ForeignKey("eval_runs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("question_id", sa.String(length=64), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("expected_answer", sa.Text(), nullable=False),
        sa.Column("retrieved_hit", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("faithfulness", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("relevance", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("latency_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("generated_answer", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "citations",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column(
            "retrieved_chunks",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("judge_reasoning", sa.Text(), nullable=False, server_default=""),
    )
    op.create_index("ix_eval_results_eval_run_id", "eval_results", ["eval_run_id"])

    op.create_table(
        "background_jobs",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("type", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=256), nullable=False),
        sa.Column("target", sa.String(length=256), nullable=False),
        sa.Column("progress", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="running"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("background_jobs")
    op.drop_index("ix_eval_results_eval_run_id", table_name="eval_results")
    op.drop_table("eval_results")
    op.drop_index("ix_eval_runs_test_set_id", table_name="eval_runs")
    op.drop_index("ix_eval_runs_collection_id", table_name="eval_runs")
    op.drop_table("eval_runs")
    op.drop_index("ix_test_cases_test_set_id", table_name="test_cases")
    op.drop_table("test_cases")
    op.drop_index("ix_test_sets_collection_id", table_name="test_sets")
    op.drop_table("test_sets")
    op.drop_index("ix_messages_conversation_id", table_name="messages")
    op.drop_table("messages")
    op.drop_index("ix_conversations_collection_id", table_name="conversations")
    op.drop_table("conversations")
    op.drop_table("pipeline_configs")
    op.drop_index("ix_chunks_tsv", table_name="chunks")
    op.drop_index("ix_chunks_index_doc", table_name="chunks")
    op.drop_index("ix_chunks_document_id", table_name="chunks")
    op.drop_index("ix_chunks_index_id", table_name="chunks")
    op.drop_table("chunks")
    op.drop_index("ix_documents_collection_id", table_name="documents")
    op.drop_table("documents")
    op.drop_index("ix_collection_indexes_collection_id", table_name="collection_indexes")
    op.drop_table("collection_indexes")
    op.drop_table("collections")
    op.drop_table("model_roles")
    op.drop_table("providers")
