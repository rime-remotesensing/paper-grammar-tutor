"""Phase 6.2 -- math regions of selected PDF lines, from the PDF's own font information.

A born-digital paper typesets mathematics in dedicated math fonts (TeX: CMMI / CMSY / CMEX /
MSBM ...; Word: Cambria Math; STIX / XITS / Latin Modern Math). Their spans mark where a formula
is, so the formula can be cut out of the page image and recognised as LaTeX, instead of passing
its scattered glyph text into the English text (PyMuPDF puts a fraction's numerator and
denominator, a sum's limits, on lines of their own: "g(x) = . As |x|" / "1" / "1+exp(−x)").

All decisions come from geometry and font names:
  - a span is math when its font is a math font; a TeX roman / bold font (CMR, CMBX ...) counts as
    math only when the document does not set its body text in Computer / Latin Modern;
  - lines form VISUAL ROWS: a line whose vertical centre lies in another line's band of the same
    column (a numerator, a denominator, limits, the next piece of the same baseline) joins that
    line's row;
  - an inline formula is a run of consecutive math spans of a row in x order (whitespace between
    math spans joins them; any other text span ends the run);
  - a display formula is a row whose visible characters are mostly math and that has no text-font
    word of three or more letters (a handful of words typeset inside displays -- "if",
    "otherwise", "for", "and", "where" -- excepted), together with the display rows directly
    below it in the same column; "(N)" at its right is its equation number (tag);
  - a region is cut only where its member lines are selected whole, or where its text can be found
    in a partially selected line: otherwise the formula stays as its raw text, never dropped.
Nothing here decides LaTeX: the PaddleOCR service recognises each region from its image.
"""
from __future__ import annotations

import contextlib
import contextvars
import re
from dataclasses import dataclass, field
from typing import Optional, Protocol, Sequence

STRONG_MATH_FONT = re.compile(
    r"(?:^|\+)(?:CMMI|CMSY|CMEX|CMBSY|CMMIB|MSAM|MSBM|EUFM|EURM|EUSM|EUEX|RSFS|STMARY|WASY|LMMath|"
    r"MathematicalPi|MathPi|AdvPSMP|Euclid|MTExtra|MT-Extra|Symbol)|Math",
    re.IGNORECASE,
)
TEX_ROMAN_FONT = re.compile(r"(?:^|\+)(?:CMR|CMBX|CMSS|CMTI|CMSL|LMRoman|CMU)", re.IGNORECASE)
CM_TEXT_FONT = re.compile(r"(?:^|\+)(?:CMR|LMRoman|CMU|SFRM)", re.IGNORECASE)
EQUATION_NUMBER = re.compile(r"^\(\s*(\d{1,3}(?:\.\d{1,3})?[a-z]?)\s*\)$")
TEXT_WORD = re.compile(r"[A-Za-z]{3,}")
DISPLAY_WORDS = {"if", "otherwise", "for", "and", "where", "with", "subject", "such", "that", "else", "when", "all"}
# operator / function names typeset in a formula's text font ("exp", "log"): part of the formula,
# never prose words
OPERATOR_WORDS = {"exp", "log", "ln", "lg", "max", "min", "sin", "cos", "tan", "sinh", "cosh", "tanh", "arg", "argmax", "argmin",
                  "det", "lim", "sup", "inf", "mod", "var", "cov", "tr", "diag", "sgn", "sign", "softmax", "relu", "sigmoid", "logit", "erf"}
# fonts whose characters are what they print (TeX's Computer / Latin Modern, Unicode math and
# text fonts): only their text may be written as LaTeX directly; any other font (a publisher font
# re-encoding theta as "h", "=" as a Latin-1 letter) is recognised from the formula's image
TRUSTED_ENCODING_FONT = re.compile(
    r"(?:^|\+)(?:CM|LM|SF|EU|MSAM|MSBM|RSFS|STIX|XITS|Cambria|TeXGyre|LatinModern|NimbusRom|NimbusSan|Times|Helvetica|Arial|"
    r"Symbol|DejaVu|Libertin|Linux|Palatino|URWPalladio|Utopia|Charter|MinionPro|MyriadPro|Lato|Calibri)",
    re.IGNORECASE,
)
# text-layer characters that are not readable text: control codes, private use, replacement char
# -- a formula font without a Unicode mapping
UNREADABLE_CHAR = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ue000-\uf8ff\ufffd]")
ITALIC_FONT = re.compile(r"Italic|Oblique|-(?:Bold)?It$|-BI$", re.IGNORECASE)
ITALIC_VARIABLE_MAX = 3
DISPLAY_MATH_SHARE = 0.6
ROW_BAND_EXTENSION = 0.25
DISPLAY_ROW_GAP = 1.2
PLACEHOLDER_OPEN, PLACEHOLDER_CLOSE = "", ""

# the page's symbolic fonts (PDF font descriptor flag "Symbolic", set by the caller per page): a
# formula font whatever its name ("AdvP4C4E74"), since text fonts are declared non-symbolic
_symbolic_fonts: contextvars.ContextVar[frozenset] = contextvars.ContextVar("symbolic_fonts", default=frozenset())


@contextlib.contextmanager
def using_symbolic_fonts(fonts):
    token = _symbolic_fonts.set(frozenset(fonts))
    try:
        yield
    finally:
        _symbolic_fonts.reset(token)


def _base_font(name: str) -> str:
    return name.split("+", 1)[1] if "+" in name[:8] else name


class SpanLike(Protocol):
    text: str
    bbox: tuple[float, float, float, float]
    size: float
    font: str


class LineLike(Protocol):
    text: str
    bbox: tuple[float, float, float, float]
    spans: Sequence[SpanLike]


def body_uses_cm_text(lines: Sequence[LineLike]) -> bool:
    """True when most text characters are set in a Computer / Latin Modern roman font."""
    counts = {True: 0, False: 0}
    for line in lines:
        for span in line.spans:
            if not STRONG_MATH_FONT.search(span.font):
                counts[bool(CM_TEXT_FONT.search(span.font))] += len(span.text.strip())
    return counts[True] > counts[False]


def is_math_span(span: SpanLike, cm_text: bool) -> bool:
    if not span.text.strip():
        return False
    if STRONG_MATH_FONT.search(span.font) or _base_font(span.font) in _symbolic_fonts.get():
        return True
    visible = span.text.strip()
    if len(UNREADABLE_CHAR.findall(visible)) * 2 >= len(visible):
        # glyphs the text layer cannot spell (a formula font without a Unicode mapping) -- not a
        # word with one unmapped ligature in it
        return True
    return not cm_text and bool(TEX_ROMAN_FONT.search(span.font))


def _union(a, b):
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


@dataclass
class Region:
    """One formula: its member spans as (line index, span index), its page-normalised box, whether
    it is a display formula, its equation number, the PDF's own text of it."""

    members: list[tuple[int, int]]
    bbox: tuple[float, float, float, float]
    display: bool
    tag: Optional[str] = None
    source_text: str = ""
    tag_members: list[tuple[int, int]] = field(default_factory=list)
    # an inline formula of a text font (find_script_formulas): the character range of its one line
    # (offsets in the line's span texts joined) and its LaTeX, written from the PDF's characters
    char_range: Optional[tuple[int, int]] = None
    latex: Optional[str] = None


@dataclass
class _CoreLine:
    bbox: tuple[float, float, float, float]


def _core_bbox(line: LineLike) -> tuple[float, float, float, float]:
    """The line's box with a robust vertical extent: the median top / bottom of its visible spans.
    PyMuPDF's own line box can be several text lines tall when one glyph (an accent, a big
    delimiter) carries tall font metrics, which would make the next prose lines look like pieces
    of the same row."""
    spans = [s for s in line.spans if s.text.strip()] or list(line.spans)
    if not spans:
        return line.bbox
    tops = sorted(s.bbox[1] for s in spans)
    bottoms = sorted(s.bbox[3] for s in spans)
    return (min(s.bbox[0] for s in spans), tops[len(tops) // 2], max(s.bbox[2] for s in spans), bottoms[len(bottoms) // 2])


def _rows(lines: Sequence[LineLike], columns: Sequence[str]) -> list[list[int]]:
    lines = [_CoreLine(_core_bbox(line)) for line in lines]  # type: ignore[assignment]
    """Visual rows: groups of line indexes (in selection order of their first line)."""
    parent = list(range(len(lines)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def centre_in_band(a: LineLike, b: LineLike) -> bool:
        """a's vertical centre lies in b's band, extended by ROW_BAND_EXTENSION of b's height --
        a superscript / subscript / numerator / denominator / limit of b's row, or the next piece
        of the same baseline, but never the next line of a paragraph (line spacing >= 1.2)."""
        ay = (a.bbox[1] + a.bbox[3]) / 2
        bh = b.bbox[3] - b.bbox[1]
        return b.bbox[1] - bh * ROW_BAND_EXTENSION <= ay <= b.bbox[3] + bh * ROW_BAND_EXTENSION

    width = lambda line: line.bbox[2] - line.bbox[0]  # noqa: E731
    centre = lambda line: (line.bbox[1] + line.bbox[3]) / 2  # noqa: E731
    near = lambda a, b: a.bbox[0] <= b.bbox[2] + 0.05 and b.bbox[0] <= a.bbox[2] + 0.05  # noqa: E731
    # same baseline (each centre in the other's band): pieces of one row, any width
    for i, a in enumerate(lines):
        for j in range(i + 1, len(lines)):
            b = lines[j]
            overlap = min(a.bbox[3], b.bbox[3]) - max(a.bbox[1], b.bbox[1])
            shorter = min(a.bbox[3] - a.bbox[1], b.bbox[3] - b.bbox[1])
            # ... and genuinely on one baseline: overlapping by half the shorter line (a tall
            # glyph reaching into the next prose line is not that line's piece)
            if columns[i] == columns[j] and near(a, b) and centre_in_band(a, b) and centre_in_band(b, a) and overlap >= 0.5 * shorter:
                parent[find(i)] = find(j)
    # one way only (a numerator, denominator, limit, a lone super- / subscript): the line joins its
    # ONE nearest host clearly wider than itself -- joining every host it touches would chain the
    # two prose lines around a superscript into one row; the next prose line never joins a tall
    # operator above it
    for i, a in enumerate(lines):
        hosts = [
            j for j, b in enumerate(lines)
            if j != i and columns[i] == columns[j] and near(a, b) and centre_in_band(a, b) and not centre_in_band(b, a) and width(a) <= 0.6 * width(b)
        ]
        if hosts:
            j = min(hosts, key=lambda j: abs(centre(a) - centre(lines[j])))
            parent[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(lines)):
        groups.setdefault(find(i), []).append(i)
    return sorted(groups.values(), key=lambda g: min(g))


def _row_spans(lines: Sequence[LineLike], row: list[int]) -> list[tuple[int, int]]:
    spans = [(li, si) for li in row for si in range(len(lines[li].spans))]
    return sorted(spans, key=lambda m: lines[m[0]].spans[m[1]].bbox[0])


def _is_display_row(lines: Sequence[LineLike], members: list[tuple[int, int]], cm_text: bool) -> tuple[bool, list[tuple[int, int]], Optional[str]]:
    visible = [m for m in members if lines[m[0]].spans[m[1]].text.strip()]
    tag, tag_members = None, []
    if visible:
        last = lines[visible[-1][0]].spans[visible[-1][1]]
        match = EQUATION_NUMBER.match(last.text.strip())
        if match:
            tag, tag_members, visible = match.group(1), [visible[-1]], visible[:-1]
    if not visible:
        return False, [], None
    math = sum(len(lines[l].spans[s].text.strip()) for l, s in visible if is_math_span(lines[l].spans[s], cm_text))
    # text-font characters of a formula row: digits, single letters (variables in an italic text
    # font), punctuation and operator names are neutral -- only words count against the formula.
    # A short italic token of a text font is a variable name too: an equation editor (MathType,
    # Word) sets "AB", "uv", even "for" in the body's italic font, with only its symbols in a
    # symbol font -- prose italics (emphasis, "et al.", a species name) are longer words, or share
    # their row with upright words
    text_words = [w.lower() for l, s in visible if not is_math_span(lines[l].spans[s], cm_text)
                  for w in re.findall(r"[A-Za-z]{2,}", lines[l].spans[s].text)
                  if not (ITALIC_FONT.search(_base_font(lines[l].spans[s].font)) and len(w) <= ITALIC_VARIABLE_MAX)]
    counted = sum(len(w) for w in text_words if w not in OPERATOR_WORDS)
    words = [w for w in text_words if len(w) >= 3 and w not in OPERATOR_WORDS]
    display = math > 0 and math / (math + counted) >= DISPLAY_MATH_SHARE and all(w in DISPLAY_WORDS for w in words)
    return display, (tag_members if display else []), (tag if display else None)


def find_regions(lines: Sequence[LineLike], columns: Sequence[str], cm_text: bool) -> list[Region]:
    """Every formula of `lines`, in reading order (of its first line)."""
    rows = _rows(lines, columns)
    info = []
    for row in rows:
        members = _row_spans(lines, row)
        display, tag_members, tag = _is_display_row(lines, members, cm_text)
        body = [m for m in members if m not in tag_members]
        info.append({"row": row, "members": members, "display": display, "tag_members": tag_members, "tag": tag, "bbox": _members_bbox(lines, body)})

    # display formulas: display rows of one column clustered by proximity (a formula over several
    # rows -- aligned equations, a sum whose limits form rows of their own -- in any line order),
    # then every other row lying mostly inside a cluster's box (limits, a stray piece) joins it
    parent = list(range(len(info)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # an equation number written as a row of its own at the right margin ("(3)") is the tag of the
    # display row beside it (vertical centre within that row's extent)
    for t, r in enumerate(info):
        visible = [m for m in r["members"] if lines[m[0]].spans[m[1]].text.strip()]
        text = "".join(lines[l].spans[s].text for l, s in visible).strip()
        match = EQUATION_NUMBER.match(text)
        if not match or r["bbox"] is None:
            continue
        cy = (r["bbox"][1] + r["bbox"][3]) / 2
        hosts = [i for i, h in enumerate(info) if h["display"] and h["bbox"] is not None and not h["tag"] and h["bbox"][1] <= cy <= h["bbox"][3] and h["bbox"][2] <= r["bbox"][0] + 0.01]
        if hosts:
            host = min(hosts, key=lambda i: r["bbox"][0] - info[i]["bbox"][2])
            info[host]["tag"], info[host]["tag_members"] = match.group(1), list(visible)
            r["tag_row_of"] = host

    disp = [i for i, r in enumerate(info) if r["display"] and r["bbox"] is not None]
    tags_of: dict[int, set[str]] = {i: ({info[i]["tag"]} if info[i]["tag"] else set()) for i in disp}
    for a in disp:
        for b in disp:
            if a >= b or columns[info[a]["row"][0]] != columns[info[b]["row"][0]]:
                continue
            ba, bb = info[a]["bbox"], info[b]["bbox"]
            gap = max(ba[1], bb[1]) - min(ba[3], bb[3])
            height = max(ba[3] - ba[1], bb[3] - bb[1], 0.005)
            horizontal = ba[0] <= bb[2] + 0.03 and bb[0] <= ba[2] + 0.03
            ra, rb = find(a), find(b)
            # two differently numbered equations are two formulas, however close
            if gap <= height * DISPLAY_ROW_GAP and horizontal and ra != rb and not (tags_of[ra] and tags_of[rb] and tags_of[ra] != tags_of[rb]):
                parent[ra] = rb
                tags_of[rb] = tags_of[rb] | tags_of[ra]
    clusters: dict[int, list[int]] = {}
    for i in disp:
        clusters.setdefault(find(i), []).append(i)
    claimed: set[int] = {i for i, r in enumerate(info) if "tag_row_of" in r}
    regions: list[Region] = []
    for idxs in clusters.values():
        bbox = info[idxs[0]]["bbox"]
        for i in idxs[1:]:
            bbox = _union(bbox, info[i]["bbox"])
        # rows inside the formula's box that are pure math (limits, a stray piece), never prose
        for i, r in enumerate(info):
            if i in idxs or i in claimed or r["display"] or r["bbox"] is None:
                continue
            words = [w for l, s in r["members"] if not is_math_span(lines[l].spans[s], cm_text) for w in TEXT_WORD.findall(lines[l].spans[s].text) if w.lower() not in OPERATOR_WORDS]
            if not words and (_inside_share(r["bbox"], bbox) >= 0.7 or _stacked_on(r["bbox"], bbox)):
                idxs.append(i)
                bbox = _union(bbox, r["bbox"])
        members = [m for i in sorted(idxs) for m in info[i]["members"] if m not in info[i]["tag_members"]]
        tag_members = [m for i in idxs for m in info[i]["tag_members"]]
        tag = next((info[i]["tag"] for i in sorted(idxs) if info[i]["tag"]), None)
        claimed.update(idxs)
        regions.append(Region(members=members, bbox=bbox, display=True, tag=tag, source_text=_text(lines, members), tag_members=tag_members))

    # inline formulas: runs of consecutive math spans of every other row
    for i, r in enumerate(info):
        if i in claimed:
            continue
        run: list[tuple[int, int]] = []
        pending: list[tuple[int, int]] = []
        for m in r["members"] + [None]:  # type: ignore[list-item]
            span = lines[m[0]].spans[m[1]] if m is not None else None
            if span is not None and is_math_span(span, cm_text):
                run += pending + [m]
                pending = []
            elif span is not None and run and not pending and _is_script_of(span, lines[run[-1][0]].spans[run[-1][1]]):
                run.append(m)
            elif span is not None and not span.text.strip() and run:
                pending.append(m)
            else:
                if run:
                    for part in _split_across_prose_lines(lines, run):
                        regions.append(Region(members=part, bbox=_members_bbox(lines, part), display=False, source_text=_text(lines, part)))
                run, pending = [], []
    return sorted(regions, key=lambda reg: min(l for l, _ in reg.members))


def has_prose_beside(page_lines: Sequence[LineLike], region: Region, region_lines: Sequence[LineLike], cm_text: bool) -> bool:
    """A line of the page that is not the region's own (its member / tag indexes refer to
    `region_lines`), at the height of the region's box (its centre within it), beside it and
    carrying prose words: the region is a piece of a sentence's line (an inline sum whose limits
    PyMuPDF sets as lines of their own), never a display formula, which stands on its own line."""
    own = {id(region_lines[l]) for l, _ in region.members + region.tag_members}
    x0, y0, x1, y1 = region.bbox
    for line in page_lines:
        if id(line) in own:
            continue
        cy = (line.bbox[1] + line.bbox[3]) / 2
        if not (y0 <= cy <= y1) or line.bbox[2] < x0 - 0.05 or line.bbox[0] > x1 + 0.05:
            continue
        words = [w.lower() for span in line.spans if not is_math_span(span, cm_text)
                 for w in TEXT_WORD.findall(span.text) if not (ITALIC_FONT.search(_base_font(span.font)) and len(w) <= ITALIC_VARIABLE_MAX)]
        if any(w not in DISPLAY_WORDS and w not in OPERATOR_WORDS for w in words):
            return True
    return False


def _split_across_prose_lines(lines, run):
    """An inline formula never spans two prose lines: when its spans come from two or more WIDE
    lines (prose, not a fraction's narrow numerator / denominator) that do not overlap vertically,
    each span goes to the wide line nearest to it vertically."""
    cores = {l: _core_bbox(lines[l]) for l, _ in run}
    wide = [l for l, b in cores.items() if b[2] - b[0] >= 0.2]
    wide = sorted(set(wide), key=lambda l: cores[l][1])
    distinct = [w for k, w in enumerate(wide) if k == 0 or cores[w][1] >= cores[wide[k - 1]][3] - 0.3 * (cores[w][3] - cores[w][1])]
    if len(distinct) < 2:
        return [run]
    parts: dict[int, list] = {w: [] for w in distinct}
    for l, s in run:
        b = lines[l].spans[s].bbox
        cy = (b[1] + b[3]) / 2
        host = min(distinct, key=lambda w: abs(cy - (cores[w][1] + cores[w][3]) / 2))
        parts[host].append((l, s))
    return [p for w, p in parts.items() if any(lines[l].spans[s].text.strip() for l, s in p)]


def _stacked_on(row_bbox, formula_bbox) -> bool:
    """A short row directly above or below a formula's box, horizontally within it: a numerator /
    denominator / limit that PyMuPDF set as a line of its own."""
    height = max(row_bbox[3] - row_bbox[1], 1e-6)
    inside_x = formula_bbox[0] - 0.005 <= row_bbox[0] and row_bbox[2] <= formula_bbox[2] + 0.005
    gap = max(formula_bbox[1] - row_bbox[3], row_bbox[1] - formula_bbox[3])
    narrow = (row_bbox[2] - row_bbox[0]) <= 0.6 * max(formula_bbox[2] - formula_bbox[0], 1e-6)
    return inside_x and narrow and gap <= height


def _is_script_of(span, base) -> bool:
    """`span` is a sub- / superscript of `base`: clearly smaller, touching it, a few characters."""
    text = span.text.strip()
    return bool(text) and len(text) <= 3 and span.size <= 0.8 * base.size and span.bbox[0] - base.bbox[2] <= 0.004


def _inside_share(inner, outer) -> float:
    w = max(0.0, min(inner[2], outer[2]) - max(inner[0], outer[0]))
    h = max(0.0, min(inner[3], outer[3]) - max(inner[1], outer[1]))
    area = max((inner[2] - inner[0]) * (inner[3] - inner[1]), 1e-9)
    return w * h / area



def _members_bbox(lines, members):
    boxes = [lines[l].spans[s].bbox for l, s in members if lines[l].spans[s].text.strip()]
    if not boxes:
        return None
    bbox = boxes[0]
    for b in boxes[1:]:
        bbox = _union(bbox, b)
    return bbox


def _text(lines, members):
    """The PDF's own text of a formula (kept as the fallback shown when recognition fails); glyphs
    the text layer cannot spell become "?"."""
    text = " ".join(lines[l].spans[s].text.strip() for l, s in members if lines[l].spans[s].text.strip())
    return re.sub(r"\s+", " ", UNREADABLE_CHAR.sub("?", text)).strip()


# --- inline formulas of a text font with sub- / superscripts ------------------------------
#
# An equation editor (MathType, Word) or a publisher's typesetting writes an inline formula in the
# body's own font: "Q(AB|uv" in Times italic / roman with a smaller "k" lowered beside it, "r" with a
# raised "AB". No span is in a math font, so the formula is not found by its font; as plain text
# its scripts collapse into the word ("uvk", "rAB"). The script itself is the evidence: a clearly
# smaller span raised or lowered against the character before it, when that character is a
# variable -- an italic letter of a short italic token, a Greek letter, a digit or closing bracket
# of such a token. An upright word before it (a citation "[49]", a footnote, "km²", "CO₂") or a
# period ("et al.¹") is never a variable. The formula is the run of non-blank characters around
# the scripts, plus a following "= <number>"; its LaTeX is written from the PDF's characters (no
# guess), or the formula is left as text when a character has no known spelling.

SCRIPT_SIZE_RATIO = 0.8
SCRIPT_SHIFT = 0.08  # share of the base's height the script's centre lies above / below the base's
SCRIPT_TOUCH = 0.006  # page widths between a base and its script
SCRIPT_CHARS = re.compile(r"^[A-Za-z0-9+\-−=,′'*∗ ]{1,6}$|^[α-ωΑ-Ω]{1,2}$")
RUN_CHARS = re.compile(r"[A-Za-z0-9α-ωΑ-Ωϵϑϕℓ()\[\]|/+\-−=<>≤≥′'∗*,.∈]")
TRAILING_PUNCT = ",.;:"
FOLLOWING_RELATION = re.compile(r"^(\s*)([=<>≤≥≈≠])(\s*)(−?\d+(?:\.\d+)?)(?![\w.])")


def _is_italic(span: SpanLike) -> bool:
    return bool(ITALIC_FONT.search(_base_font(span.font)))


def _script_kind(span: SpanLike, base: SpanLike, before: SpanLike) -> Optional[str]:
    """'^' / '_' when `span` is a superscript / subscript of `base`: clearly smaller, touching the
    span `before` it (the base, or the base's other script: "r" with "AB" above, then "k" below),
    its centre raised / lowered against the base's."""
    if not span.text.strip() or span.size > SCRIPT_SIZE_RATIO * base.size or span.bbox[0] - before.bbox[2] > SCRIPT_TOUCH:
        return None
    if not SCRIPT_CHARS.match(span.text.strip()):
        return None
    height = max(base.bbox[3] - base.bbox[1], 1e-6)
    shift = ((span.bbox[1] + span.bbox[3]) / 2 - (base.bbox[1] + base.bbox[3]) / 2) / height
    return "^" if shift <= -SCRIPT_SHIFT else "_" if shift >= SCRIPT_SHIFT else None


def _variable_base(text: str, at: int, italic: bool) -> bool:
    """Whether the character at `at` of a base span's text can carry a script."""
    ch = text[at]
    if ch in GREEK:
        return True
    if not italic:
        return ch in ")]" and at > 0
    if ch.isdigit() or ch in ")]":
        return at > 0 and (text[at - 1].isalnum() or text[at - 1] in "()[]|")
    if not ch.isalpha():
        return False
    token = re.search(r"[A-Za-z]+$", text[: at + 1])
    return token is not None and len(token.group(0)) <= ITALIC_VARIABLE_MAX


def find_script_formulas(lines: Sequence[LineLike], skip: set[tuple[int, int]], cm_text: bool) -> list[Region]:
    """Inline formulas of a text font recognisable by their sub- / superscripts (see above), each as a
    character range of one line with its LaTeX. Spans in `skip` (members of other regions) and math
    spans are never part of one."""
    out: list[Region] = []
    for li, line in enumerate(lines):
        spans = list(line.spans)
        starts = [0]
        for sp in spans:
            starts.append(starts[-1] + len(sp.text))
        full = "".join(sp.text for sp in spans)
        # scripts: (span index, kind, base span index); a script may follow another script of the same base
        scripts: dict[int, tuple[str, int]] = {}
        nested: set[int] = set()  # bases with a script of a script ("t" with "k" below and "sn" below that)
        for si in range(1, len(spans)):
            if (li, si) in skip or is_math_span(spans[si], cm_text):
                continue
            prev = si - 1
            base = scripts[prev][1] if prev in scripts else prev
            if (li, base) in skip or not spans[base].text.strip() or is_math_span(spans[base], cm_text):
                continue
            if prev in scripts and spans[si].text.strip() and spans[si].size <= SCRIPT_SIZE_RATIO * spans[prev].size and spans[si].bbox[0] - spans[prev].bbox[2] <= SCRIPT_TOUCH:
                nested.add(base)  # LaTeX of nested scripts is not written from positions: left as text
                continue
            kind = _script_kind(spans[si], spans[base], spans[prev])
            if kind is None or (prev in scripts and scripts[prev][0] == kind):
                continue
            base_text = spans[base].text.rstrip()
            if not base_text:
                continue
            if not _variable_base(base_text, len(base_text) - 1, _is_italic(spans[base])):
                continue
            if kind == "^" and spans[si].text.strip().isdigit() and not (_is_italic(spans[base]) and base_text[-1].isalpha() and len(re.search(r"[A-Za-z]*$", base_text).group(0)) == 1):
                continue  # a raised number after anything but a one-letter variable: a citation / footnote mark
            scripts[si] = (kind, base)
        scripts = {si: v for si, v in scripts.items() if v[1] not in nested}
        if not scripts:
            continue
        # group scripts into runs of non-blank characters around them
        taken_until = -1
        for si in sorted(scripts):
            if starts[si] < taken_until:
                continue
            base = scripts[si][1]
            last = si
            while last + 1 in scripts and scripts[last + 1][1] == base:
                last += 1  # the base's further script ("r" with "AB" above and "k" below)
            first = starts[base] + len(spans[base].text.rstrip()) - 1
            begin = first
            while begin > 0 and not full[begin - 1].isspace() and RUN_CHARS.match(full[begin - 1]):
                begin -= 1
            end = starts[last] + len(spans[last].text.rstrip())
            while end < len(full) and not full[end].isspace() and RUN_CHARS.match(full[end]):
                end += 1
            while end > begin and full[end - 1] in TRAILING_PUNCT:
                end -= 1
            # unmatched brackets at the edges belong to the sentence ("(the value r^AB)")
            while full[begin] in "([" and full[begin:end].count("(") + full[begin:end].count("[") > full[begin:end].count(")") + full[begin:end].count("]"):
                begin += 1
            while full[end - 1] in ")]" and full[begin:end].count(")") + full[begin:end].count("]") > full[begin:end].count("(") + full[begin:end].count("["):
                end -= 1
            relation = FOLLOWING_RELATION.match(full[end:])
            if relation:
                end += relation.end()
            span_idx = [k for k in range(len(spans)) if starts[k] < end and begin < starts[k + 1]]
            if any((li, k) in skip or is_math_span(spans[k], cm_text) for k in span_idx):
                continue
            latex = _script_run_latex(full, begin, end, starts, scripts)
            if latex is None:
                continue
            taken_until = end
            members = [(li, k) for k in span_idx if spans[k].text.strip()]
            out.append(Region(members=members, bbox=_range_bbox(spans, starts, begin, end), display=False, source_text=full[begin:end].strip(), char_range=(begin, end), latex=latex))
    return out


def _range_bbox(spans, starts: list[int], begin: int, end: int):
    """Box of characters [begin, end) of a line: the part of each span they cover, its width shared
    evenly among the span's characters (a span knows only its own box)."""
    box = None
    for k, sp in enumerate(spans):
        a, b = max(begin, starts[k]), min(end, starts[k + 1])
        if a >= b or not sp.text[a - starts[k]:b - starts[k]].strip():
            continue
        n = max(len(sp.text), 1)
        w = sp.bbox[2] - sp.bbox[0]
        part = (sp.bbox[0] + w * (a - starts[k]) / n, sp.bbox[1], sp.bbox[0] + w * (b - starts[k]) / n, sp.bbox[3])
        box = part if box is None else _union(box, part)
    return box


def _script_run_latex(full: str, begin: int, end: int, starts: list[int], scripts: dict[int, tuple[str, int]]) -> Optional[str]:
    """LaTeX of full[begin:end]: its characters, each script span written as ^{...} / _{...} of the
    character before its base's end; None when a character has no known spelling."""
    script_at = {}
    for si, (kind, _base) in scripts.items():
        if begin <= starts[si] < end:
            script_at[starts[si]] = (kind, starts[si + 1])  # the script's own text (blank tail stripped below)
    out: list[str] = []
    i = begin
    pending: dict[str, str] = {}

    def flush():
        for kind in ("^", "_"):
            if kind in pending:
                out.append(f"{kind}{{{pending.pop(kind)}}}")

    while i < end:
        if i in script_at:
            kind, stop = script_at[i]
            inner = _plain_latex(full[i:min(stop, end)].strip())
            if inner is None:
                return None
            pending[kind] = inner.strip()
            i = min(stop, end)
            continue
        flush()
        ch = full[i]
        i += 1
        if ch.isspace():
            out.append(" ")
            continue
        piece = _plain_latex(ch)
        if piece is None:
            return None
        out.append(piece + (" " if re.search(r"\\[A-Za-z]+$", piece) else ""))  # "\mid s", never "\mids"
    flush()
    latex = re.sub(r"\s+", " ", "".join(out)).strip()
    return latex or None


def _plain_latex(text: str) -> Optional[str]:
    parts = []
    for ch in text:
        if ch.isspace():
            continue
        if ch.isascii() and ch.isalnum():
            parts.append(ch)
        elif ch in GREEK:
            parts.append(GREEK[ch] + " ")
        elif ch == "|":
            parts.append(r"\mid ")
        elif ch in SYMBOLS:
            sym = SYMBOLS[ch]
            parts.append(sym + (" " if sym.startswith("\\") and sym[-1].isalpha() else ""))
        else:
            return None
    return "".join(parts).strip()


# --- LaTeX from the PDF's own text (simple inline formulas) ----------------------------

GREEK = {
    "α": r"\alpha", "β": r"\beta", "γ": r"\gamma", "δ": r"\delta", "ϵ": r"\epsilon", "ε": r"\varepsilon", "ζ": r"\zeta",
    "η": r"\eta", "θ": r"\theta", "ϑ": r"\vartheta", "ι": r"\iota", "κ": r"\kappa", "λ": r"\lambda", "µ": r"\mu", "μ": r"\mu",
    "ν": r"\nu", "ξ": r"\xi", "π": r"\pi", "ρ": r"\rho", "σ": r"\sigma", "τ": r"\tau", "υ": r"\upsilon", "φ": r"\phi",
    "ϕ": r"\phi", "χ": r"\chi", "ψ": r"\psi", "ω": r"\omega", "Γ": r"\Gamma", "∆": r"\Delta", "Δ": r"\Delta", "Θ": r"\Theta",
    "Λ": r"\Lambda", "Ξ": r"\Xi", "Π": r"\Pi", "Σ": r"\Sigma", "Φ": r"\Phi", "Ψ": r"\Psi", "Ω": r"\Omega", "ℓ": r"\ell",
}
SYMBOLS = {
    "−": "-", "+": "+", "=": "=", "<": "<", ">": ">", "(": "(", ")": ")", "[": "[", "]": "]", ",": ",", ".": ".", ";": ";",
    ":": ":", "/": "/", "|": "|", "!": "!", "'": "'", "′": "'", "∗": "*", "×": r"\times", "·": r"\cdot", "≤": r"\leq",
    "≥": r"\geq", "≠": r"\neq", "≈": r"\approx", "∼": r"\sim", "≃": r"\simeq", "≡": r"\equiv", "∝": r"\propto",
    "∈": r"\in", "∉": r"\notin", "⊂": r"\subset", "⊆": r"\subseteq", "∪": r"\cup", "∩": r"\cap", "→": r"\to",
    "←": r"\leftarrow", "⇒": r"\Rightarrow", "∞": r"\infty", "∂": r"\partial", "∇": r"\nabla", "±": r"\pm", "⊤": r"\top",
    "∥": r"\|", "⋆": r"\star", "∀": r"\forall", "∃": r"\exists", "…": r"\ldots", "{": r"\{", "}": r"\}",
}
NAMED_OPERATOR = {"exp", "log", "ln", "max", "min", "sin", "cos", "tan", "arg", "det", "lim", "sup", "inf", "tanh"}
CALLIGRAPHIC_FONT = re.compile(r"(?:^|\+)CMSY", re.IGNORECASE)
BLACKBOARD_FONT = re.compile(r"(?:^|\+)MSBM", re.IGNORECASE)
BOLD_FONT = re.compile(r"(?:^|\+)(?:CMBX|CMMIB|CMBSY)|Bold", re.IGNORECASE)
UPRIGHT_FONT = re.compile(r"(?:^|\+)(?:CMR|CMSS|CMTT)", re.IGNORECASE)


def text_latex(lines: Sequence[LineLike], region: Region) -> Optional[str]:
    """LaTeX of an inline formula written straight from the PDF's characters and fonts, when the
    formula is one baseline of uniformly sized characters every one of which has a known LaTeX
    spelling (letters, digits, Greek, the usual relations and operators); None otherwise -- a
    sub- / superscript, a fraction, an accent, an unmapped glyph: the formula is then recognised
    from its image. The text is the PDF's own, so nothing is guessed."""
    if region.display:
        return None
    visible = [(l, s) for l, s in region.members if lines[l].spans[s].text.strip()]
    if not visible or len({l for l, _ in visible}) != 1:
        return None
    for l, s in visible:
        span = lines[l].spans[s]
        if not TRUSTED_ENCODING_FONT.search(_base_font(span.font)) or UNREADABLE_CHAR.search(span.text):
            return None  # the printed glyph may differ from the text layer's character
    sizes = [lines[l].spans[s].size for l, s in visible]
    if max(sizes) > min(sizes) * 1.05:
        return None
    parts: list[str] = []
    for l, s in visible:
        span = lines[l].spans[s]
        text = span.text.strip()
        out = []
        for ch in text:
            if ch.isspace():
                continue
            if ch.isascii() and ch.isalnum():
                if CALLIGRAPHIC_FONT.search(span.font) and ch.isupper():
                    out.append(rf"\mathcal{{{ch}}}")
                elif BLACKBOARD_FONT.search(span.font) and ch.isupper():
                    out.append(rf"\mathbb{{{ch}}}")
                else:
                    out.append(ch)
            elif ch in GREEK:
                out.append(GREEK[ch] + " ")
            elif ch in SYMBOLS:
                out.append(SYMBOLS[ch] + (" " if SYMBOLS[ch].startswith("\\") and SYMBOLS[ch][-1].isalpha() else ""))
            else:
                return None
        piece = "".join(out).strip()
        letters = re.sub(r"[^A-Za-z]", "", text)
        if UPRIGHT_FONT.search(span.font) and len(letters) >= 2 and letters == text:
            piece = rf"\{text}" if text in NAMED_OPERATOR else rf"\mathrm{{{text}}}"
        elif BOLD_FONT.search(span.font) and letters:
            piece = rf"\mathbf{{{piece}}}"
        parts.append(piece)
    latex = " ".join(p for p in parts if p).strip()
    return re.sub(r"\s+", " ", latex) or None


def placeholder(region_id: int) -> str:
    return f"{PLACEHOLDER_OPEN}{region_id}{PLACEHOLDER_CLOSE}"


def apply_regions(lines: Sequence[LineLike], texts: Sequence[str], regions: Sequence[Region], first_id: int) -> tuple[list[str], list[tuple[int, Region]]]:
    """The selected lines' texts with every applicable region replaced by its placeholder (at the
    region's first span in reading order; the region's other spans, wherever they are, removed),
    and the applied regions with their ids. `texts` are the lines' final texts (a boundary line may
    be partial).

    On a line selected whole the region's spans are located by their own offsets in the line (never
    by searching the text: a formula "b" must not replace the "b" of "bias"). On a partially
    selected line the region's own text of that line is searched for, and only accepted where it is
    not part of a longer word. A region that cannot be placed on every one of its lines is left as
    raw text (never dropped)."""
    out = list(texts)
    edits: dict[int, list[tuple[int, int, str]]] = {}  # line -> (start, end, replacement)
    applied: list[tuple[int, Region]] = []
    next_id = first_id
    for region in regions:
        if region.char_range is not None:
            # an inline formula of a text font: a character range of one line
            l = region.members[0][0]
            full = "".join(sp.text for sp in lines[l].spans)
            s0, e0 = region.char_range
            spot = (s0, e0) if out[l] == full else _find_standalone(out[l], full[s0:e0].strip())
            if spot is None or any(spot[0] < e1 and s1 < spot[1] for s1, e1, _ in edits.get(l, [])):
                continue
            edits.setdefault(l, []).append((spot[0], spot[1], f" {placeholder(next_id)} "))
            applied.append((next_id, region))
            next_id += 1
            continue
        by_line: dict[int, list[int]] = {}
        for l, s in region.members + region.tag_members:
            by_line.setdefault(l, []).append(s)
        # a line holding only the equation number is optional: when its number cannot be located (a
        # partially selected number line), the formula is still placed and the number left as it is
        tag_only = {l for l, _ in region.tag_members} - {l for l, _ in region.members}
        anchor_line = region.members[0][0]
        rid = next_id
        plans: list[tuple[int, int, int]] = []
        kept: dict[int, str] = {}  # line -> text kept beside the formula (an equation number)
        ok = True
        for l, span_idxs in sorted(by_line.items(), key=lambda item: item[0] in tag_only):
            line = lines[l]
            mine = sorted(set(span_idxs))
            if not "".join(line.spans[i].text for i in mine).strip():
                continue
            full = "".join(sp.text for sp in line.spans)
            offsets = [0]
            for sp in line.spans:
                offsets.append(offsets[-1] + len(sp.text))
            if out[l] == full:
                # contiguous runs of the region's spans, by their offsets
                run_start = mine[0]
                for a, b in zip(mine, mine[1:] + [None]):
                    if b is None or b != a + 1:
                        plans.append((l, offsets[run_start], offsets[a + 1]))
                        if b is not None:
                            run_start = b
                continue
            if region.display and l not in tag_only and all(_is_formula_line(line, l, region)):
                # a partially selected line of a display formula: the browser's text of a formula
                # piece holds neighbouring pieces in no order ("\uf04d \uf04d (2)") -- the whole line
                # is the formula's; only an equation number written in it stays
                plans.append((l, 0, len(out[l])))
                kept[l] = " ".join(m.group(0) for m in EQUATION_NUMBER_IN_TEXT.finditer(out[l]))
                continue
            piece = "".join(line.spans[i].text for i in mine)
            found = _find_standalone(out[l], piece.strip()) if mine == list(range(mine[0], mine[-1] + 1)) else None
            if found is None:
                if l in tag_only:
                    # only part of the number selected ("1" of "(1)"): that part is no text of its own
                    rest = re.sub(r"[\s()]", "", out[l])
                    if rest and region.tag and rest in region.tag:
                        plans.append((l, 0, len(out[l])))
                    continue
                ok = False
                break
            plans.append((l, found[0], found[1]))
        if not ok or not plans:
            continue
        # overlapping an earlier region's edit: leave raw
        if any(s0 < e1 and s1 < e0 for l, s0, e0 in plans for s1, e1, _ in edits.get(l, [])):
            continue
        next_id += 1
        anchor = min(plans, key=lambda p: (p[0] != anchor_line, p[0], p[1]))
        for l, s0, e0 in plans:
            keep = f"{kept[l]} " if kept.get(l) else ""
            edits.setdefault(l, []).append((s0, e0, (f" {placeholder(rid)} " if (l, s0, e0) == anchor else " ") + keep))
        applied.append((rid, region))
    for l, line_edits in edits.items():
        text = out[l]
        for s0, e0, rep in sorted(line_edits, reverse=True):
            text = text[:s0] + rep + text[e0:]
        out[l] = text
    return out, applied


EQUATION_NUMBER_IN_TEXT = re.compile(r"\(\s*\d{1,3}(?:\.\d{1,3})?[a-z]?\s*\)")


def _is_formula_line(line: LineLike, index: int, region: Region):
    """Per span of `line`: whether it is a member of `region` (blank spans count as members)."""
    members = {s for l, s in region.members if l == index}
    return [s in members or not span.text.strip() for s, span in enumerate(line.spans)]


def _find_standalone(text: str, piece: str) -> Optional[tuple[int, int]]:
    """(start, end) of the first occurrence of `piece` in `text` not inside a longer word (a letter /
    digit directly before its first or after its last character, when those are letters / digits).
    Whitespace may differ: a partially selected line's text comes from the browser, which spaces a
    formula differently ("f (θ)" for PyMuPDF's "f(θ)")."""
    compact = re.sub(r"\s+", "", piece)
    if not compact:
        return None
    pattern = re.compile(r"\s*".join(re.escape(ch) for ch in compact))
    for match in pattern.finditer(text):
        at, end = match.span()
        before = text[at - 1] if at > 0 else " "
        after = text[end] if end < len(text) else " "
        if not (compact[0].isalnum() and before.isalnum()) and not (compact[-1].isalnum() and after.isalnum()):
            return at, end
    return None
