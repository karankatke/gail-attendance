"""
Reads the two printed RA-01 workbooks (read-only) and extracts:
  - billing contracts metadata
  - SOR items + percentage stages + rates
  - opening balances from the printed AOP
  - per-flat / per-site measurement rows from the printed measurement sheets
  - document requirement rules

Writes scripts/billing_seed.json and prints verification totals.
Originals are never modified.
"""
import json
import os
import re
from collections import OrderedDict

import openpyxl

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DOCS_RA1 = os.path.join(ROOT, "Docs", "RA1")
LMC_PATH = os.path.join(DOCS_RA1, "AmarKatke_LMC_RA1_(8th Dec) (printed).xlsx")
PE_PATH = os.path.join(DOCS_RA1, "AmarKatke_PE_RA1_(8thDec) (4) v3(Printed).xlsx")

CONTRACTS = [
    ("amar_katke_lmc", "Amar Katke — LMC", "LMC", LMC_PATH),
    ("amar_katke_pe", "Amar Katke — PE", "PE", PE_PATH),
]

SITE_ALIASES = {
    "amar_katke_lmc": {
        "Century Linea apartment": "Century Lenia",
        "Arvind Sporcia": "Arvind Sporcia",
    },
    "amar_katke_pe": {
        "Aditya Birla factory": "Aditya Birla Factory",
        "Rail Wheel Factory (Canteen)": "Rail wheel factory - Canteen",
        "Rail Wheel Factory (Police Quarters)": "Rail Wheel factory - Quarters",
        "Dua Marvel Layout": "Dua Marvel",
        "Skyline Beverly Park": "Skyline Beverly Park",
        "Elegant Pride Towers": "Elegent Pride",
        "Hoysala Infantry Towers": "Hoysala Infantry Towers",
    },
}

DOC_LABELS = {
    "job_card": "Meter job card (meter drawing signed by GAIL engineer)",
    "gail_form": "GAIL form signed by customer",
    "pe_drawing": "Pipeline drawing signed by GAIL engineer",
    "gi_drawing": "GI commissioning drawing (signed)",
    "hdd_graph": "HDD graph chart",
    "hdd_depth": "HDD depth chart",
}


def num(v):
    if v is None:
        return None
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def clean(v):
    if v is None:
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def strip_stage(code):
    m = re.search(r"\s*\(([ivx]+)\)\s*$", code.strip(), re.I)
    if m:
        return code[: m.start()].strip(), m.group(1).upper()
    return code.strip(), None


def sheet_ref(formula):
    if not isinstance(formula, str) or not formula.startswith("="):
        return None
    m = re.search(r"=\s*'?([^'!]+)'?!", formula)
    return m.group(1) if m else None


def parse_aop(wbf, wbv):
    wsf = wbf["AOP"]
    wsv = wbv["AOP"]
    header_row = None
    for r in range(1, 20):
        if clean(wsf.cell(r, 1).value).lower() == "sor no.":
            header_row = r
            break
    if header_row is None:
        raise RuntimeError("AOP header row not found")
    total_row = None
    for r in range(header_row + 1, wsf.max_row + 1):
        if clean(wsf.cell(r, 1).value).lower().startswith("total"):
            total_row = r
            break
    if total_row is None:
        total_row = wsf.max_row + 1

    items = OrderedDict()
    prev_heading = None
    top_headings = {}
    stage_rows = []

    for r in range(header_row + 1, total_row):
        code = clean(wsf.cell(r, 1).value)
        desc = clean(wsf.cell(r, 2).value)
        if not code:
            continue
        pct = num(wsv.cell(r, 6).value)
        if pct is None:
            pct = num(wsf.cell(r, 6).value)
        g = num(wsv.cell(r, 7).value)
        if g is None:
            g = num(wsf.cell(r, 7).value)
        e = num(wsv.cell(r, 5).value)
        if e is None:
            e = num(wsf.cell(r, 5).value)
        d = clean(wsv.cell(r, 4).value) or clean(wsf.cell(r, 4).value) or None
        is_stage = pct is not None and 0 < pct <= 1 and (g is not None or e is not None)
        if not is_stage:
            prev_heading = {"row": r, "code": code, "desc": desc}
            if "." not in code:
                top_headings[code] = desc
            continue

        base_code, stage_no = strip_stage(code)
        if stage_no is None:
            stage_no = ""
        if base_code not in items:
            title = prev_heading["desc"] if prev_heading and prev_heading["desc"] else desc
            first_seg = base_code.split(".")[0]
            items[base_code] = {
                "code": base_code,
                "title": title,
                "description": prev_heading["desc"] if prev_heading else desc,
                "group_label": top_headings.get(first_seg),
                "uom": d,
                "base_rate": e,
                "flat_source": None,
                "sort_order": len(items),
                "stages": [],
            }
        it = items[base_code]
        if it["uom"] is None and d:
            it["uom"] = d
        if it["base_rate"] is None and e is not None:
            it["base_rate"] = e

        ms = None
        for c in (3, 10, 8):  # C, J, H
            src = sheet_ref(wsf.cell(r, c).value)
            if src:
                ms = src
                break
        vals = {c: wsv.cell(r, c).value for c in range(1, 15)}
        st = {
            "code": code,
            "stage_no": stage_no,
            "percent": pct,
            "percent_label": f"{round(pct * 100)}%",
            "description": desc,
            "uom": d,
            "base_rate": e,
            "payable_rate": g,
            "aop_row": r,
            "sort_order": len(it["stages"]),
            "measure_sheet": ms,
            "C": num(vals.get(3)),
            "I": num(vals.get(9)),
            "J": num(vals.get(10)),
            "K": num(vals.get(11)),
            "L": num(vals.get(12)),
            "M": num(vals.get(13)),
            "N": num(vals.get(14)),
        }
        it["stages"].append(st)
        stage_rows.append((it, st))

    # Fallbacks for missing values
    for it in items.values():
        cvals = [s["C"] for s in it["stages"] if s["C"] is not None]
        measured = max(cvals) if cvals else 0.0
        it["opening_measured_qty"] = measured
        for s in it["stages"]:
            if s["payable_rate"] is None:
                s["payable_rate"] = round((s["base_rate"] or 0) * s["percent"], 2)
            if s["uom"] is None:
                s["uom"] = it["uom"]
            if s["base_rate"] is None:
                s["base_rate"] = it["base_rate"]
            s["opening_measured_qty"] = measured
            s["opening_claimed_qty"] = s["J"] or 0.0
            s["opening_claimed_amount"] = s["M"] or 0.0

    return list(items.values()), header_row, total_row


def parse_measurement_sheets(wbf, wbv, items):
    """Extract per-flat / per-site rows from visible LMC measurement sheets."""
    def norm_code(s):
        return re.sub(r"[^a-z0-9]", "", (s or "").lower())

    # Visible measurement sheets -> item matched from the "SOR ITEM NO" header.
    item_by_norm = sorted(((norm_code(it["code"]), it) for it in items), key=lambda p: -len(p[0]))
    sheet_item = {}
    for ws in wbv.worksheets:
        if ws.sheet_state != "visible":
            continue
        if "MEASUREMENT SHEET" not in clean(ws.cell(2, 1).value).upper():
            continue
        m = re.search(r"SOR\s*ITEM\s*NO\s*[:\-]?\s*(.+)", clean(ws.cell(3, 1).value), re.I)
        if not m:
            continue
        code_norm = norm_code(m.group(1))
        for key_norm, it in item_by_norm:
            if key_norm and code_norm.startswith(key_norm):
                sheet_item[ws.title] = it
                break

    # Resolve each item with opening quantity to its own visible measurement sheet.
    item_sheets = {}
    for it in items:
        if not ((it.get("opening_measured_qty") or 0) > 0):
            continue
        sheet = None
        for name, sheet_it in sheet_item.items():
            if sheet_it is it and name in wbv.sheetnames:
                ws = wbv[name]
                if ws.sheet_state == "visible":
                    sheet = name
                    break
        if sheet is None:
            for st in it["stages"]:
                name = st.get("measure_sheet")
                if name and name in wbv.sheetnames:
                    ws = wbv[name]
                    if ws.sheet_state == "visible" and "MEASUREMENT SHEET" in clean(ws.cell(2, 1).value).upper():
                        sheet = name
                        break
        if sheet:
            item_sheets[it["code"]] = (it, sheet)

    # Detect flat-based items from header labels (House No / BP / Meter No etc.)
    for code, (it, name) in item_sheets.items():
        ws = wbv[name]
        header_row, headers = find_header(ws)
        if header_row is None:
            continue
        joined = " ".join(h.lower() for h in headers.values())
        if "house" in joined or "flat no" in joined or "flat no." in joined:
            if not it.get("flat_source"):
                if code == "16" or code.startswith("16."):
                    it["flat_source"] = "mlc_length"
                elif code.startswith("13.2"):
                    it["flat_source"] = "gi_length"
                else:
                    it["flat_source"] = "count"

    rows = []
    for code, (it, name) in item_sheets.items():
        ws = wbv[name]
        header_row, headers = find_header(ws)
        if header_row is None:
            continue
        mapping = map_columns(headers)
        if "address" not in mapping:
            continue
        r = header_row + 1
        empty_streak = 0
        while r <= min(ws.max_row, header_row + 600):
            row_vals = {k: clean(ws.cell(r, c).value) for k, c in mapping.items()}
            any_total = any(
                clean(ws.cell(r, c).value).lower() == "total"
                for c in range(1, min(ws.max_column, 16) + 1)
            )
            first_txt = clean(ws.cell(r, 1).value).lower()
            if any_total or first_txt.startswith("certified") or "sign:" in first_txt:
                break
            addr = row_vals.get("address", "")
            house = row_vals.get("house_no", "")
            qty = num(ws.cell(r, mapping["qty"]).value) if "qty" in mapping else None
            if not addr and not house and qty is None:
                empty_streak += 1
                r += 1
                if empty_streak >= 4:
                    break
                continue
            empty_streak = 0
            if not addr:
                r += 1
                continue
            data = {
                "contract_key": None,  # filled by caller
                "item_code": it["code"],
                "stage_code": it["stages"][0]["code"] if it["stages"] else it["code"],
                "site_alias": addr,
                "house_no": house or None,
                "bp_no": row_vals.get("bp_no") or None,
                "meter_no": row_vals.get("meter_no") or None,
                "qty": qty,
                "work_date": None,
                "inspection_report_no": row_vals.get("inspection_report_no") or None,
                "row_data": {headers[c]: clean(ws.cell(r, c).value) for c in range(1, min(ws.max_column, 50) + 1) if c in headers},
            }
            if "date" in mapping:
                dv = ws.cell(r, mapping["date"]).value
                if hasattr(dv, "date"):
                    data["work_date"] = dv.date().isoformat()
                elif isinstance(dv, str) and dv.strip():
                    s = dv.strip()
                    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
                        data["work_date"] = s[:10]
                    else:
                        from datetime import datetime
                        for fmt in ("%d-%b-%y", "%d-%b-%Y", "%d/%m/%Y", "%d-%m-%Y", "%d %b %Y"):
                            try:
                                data["work_date"] = datetime.strptime(s, fmt).date().isoformat()
                                break
                            except ValueError:
                                continue
            rows.append(data)
            r += 1
    return rows


def parse_pe_measurement_sheets(wbf, wbv, items):
    """Extract site row quantities from PE measurement sheets (no house/flat column)."""
    def norm_code(s):
        return re.sub(r"[^a-z0-9]", "", (s or "").lower())

    # Primary mapping: sheet name referenced by an AOP stage.
    sheet_to_item = {}
    for it in items:
        for st in it["stages"]:
            if st["measure_sheet"]:
                sheet_to_item.setdefault(st["measure_sheet"], it)

    # Fallback: visible measurement sheets whose "SOR ITEM NO" header matches an item.
    item_by_norm = sorted(
        ((norm_code(it["code"]), it) for it in items),
        key=lambda pair: -len(pair[0]),
    )
    for ws in wbv.worksheets:
        if ws.sheet_state != "visible" or ws.title in sheet_to_item:
            continue
        if "MEASUREMENT SHEET" not in clean(ws.cell(2, 1).value).upper():
            continue
        m = re.search(r"SOR\s*ITEM\s*NO\s*[:\-]?\s*(.+)", clean(ws.cell(3, 1).value), re.I)
        if not m:
            continue
        code_norm = norm_code(m.group(1))
        for key_norm, it in item_by_norm:
            if code_norm.startswith(key_norm):
                sheet_to_item[ws.title] = it
                break

    item_sheets = {}
    for it in items:
        for name, sheet_item in sheet_to_item.items():
            if sheet_item is it and name in wbv.sheetnames:
                ws = wbv[name]
                if ws.sheet_state == "visible":
                    item_sheets.setdefault(it["code"], (it, name))

    rows = []
    for code, (it, name) in item_sheets.items():
        # Measurement rows are only claimed in RA-01 when the AOP shows measured qty.
        if not (it.get("opening_measured_qty") or 0) > 0:
            continue
        ws = wbv[name]
        if "MEASUREMENT SHEET" not in clean(ws.cell(2, 1).value).upper():
            continue
        header_row, headers = find_header(ws)
        if header_row is None:
            continue
        mapping = map_columns(headers)
        if "address" not in mapping:
            continue
        qty_col = mapping.get("qty", 6)
        r = header_row + 1
        empty_streak = 0
        while r <= min(ws.max_row, header_row + 600):
            first_txt = clean(ws.cell(r, 1).value).lower()
            if first_txt.startswith("total") or first_txt.startswith("certified") or "sign:" in first_txt:
                break
            addr = clean(ws.cell(r, mapping["address"]).value)
            qty = num(ws.cell(r, qty_col).value)
            if not addr and qty is None:
                empty_streak += 1
                r += 1
                if empty_streak >= 4:
                    break
                continue
            empty_streak = 0
            if not addr:
                r += 1
                continue
            work_date = None
            if "date" in mapping:
                dv = ws.cell(r, mapping["date"]).value
                if hasattr(dv, "date"):
                    work_date = dv.date().isoformat()
                elif isinstance(dv, str) and re.match(r"^\d{4}-\d{2}-\d{2}", dv.strip()):
                    work_date = dv.strip()[:10]
            rows.append({
                "contract_key": None,
                "item_code": it["code"],
                "stage_code": it["stages"][0]["code"] if it["stages"] else it["code"],
                "site_alias": addr,
                "house_no": None,
                "bp_no": None,
                "meter_no": None,
                "qty": qty,
                "work_date": work_date,
                "inspection_report_no": clean(ws.cell(r, mapping["inspection_report_no"]).value)
                if "inspection_report_no" in mapping
                else None,
                "row_data": {
                    headers[c]: clean(ws.cell(r, c).value)
                    for c in range(1, min(ws.max_column, 50) + 1)
                    if c in headers
                },
            })
            r += 1
    return rows


def find_header(ws):
    for r in range(1, min(ws.max_row, 20) + 1):
        headers = {}
        for c in range(1, min(ws.max_column, 50) + 1):
            v = clean(ws.cell(r, c).value)
            if v:
                headers[c] = v
        low = " ".join(v.lower() for v in headers.values())
        if ("address" in low and ("s. no" in low or "s.no" in low or "s no" in low)) or (
            "house" in low and ("qty" in low or "quantity" in low or "length" in low)
        ):
            return r, headers
    return None, {}


def map_columns(headers):
    m = {}
    for c, h in headers.items():
        hl = h.lower().strip()
        if "address" in hl and "address" not in m:
            m["address"] = c
        elif "inspection" in hl and "inspection_report_no" not in m:
            m["inspection_report_no"] = c
        elif "house" in hl and "house_no" not in m:
            m["house_no"] = c
        elif ("bp no" in hl or "bp number" in hl or hl == "bp" or hl.startswith("bp ")) and "bp_no" not in m:
            m["bp_no"] = c
        elif ("meter no" in hl or "meter serial" in hl or "meter number" in hl) and "meter_no" not in m:
            m["meter_no"] = c
        elif (
            hl.startswith("qty")
            or hl in ("quantity", "length", "nos", "nos.", "no", "no.")
            or "no. of meter" in hl
            or "no of meter" in hl
            or "no. of meters" in hl
            or "service regulator" in hl
        ):
            if "qty" not in m:
                m["qty"] = c
        elif "date" in hl and "date" not in m:
            m["date"] = c
    return m


def parse_metadata(wbf, wbv, work_type):
    mop = wbv["MOP"]
    mopf = wbf["MOP"]
    aop = wbv["AOP"]
    gst = wbv["GST Invoice"]
    meta = {
        "contractor_name": clean(mop.cell(6, 3).value),
        "project_name": clean(mop.cell(5, 3).value),
        "pan_no": clean(mop.cell(7, 3).value),
        "loa_text": clean(mop.cell(8, 3).value),
        "opening_contract_value": num(mop.cell(9, 3).value) or 0.0,
        "opening_taxable": num(mop.cell(12, 4).value) or 0.0,
        "opening_gst": num(mop.cell(17, 4).value) or 0.0,
        "opening_gross": num(mop.cell(18, 4).value) or 0.0,
        "opening_deductions": num(mop.cell(24, 4).value) or 0.0,
        "opening_net": num(mop.cell(25, 4).value) or 0.0,
        "client_name": clean(aop.cell(3, 2).value),
        "consultant_name": clean(aop.cell(4, 2).value),
        "contractor_sign_name": clean(mop.cell(37, 2).value),
        "gstin": clean(gst.cell(5, 2).value),
        "ggl_gstin": clean(gst.cell(8, 2).value),
        "place_of_supply": clean(gst.cell(6, 2).value),
        "place_from": clean(gst.cell(7, 2).value),
        "sac_code": clean(gst.cell(10, 2).value),
        "opening_period_label": clean(mop.cell(3, 4).value),
        "opening_submission_date": None,
    }
    sub = mop.cell(4, 4).value
    if hasattr(sub, "date"):
        meta["opening_submission_date"] = sub.date().isoformat()
    aop_inv = clean(aop.cell(4, 9).value)
    gst_inv = clean(gst.cell(12, 2).value)
    m = re.search(r"([A-Za-z0-9/\-]+?/RA-?)\d+$", aop_inv, re.I)
    meta["aop_invoice_prefix"] = m.group(1) if m else "AK/GGL/RA-"
    m = re.search(r"(.+?/RA-?)\d+$", gst_inv, re.I)
    meta["gst_invoice_prefix"] = m.group(1) if m else "GG/RA-"
    meta["opening_period_start"] = "2026-08-31"
    meta["opening_period_end"] = "2026-10-30"
    meta["opening_ra_no"] = "RA-01"
    meta["work_type"] = work_type
    return meta


def doc_rules_for(contract_key, items):
    rules = []
    for it in items:
        code = it["code"]
        title = (it["title"] + " " + (it.get("description") or "")).lower()
        desc_all = title + " " + " ".join((s["description"] or "").lower() for s in it["stages"])
        add = []

        # Meter installation items (domestic / commercial / any meter)
        is_meter = (
            code.split(".")[0] in ("17", "23")
            or (re.search(r"\bmeter\b", title) and "regulator" not in title and "commissioning" not in title and "meter reading" not in title)
        )
        if is_meter and contract_key == "amar_katke_lmc":
            add += [("job_card", "flat"), ("gail_form", "flat")]

        # Conversion
        if contract_key == "amar_katke_lmc" and (code == "26" or "conversion of all types" in title):
            add.append(("gail_form", "flat"))

        # GI commissioning
        if code == "14" or "commissioning of gi" in title or "gi commissioning" in title:
            add.append(("gi_drawing", "entry"))

        # PE pipeline laying (2.x items) and HDD
        is_pe_laying = code.startswith("2.") or ("pe 100 pipe" in desc_all and ("laying" in desc_all or "hdd" in desc_all or "open trench" in desc_all))
        if is_pe_laying:
            add.append(("pe_drawing", "entry"))
        if code.startswith("2.4") or "hdd" in desc_all:
            add.append(("hdd_graph", "entry"))
            add.append(("hdd_depth", "entry"))
            if ("pe_drawing", "entry") not in add and "pipe" in desc_all:
                add.append(("pe_drawing", "entry"))

        seen = set()
        for doc_type, scope in add:
            if (doc_type, scope) in seen:
                continue
            seen.add((doc_type, scope))
            rules.append({
                "item_code": code,
                "doc_type": doc_type,
                "scope": scope,
                "required": True,
                "label": DOC_LABELS[doc_type],
                "sort_order": len(seen),
            })
    return rules


def main():
    seed = {"contracts": [], "items": [], "stages": [], "opening_rows": [], "rules": [], "aliases": []}
    for key, name, work_type, path in CONTRACTS:
        print(f"\nParsing {name}: {path}")
        wbf = openpyxl.load_workbook(path, data_only=False)
        wbv = openpyxl.load_workbook(path, data_only=True)
        meta = parse_metadata(wbf, wbv, work_type)
        items, header_row, total_row = parse_aop(wbf, wbv)
        print(f"  header row {header_row}, total row {total_row}, items {len(items)}, stages {sum(len(i['stages']) for i in items)}")

        # Verify opening totals against printed MOP
        sum_h = sum((s["payable_rate"] or 0) * (i["opening_measured_qty"] or 0) for i in items for s in i["stages"])
        sum_m = sum((s["payable_rate"] or 0) * (s["opening_claimed_qty"] or 0) for i in items for s in i["stages"])
        print(f"  opening H={sum_h:.6f} (MOP contract {meta['opening_contract_value']:.6f}) diff={sum_h - meta['opening_contract_value']:.6f}")
        print(f"  opening M={sum_m:.6f} (MOP work done {meta['opening_taxable']:.6f}) diff={sum_m - meta['opening_taxable']:.6f}")

        flat_rows = []
        if work_type == "LMC":
            flat_rows = parse_measurement_sheets(wbf, wbv, items)
            print(f"  flat measurement rows: {len(flat_rows)} across {len(set(r['item_code'] for r in flat_rows))} items")
            for it in items:
                if it["flat_source"]:
                    print(f"    flat-based {it['code']} [{it['flat_source']}]: {it['title'][:60]}")
        else:
            flat_rows = parse_pe_measurement_sheets(wbf, wbv, items)
            print(f"  PE measurement rows: {len(flat_rows)} across {len(set(r['item_code'] for r in flat_rows))} items")
            # Verify per-item totals against AOP measured quantity
            tot = {}
            for r in flat_rows:
                tot[r["item_code"]] = tot.get(r["item_code"], 0.0) + (r["qty"] or 0.0)
            for it in items:
                want = it["opening_measured_qty"] or 0.0
                got = tot.get(it["code"], 0.0)
                if abs(want - got) > 1e-6:
                    print(f"    qty mismatch {it['code']}: sheet={got} AOP={want}")

        seed["contracts"].append({
            "key": key,
            "name": name,
            **{k: v for k, v in meta.items() if k not in ("opening_period_start", "opening_period_end", "opening_ra_no")},
            "template_key": work_type,
            "opening_period_start": meta["opening_period_start"],
            "opening_period_end": meta["opening_period_end"],
            "opening_ra_no": meta["opening_ra_no"],
        })
        for it in items:
            seed["items"].append({
                "contract_key": key,
                "code": it["code"],
                "title": it["title"],
                "description": it["description"],
                "group_label": it.get("group_label"),
                "uom": it["uom"],
                "base_rate": it["base_rate"],
                "flat_source": it["flat_source"],
                "sort_order": it["sort_order"],
                "opening_measured_qty": it["opening_measured_qty"],
            })
            for s in it["stages"]:
                seed["stages"].append({
                    "contract_key": key,
                    "item_code": it["code"],
                    "code": s["code"],
                    "stage_no": s["stage_no"],
                    "percent": s["percent"],
                    "percent_label": s["percent_label"],
                    "description": s["description"],
                    "uom": s["uom"],
                    "base_rate": s["base_rate"],
                    "payable_rate": s["payable_rate"],
                    "aop_row": s["aop_row"],
                    "sort_order": s["sort_order"],
                    "opening_claimed_qty": s["opening_claimed_qty"],
                    "opening_claimed_amount": s["opening_claimed_amount"],
                    "opening_measured_qty": s["opening_measured_qty"],
                })
        for r in flat_rows:
            seed["opening_rows"].append({"contract_key": key, **{k: v for k, v in r.items() if k != "contract_key"}})
        for rule in doc_rules_for(key, items):
            seed["rules"].append({"contract_key": key, **rule})
        for app_name, alias in SITE_ALIASES.get(key, {}).items():
            seed["aliases"].append({"contract_key": key, "app_name": app_name, "alias": alias})
        wbf.close()
        wbv.close()

    out = os.path.join(os.path.dirname(__file__), "billing_seed.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, indent=1)
    print("\nwrote", out, "size", os.path.getsize(out))
    print("items", len(seed["items"]), "stages", len(seed["stages"]), "opening_rows", len(seed["opening_rows"]), "rules", len(seed["rules"]))


if __name__ == "__main__":
    main()
