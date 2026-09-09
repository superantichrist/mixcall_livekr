#!/usr/bin/env python3
"""Extract the public guide to a local, auditable search dataset (stdlib only)."""
import argparse
import datetime as dt
import hashlib
import io
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

SHEET_ID = "1nAeHdh_Cs3LjyeWHxtI17LJQBCTMF-qloiw3MU8K5jY"
BASE = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
CATEGORIES = [
    ("beginner", "초심자 추천", "1575793090"),
    ("intermediate", "중급", "2138940596"),
    ("intro", "발동", "262232980"),
    ("advanced", "심화", "903881854"),
    ("korean", "국내 생성", "1899659035"),
    ("dedicated", "전용", "1684425526"),
    ("variants2024", "변종·기타 ~2024", "744607641"),
    ("variants2025", "변종·기타 2025", "417343997"),
    ("combos", "콤보", "2038710783"),
]


def extract(raw):
    z = zipfile.ZipFile(io.BytesIO(raw))
    shared = ["".join(x.text or "" for x in n.findall(".//m:t", NS))
              for n in ET.fromstring(z.read("xl/sharedStrings.xml"))]
    workbook = ET.fromstring(z.read("xl/workbook.xml"))
    relations = {r.get("Id"): r.get("Target")
                 for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    records, categories, source_rows = [], [], []
    sheets = list(workbook.find("m:sheets", NS))
    if len(sheets) != len(CATEGORIES):
        raise ValueError("Source tabs changed. Review the category mapping before publishing.")
    for sheet, (category_id, label, gid) in zip(sheets, CATEGORIES):
        filename = "xl/" + relations[sheet.get(REL + "id")].lstrip("/")
        root = ET.fromstring(z.read(filename))
        rel_file = str(Path(filename).parent / "_rels" / (Path(filename).name + ".rels"))
        links_by_id = {}
        if rel_file in z.namelist():
            links_by_id = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read(rel_file))}
        links = {h.get("ref"): links_by_id.get(h.get(REL + "id"), "")
                 for h in root.findall("m:hyperlinks/m:hyperlink", NS)}
        category = {"id": category_id, "name": label, "sourceName": sheet.get("name"),
                    "gid": gid, "url": f"{BASE}/edit#gid={gid}", "sections": [], "notes": []}
        categories.append(category)
        section, header = "", {}
        row_count = 0
        for row in root.findall("m:sheetData/m:row", NS):
            row_number = int(row.get("r"))
            values = {}
            for cell in row.findall("m:c", NS):
                value_node = cell.find("m:v", NS)
                value = value_node.text or "" if value_node is not None else ""
                if cell.get("t") == "s" and value:
                    value = shared[int(value)]
                elif cell.get("t") == "inlineStr":
                    value = "".join(t.text or "" for t in cell.findall(".//m:t", NS))
                if value:
                    values[re.sub(r"\d", "", cell.get("r"))] = value
            if not values:
                continue
            source_rows.append({"sheet": category_id, "row": row_number, "cells": values})
            if values.get("B") == "순번":
                header = values
                continue
            if "B" in values and not re.fullmatch(r"\d+(?:\.\d+)?", values["B"]):
                text = values["B"].strip()
                if "※" in text:
                    if text not in category["notes"]:
                        category["notes"].append(text)
                elif "목록" in text:
                    section = text
                    category["sections"].append(text)
                elif links.get(f"B{row_number}"):
                    category.setdefault("resources", []).append({"label": text, "url": links[f"B{row_number}"]})
                continue
            if not values.get("C") or not header:
                # Blank, pre-numbered template rows are not entries.
                continue
            combo = category_id == "combos"
            text_col = next((c for c, title in header.items() if title == "가이드 텍스트"), None)
            raw_text = values.get(text_col, "")
            ingredients = [values[c].strip() for c in "CDEF" if values.get(c)] if combo else []
            example = values.get("G", "").strip() if combo else ""
            name = (example.splitlines()[0] + " 콤보") if combo and example else values["C"].strip()
            origin_col = next((c for c, title in header.items() if title in ("원본 믹스 / 출처", "원본 참고 믹스")), None)
            note_col = next((c for c, title in header.items() if title == "특이사항"), None)
            reference_col = next((c for c, title in header.items() if "참고자료" in title), None)
            resources = []
            for c, v in values.items():
                url = links.get(f"{c}{row_number}", "")
                if url.startswith(("https://", "http://")):
                    resources.append({"label": v.strip(), "url": url})
            records.append({
                "id": f"{category_id}-{row_number}", "name": name,
                "category": category_id, "section": section,
                "sourceNumber": int(float(values["B"])), "sourceRow": row_number,
                "sourceUrl": f"{BASE}/edit#gid={gid}&range=B{row_number}:{text_col}{row_number}",
                "text": raw_text.strip(), "origin": values.get(origin_col, "").strip(),
                "note": values.get(note_col, "").strip(),
                "referenceLabel": values.get(reference_col, "").strip(),
                "resources": resources, "ingredients": ingredients, "example": example,
            })
            row_count += 1
        category["count"] = row_count
    keys = [r["id"] for r in records]
    assert len(keys) == len(set(keys))
    return {
        "title": "콜 / 믹스 기본 가이드", "sourceUrl": BASE + "/htmlview#gid=1899659035",
        "importedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "categories": categories, "records": records,
    }, source_rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xlsx", type=Path, help="Read a downloaded .xlsx instead of fetching the public sheet")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "data.json")
    parser.add_argument("--audit", type=Path, help="Optional intermediate file for source reconciliation")
    args = parser.parse_args()
    if args.xlsx:
        raw = args.xlsx.read_bytes()
    else:
        request = urllib.request.Request(BASE + "/export?format=xlsx", headers={"User-Agent": "MixcallLivekr/1.0"})
        with urllib.request.urlopen(request, timeout=90) as response:
            raw = response.read()
    result, rows = extract(raw)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.audit:
        args.audit.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"records": len(result["records"]), "categories": {c["name"]: c["count"] for c in result["categories"]},
                      "missingText": [r["id"] for r in result["records"] if not r["text"]],
                      "resources": sum(len(r["resources"]) for r in result["records"])}, ensure_ascii=False))


if __name__ == "__main__":
    main()
