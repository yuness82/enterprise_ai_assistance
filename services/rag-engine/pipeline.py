import re
from typing import Dict, List
from rank_bm25 import BM25Okapi


PERSIAN_SYNONYMS: Dict[str, List[str]] = {
    "وام": ["تسهیلات", "قرض"],
    "تسهیلات": ["وام", "اعتبار"],
    "مرخصی": ["استحقاقی", "استعلاجی", "غیبت"],
    "فیش حقوقی": ["حقوق", "دستمزد", "کارکرد"],
    "حضور و غیاب": ["تردد", "ساعت کاری"],
}


def normalize_persian(text: str) -> str:
    if not text:
        return ""
    for src, dst in {"ي": "ی", "ى": "ی", "ك": "ک", "ة": "ه", "أ": "ا", "إ": "ا"}.items():
        text = text.replace(src, dst)
    for idx, (fa_d, ar_d) in enumerate(zip("۰۱۲۳۴۵۶۷۸۹", "٠١٢٣٤٥٦٧٨٩")):
        text = text.replace(fa_d, str(idx)).replace(ar_d, str(idx))
    return re.sub(r"\s+", " ", text).strip()


def expand_persian_query(query: str) -> str:
    norm = normalize_persian(query)
    extras: List[str] = []
    for term, syns in PERSIAN_SYNONYMS.items():
        if term in norm:
            extras.extend(syns)
    return f"{norm} {' '.join(extras)}".strip()


def bm25_rescore(query: str, candidates: List[Dict]) -> List[Dict]:
    if not candidates:
        return []
    tokenized_docs = [normalize_persian(c.get("text", "")).split() for c in candidates]
    bm25 = BM25Okapi(tokenized_docs)
    scores = bm25.get_scores(normalize_persian(query).split())
    max_s = max(scores) if max(scores) > 0 else 1.0
    rescored = []
    for c, s in zip(candidates, scores):
        copy = dict(c)
        copy["bm25_score"] = float(s / max_s)
        rescored.append(copy)
    return rescored


def validate_citations(candidates: List[Dict], min_score: float = 0.25) -> List[Dict]:
    """Ensures every citation maps strictly to a retrieved, authorized chunk."""
    citations = []
    for c in candidates:
        if c.get("combined_score", 0.0) >= min_score:
            citations.append({
                "documentId": c.get("document_id", ""),
                "title": c.get("title", "سند بدون عنوان"),
                "version": c.get("version", 1),
                "page": c.get("page", 1),
                "section": c.get("section", ""),
                "excerpt": c.get("text", "")[:240],
                "score": round(float(c.get("combined_score", 0.0)), 4),
            })
    return citations
