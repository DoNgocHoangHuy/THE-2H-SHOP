"""SQLite database layer and seed data for The 2H Garden Workwear."""
from __future__ import annotations

import json
import os
import secrets
import sqlite3
import sys
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

import bcrypt

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "the2h.db"


def get_db_path() -> Path:
    override = os.environ.get("THE2H_DB_PATH") or os.environ.get("LOAMY_DB_PATH")
    return Path(override) if override else DEFAULT_DB_PATH


HALF_SHEETS = {
    "ga": "/assets/garments/ga_half.webp?v=2",
    "gb": "/assets/garments/gb_half.webp?v=2",
    "gc": "/assets/garments/gc_half.webp?v=2",
    "gd": "/assets/garments/gd_half.webp?v=2",
    "ge": "/assets/garments/ge_half.webp?v=2",
    "gf": "/assets/garments/gf_half.webp?v=2",
    "ba": "/assets/garments/ba_half.webp?v=2",
    "bb": "/assets/garments/bb_half.webp?v=2",
    "bc": "/assets/garments/bc_half.webp?v=2",
    "bd": "/assets/garments/bd_half.webp?v=2",
    "be": "/assets/garments/be_half.webp?v=2",
    "fa": "/assets/models/fa_half.webp?v=2",
    "fb": "/assets/models/fb_half.webp?v=2",
    "fc": "/assets/models/fc_half.webp?v=2",
    "fd": "/assets/models/fd_half.webp?v=2",
    "fe": "/assets/models/fe_half.webp?v=2",
    "ff": "/assets/models/ff_half.webp?v=2",
    "ka": "/assets/models/ka_half.webp?v=2",
    "kb": "/assets/models/kb_half.webp?v=2",
}

SHEETS = {
    "ga": ["/assets/garments/ga.webp?v=2", 3504, 2336],
    "gb": ["/assets/garments/gb.webp?v=2", 3504, 2336],
    "gc": ["/assets/garments/gc.webp?v=2", 3504, 2336],
    "gd": ["/assets/garments/gd.webp?v=2", 3504, 2336],
    "ge": ["/assets/garments/ge.webp?v=2", 3504, 2336],
    "gf": ["/assets/garments/gf.webp?v=2", 3504, 2336],
    "ba": ["/assets/garments/ba.webp?v=2", 3504, 2336],
    "bb": ["/assets/garments/bb.webp?v=2", 3504, 2336],
    "bc": ["/assets/garments/bc.webp?v=2", 3504, 2336],
    "bd": ["/assets/garments/bd.webp?v=2", 3504, 2336],
    "be": ["/assets/garments/be.webp?v=2", 3504, 2336],
    "fa": ["/assets/models/fa.webp?v=2", 2048, 1360],
    "fb": ["/assets/models/fb.webp?v=2", 2048, 1360],
    "fc": ["/assets/models/fc.webp?v=2", 2048, 1360],
    "fd": ["/assets/models/fd.webp?v=2", 2048, 1360],
    "fe": ["/assets/models/fe.webp?v=2", 2048, 1360],
    "ff": ["/assets/models/ff.webp?v=2", 2048, 1360],
    "ka": ["/assets/models/ka.webp?v=2", 2048, 1360],
    "kb": ["/assets/models/kb.webp?v=2", 2048, 1360],
    "to": ["/assets/tote/to.webp?v=2", 2048, 1360],
    "bu": ["/assets/tote/bu.webp?v=2", 2048, 1360],
}

SEED_PRODUCTS = [
    {
        "id": 0, "slug": "chore-coat", "name": "Chore Coat", "category": "Coats",
        "price_eur": 290, "rail_height": 252, "is_tall": 0, "default_size_idx": 2,
        "front_box": ["ga", 196, 44, 972, 1080], "back_box": ["ba", 192, 28, 968, 1080],
        "clip": [191, 268, 108, 92], "bunch_box": [12, 124, 504, 420],
        "material_html": "Olive cotton canvas, roomy cut,<br>three patch pockets, horn buttons",
        "short_desc": "Durable cotton canvas. Roomy fit, working pockets.",
        "long_desc_html": "A hardwearing coat for wet mornings,<br>in a canvas that softens with use.",
        "composition": "100% cotton",
        "variants": [("XS", 5), ("S", 9), ("M", 12), ("L", 7)],
    },
    {
        "id": 1, "slug": "clay-overshirt", "name": "Clay Overshirt", "category": "Shirts",
        "price_eur": 165, "rail_height": 252, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ga", 1388, 44, 2112, 1080], "back_box": ["ba", 1376, 28, 2124, 1092],
        "clip": [191, 270, 117, 96], "bunch_box": [520, 120, 1016, 416],
        "material_html": "Brushed cotton twill, straight cut,<br>chest pocket, curved hem",
        "short_desc": "Brushed cotton twill. Straight cut, curved hem.",
        "long_desc_html": "An easy layer for cool evenings,<br>dyed the colour of a flowerpot.",
        "composition": "100% cotton",
        "variants": [("S", 8), ("M", 14), ("L", 10), ("XL", 4)],
    },
    {
        "id": 2, "slug": "allotment-dungaree", "name": "Allotment Dungaree", "category": "Dungarees",
        "price_eur": 245, "rail_height": 405, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["ga", 2736, 20, 3104, 1128], "back_box": ["ba", 2728, 12, 3112, 1132],
        "clip": [[88,167],[121,152],[152,230],[183,300],[273,300],[300,235],[333,152],[367,165],[362,215],[330,300],[460,300],[460,1385],[0,1385],[0,300],[122,300],[98,215]],
        "bunch_box": [1032, 124, 1528, 416],
        "material_html": "Washed denim twill, relaxed cut,<br>utility pockets, adjustable straps",
        "short_desc": "Washed denim twill. Relaxed, with utility pockets.",
        "long_desc_html": "A hardwearing dungaree for garden work,<br>in a washed denim that softens with use.",
        "composition": "100% cotton",
        "variants": [("XS", 3), ("S", 7), ("M", 9), ("L", 5)],
    },
    {
        "id": 3, "slug": "bench-apron", "name": "Bench Apron", "category": "Aprons",
        "price_eur": 95, "rail_height": 330, "is_tall": 1, "default_size_idx": 0,
        "front_box": ["ga", 360, 1200, 812, 2296], "back_box": ["ba", 352, 1196, 816, 2300],
        "clip": [[0,300],[20,270],[60,225],[135,232],[140,200],[175,138],[181,165],[163,268],[306,268],[306,225],[287,140],[318,185],[342,270],[460,300],[460,1116],[0,1116]],
        "bunch_box": [1544, 120, 2036, 428],
        "material_html": "Heavy cream canvas, leather strap,<br>two deep pockets, long ties",
        "short_desc": "Heavy cream canvas. Leather strap, deep pockets.",
        "long_desc_html": "A long apron for potting and pruning,<br>with room for twine and a trowel.",
        "composition": "100% cotton",
        "variants": [("ONE", 18), ("TALL", 6)],
    },
    {
        "id": 4, "slug": "striped-shirt", "name": "Striped Shirt", "category": "Shirts",
        "price_eur": 115, "rail_height": 257, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ga", 1388, 1204, 2116, 2276], "back_box": ["ba", 1384, 1196, 2116, 2284],
        "clip": [187, 271, 118, 90], "bunch_box": [12, 560, 504, 852],
        "material_html": "Striped cotton poplin, easy cut,<br>button-down collar, one pocket",
        "short_desc": "Cotton poplin. Breathable, easy movement.",
        "long_desc_html": "A light shirt for hot greenhouses,<br>cut long enough to stay tucked in.",
        "composition": "100% cotton",
        "variants": [("XS", 6), ("S", 11), ("M", 13), ("L", 8)],
    },
    {
        "id": 5, "slug": "moss-trouser", "name": "Moss Trouser", "category": "Trousers",
        "price_eur": 185, "rail_height": 345, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["ga", 2664, 1180, 3176, 2296], "back_box": ["ba", 2656, 1176, 3184, 2300],
        "clip": [113], "bunch_box": [524, 588, 1012, 856],
        "material_html": "Dense cotton drill, wide leg,<br>double pleats, side pockets",
        "short_desc": "Dense cotton drill. Pleated, with a wide leg.",
        "long_desc_html": "A wide trouser that bends when you do,<br>pleated at the waist for easy kneeling.",
        "composition": "100% cotton",
        "variants": [("34", 4), ("36", 8), ("38", 11), ("40", 5)],
    },
    {
        "id": 6, "slug": "quilted-vest", "name": "Quilted Vest", "category": "Vests",
        "price_eur": 175, "rail_height": 232, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gb", 392, 20, 1020, 1056], "back_box": ["bb", 388, 20, 1020, 1056],
        "clip": [165, 297, 150, 116], "bunch_box": [1032, 556, 1524, 852],
        "material_html": "Diamond quilted cotton, light fill,<br>corduroy binding, two pockets",
        "short_desc": "Diamond quilted cotton. Light, with a warm fill.",
        "long_desc_html": "A warm layer that leaves arms free,<br>for digging on a frosty morning.",
        "composition": "Cotton, wool fill",
        "variants": [("XS", 2), ("S", 9), ("M", 10), ("L", 6)],
    },
    {
        "id": 7, "slug": "cream-jumper", "name": "Cream Jumper", "category": "Knitwear",
        "price_eur": 160, "rail_height": 254, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gb", 1360, 20, 2136, 1072], "back_box": ["bb", 1360, 20, 2144, 1068],
        "clip": [183, 280, 117, 93], "bunch_box": [1544, 572, 2040, 852],
        "material_html": "Undyed lambswool, relaxed cut,<br>ribbed collar, cuffs and hem",
        "short_desc": "Undyed lambswool. Relaxed, with ribbed cuffs.",
        "long_desc_html": "A soft jumper in its natural colour,<br>knitted thick enough for March.",
        "composition": "100% lambswool",
        "variants": [("S", 7), ("M", 12), ("L", 8), ("XL", 3)],
    },
    {
        "id": 8, "slug": "canvas-trouser", "name": "Canvas Trouser", "category": "Trousers",
        "price_eur": 195, "rail_height": 340, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["gb", 2540, 28, 3068, 1120], "back_box": ["bb", 2532, 20, 3072, 1124],
        "clip": [121], "bunch_box": [12, 1020, 504, 1280],
        "material_html": "Sturdy cotton canvas, wide leg,<br>front pleats, turn-up length",
        "short_desc": "Sturdy cotton canvas. Relaxed, wide leg.",
        "long_desc_html": "A sturdy trouser for muddy borders,<br>long enough to turn up twice.",
        "composition": "100% cotton",
        "variants": [("34", 5), ("36", 9), ("38", 10), ("40", 4)],
    },
    {
        "id": 9, "slug": "field-jacket", "name": "Field Jacket", "category": "Coats",
        "price_eur": 320, "rail_height": 264, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gb", 232, 1156, 1152, 2244], "back_box": ["bb", 236, 1148, 1156, 2244],
        "clip": [203, 266, 92, 78], "bunch_box": [524, 988, 1016, 1280],
        "material_html": "Waxed navy cotton, corduroy collar,<br>four flap pockets, storm cuffs",
        "short_desc": "Waxed navy cotton. Four pockets, cord collar.",
        "long_desc_html": "A waxed jacket for all-day drizzle,<br>and it gets better every season.",
        "composition": "Waxed cotton",
        "variants": [("S", 4), ("M", 8), ("L", 6), ("XL", 2)],
    },
    {
        "id": 10, "slug": "ochre-cardigan", "name": "Ochre Cardigan", "category": "Knitwear",
        "price_eur": 210, "rail_height": 260, "is_tall": 0, "default_size_idx": 2,
        "front_box": ["gb", 1336, 1156, 2160, 2232], "back_box": ["bb", 1328, 1148, 2168, 2232],
        "clip": [183, 276, 118, 92], "bunch_box": [1032, 996, 1528, 1280],
        "material_html": "Chunky lambswool rib, easy cut,<br>two pockets, horn buttons",
        "short_desc": "Chunky lambswool rib. Easy, with two pockets.",
        "long_desc_html": "A chunky cardigan for the last light,<br>with pockets for seed packets.",
        "composition": "100% lambswool",
        "variants": [("XS", 4), ("S", 7), ("M", 9), ("L", 5)],
    },
    {
        "id": 11, "slug": "kneeler-trouser", "name": "Kneeler Trouser", "category": "Trousers",
        "price_eur": 190, "rail_height": 350, "is_tall": 1, "default_size_idx": 1,
        "front_box": ["gb", 2544, 1156, 3068, 2296], "back_box": ["bb", 2540, 1148, 3072, 2296],
        "clip": [119], "bunch_box": [1544, 1028, 2036, 1284],
        "material_html": "Charcoal moleskin, straight leg,<br>patch pockets, doubled knees",
        "short_desc": "Charcoal moleskin. Straight, with doubled knees.",
        "long_desc_html": "A tough trouser with doubled knees,<br>made for time spent on the ground.",
        "composition": "Cotton moleskin",
        "variants": [("30", 5), ("32", 11), ("34", 8), ("36", 4)],
    },
    {
        "id": 12, "slug": "orchard-waxed-parka", "name": "Orchard Waxed Parka", "category": "Coats",
        "price_eur": 345, "rail_height": 266, "is_tall": 0, "default_size_idx": 2,
        "front_box": ["gc", 156, 36, 1012, 1096], "back_box": ["bc", 156, 36, 1012, 1096],
        "clip": [188, 272, 95, 78], "bunch_box": [520, 120, 1016, 416],
        "material_html": "Rust waxed cotton, storm hood,<br>brass snaps, twin bellows pockets",
        "short_desc": "Rust waxed cotton. Storm hood and deep bellows pockets.",
        "long_desc_html": "A weatherproof hooded parka for squally orchard runs,<br>cut generously to layer over thick wool knitwear.",
        "composition": "Waxed cotton",
        "variants": [("XS", 4), ("S", 8), ("M", 11), ("L", 7), ("XL", 3)],
    },
    {
        "id": 13, "slug": "linen-potting-smock", "name": "Linen Potting Smock", "category": "Shirts",
        "price_eur": 145, "rail_height": 254, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gc", 1348, 36, 2154, 1094], "back_box": ["bc", 1348, 36, 2154, 1094],
        "clip": [190, 270, 105, 86], "bunch_box": [12, 124, 504, 420],
        "material_html": "Heavy sage Irish linen, pullover cut,<br>mandarin placket, wide front pouch",
        "short_desc": "Heavy sage Irish linen. Pullover cut, kangaroo pocket.",
        "long_desc_html": "A breathable gardener smock for warm potting days,<br>with a roomy front pouch for twine and secateurs.",
        "composition": "100% Irish linen",
        "variants": [("XS", 6), ("S", 10), ("M", 12), ("L", 8)],
    },
    {
        "id": 14, "slug": "selvedge-utility-pant", "name": "Selvedge Utility Pant", "category": "Trousers",
        "price_eur": 215, "rail_height": 346, "is_tall": 1, "default_size_idx": 1,
        "front_box": ["gc", 2666, 36, 3172, 1134], "back_box": ["bc", 2666, 36, 3172, 1134],
        "clip": [145], "bunch_box": [1032, 124, 1528, 416],
        "material_html": "Raw indigo selvedge denim, straight leg,<br>hammer loop, deep carpenter pockets",
        "short_desc": "Raw indigo selvedge denim. Carpenter pockets, hammer loop.",
        "long_desc_html": "Hardwearing selvedge work pants built for digging,<br>developing unique fades through every planting season.",
        "composition": "100% selvedge cotton",
        "variants": [("30", 5), ("32", 9), ("34", 10), ("36", 6)],
    },
    {
        "id": 15, "slug": "fisherman-rib-sweater", "name": "Fisherman Rib Sweater", "category": "Knitwear",
        "price_eur": 195, "rail_height": 256, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gc", 210, 1204, 956, 2262], "back_box": ["bc", 210, 1204, 956, 2262],
        "clip": [182, 278, 124, 102], "bunch_box": [1032, 556, 1524, 852],
        "material_html": "Pine-green British wool, chunky rib,<br>saddle shoulder, snug storm cuffs",
        "short_desc": "Pine-green British wool. Heavy fisherman rib knit.",
        "long_desc_html": "A dense pine-green wool jumper knitted for cold mornings,<br>trapping warmth without restricting your reach.",
        "composition": "100% British wool",
        "variants": [("S", 7), ("M", 11), ("L", 9), ("XL", 4)],
    },
    {
        "id": 16, "slug": "corduroy-overshirt", "name": "Corduroy Overshirt", "category": "Shirts",
        "price_eur": 175, "rail_height": 256, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gc", 1342, 1204, 2158, 2264], "back_box": ["bc", 1342, 1204, 2158, 2264],
        "clip": [190, 272, 116, 94], "bunch_box": [12, 1020, 504, 1280],
        "material_html": "Espresso wide-wale cotton corduroy,<br>twin flap chest pockets, horn buttons",
        "short_desc": "Espresso wide-wale corduroy. Twin buttoned chest pockets.",
        "long_desc_html": "A plush earth-toned overshirt for crisp autumn light,<br>heavy enough to wear open as a mid-season jacket.",
        "composition": "100% cotton corduroy",
        "variants": [("S", 8), ("M", 13), ("L", 9), ("XL", 5)],
    },
    {
        "id": 17, "slug": "garden-work-short", "name": "Garden Work Short", "category": "Shorts",
        "price_eur": 125, "rail_height": 218, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gc", 2582, 1236, 3256, 2080], "back_box": ["bc", 2582, 1236, 3256, 2080],
        "clip": [128], "bunch_box": [1544, 572, 2040, 852],
        "material_html": "Stone cotton drill, knee length,<br>front pleats, deep tool pockets",
        "short_desc": "Stone cotton drill. Pleated, knee-length utility short.",
        "long_desc_html": "A cool, tough summer short for greenhouse work,<br>with deep pockets that keep seed packets dry.",
        "composition": "100% cotton drill",
        "variants": [("30", 6), ("32", 12), ("34", 10), ("36", 5)],
    },
    {
        "id": 18, "slug": "orchard-trench-coat", "name": "Orchard Trench Coat", "category": "Coats",
        "price_eur": 365, "rail_height": 310, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["gd", 229, 35, 938, 1110], "back_box": ["bd", 229, 45, 935, 1114],
        "clip": [190, 270, 112, 92], "bunch_box": [1544, 120, 2036, 428],
        "material_html": "Stone cotton gabardine, raglan cut,<br>horn buttons, storm cape yoke",
        "short_desc": "Stone cotton gabardine. Raglan sleeves, shower-resistant.",
        "long_desc_html": "A generous long mac cut for misty morning walks,<br>wide enough across the shoulder to slip over thick wool.",
        "composition": "100% cotton gabardine",
        "variants": [("XS", 4), ("S", 7), ("M", 10), ("L", 6), ("XL", 3)],
    },
    {
        "id": 19, "slug": "harbour-wool-cardigan", "name": "Harbour Wool Cardigan", "category": "Knitwear",
        "price_eur": 225, "rail_height": 262, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gd", 1370, 68, 2132, 1083], "back_box": ["bd", 1357, 60, 2145, 1101],
        "clip": [182, 278, 118, 94], "bunch_box": [1032, 124, 1528, 416],
        "material_html": "Slate-blue cable-knit lambswool,<br>shawl collar, horn buttons, patch pockets",
        "short_desc": "Slate-blue cable lambswool. Warm shawl collar, patch pockets.",
        "long_desc_html": "A heavyweight fisherman cable cardigan in heather slate,<br>knitted densely to keep chill air off the back.",
        "composition": "100% lambswool",
        "variants": [("S", 6), ("M", 11), ("L", 8), ("XL", 4)],
    },
    {
        "id": 20, "slug": "olive-canvas-dungaree", "name": "Olive Canvas Dungaree", "category": "Dungarees",
        "price_eur": 255, "rail_height": 400, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["gd", 2733, 23, 3104, 1116], "back_box": ["bd", 2722, 27, 3117, 1114],
        "clip": [[88,167],[121,152],[152,230],[183,300],[273,300],[300,235],[333,152],[367,165],[362,215],[330,300],[460,300],[460,1385],[0,1385],[0,300],[122,300],[98,215]],
        "bunch_box": [12, 124, 504, 420],
        "material_html": "Heavy olive cotton duck canvas,<br>brass overall clasps, bib tool pocket",
        "short_desc": "Heavy olive cotton canvas. Brass clasps, wide working leg.",
        "long_desc_html": "Built from dense 14oz olive canvas for heavy digging,<br>with deep hip pockets and reinforced seams.",
        "composition": "100% cotton canvas",
        "variants": [("XS", 4), ("S", 8), ("M", 10), ("L", 6)],
    },
    {
        "id": 21, "slug": "ochre-corduroy-dungaree", "name": "Ochre Corduroy Dungaree", "category": "Dungarees",
        "price_eur": 260, "rail_height": 400, "is_tall": 1, "default_size_idx": 1,
        "front_box": ["gd", 398, 1190, 768, 2284], "back_box": ["bd", 386, 1195, 779, 2283],
        "clip": [[88,167],[121,152],[152,230],[183,300],[273,300],[300,235],[333,152],[367,165],[362,215],[330,300],[460,300],[460,1385],[0,1385],[0,300],[122,300],[98,215]],
        "bunch_box": [1032, 996, 1528, 1280],
        "material_html": "Harvest-ochre wide-wale corduroy,<br>antique brass hardware, relaxed utility fit",
        "short_desc": "Wide-wale ochre corduroy. Soft, warm and roomy cut.",
        "long_desc_html": "Plush harvest-toned corduroy dungarees for cool autumn beds,<br>tailored with extra ease for kneeling and layering.",
        "composition": "100% cotton corduroy",
        "variants": [("XS", 5), ("S", 9), ("M", 11), ("L", 5)],
    },
    {
        "id": 22, "slug": "charcoal-twill-dungaree", "name": "Charcoal Twill Dungaree", "category": "Dungarees",
        "price_eur": 250, "rail_height": 400, "is_tall": 1, "default_size_idx": 2,
        "front_box": ["gd", 1571, 1190, 1930, 2284], "back_box": ["bd", 1554, 1195, 1948, 2282],
        "clip": [[88,167],[121,152],[152,230],[183,300],[273,300],[300,235],[333,152],[367,165],[362,215],[330,300],[460,300],[460,1385],[0,1385],[0,300],[122,300],[98,215]],
        "bunch_box": [1544, 1028, 2036, 1284],
        "material_html": "Charcoal herringbone cotton twill,<br>double-front knees, side tool loop",
        "short_desc": "Charcoal herringbone twill. Doubled knees, carpenter pockets.",
        "long_desc_html": "Hardwearing dark charcoal overalls with doubled knee panels,<br>made to brush off soil and last season after season.",
        "composition": "100% cotton twill",
        "variants": [("XS", 3), ("S", 8), ("M", 10), ("L", 7)],
    },
    {
        "id": 23, "slug": "indigo-denim-apron", "name": "Indigo Denim Apron", "category": "Aprons",
        "price_eur": 105, "rail_height": 325, "is_tall": 1, "default_size_idx": 0,
        "front_box": ["gd", 2711, 1218, 3128, 2252], "back_box": ["bd", 2686, 1214, 3152, 2279],
        "clip": [[0,300],[20,270],[60,225],[135,232],[140,200],[175,138],[181,165],[163,268],[306,268],[306,225],[287,140],[318,185],[342,270],[460,300],[460,1116],[0,1116]],
        "bunch_box": [1032, 124, 1528, 416],
        "material_html": "Raw indigo denim, tan leather cross-straps,<br>brass rivets, three deep tool pockets",
        "short_desc": "Raw indigo denim. Leather cross-back straps, brass rivets.",
        "long_desc_html": "Cross-back straps keep weight off your neck during long potting shifts,<br>cut in sturdy indigo denim that patinas cleanly.",
        "composition": "100% cotton denim & leather",
        "variants": [("ONE", 16), ("TALL", 8)],
    },
    {
        "id": 24, "slug": "waxed-split-apron", "name": "Waxed Split Apron", "category": "Aprons",
        "price_eur": 120, "rail_height": 325, "is_tall": 1, "default_size_idx": 0,
        "front_box": ["ge", 278, 38, 896, 1114], "back_box": ["be", 342, 49, 824, 1117],
        "clip": [[0,300],[20,270],[60,225],[135,232],[140,200],[175,138],[181,165],[163,268],[306,268],[306,225],[287,140],[318,185],[342,270],[460,300],[460,1116],[0,1116]],
        "bunch_box": [524, 588, 1012, 856],
        "material_html": "Forest-olive waxed cotton, split-leg cut,<br>cotton webbing straps, twin tool pockets",
        "short_desc": "Waxed olive split-leg apron. Repels water when kneeling.",
        "long_desc_html": "A traditional split-leg potting apron in dry-waxed cotton,<br>designed to wrap cleanly around both knees on damp paths.",
        "composition": "Waxed cotton",
        "variants": [("ONE", 14), ("TALL", 7)],
    },
    {
        "id": 25, "slug": "rust-linen-apron", "name": "Rust Linen Apron", "category": "Aprons",
        "price_eur": 90, "rail_height": 325, "is_tall": 1, "default_size_idx": 0,
        "front_box": ["ge", 1493, 40, 2010, 1116], "back_box": ["be", 1494, 50, 2008, 1116],
        "clip": [[0,300],[20,270],[60,225],[135,232],[140,200],[175,138],[181,165],[163,268],[306,268],[306,225],[287,140],[318,185],[342,270],[460,300],[460,1116],[0,1116]],
        "bunch_box": [520, 120, 1016, 416],
        "material_html": "Washed terracotta Irish linen, cross-back,<br>no-tie slip-on straps, twin square pockets",
        "short_desc": "Washed terracotta Irish linen. Slip-on cross-back pinafore.",
        "long_desc_html": "A breezy slip-on pinafore apron for summer greenhouse harvesting,<br>with wide linen straps and two generous hip pockets.",
        "composition": "100% Irish linen",
        "variants": [("ONE", 20), ("TALL", 9)],
    },
    {
        "id": 26, "slug": "waxed-utility-vest", "name": "Waxed Utility Vest", "category": "Vests",
        "price_eur": 210, "rail_height": 236, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ge", 2583, 56, 3257, 1100], "back_box": ["be", 2577, 75, 3261, 1103],
        "clip": [165, 297, 145, 112], "bunch_box": [524, 988, 1016, 1280],
        "material_html": "Dry-waxed navy cotton, corduroy collar,<br>brass snaps, four bellows flap pockets",
        "short_desc": "Waxed navy cotton gilet. Cord collar, four flap pockets.",
        "long_desc_html": "A weatherproof sleeveless shell for showery spring mornings,<br>keeping dry tools and twine close to hand.",
        "composition": "Waxed cotton",
        "variants": [("XS", 4), ("S", 8), ("M", 11), ("L", 7)],
    },
    {
        "id": 27, "slug": "fleece-garden-vest", "name": "Fleece Garden Vest", "category": "Vests",
        "price_eur": 185, "rail_height": 236, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ge", 239, 1224, 925, 2264], "back_box": ["be", 234, 1243, 931, 2268],
        "clip": [165, 297, 145, 112], "bunch_box": [1544, 572, 2040, 852],
        "material_html": "Undyed cream shearling wool fleece,<br>olive canvas zip chest pocket, stand collar",
        "short_desc": "Natural cream wool fleece. Stand collar, zip chest pocket.",
        "long_desc_html": "Lofty shearling wool warmth that layers smoothly under a chore coat,<br>finished with an olive canvas pocket for keys and labels.",
        "composition": "80% lambswool, 20% cotton",
        "variants": [("XS", 5), ("S", 9), ("M", 12), ("L", 6)],
    },
    {
        "id": 28, "slug": "canvas-tool-vest", "name": "Canvas Tool Vest", "category": "Vests",
        "price_eur": 165, "rail_height": 236, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ge", 1412, 1224, 2091, 2267], "back_box": ["be", 1405, 1243, 2095, 2274],
        "clip": [165, 297, 145, 112], "bunch_box": [12, 124, 504, 420],
        "material_html": "Sage-moss heavy cotton canvas, V-neck,<br>horn buttons, four bellows pockets, tool tab",
        "short_desc": "Sage-moss heavy canvas. Four tool pockets, rear cinch.",
        "long_desc_html": "An airy V-neck work vest with structured utility pockets,<br>fitted with a brass rear cinch tab for a neat line.",
        "composition": "100% cotton canvas",
        "variants": [("XS", 4), ("S", 10), ("M", 12), ("L", 8)],
    },
    {
        "id": 29, "slug": "olive-fatigue-short", "name": "Olive Fatigue Short", "category": "Shorts",
        "price_eur": 130, "rail_height": 218, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["ge", 2520, 1270, 3317, 2240], "back_box": ["be", 2520, 1270, 3317, 2267],
        "clip": [128], "bunch_box": [524, 588, 1012, 856],
        "material_html": "Olive cotton sateen, knee length,<br>large patch front pockets, buttoned rear flaps",
        "short_desc": "Olive cotton sateen. Rectangular fatigue pockets, roomy cut.",
        "long_desc_html": "Relaxed knee-length fatigue shorts in reverse cotton sateen,<br>built with wide pockets for shears and garden string.",
        "composition": "100% cotton sateen",
        "variants": [("30", 5), ("32", 11), ("34", 10), ("36", 6)],
    },
    {
        "id": 30, "slug": "indigo-denim-short", "name": "Indigo Denim Work Short", "category": "Shorts",
        "price_eur": 135, "rail_height": 218, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gf", 425, 108, 1324, 1099], "back_box": ["gf", 427, 1276, 1323, 2268],
        "clip": [128], "bunch_box": [1032, 124, 1528, 416],
        "material_html": "Washed indigo carpenter denim,<br>contrast topstitching, side rule pocket & loop",
        "short_desc": "Washed indigo carpenter denim. Hammer loop, deep pockets.",
        "long_desc_html": "Summer carpenter shorts cut in tough washed indigo denim,<br>complete with reinforced rear pockets and side rule slot.",
        "composition": "100% cotton denim",
        "variants": [("30", 6), ("32", 12), ("34", 9), ("36", 5)],
    },
    {
        "id": 31, "slug": "terracotta-canvas-short", "name": "Terracotta Canvas Short", "category": "Shorts",
        "price_eur": 128, "rail_height": 218, "is_tall": 0, "default_size_idx": 1,
        "front_box": ["gf", 2177, 108, 3076, 1099], "back_box": ["gf", 2178, 1276, 3077, 2267],
        "clip": [128], "bunch_box": [520, 120, 1016, 416],
        "material_html": "Clay-terracotta heavy cotton duck,<br>double front pleats, buttoned rear welt pockets",
        "short_desc": "Clay-terracotta cotton duck. Double pleats, cool wide cut.",
        "long_desc_html": "Earth-dyed canvas shorts with generous double front pleats,<br>moving comfortably through warm days in the beds.",
        "composition": "100% cotton canvas",
        "variants": [("30", 7), ("32", 11), ("34", 9), ("36", 5)],
    },
]

# Boutique interleaved rail sequence (4 balanced waves of 8; never two identical categories adjacent)
RAIL_SORT_ORDER = [
    0, 1, 2, 3, 19, 17, 6, 8,
    12, 4, 20, 25, 7, 30, 26, 5,
    18, 16, 21, 23, 15, 31, 27, 11,
    9, 13, 22, 24, 10, 29, 28, 14,
]
RAIL_ORDER_MAP = {pid: pos for pos, pid in enumerate(RAIL_SORT_ORDER)}

SEED_LOOKS = [
    {
        "id": 0, "who": "HER",
        "alt_text": "Woman in a chore coat, striped shirt and canvas trousers, carrying a watering can",
        "front_box": ["fa", 72, 40, 632, 1320], "back_box": ["ka", 140, 32, 720, 1332],
        "center_x": [405, 372], "garment_ids": [0, 4, 8],
    },
    {
        "id": 1, "who": "HIM",
        "alt_text": "Man in a clay overshirt and canvas apron, carrying a trowel",
        "front_box": ["fa", 1412, 52, 1916, 1316], "back_box": ["ka", 1384, 32, 1892, 1332],
        "center_x": [1650, 1652], "garment_ids": [1, 3],
    },
    {
        "id": 2, "who": "HER",
        "alt_text": "Young woman in a quilted vest, cream jumper and moss trousers, carrying a basket",
        "front_box": ["fb", 48, 20, 608, 1340], "back_box": ["kb", 132, 16, 694, 1340],
        "center_x": [398, 356], "garment_ids": [6, 7, 5],
    },
    {
        "id": 3, "who": "HIM",
        "alt_text": "Man in a waxed field jacket, cream jumper and kneeler trousers, with a garden fork",
        "front_box": ["fb", 752, 8, 1272, 1340], "back_box": ["kb", 744, 8, 1284, 1340],
        "center_x": [1030, 1000], "garment_ids": [9, 7, 11],
    },
    {
        "id": 4, "who": "HER",
        "alt_text": "Woman in an ochre cardigan, striped shirt and moss trousers, carrying a potted herb",
        "front_box": ["fb", 1440, 32, 1928, 1340], "back_box": ["kb", 1412, 28, 1916, 1340],
        "center_x": [1675, 1676], "garment_ids": [10, 4, 5],
    },
    {
        "id": 5, "who": "HIM",
        "alt_text": "Young man in denim dungarees and a cream jumper, carrying seedlings",
        "front_box": ["fa", 796, 40, 1248, 1316], "back_box": ["ka", 784, 28, 1240, 1332],
        "center_x": [1024, 1012], "garment_ids": [2, 7],
    },
    {
        "id": 6, "who": "HER",
        "alt_text": "Young woman in an orchard waxed parka and selvedge utility pants, carrying wildflowers",
        "front_box": ["fc", 116, 56, 622, 1326], "back_box": ["fc", 116, 56, 622, 1326],
        "center_x": [405, 405], "garment_ids": [12, 14],
    },
    {
        "id": 7, "who": "HIM",
        "alt_text": "Young man in a sage linen potting smock and stone work shorts, carrying a herb pot",
        "front_box": ["fc", 815, 40, 1242, 1325], "back_box": ["fc", 815, 40, 1242, 1325],
        "center_x": [1024, 1024], "garment_ids": [13, 17],
    },
    {
        "id": 8, "who": "HER",
        "alt_text": "Young woman in a pine-green fisherman rib sweater and canvas trousers, carrying harvested carrots",
        "front_box": ["fc", 1346, 57, 1843, 1325], "back_box": ["fc", 1346, 57, 1843, 1325],
        "center_x": [1649, 1649], "garment_ids": [15, 8],
    },
    {
        "id": 9, "who": "HIM",
        "alt_text": "Young man in an espresso corduroy overshirt, striped shirt and selvedge utility pants, carrying a brass mister",
        "front_box": ["fd", 164, 26, 626, 1343], "back_box": ["fd", 164, 26, 626, 1343],
        "center_x": [391, 391], "garment_ids": [16, 4, 14],
    },
    {
        "id": 10, "who": "HER",
        "alt_text": "Young woman in a sage linen potting smock, cream bench apron and moss trousers, holding lavender",
        "front_box": ["fd", 811, 50, 1308, 1342], "back_box": ["fd", 811, 50, 1308, 1342],
        "center_x": [1026, 1026], "garment_ids": [13, 3, 5],
    },
    {
        "id": 11, "who": "HIM",
        "alt_text": "Young man in an orchard waxed parka, fisherman rib sweater and kneeler trousers, carrying a garden trug",
        "front_box": ["fd", 1350, 27, 1916, 1342], "back_box": ["fd", 1350, 27, 1916, 1342],
        "center_x": [1679, 1679], "garment_ids": [12, 15, 11],
    },
    {
        "id": 12, "who": "HER",
        "alt_text": "Young woman in a stone gabardine trench coat, slate cable-knit cardigan and selvedge utility pants, carrying a herb basket",
        "front_box": ["fe", 57, 130, 606, 1281], "back_box": ["fe", 57, 130, 606, 1281],
        "center_x": [382, 382], "garment_ids": [18, 19, 14],
    },
    {
        "id": 13, "who": "HIM",
        "alt_text": "Young man in a cream shearling fleece vest, olive canvas dungarees and striped shirt, holding secateurs and eucalyptus",
        "front_box": ["fe", 814, 83, 1337, 1283], "back_box": ["fe", 814, 83, 1337, 1283],
        "center_x": [1024, 1024], "garment_ids": [27, 20, 4],
    },
    {
        "id": 14, "who": "HER",
        "alt_text": "Young woman in a rust linen cross-back apron, cream lambswool jumper and moss trousers, holding potted rosemary",
        "front_box": ["fe", 1460, 132, 1858, 1281], "back_box": ["fe", 1460, 132, 1858, 1281],
        "center_x": [1676, 1676], "garment_ids": [25, 7, 5],
    },
    {
        "id": 15, "who": "HIM",
        "alt_text": "Young man in a navy waxed utility vest, clay overshirt and charcoal twill dungarees, carrying a watering can",
        "front_box": ["ff", 115, 80, 644, 1308], "back_box": ["ff", 115, 80, 644, 1308],
        "center_x": [439, 439], "garment_ids": [26, 1, 22],
    },
    {
        "id": 16, "who": "HER",
        "alt_text": "Young woman in a sage canvas tool vest, striped shirt and terracotta canvas shorts, holding a trowel and garden twine",
        "front_box": ["ff", 814, 138, 1237, 1307], "back_box": ["ff", 814, 138, 1237, 1307],
        "center_x": [1026, 1026], "garment_ids": [28, 4, 31],
    },
    {
        "id": 17, "who": "HIM",
        "alt_text": "Young man in an indigo denim apron, sage linen potting smock and olive fatigue shorts, carrying a wooden seed crate",
        "front_box": ["ff", 1419, 82, 1822, 1308], "back_box": ["ff", 1419, 82, 1822, 1308],
        "center_x": [1623, 1623], "garment_ids": [23, 13, 29],
    },
]

SEED_PROMOS = [
    ("PLANT2027", "10% off planting season order", "percent", 10, 0, 1),
    ("SHED15", "€15 off orders €150+", "fixed", 15, 150, 1),
    ("THE2H20", "20% off orders €300+", "percent", 20, 300, 1),
]

SEED_REVIEWS = [
    (0, "Hannah Reid", "Cotswolds, UK", 5, "Breaks in like an heirloom coat",
     "Wore the Chore Coat through three weeks of pruning roses and shifting compost. The 14oz canvas shrugs off thorns and the three patch pockets hold secateurs, twine and seed labels without sagging.", 1),
    (9, "Minh Tran", "Da Lat, VN", 5, "Dry through four hours of highland mist",
     "Tested the waxed Field Jacket in early-morning highland drizzle. Water beads straight off the shoulders, and the corduroy collar stays comfortable when buttoned up against wind.", 1),
    (2, "Freya Lind", "Bristol, UK", 5, "Best potting-bench dungarees I own",
     "Deep leg cut lets you kneel on damp soil without pulling at the straps. Softened noticeably after the first cold wash while keeping its structure.", 1),
    (3, "Tomasz Kowalski", "Kew, UK", 5, "Heavy canvas that actually protects",
     "The leather neck strap distributes weight properly when the pockets are full of bulbs and a trowel. Zero strain after an entire afternoon at the potting bench.", 1),
    (7, "Linh Nguyen", "Hanoi, VN", 5, "Warm without overheating",
     "Undyed lambswool has that honest raw texture you rarely find now. Thick rib cuffs stay put when pushed up to the elbows.", 0),
    (11, "Callum Bryce", "Edinburgh, UK", 4, "Doubled knees save your trousers",
     "Moleskin feels warm and sturdy on cold stone paths. Sizing runs generously — I took 32 and still have room for thermals underneath.", 1),
    (12, "An Pham", "Saigon, VN", 5, "Màu đất nung cực kỳ nổi bật",
     "Áo parka phủ sáp chống mưa rất ổn, mũ rộng vừa vặn và hai túi hộp để được cả điện thoại lẫn kéo cắt cành.", 1),
    (13, "Sophie Clarke", "Bath, UK", 5, "My go-to summer greenhouse smock",
     "Heavy Irish linen drapes beautifully and breathes even at 28°C. The front kangaroo pouch is genuinely useful.", 1),
    (14, "Huy Hoang", "Hanoi, VN", 5, "Denim selvedge dày dặn, lên dáng đẹp",
     "Quần ống đứng rất dễ phối cùng áo sơ mi hoặc áo len. Túi phụ bên hông chắc chắn, đường may tỉ mỉ.", 1),
    (15, "Nora Lindqvist", "Malmo, SE", 5, "Chunky pine wool built for frost",
     "Rich forest-pine tone looks even better in person. Warm enough to skip a coat on crisp sunny mornings.", 0),
]


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=10000")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def db_session(immediate: bool = False) -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        if immediate:
            conn.isolation_level = None
            conn.execute("BEGIN IMMEDIATE")
        yield conn
        if immediate:
            if conn.in_transaction:
                conn.execute("COMMIT")
        else:
            conn.commit()
    except Exception:
        if immediate:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
        else:
            conn.rollback()
        raise
    finally:
        conn.close()


def cleanup_stale_sessions(cart_ttl_days: int = 30) -> dict[str, int]:
    """Delete expired auth sessions and abandoned cart sessions older than cart_ttl_days."""
    now_iso = utc_now()
    cart_cutoff = (datetime.now(timezone.utc) - timedelta(days=cart_ttl_days)).isoformat(timespec="seconds")
    with db_session() as conn:
        s_cur = conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now_iso,))
        c_cur = conn.execute("DELETE FROM cart_sessions WHERE updated_at < ?", (cart_cutoff,))
        return {"expired_sessions": s_cur.rowcount, "stale_carts": c_cur.rowcount}


def _hash_password(raw: str) -> str:
    return bcrypt.hashpw(raw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def init_db() -> None:
    """Create tables if needed and seed initial catalog, looks, promos, and demo accounts."""
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                phone TEXT DEFAULT '',
                address TEXT DEFAULT '',
                city TEXT DEFAULT '',
                postal_code TEXT DEFAULT '',
                country TEXT DEFAULT 'United Kingdom',
                role TEXT NOT NULL DEFAULT 'customer',
                email_verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                price_eur INTEGER NOT NULL,
                material_html TEXT NOT NULL,
                short_desc TEXT NOT NULL,
                long_desc_html TEXT NOT NULL,
                composition TEXT NOT NULL,
                rail_height INTEGER NOT NULL,
                is_tall INTEGER NOT NULL DEFAULT 0,
                front_box_json TEXT NOT NULL,
                back_box_json TEXT NOT NULL,
                clip_json TEXT NOT NULL,
                bunch_box_json TEXT NOT NULL,
                default_size_idx INTEGER NOT NULL DEFAULT 0,
                custom_front_image TEXT DEFAULT NULL,
                custom_back_image TEXT DEFAULT NULL,
                hanger_style TEXT NOT NULL DEFAULT 'auto',
                active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS product_variants (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                size_label TEXT NOT NULL,
                stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
                sort_order INTEGER NOT NULL DEFAULT 0,
                UNIQUE(product_id, size_label)
            );

            CREATE TABLE IF NOT EXISTS looks (
                id INTEGER PRIMARY KEY,
                who TEXT NOT NULL,
                alt_text TEXT NOT NULL,
                front_box_json TEXT NOT NULL,
                back_box_json TEXT NOT NULL,
                center_x_json TEXT NOT NULL,
                garment_ids_json TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS promo_codes (
                code TEXT PRIMARY KEY,
                description TEXT NOT NULL,
                discount_type TEXT NOT NULL,
                discount_value INTEGER NOT NULL,
                min_subtotal INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS cart_sessions (
                cart_token TEXT PRIMARY KEY,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                promo_code TEXT DEFAULT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cart_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                cart_token TEXT NOT NULL REFERENCES cart_sessions(cart_token) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                size_label TEXT NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 1,
                UNIQUE(cart_token, product_id, size_label)
            );

            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_code TEXT NOT NULL UNIQUE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                email TEXT NOT NULL,
                full_name TEXT NOT NULL,
                phone TEXT NOT NULL,
                address TEXT NOT NULL,
                city TEXT NOT NULL,
                postal_code TEXT NOT NULL,
                country TEXT NOT NULL,
                payment_method TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'confirmed',
                subtotal_eur INTEGER NOT NULL,
                kit_discount_eur INTEGER NOT NULL DEFAULT 0,
                promo_code TEXT DEFAULT NULL,
                promo_discount_eur INTEGER NOT NULL DEFAULT 0,
                shipping_eur INTEGER NOT NULL DEFAULT 0,
                total_eur INTEGER NOT NULL,
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS order_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
                product_name TEXT NOT NULL,
                size_label TEXT NOT NULL,
                unit_price_eur INTEGER NOT NULL,
                quantity INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS reviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                author_name TEXT NOT NULL,
                author_location TEXT DEFAULT '',
                rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                verified_purchase INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS subscribers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                lang TEXT NOT NULL DEFAULT 'en',
                created_at TEXT NOT NULL
            );
            """
        )

        # Idempotent schema migrations for existing DBs
        prod_cols = {r["name"] for r in conn.execute("PRAGMA table_info(products)").fetchall()}
        if "custom_front_image" not in prod_cols:
            conn.execute("ALTER TABLE products ADD COLUMN custom_front_image TEXT DEFAULT NULL")
        if "custom_back_image" not in prod_cols:
            conn.execute("ALTER TABLE products ADD COLUMN custom_back_image TEXT DEFAULT NULL")
        if "hanger_style" not in prod_cols:
            conn.execute("ALTER TABLE products ADD COLUMN hanger_style TEXT NOT NULL DEFAULT 'auto'")
        user_cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "email_verified" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0")

        oi_cols = {r["name"]: r for r in conn.execute("PRAGMA table_info(order_items)").fetchall()}
        if "product_id" in oi_cols and oi_cols["product_id"]["notnull"] == 1:
            conn.execute("PRAGMA foreign_keys=OFF")
            conn.executescript(
                """
                CREATE TABLE order_items_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
                    product_name TEXT NOT NULL,
                    size_label TEXT NOT NULL,
                    unit_price_eur INTEGER NOT NULL,
                    quantity INTEGER NOT NULL
                );
                INSERT INTO order_items_new (id, order_id, product_id, product_name, size_label, unit_price_eur, quantity)
                SELECT id, order_id, product_id, product_name, size_label, unit_price_eur, quantity FROM order_items;
                DROP TABLE order_items;
                ALTER TABLE order_items_new RENAME TO order_items;
                """
            )
            conn.execute("PRAGMA foreign_keys=ON")

        # Seed / upsert products with boutique interleaved rail ordering
        for idx, p in enumerate(SEED_PRODUCTS):
            rail_pos = RAIL_ORDER_MAP.get(p["id"], idx)
            existing_p = conn.execute("SELECT id, sort_order FROM products WHERE id = ?", (p["id"],)).fetchone()
            if not existing_p:
                conn.execute(
                    """
                    INSERT INTO products (
                        id, slug, name, category, price_eur, material_html, short_desc,
                        long_desc_html, composition, rail_height, is_tall, front_box_json,
                        back_box_json, clip_json, bunch_box_json, default_size_idx, active, sort_order
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (
                        p["id"], p["slug"], p["name"], p["category"], p["price_eur"],
                        p["material_html"], p["short_desc"], p["long_desc_html"],
                        p["composition"], p["rail_height"], p["is_tall"],
                        json.dumps(p["front_box"]), json.dumps(p["back_box"]),
                        json.dumps(p["clip"]), json.dumps(p["bunch_box"]),
                        p["default_size_idx"], rail_pos,
                    ),
                )
                for s_idx, (size_label, stock) in enumerate(p["variants"]):
                    conn.execute(
                        "INSERT OR IGNORE INTO product_variants (product_id, size_label, stock, sort_order) VALUES (?, ?, ?, ?)",
                        (p["id"], size_label, stock, s_idx),
                    )
            elif existing_p["sort_order"] != rail_pos:
                conn.execute("UPDATE products SET sort_order = ? WHERE id = ?", (rail_pos, p["id"]))

        # Seed / upsert looks so each model displays its true worn outfit cleanly
        for idx, lk in enumerate(SEED_LOOKS):
            existing_lk = conn.execute(
                "SELECT id, garment_ids_json FROM looks WHERE id = ?", (lk["id"],)
            ).fetchone()
            target_gids = json.dumps(lk["garment_ids"])
            if not existing_lk:
                conn.execute(
                    """
                    INSERT INTO looks (id, who, alt_text, front_box_json, back_box_json, center_x_json, garment_ids_json, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        lk["id"], lk["who"], lk["alt_text"],
                        json.dumps(lk["front_box"]), json.dumps(lk["back_box"]),
                        json.dumps(lk["center_x"]), target_gids, idx,
                    ),
                )
            elif existing_lk["garment_ids_json"] != target_gids:
                conn.execute(
                    "UPDATE looks SET alt_text = ?, garment_ids_json = ? WHERE id = ?",
                    (lk["alt_text"], target_gids, lk["id"]),
                )

        # Seed promo codes
        for code, desc, dtype, dval, min_sub, active in SEED_PROMOS:
            conn.execute(
                "INSERT OR IGNORE INTO promo_codes (code, description, discount_type, discount_value, min_subtotal, active) VALUES (?, ?, ?, ?, ?, ?)",
                (code, desc, dtype, dval, min_sub, active),
            )

        # Seed initial admin from environment variables (never hardcoded in frontend UI)
        now = utc_now()
        admin_email = os.environ.get("THE2H_ADMIN_EMAIL", "admin@the2h.shop").strip().lower()
        admin_password_env = os.environ.get("THE2H_ADMIN_PASSWORD", "").strip()
        existing_admin = conn.execute("SELECT id FROM users WHERE role = 'admin' LIMIT 1").fetchone()
        if not existing_admin:
            if admin_password_env:
                raw_admin_pw = admin_password_env
            else:
                raw_admin_pw = secrets.token_urlsafe(14)
                print(
                    f"[The 2H] Initialized admin account '{admin_email}' with generated password: {raw_admin_pw}\n"
                    f"[The 2H] Tip: set THE2H_ADMIN_EMAIL and THE2H_ADMIN_PASSWORD in your environment or .env file.",
                    file=sys.stderr,
                )
            conn.execute(
                """
                INSERT INTO users (email, password_hash, full_name, phone, address, city, postal_code, country, role, email_verified, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', 1, ?)
                """,
                (
                    admin_email, _hash_password(raw_admin_pw),
                    "Clara Admin", "+44 1604 555019", "2H Orchard Row",
                    "The 2H Studio", "NN6 8SW", "United Kingdom", now,
                ),
            )

        # Ensure Look 2 back_box fits the wider wicker basket cleanly on updated model sheets
        conn.execute(
            "UPDATE looks SET back_box_json = ? WHERE id = 2",
            (json.dumps(["kb", 132, 16, 694, 1340]),),
        )

        # Seed demo customer, sample orders, reviews & subscribers ONLY when THE2H_SEED_DEMO=1 (dev/test mode)
        seed_demo = os.environ.get("THE2H_SEED_DEMO", "0").strip().lower() in ("1", "true", "yes")
        if seed_demo:
            demo_user = conn.execute("SELECT id FROM users WHERE email = ?", ("gardener@the2h.shop",)).fetchone()
            if not demo_user:
                cur = conn.execute(
                    """
                    INSERT INTO users (email, password_hash, full_name, phone, address, city, postal_code, country, role, email_verified, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'customer', 1, ?)
                    """,
                    (
                        "gardener@the2h.shop", _hash_password("plant2027"),
                        "Arthur Meadow", "+44 7700 900412", "14 Potting Lane",
                        "Market Harborough", "LE16 7AB", "United Kingdom", now,
                    ),
                )
                demo_user_id = cur.lastrowid
            else:
                demo_user_id = demo_user["id"]

            if conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 0:
                cur = conn.execute(
                    """
                    INSERT INTO orders (
                        order_code, user_id, email, full_name, phone, address, city, postal_code, country,
                        payment_method, status, subtotal_eur, kit_discount_eur, promo_code, promo_discount_eur,
                        shipping_eur, total_eur, notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        "2H-2027-A1B2C3D4", demo_user_id, "gardener@the2h.shop", "Arthur Meadow",
                        "+44 7700 900412", "14 Potting Lane", "Market Harborough", "LE16 7AB", "United Kingdom",
                        "card", "shipped", 600, 40, None, 0, 0, 560,
                        "Leave by the greenhouse door.", now,
                    ),
                )
                o1 = cur.lastrowid
                conn.executemany(
                    "INSERT INTO order_items (order_id, product_id, product_name, size_label, unit_price_eur, quantity) VALUES (?, ?, ?, ?, ?, ?)",
                    [
                        (o1, 0, "Chore Coat", "M", 290, 1),
                        (o1, 4, "Striped Shirt", "S", 115, 1),
                        (o1, 8, "Canvas Trouser", "38", 195, 1),
                    ],
                )

                cur2 = conn.execute(
                    """
                    INSERT INTO orders (
                        order_code, user_id, email, full_name, phone, address, city, postal_code, country,
                        payment_method, status, subtotal_eur, kit_discount_eur, promo_code, promo_discount_eur,
                        shipping_eur, total_eur, notes, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        "2H-2027-E5F6G7H8", None, "eloise.fenn@example.com", "Eloise Fenn",
                        "+44 7700 900881", "3 Orchard Cottages", "Cirencester", "GL7 2PQ", "United Kingdom",
                        "bank", "confirmed", 260, 20, "PLANT2027", 24, 12, 228,
                        "", now,
                    ),
                )
                o2 = cur2.lastrowid
                conn.executemany(
                    "INSERT INTO order_items (order_id, product_id, product_name, size_label, unit_price_eur, quantity) VALUES (?, ?, ?, ?, ?, ?)",
                    [
                        (o2, 1, "Clay Overshirt", "M", 165, 1),
                        (o2, 3, "Bench Apron", "ONE", 95, 1),
                    ],
                )

            for pid, author, loc, rating, title, body, verified in SEED_REVIEWS:
                if not conn.execute(
                    "SELECT 1 FROM reviews WHERE product_id = ? AND author_name = ?",
                    (pid, author),
                ).fetchone():
                    conn.execute(
                        """
                        INSERT INTO reviews (product_id, author_name, author_location, rating, title, body, verified_purchase, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (pid, author, loc, rating, title, body, verified, now),
                    )

            if conn.execute("SELECT COUNT(*) FROM subscribers").fetchone()[0] == 0:
                conn.executemany(
                    "INSERT OR IGNORE INTO subscribers (email, lang, created_at) VALUES (?, ?, ?)",
                    [
                        ("gardener@the2h.shop", "en", now),
                        ("vuon.dalat@example.com", "vi", now),
                    ],
                )
