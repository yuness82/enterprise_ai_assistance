import os
import re
from typing import Dict, List
import fitz  # PyMuPDF
from docx import Document as DocxDocument
import openpyxl
from pptx import Presentation
from bs4 import BeautifulSoup


def normalize_persian_text(text: str) -> str:
    """Normalizes Arabic/Persian character variants, digits, and whitespace."""
    if not text:
        return ""
    replacements = {
        "ي": "ی",
        "ى": "ی",
        "ك": "ک",
        "ة": "ه",
        "أ": "ا",
        "إ": "ا",
        "ؤ": "و",
        "\u200c": "\u200c",  # preserve ZWNJ
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    # Normalize Persian/Arabic digits to ASCII for uniform search/matching
    persian_digits = "۰۱۲۳۴۵۶۷۸۹"
    arabic_digits = "٠١٢٣٤٥٦٧٨٩"
    for idx in range(10):
        text = text.replace(persian_digits[idx], str(idx)).replace(arabic_digits[idx], str(idx))
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def extract_text_from_file(file_path: str) -> List[Dict]:
    """Extracts structured page/section blocks from PDF, DOCX, XLSX, PPTX, HTML, MD, TXT, CSV."""
    ext = os.path.splitext(file_path)[1].lower()
    blocks: List[Dict] = []

    if ext == ".pdf":
        doc = fitz.open(file_path)
        for i, page in enumerate(doc):
            txt = normalize_persian_text(page.get_text("text"))
            imgs = page.get_images(full=True)
            if txt:
                blocks.append({
                    "page": i + 1,
                    "section": f"صفحه {i + 1}",
                    "content_type": "TEXT",
                    "images_count": len(imgs),
                    "text": txt,
                })
            if imgs:
                blocks.append({
                    "page": i + 1,
                    "section": f"تصاویر صفحه {i + 1}",
                    "content_type": "IMAGE",
                    "images_count": len(imgs),
                    "text": f"تصویر یا نمودار پیوست‌شده در صفحه {i + 1} (تعداد: {len(imgs)}) — نیازمند OCR/بینایی برای تحلیل محتوای بصری.",
                })
    elif ext in (".docx", ".doc"):
        doc = DocxDocument(file_path)
        current_section = "مقدمه"
        buf: List[str] = []
        for para in doc.paragraphs:
            t = normalize_persian_text(para.text)
            if not t:
                continue
            if para.style and para.style.name.startswith("Heading"):
                if buf:
                    blocks.append({"page": 1, "section": current_section, "text": "\n".join(buf)})
                    buf = []
                current_section = t
            else:
                buf.append(t)
        if buf:
            blocks.append({"page": 1, "section": current_section, "text": "\n".join(buf)})
    elif ext in (".xlsx", ".xls"):
        wb = openpyxl.load_workbook(file_path, data_only=True)
        for sheet in wb.sheetnames:
            ws = wb[sheet]
            rows = []
            for row in ws.iter_rows(values_only=True):
                vals = [str(c) for c in row if c is not None]
                if vals:
                    rows.append(" | ".join(vals))
            if rows:
                blocks.append({
                    "page": 1,
                    "section": f"برگه {sheet}",
                    "sheet_name": sheet,
                    "content_type": "TABLE",
                    "table_rows_count": len(rows),
                    "text": normalize_persian_text("\n".join(rows)),
                })
    elif ext in (".pptx", ".ppt"):
        prs = Presentation(file_path)
        for idx, slide in enumerate(prs.slides):
            texts = [shape.text for shape in slide.shapes if hasattr(shape, "text") and shape.text]
            if texts:
                blocks.append({"page": idx + 1, "section": f"اسلاید {idx + 1}", "text": normalize_persian_text("\n".join(texts))})
    elif ext in (".html", ".htm"):
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            soup = BeautifulSoup(f.read(), "html.parser")
            blocks.append({"page": 1, "section": "محتوای وب", "text": normalize_persian_text(soup.get_text(" "))})
    elif ext == ".csv":
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            lines = [normalize_persian_text(line) for line in f.read().splitlines() if line.strip()]
            if lines:
                blocks.append({
                    "page": 1,
                    "section": "جدول CSV",
                    "content_type": "TABLE",
                    "table_rows_count": len(lines),
                    "text": "\n".join(lines),
                })
    elif ext in (".png", ".jpg", ".jpeg", ".tiff", ".tif", ".bmp"):
        ocr_text = ""
        try:
            from PIL import Image
            import pytesseract
            with Image.open(file_path) as img:
                ocr_text = normalize_persian_text(pytesseract.image_to_string(img, lang="fas+eng"))
        except Exception:
            ocr_text = ""
        blocks.append({
            "page": 1,
            "section": "تصویر / اسکن",
            "content_type": "IMAGE",
            "text": ocr_text if ocr_text else f"فایل تصویری ({ext}) دریافت شد؛ استخراج متن نیازمند موتور OCR محلی فعال است.",
        })
    else:
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            blocks.append({"page": 1, "section": "متن", "text": normalize_persian_text(f.read())})

    return blocks


def semantic_chunk_blocks(blocks: List[Dict], max_chars: int = 800, overlap: int = 120) -> List[Dict]:
    """Splits extracted blocks into overlapping semantic chunks preserving article/section metadata."""
    chunks: List[Dict] = []
    for block in blocks:
        text = block["text"]
        if len(text) <= max_chars:
            chunks.append(block)
            continue
        start = 0
        while start < len(text):
            end = min(len(text), start + max_chars)
            chunks.append({
                "page": block.get("page", 1),
                "section": block.get("section", ""),
                "text": text[start:end],
            })
            if end == len(text):
                break
            start = max(0, end - overlap)
    return chunks
