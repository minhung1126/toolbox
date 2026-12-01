from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from backend.app.api import settings as settings_api


def test_scoped_settings_update_does_not_touch_other_resource(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "set_account_setting",
        lambda owner, key, value: updates.append((owner, key, value)),
    )
    monkeypatch.setattr(
        settings_api,
        "get_account_setting",
        lambda owner, key, default="": {"default_spreadsheet_id": "shared-sheet"}.get(key, default),
    )

    result = settings_api.update_shared_settings(
        settings_api.SharedResourceSettingsModel(default_spreadsheet_id="  shared-sheet  "),
        SimpleNamespace(),
        "google-user",
    )

    assert updates == [("google-user", "default_spreadsheet_id", "shared-sheet")]
    assert result["settings"] == {"default_spreadsheet_id": "shared-sheet"}


def test_youtube_settings_returns_only_youtube_resource(monkeypatch):
    monkeypatch.setattr(
        settings_api,
        "get_account_setting",
        lambda owner, key, default="": {"default_playlist_id": "youtube-playlist"}.get(key, default),
    )

    result = settings_api.get_youtube_settings(SimpleNamespace(), "google-user")

    assert result == {
        "default_playlist_id": "youtube-playlist",
        "slot": "primary",
        "quota_limit": 10000,
        "safety_buffer_units": 1000,
        "routing_mode": "auto_primary",
    }


def test_youtube_routing_mode_is_account_scoped(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "set_account_youtube_routing_mode",
        lambda owner, mode: updates.append((owner, mode)) or mode,
    )

    result = settings_api.update_youtube_routing(
        settings_api.YouTubeRoutingSettingsModel(routing_mode="manual"),
        SimpleNamespace(),
        "google-user",
    )

    assert updates == [("google-user", "manual")]
    assert result == {"status": "success", "routing_mode": "manual"}


def test_youtube_playlist_write_normalizes_url_without_quota_write(monkeypatch):
    account_updates = []
    monkeypatch.setattr(
        settings_api,
        "set_account_setting",
        lambda owner, key, value: account_updates.append((owner, key, value)),
    )

    payload = settings_api.YouTubePlaylistSettingsModel(
        default_playlist_id="https://www.youtube.com/playlist?list=PL123_abc-789"
    )
    result = settings_api.update_youtube_playlist(payload, SimpleNamespace(), "google-user")

    assert account_updates == [("google-user", "default_playlist_id", "PL123_abc-789")]
    assert result["default_playlist_id"] == "PL123_abc-789"


def test_combined_youtube_write_endpoint_is_closed():
    with pytest.raises(HTTPException) as caught:
        settings_api.update_youtube_settings()

    assert caught.value.status_code == 410
    assert caught.value.detail["code"] == "youtube_settings_split"


def test_team_person_filter_normalizes_and_persists_as_one_shared_record(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "set_account_setting",
        lambda owner, key, value: updates.append((owner, key, value)),
    )

    result = settings_api.update_team_person_filter(
        settings_api.TeamPersonFilterModel(team=" 團體 ", selected_people=[" 甲 ", "甲", ""]),
        SimpleNamespace(),
        "google-user",
    )

    assert updates == [
        (
            "google-user",
            "shared_team_person_filter",
            {"team": "團體", "teams": ["團體"], "query": "", "selected_people": ["甲"]},
        )
    ]
    assert result == {"configured": True, "team": "團體", "teams": ["團體"], "query": "", "selected_people": ["甲"]}


def test_team_person_filter_requires_the_shared_record(monkeypatch):
    def read_config(owner, key, default=""):
        return {}.get(key, default)

    monkeypatch.setattr(settings_api, "get_account_setting", read_config)

    assert settings_api.get_team_person_filter(SimpleNamespace(), "google-user") == {
        "configured": False,
        "team": "",
        "teams": [],
        "query": "",
        "selected_people": [],
    }


def test_youtube_draft_response_uses_the_current_config_shape(monkeypatch):
    monkeypatch.setattr(
        settings_api,
        "get_account_setting",
        lambda owner, key, default="": {
            "youtube_draft_video_config": {
                "spreadsheet_id": "sheet",
                "playlist_id": "playlist",
                "worksheet_name": "工作表",
                "title_column": "標題",
                "description_column": "描述",
            }
        }.get(key, default),
    )

    result = settings_api.get_youtube_draft_settings(SimpleNamespace(), "google-user")

    assert result == {
        "video": {
            "spreadsheet_id": "sheet",
            "playlist_id": "playlist",
            "worksheet_name": "工作表",
            "title_column": "標題",
            "description_column": "描述",
        },
        "shorts": {},
    }


def test_work_state_update_ytmusic_keys_allowed(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "update_account_work_state",
        lambda owner, key, val: updates.append((owner, key, val)) or {key: val},
    )

    payload = settings_api.WorkStateUpdateModel(
        key="ytmusic_pinned_playlists",
        value={"ids": ["PL123", "PL456"]},
    )
    res = settings_api.update_work_state(payload, SimpleNamespace(), "google-user")

    assert updates == [("google-user", "ytmusic_pinned_playlists", {"ids": ["PL123", "PL456"]})]
    assert res == {"version": 1, "state": {"ytmusic_pinned_playlists": {"ids": ["PL123", "PL456"]}}}


def test_work_state_update_rejects_unsupported_key():
    with pytest.raises(Exception):
        settings_api.WorkStateUpdateModel(
            key="unsupported_random_key",
            value={"data": 123},
        )


SHEET_URL = "https://docs.google.com/spreadsheets/d/1AbC-dEf_123/edit?gid=0#gid=0"


def test_shared_spreadsheet_url_is_persisted_as_id(monkeypatch):
    updates = []
    monkeypatch.setattr(settings_api, "set_account_setting", lambda owner, key, value: updates.append((key, value)))
    monkeypatch.setattr(settings_api, "get_account_setting", lambda owner, key, default="": updates[-1][1])

    result = settings_api.update_shared_settings(
        settings_api.SharedResourceSettingsModel(default_spreadsheet_id=SHEET_URL),
        SimpleNamespace(),
        "google-user",
    )

    assert updates == [("default_spreadsheet_id", "1AbC-dEf_123")]
    assert result["settings"] == {"default_spreadsheet_id": "1AbC-dEf_123"}


def test_draft_config_urls_are_persisted_as_ids(monkeypatch):
    updates = []
    monkeypatch.setattr(settings_api, "get_account_setting", lambda owner, key, default="": default)
    monkeypatch.setattr(settings_api, "set_account_setting", lambda owner, key, value: updates.append((key, value)))

    settings_api.update_youtube_draft_settings(
        settings_api.YouTubeDraftConfigUpdateModel(
            video_type="Video",
            config={
                "spreadsheet_id": SHEET_URL,
                "playlist_id": "https://www.youtube.com/playlist?list=PL123",
                "worksheet_name": "Sheet1",
            },
        ),
        SimpleNamespace(),
        "google-user",
    )

    assert updates[0][1]["spreadsheet_id"] == "1AbC-dEf_123"
    assert updates[0][1]["playlist_id"] == "PL123"


def test_sheet_copy_work_state_spreadsheet_url_is_persisted_as_id(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "update_account_work_state",
        lambda owner, key, val: updates.append(val) or {key: val},
    )

    settings_api.update_work_state(
        settings_api.WorkStateUpdateModel(key="sheet_copy", value={"spreadsheetId": SHEET_URL, "query": "x"}),
        SimpleNamespace(),
        "google-user",
    )

    assert updates == [{"spreadsheetId": "1AbC-dEf_123", "query": "x"}]


def test_get_shared_settings_normalizes_legacy_spreadsheet_url(monkeypatch):
    monkeypatch.setattr(settings_api, "get_account_setting", lambda owner, key, default="": SHEET_URL)

    assert settings_api.get_shared_settings(SimpleNamespace(), "google-user") == {
        "default_spreadsheet_id": "1AbC-dEf_123"
    }


def test_get_work_state_normalizes_legacy_sheet_copy_spreadsheet_url(monkeypatch):
    monkeypatch.setattr(
        settings_api,
        "get_account_work_state",
        lambda owner: {"sheet_copy": {"spreadsheetId": SHEET_URL, "query": "x"}},
    )

    assert settings_api.get_work_state(SimpleNamespace(), "google-user") == {
        "version": 1,
        "state": {"sheet_copy": {"spreadsheetId": "1AbC-dEf_123", "query": "x"}},
    }


def test_update_youtube_draft_settings_normalizes_carried_over_playlist_url(monkeypatch):
    updates = []
    monkeypatch.setattr(
        settings_api,
        "get_account_setting",
        lambda owner, key, default="": {"playlist_id": "https://www.youtube.com/playlist?list=PL_legacy"},
    )
    monkeypatch.setattr(settings_api, "set_account_setting", lambda owner, key, value: updates.append((key, value)))

    result = settings_api.update_youtube_draft_settings(
        settings_api.YouTubeDraftConfigUpdateModel(
            video_type="Video",
            config={"spreadsheet_id": SHEET_URL, "playlist_id": "", "worksheet_name": "Sheet1"},
        ),
        SimpleNamespace(),
        "google-user",
    )

    assert result["config"]["playlist_id"] == "PL_legacy"
    assert updates[0][1]["playlist_id"] == "PL_legacy"
