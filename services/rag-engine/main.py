import os
from typing import Dict, List, Optional
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from qdrant_client import QdrantClient
from qdrant_client.models import FieldCondition, Filter, MatchAny, MatchValue
from pipeline import bm25_rescore, expand_persian_query, normalize_persian, validate_citations

app = FastAPI(title="Enterprise Persian RAG Engine", version="1.0.0")

QDRANT_URL = os.getenv("QDRANT_URL", "http://qdrant:6333")
QDRANT_COLLECTION = os.getenv("QDRANT_COLLECTION", "enterprise_docs")
EMBEDDING_URL = os.getenv("EMBEDDING_SERVER_URL", "http://embedding-server:8002")
LLM_URL = os.getenv("LLM_SERVER_URL", "http://llm-server:8003")


class ScopeFilter(BaseModel):
    organization_id: str
    allowed_classifications: List[str]
    allowed_application_codes: List[str]
    public_only: bool = False


class RagQueryRequest(BaseModel):
    query: str
    application_code: str = "GLOBAL"
    scope_filter: ScopeFilter
    rag_config: Optional[Dict] = None


@app.get("/health")
def health():
    return {"status": "ok", "service": "rag-engine"}


def build_qdrant_auth_filter(scope: ScopeFilter) -> Filter:
    if not scope.organization_id or not scope.organization_id.strip():
        raise HTTPException(
            status_code=400,
            detail="organization_id is required for tenant-isolated Qdrant retrieval",
        )
    must_conditions = [
        FieldCondition(key="organization_id", match=MatchValue(value=scope.organization_id.strip())),
        FieldCondition(key="classification", match=MatchAny(any=scope.allowed_classifications)),
        FieldCondition(key="application_code", match=MatchAny(any=scope.allowed_application_codes)),
    ]
    if scope.public_only:
        must_conditions.append(FieldCondition(key="is_public", match=MatchValue(value=True)))
    return Filter(must=must_conditions)


@app.post("/query")
async def query_rag(req: RagQueryRequest):
    cfg = req.rag_config or {}
    top_k = int(cfg.get("topK", 6))
    dense_w = float(cfg.get("denseWeight", 0.65))
    bm25_w = float(cfg.get("bm25Weight", 0.35))
    min_score = float(cfg.get("minScoreThreshold", 0.25))

    expanded_query = expand_persian_query(req.query) if cfg.get("persianNormalization", True) else req.query

    async with httpx.AsyncClient(timeout=30.0) as client:
        emb_resp = await client.post(f"{EMBEDDING_URL}/embed", json={"texts": [expanded_query]})
        emb_resp.raise_for_status()
        query_vec = emb_resp.json()["embeddings"][0]

    qdrant = QdrantClient(url=QDRANT_URL)
    auth_filter = build_qdrant_auth_filter(req.scope_filter)

    try:
        hits = qdrant.search(
            collection_name=QDRANT_COLLECTION,
            query_vector=query_vec,
            query_filter=auth_filter,
            limit=top_k * 2,
        )
    except Exception:
        hits = []

    candidates = []
    for h in hits:
        payload = h.payload or {}
        candidates.append({
            "document_id": payload.get("document_id", ""),
            "title": payload.get("title", ""),
            "version": payload.get("version", 1),
            "page": payload.get("page", 1),
            "section": payload.get("section", ""),
            "text": payload.get("text", ""),
            "dense_score": float(h.score),
        })

    rescored = bm25_rescore(expanded_query, candidates)
    for c in rescored:
        c["combined_score"] = dense_w * c["dense_score"] + bm25_w * c["bm25_score"]
    rescored.sort(key=lambda x: x["combined_score"], reverse=True)
    top_chunks = rescored[:top_k]

    citations = validate_citations(top_chunks, min_score=min_score)
    if not citations:
        return {
            "answer": "اطلاعات کافی و معتبری در اسناد مجاز برای پاسخ به این پرسش یافت نشد.",
            "citations": [],
        }

    context_text = "\n\n".join(
        f"[{c['title']} - صفحه {c['page']}]: {c['text']}" for c in top_chunks
    )
    system_prompt = (
        "شما دستیار هوش مصنوعی سازمانی هستید. فقط بر اساس متن اسناد ارائه‌شده به زبان فارسی دقیق و مستند پاسخ دهید. "
        "هرگز منبع یا نشانی اینترنتی جعلی نسازید."
    )
    user_prompt = f"اسناد مجاز:\n{context_text}\n\nپرسش کاربر: {normalize_persian(req.query)}"

    async with httpx.AsyncClient(timeout=60.0) as client:
        llm_resp = await client.post(
            f"{LLM_URL}/generate",
            json={
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.15,
            },
        )
        llm_resp.raise_for_status()
        answer = llm_resp.json()["text"]

    return {"answer": answer, "citations": citations}
