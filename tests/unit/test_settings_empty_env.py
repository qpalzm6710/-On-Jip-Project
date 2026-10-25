import pytest
from app.settings import SettingsError, load_settings


def test_blank_optional_values_keep_defaults(monkeypatch):
    monkeypatch.setenv("APP_MODE", "demo")
    monkeypatch.setenv("SESSION_SECRET", "x" * 32)
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("COOKIE_SECURE", "")
    s = load_settings()
    assert s.database_url.startswith("sqlite:///")
    assert s.cookie_secure is False


def test_blank_app_mode_still_refuses_to_start(monkeypatch):
    monkeypatch.setenv("APP_MODE", "")
    monkeypatch.setenv("SESSION_SECRET", "x" * 32)
    with pytest.raises(SettingsError):
        load_settings()
