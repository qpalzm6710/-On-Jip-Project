from alembic import context
from app.db.models import Base
from app.db.session import create_database
from app.settings import Settings

config = context.config


def run(connection):
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    from app.db.session import normalize_database_url

    context.configure(
        url=normalize_database_url(Settings().database_url), target_metadata=Base.metadata
    )
    with context.begin_transaction():
        context.run_migrations()
elif config.attributes.get("connection") is not None:
    run(config.attributes["connection"])
else:
    settings = Settings()
    engine, _ = create_database(settings.database_url, settings=settings)
    with engine.connect() as connection:
        run(connection)
    engine.dispose()
