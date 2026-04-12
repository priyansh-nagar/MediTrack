"""
Generic lab template — fallback for unknown lab formats.
Uses pattern matching against common Indian lab report field names.
"""

from parser_logic import TEST_DEFINITIONS, parse_text_to_results


def parse(text: str, report_date: str) -> list[dict]:
    return parse_text_to_results(text, report_date)
