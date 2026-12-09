"""Translate local index matches back to code-point offsets in the stored text."""
import re
import unicodedata

import regex


def normalized(value):
    return unicodedata.normalize("NFC", value).casefold()


def original_spans(text, folded, spans):
    if len(text) == len(folded) and unicodedata.is_normalized("NFC", text):
        yield from spans
        return

    # Folding can expand ß, and NFC can combine Hangul jamo or accents. Only walk
    # graphemes when offsets change. Never rewrite the stored source or split a cluster.
    current = next(spans, None)
    offset = 0
    start = None
    for cluster in regex.finditer(r"\X", text):
        if current is None:
            return
        offset += len(normalized(cluster.group()))
        while current is not None and current[0] < offset:
            if start is None:
                start = cluster.start()
            if current[1] > offset:
                break
            yield start, cluster.end()
            current = next(spans, None)
            start = None


def match_pattern(terms):
    words = sorted({normalized(term) for term in terms if term}, key=len, reverse=True)
    return re.compile("|".join(map(re.escape, words))) if words else None


def highlight_spans(text, pattern):
    if not text or pattern is None:
        return []
    folded = normalized(text)
    matches = (match.span() for match in pattern.finditer(folded))
    result = []
    for start, end in original_spans(text, folded, matches):
        if result and start < result[-1][1]:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result
