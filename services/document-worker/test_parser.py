import os
import tempfile
import unittest
from parser import extract_text_from_file, semantic_chunk_blocks


class TestMultimodalParser(unittest.TestCase):
    def test_csv_and_html_extraction_and_chunking(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = os.path.join(tmpdir, "sample.csv")
            with open(csv_path, "w", encoding="utf-8") as f:
                f.write("نام,نقش\nعلی,مدیر\nسارا,کارشناس\n")

            blocks = extract_text_from_file(csv_path)
            self.assertTrue(len(blocks) >= 1)
            self.assertIn("علی", blocks[0]["text"])
            chunks = semantic_chunk_blocks(blocks, max_chars=500)
            self.assertTrue(len(chunks) >= 1)

            html_path = os.path.join(tmpdir, "sample.html")
            with open(html_path, "w", encoding="utf-8") as f:
                f.write("<html><body><h1>عنوان</h1><p>متن فارسی تست</p></body></html>")
            html_blocks = extract_text_from_file(html_path)
            self.assertTrue(any("متن فارسی تست" in b["text"] for b in html_blocks))

    def test_missing_file_returns_empty(self):
        self.assertEqual(extract_text_from_file("/nonexistent/file.pdf"), [])


if __name__ == "__main__":
    unittest.main()
