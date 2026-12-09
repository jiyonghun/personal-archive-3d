import unittest

from server.search_text import highlight_spans, match_pattern


class SourceHighlightTests(unittest.TestCase):
    def test_original_offsets_after_emoji_expansion_and_composition(self):
        raw = "📖 Straße · Cafe\u0301 · \u1112\u1161\u11AB\u1100\u1173\u11AF"
        spans = highlight_spans(raw, match_pattern(["STRASSE", "Café", "한글"]))
        self.assertEqual([raw[a:b] for a,b in spans], ["Straße", "Cafe\u0301", "\u1112\u1161\u11AB\u1100\u1173\u11AF"])

    def test_two_folded_matches_cover_one_source_character(self):
        self.assertEqual(highlight_spans("ß", match_pattern(["s"])), [[0,1]])

    def test_adjacent_and_literal_terms(self):
        raw = "A+[x]A+"
        self.assertEqual(highlight_spans(raw, match_pattern(["a+", "a", "[x]"])), [[0,2],[2,5],[5,7]])
        self.assertEqual(highlight_spans(raw, match_pattern([])), [])
