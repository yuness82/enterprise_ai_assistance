import unittest
from pipeline import normalize_persian, expand_persian_query, bm25_rescore, validate_citations


class TestPersianRagPipeline(unittest.TestCase):
    def test_persian_normalization_and_synonyms(self):
        raw = "شرايط دريافت وام پرسنلي در سال ۱۴۰۵"
        norm = normalize_persian(raw)
        self.assertEqual(norm, "شرایط دریافت وام پرسنلی در سال 1405")
        expanded = expand_persian_query(raw)
        self.assertIn("تسهیلات", expanded)

    def test_bm25_and_citation_validation(self):
        candidates = [
            {"document_id": "d1", "title": "آیین‌نامه وام", "version": 1, "page": 2, "text": "حداکثر سقف تسهیلات قرض‌الحسنه پرسنلی", "dense_score": 0.8},
            {"document_id": "d2", "title": "منوی حضور", "version": 1, "page": 1, "text": "ثبت تردد و مرخصی روزانه", "dense_score": 0.1},
        ]
        rescored = bm25_rescore("تسهیلات پرسنلی", candidates)
        for c in rescored:
            c["combined_score"] = 0.65 * c["dense_score"] + 0.35 * c["bm25_score"]
        cites = validate_citations(rescored, min_score=0.3)
        self.assertEqual(len(cites), 1)
        self.assertEqual(cites[0]["documentId"], "d1")


if __name__ == "__main__":
    unittest.main()
