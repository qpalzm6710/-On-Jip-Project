"""Ownership checks and transaction-safe idempotent inserts."""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.db.models import RecommendationRow
from app.routers.deps import fail


def owned_recommendation(db, recommendation_id, household):
    row = db.get(RecommendationRow, recommendation_id)
    if not row or row.household_id != household.id or row.mode != household.mode:
        fail(404, "추천을 찾을 수 없습니다.")
    return row


def insert_once(db, row):
    model = type(row)
    query = select(model).where(
        model.household_id == row.household_id,
        model.idempotency_key == row.idempotency_key,
        model.mode == row.mode,
    )
    existing = db.scalar(query)
    if existing:
        return existing, True
    db.add(row)
    try:
        db.commit()
        return row, False
    except IntegrityError:
        db.rollback()
        existing = db.scalar(query)
        if existing is None:
            raise
        return existing, True
