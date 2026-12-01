import pytest

from backend.app.core.youtube_input import normalize_playlist_id, normalize_spreadsheet_id


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("https://docs.google.com/spreadsheets/d/1AbC-dEf_123/edit?gid=0#gid=0", "1AbC-dEf_123"),
        ("https://docs.google.com/spreadsheets/u/0/d/1AbC-dEf_123/edit", "1AbC-dEf_123"),
        ("docs.google.com/spreadsheets/d/1AbC-dEf_123/edit", "1AbC-dEf_123"),
        (" \u200b1AbC-dEf_123\ufeff ", "1AbC-dEf_123"),
        ("", ""),
        (None, ""),
        (
            "https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml",
            "https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml",
        ),
    ],
)
def test_normalize_spreadsheet_id_extracts_id_and_ignores_published_e_path(value, expected):
    assert normalize_spreadsheet_id(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (" PL_123-abc ", "PL_123-abc"),
        ("https://www.youtube.com/playlist?list=PL_123-abc", "PL_123-abc"),
        ("youtube.com/playlist?foo=1&list=PL_123-abc", "PL_123-abc"),
        ("https://youtu.be/?list=PL_123-abc", "PL_123-abc"),
        ("", ""),
        (None, ""),
        ("https://example.com/playlist?list=PL_123-abc", ""),
        ("javascript:alert(1)", ""),
        ("https://www.youtube.com/playlist?list=not valid", ""),
    ],
)
def test_normalize_playlist_id_accepts_only_supported_ids_and_hosts(value, expected):
    assert normalize_playlist_id(value) == expected
