import hashlib
import importlib.util
import math
import re
from functools import lru_cache
from typing import Any

LOCAL_EMBED_DIM = 384
LOCAL_EMBED_MODEL_ID = "grounded-local-384"
LOCAL_NEURAL_MODEL_ID = "bge-small-en-v1.5"
LOCAL_NEURAL_HF_NAME = "BAAI/bge-small-en-v1.5"


def has_fastembed() -> bool:
    """Return True when the optional `fastembed` ONNX package is installed."""
    return importlib.util.find_spec("fastembed") is not None


@lru_cache(maxsize=1)
def _load_fastembed_model() -> Any:
    from fastembed import TextEmbedding  # type: ignore[import-not-found]

    return TextEmbedding(model_name=LOCAL_NEURAL_HF_NAME)


def embed_texts_local(
    texts: list[str],
    dim: int = LOCAL_EMBED_DIM,
    model_id: str = LOCAL_EMBED_MODEL_ID,
) -> list[list[float]]:
    """Generate deterministic L2-normalized dense embeddings locally.

    Uses optional ONNX neural embeddings (`fastembed`) when `bge-small-en-v1.5`
    is selected and installed; otherwise falls back to zero-dependency feature hashing.
    """
    if model_id == LOCAL_NEURAL_MODEL_ID and has_fastembed():
        embedder = _load_fastembed_model()
        return [[round(float(x), 6) for x in vec] for vec in embedder.embed(texts)]

    vectors: list[list[float]] = []
    for text in texts:
        vec = [0.0] * dim
        tokens = re.findall(r"[a-z0-9]+", text.lower())

        features: list[tuple[str, float]] = []
        for i, tok in enumerate(tokens):
            features.append((f"w:{tok}", 1.5))
            if i + 1 < len(tokens):
                features.append((f"bg:{tok}_{tokens[i + 1]}", 1.2))
            if len(tok) >= 3:
                for n in (3, 4, 5):
                    if len(tok) >= n:
                        for j in range(len(tok) - n + 1):
                            features.append((f"c{n}:{tok[j : j + n]}", 0.5))

        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            raw_int = int.from_bytes(digest, "little", signed=False)
            bucket = raw_int % dim
            sign = 1.0 if ((raw_int >> 63) & 1) == 0 else -1.0
            vec[bucket] += sign * weight

        norm = math.sqrt(sum(v * v for v in vec))
        if norm > 0.0:
            vec = [round(v / norm, 6) for v in vec]
        vectors.append(vec)
    return vectors
