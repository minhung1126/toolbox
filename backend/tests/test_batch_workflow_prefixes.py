import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from googleapiclient.discovery import build
from googleapiclient.http import HttpMockSequence

from backend.app.core.account_state_store import AccountStateStore
from backend.app.core.dependencies import require_account_subject, require_login_credentials, require_youtube_context
from backend.app.core.operation_store import OperationStore
from backend.app.core.preview import playlist_snapshot_from_preview
from backend.app.core.youtube_context import YouTubeRequestContext
from backend.app.main import create_app
from backend.app.services.youtube_service import parse_iso8601_duration_seconds


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("PT45S", 45),
        ("PT1M", 60),
        ("PT3M12S", 192),
        ("PT1H2M3S", 3723),
        ("P1DT2H", 93600),
        ("PT0S", 0),
        ("", None),
        (None, None),
        ("PT", None),
        ("P", None),
        ("invalid", None),
    ],
)
def test_parse_iso8601_duration_seconds(raw, expected):
    assert parse_iso8601_duration_seconds(raw) == expected


def test_playlist_items_include_duration_and_privacy_without_changing_digest():
    responses = [
        {
            "items": [
                {"id": "item-1", "contentDetails": {"videoId": "video-1"}},
                {"id": "item-2", "contentDetails": {"videoId": "video-2"}},
            ]
        },
        {
            "items": [
                {
                    "id": "video-1",
                    "snippet": {"title": "MVI_0412_yt"},
                    "contentDetails": {"duration": "PT3M15S"},
                    "status": {"privacyStatus": "private"},
                },
                {
                    "id": "video-2",
                    "snippet": {"title": "MVI_0412_shorts"},
                    "contentDetails": {"duration": "PT42S"},
                    "status": {"privacyStatus": "unlisted"},
                },
            ]
        },
    ]
    http = HttpMockSequence([({"status": "200"}, json.dumps(response)) for response in responses])
    service = build("youtube", "v3", http=http, static_discovery=True)
    context = YouTubeRequestContext(
        slot="primary",
        credentials=object(),
        quota_limiter=SimpleNamespace(execute=lambda request, _method: request.execute(), get_usage=lambda: {}),
        owner_sub="test-user",
    )
    client = TestClient(
        create_app(
            google_client_factory=lambda *_args, **_kwargs: service,
            dependency_overrides={require_youtube_context: lambda: context},
        )
    )

    response = client.post("/api/v1/youtube/playlist-items", json={"playlist_id": "playlist-1"})

    assert response.status_code == 200, response.text
    data = response.json()
    assert [video["duration_seconds"] for video in data["videos"]] == [195, 42]
    assert [video["privacy_status"] for video in data["videos"]] == ["private", "unlisted"]
    expected_digest = playlist_snapshot_from_preview(
        [
            {"video_id": "video-1", "playlist_item_id": "item-1"},
            {"video_id": "video-2", "playlist_item_id": "item-2"},
        ]
    )["playlist_digest"]
    assert data["preview_snapshot"]["playlist_digest"] == expected_digest


def test_creator_batch_prefixes_work_state_is_accepted_and_isolated_by_account(tmp_path):
    store = AccountStateStore(tmp_path / "account-state.json")
    current_subject = {"value": "user-a"}
    app = create_app(
        account_state_store=store,
        operation_store=OperationStore(tmp_path / "operations.sqlite3"),
        dependency_overrides={
            require_account_subject: lambda: current_subject["value"],
            require_login_credentials: lambda: object(),
        },
    )
    payload = {
        "key": "creator_batch_prefixes",
        "value": {
            "version": 1,
            "entries": [
                {
                    "prefix": "MVI_0412",
                    "person": 'person:["Team A","person","Alice"]',
                    "sampleTitle": "MVI_0412_yt.mp4",
                    "reelsDone": False,
                }
            ],
            "syncFromVideoAssign": True,
            "autoApplyOnLoad": False,
        },
    }
    with TestClient(app) as client:
        put_response = client.put("/api/v1/settings/work-state", json=payload)
        assert put_response.status_code == 200
        assert put_response.json()["state"]["creator_batch_prefixes"] == payload["value"]

        get_a = client.get("/api/v1/settings/work-state")
        assert get_a.status_code == 200
        assert get_a.json()["state"]["creator_batch_prefixes"] == payload["value"]

        current_subject["value"] = "user-b"
        get_b = client.get("/api/v1/settings/work-state")
        assert get_b.status_code == 200
        assert get_b.json()["state"] == {}
