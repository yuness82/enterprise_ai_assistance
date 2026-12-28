import os
import uuid
import httpx
from fastapi import FastAPI
from pydantic import BaseModel
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams
from parser import extract_text_from_file, semantic_chunk_blocks

app = FastAPI(title="Enterprise Document Processing & OCR Worker", version="1.0.0")

QDRANT_URL = os.getenv("QDRANT_URL", "http://qdrant:6333")
QDRANT_COLLECTION = os.getenv("QDRANT_COLLECTION", "enterprise_docs")
EMBEDDING_URL = os.getenv("EMBEDDING_SERVER_URL", "http://embedding-server:8002")


class ProcessDocumentRequest(BaseModel):
    document_id: str
    organization_id: str
    title: str
    version: int
    file_path: str
    application_code: str
    classification: str
    is_public: bool


@app.get("/health")
def health():
    return {"status": "ok", "service": "document-worker"}


@app.post("/process")
async def process_document(req: ProcessDocumentRequest):
    if not req.organization_id or not req.organization_id.strip():
        raise ValueError("organization_id is required for tenant-isolated indexing")
    blocks = extract_text_from_file(req.file_path)
    chunks = semantic_chunk_blocks(blocks)
    if not chunks:
        return {"document_id": req.document_id, "chunks_indexed": 0}

    texts = [c["text"] for c in chunks]
    async with httpx.AsyncClient(timeout=60.0) as client:
        emb_resp = await client.post(f"{EMBEDDING_URL}/embed", json={"texts": texts})
        emb_resp.raise_for_status()
        vectors = emb_resp.json()["embeddings"]

    qdrant = QdrantClient(url=QDRANT_URL)
    collections = [c.name for c in qdrant.get_collections().collections]
    if QDRANT_COLLECTION not in collections:
        qdrant.create_collection(
            collection_name=QDRANT_COLLECTION,
            vectors_config=VectorParams(size=len(vectors[0]), distance=Distance.COSINE),
        )

    points = []
    for idx, (chunk, vec) in enumerate(zip(chunks, vectors)):
        points.append(
            PointStruct(
                id=str(uuid.uuid4()),
                vector=vec,
                payload={
                    "document_id": req.document_id,
                    "organization_id": req.organization_id.strip(),
                    "title": req.title,
                    "version": req.version,
                    "application_code": req.application_code,
                    "classification": req.classification,
                    "is_public": req.is_public,
                    "page": chunk.get("page", 1),
                    "section": chunk.get("section", ""),
                    "element_type": chunk.get("element_type") or chunk.get("content_type", "TEXT"),
                    "ocr_engine": chunk.get("ocr_engine"),
                    "ocr_confidence": chunk.get("ocr_confidence"),
                    "text": chunk["text"],
                    "chunk_index": idx,
                },
            )
        )
    qdrant.upsert(collection_name=QDRANT_COLLECTION, points=points)
    return {"document_id": req.document_id, "chunks_indexed": len(points)}
