"""Extract inventory rows from the three Urban Address inventory PDFs.

Text is grouped by its horizontal position on each page so blank barcode
cells remain empty and scientific notation is preserved as displayed.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from pypdf import PdfReader

SOURCE_FILES = {
    "LOUNGE": "Inventory_LOUNGE_2026-12-06 (1).pdf",
    "STORE": "Inventory_STORE_2026-12-06 (1).pdf",
    "CARWASH": "Inventory_CARWASH_2026-12-06.pdf",
}
ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{16,}$")
FIELD_BOUNDS = (104, 156, 207, 259, 310, 362, 414, 465, float("inf"))
FIELD_NAMES = (
    "source_id", "name", "category", "unit", "barcode",
    "sale_price_kes", "cost_price_kes", "stock_level", "min_stock_alert",
)


def _column(x: float) -> int:
    for index, bound in enumerate(FIELD_BOUNDS):
        if x < bound:
            return index
    raise AssertionError("unreachable")


def _extract_document(path: Path, expected_unit: str) -> tuple[list[dict[str, Any]], int]:
    reader = PdfReader(path)
    records: list[dict[str, Any]] = []
    for page_number, page in enumerate(reader.pages, start=1):
        rows: dict[float, list[tuple[float, str]]] = defaultdict(list)

        def capture(text: str, _cm: Any, tm: Any, _font: Any, _size: float) -> None:
            if text.strip():
                rows[round(float(tm[5]), 1)].append((float(tm[4]), text.strip()))

        page.extract_text(visitor_text=capture)
        for y in sorted(rows, reverse=True):
            cells: list[list[str]] = [[] for _ in FIELD_NAMES]
            for x, text in sorted(rows[y], key=lambda item: item[0]):
                cells[_column(x)].append(text)
            source_id = " ".join(cells[0]).strip()
            if not ID_PATTERN.fullmatch(source_id):
                continue
            values = {key: " ".join(cell).strip() for key, cell in zip(FIELD_NAMES, cells)}
            values["unit"] = values["unit"].upper()
            values["source_document"] = path.name
            values["source_page"] = page_number
            if values["unit"] != expected_unit:
                raise ValueError(f"{path.name} page {page_number}: {source_id} has unit {values['unit']!r}")
            if not values["name"]:
                raise ValueError(f"{path.name} page {page_number}: {source_id} is missing its name")
            values["missing_category"] = not bool(values["category"])
            for field in ("sale_price_kes", "cost_price_kes", "min_stock_alert"):
                if not re.fullmatch(r"-?\d+(?:\.\d+)?", values[field]):
                    raise ValueError(f"{path.name} page {page_number}: {source_id} has invalid {field}={values[field]!r}")
            if expected_unit == "CARWASH":
                if values["stock_level"].upper() != "UNLIMITED":
                    raise ValueError(f"{path.name} page {page_number}: service {source_id} is not UNLIMITED")
                values["record_type"] = "SERVICE"
            else:
                if not re.fullmatch(r"-?\d+(?:\.\d+)?", values["stock_level"]):
                    raise ValueError(f"{path.name} page {page_number}: {source_id} has invalid stock={values['stock_level']!r}")
                values["record_type"] = "PRODUCT"
            values["barcode_needs_review"] = bool(re.search(r"[eE][+-]?\d", values["barcode"]))
            records.append(values)
    source_ids = [row["source_id"] for row in records]
    if len(source_ids) != len(set(source_ids)):
        raise ValueError(f"{path.name} contains duplicate source identifiers")
    return records, len(reader.pages)


def extract_all(pdf_dir: Path) -> dict[str, Any]:
    records: dict[str, list[dict[str, Any]]] = {}
    pages: dict[str, int] = {}
    for unit, filename in SOURCE_FILES.items():
        records[unit], pages[unit] = _extract_document(pdf_dir / filename, unit)
    return {"source_date": "2026-12-06", "page_counts": pages, "records": records}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf_dir", type=Path, help="Directory containing the three source PDFs")
    parser.add_argument("output", type=Path, help="Path for the extracted JSON file")
    args = parser.parse_args()
    payload = extract_all(args.pdf_dir)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for unit, rows in payload["records"].items():
        print(f"{unit}: {payload['page_counts'][unit]} pages, {len(rows)} records")
        print(f"  barcodes displayed in scientific notation: {sum(row['barcode_needs_review'] for row in rows)}")
        print(f"  missing categories: {sum(row['missing_category'] for row in rows)}")
    print(f"Wrote {args.output}")


if __name__ == "__main__":
    main()
