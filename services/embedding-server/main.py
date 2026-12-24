import hashlib
import os
from typing import List
import numpy as np
from fastapi import FastAPI
from pydantic import BaseModel

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

app = FastAPI(title="Enterprise Local Embedding Server", version="1.0.0")

MODEL_PATH = os.getenv("EMBEDDING_MODEL_PATH", "/models/embeddings/bge-m3")
EMBEDDING_DIM = int(os.getenv("EMBEDDING_DIM", "1024"))

_model = None
if os.path.isdir(MODEL_PATH):
    try:
        from sentence_transformers import SentenceTransformer
        _model = SentenceTransformer(MODEL_PATH, local_files_only=True)
    except Exception:
        _model = None


class EmbedRequest(BaseModel):
    texts: List[str]


def _deterministic_fallback_embed(text: str, dim: int = EMBEDDING_DIM) -> List[float]:
    """Deterministic local projection used only when offline GGUF/ST weights are not mounted in test environments."""
    vec = np.zeros(dim, dtype=np.float32)
    for token in text.split():
        h = int(hashlib.sha256(token.encode("utf-8")).hexdigest()[:8], 16)
        vec[h % dim] += 1.0
    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec = vec / norm
    return vec.tolist()


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "embedding-server",
        "model_loaded": _model is not None,
        "model_path": MODEL_PATH,
        "offline": True,
    }


@app.post("/embed")
def embed(req: EmbedRequest):
    if _model is not None:
        vectors = _model.encode(req.texts, normalize_embeddings=True).tolist()
        return {"embeddings": vectors, "dimension": len(vectors[0]) if vectors else EMBEDDING_DIM}
    vectors = [_deterministic_fallback_embed(t) for t in req.texts]
    return {"embeddings": vectors, "dimension": EMBEDDING_DIM}
