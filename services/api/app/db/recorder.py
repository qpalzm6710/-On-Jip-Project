from dataclasses import asdict

from app.db.models import ProviderCallLog


class DatabaseCallRecorder:
    def __init__(self, session_factory, sanitize=None):
        self.session_factory = session_factory
        self.sanitize = sanitize or (lambda value: value)

    def __call__(self, record):
        with self.session_factory() as db:
            db.add(ProviderCallLog(**self.sanitize(asdict(record))))
            db.commit()
