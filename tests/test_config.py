import json

import pytest

from reinvent import config
from reinvent.errors import ConfigError


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.setenv("REINVENT_CONFIG_DIR", str(tmp_path))
    for name in ("YOUTUBE_API_KEY", "CATALOG_API_PROFILE_ID", "CATALOG_WIDGET_ID"):
        monkeypatch.delenv(name, raising=False)
    return tmp_path


def test_event_dates():
    assert config.event(2026).start.isoformat() == "2026-11-30"
    assert config.event(2026).end.isoformat() == "2026-12-04"
    assert config.event(2025).start.isoformat() == "2025-12-01"
    with pytest.raises(ConfigError):
        config.event(2024)


def test_whatsnew_windows():
    window = lambda year: (config.event(year).whatsnew_from.isoformat(), config.event(year).whatsnew_to.isoformat())
    assert window(2025) == ("2025-01-01", "2025-12-31")
    assert window(2026) == ("2026-10-01", "2026-12-31")


def test_youtube_key_prefers_environment(isolated, monkeypatch):
    (isolated / "youtube_api_key").write_text("from-file\n")
    assert config.youtube_api_key() == "from-file"
    monkeypatch.setenv("YOUTUBE_API_KEY", "from-env")
    assert config.youtube_api_key() == "from-env"


def test_youtube_key_missing_names_the_file(isolated):
    with pytest.raises(ConfigError, match="youtube_api_key"):
        config.youtube_api_key()


def test_catalog_ids_from_file_and_environment(isolated, monkeypatch):
    (isolated / "catalog.json").write_text(
        json.dumps({"2026": {"api_profile_id": "P", "widget_id": "W"}})
    )
    assert config.catalog_ids(2026) == ("P", "W")
    with pytest.raises(ConfigError):
        config.catalog_ids(2025)
    monkeypatch.setenv("CATALOG_API_PROFILE_ID", "EP")
    monkeypatch.setenv("CATALOG_WIDGET_ID", "EW")
    assert config.catalog_ids(2025) == ("EP", "EW")
