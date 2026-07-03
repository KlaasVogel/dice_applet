from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import DatasetParticipant, Measurement, Student, StudentDataset

MAX_ACTIVITY_PARTICIPANTS = 3


async def get_or_create_dataset(session: AsyncSession, student_id: int, activity: int) -> StudentDataset:
    """Return the shared StudentDataset this student participates in for this activity, creating it if absent."""
    dataset = await session.scalar(
        select(StudentDataset)
        .join(DatasetParticipant, DatasetParticipant.dataset_id == StudentDataset.id)
        .where(
            DatasetParticipant.student_id == student_id,
            StudentDataset.activity == activity,
        )
    )
    if dataset is None:
        dataset = StudentDataset(student_id=student_id, activity=activity)
        session.add(dataset)
        await session.flush()
        session.add(DatasetParticipant(dataset_id=dataset.id, student_id=student_id))
        await session.flush()
    return dataset


async def get_measurements(session: AsyncSession, dataset_id: int) -> list[Measurement]:
    """Return all measurements for a dataset, ordered by player then roll number."""
    result = await session.scalars(
        select(Measurement)
        .where(Measurement.dataset_id == dataset_id)
        .order_by(Measurement.player, Measurement.roll_number)
    )
    return list(result.all())


async def get_participants(session: AsyncSession, dataset_id: int) -> list[Student]:
    """Return the students linked to a dataset, in join order."""
    result = await session.scalars(
        select(Student)
        .join(DatasetParticipant, DatasetParticipant.student_id == Student.id)
        .where(DatasetParticipant.dataset_id == dataset_id)
        .order_by(DatasetParticipant.joined_at)
    )
    return list(result.all())


async def bulk_replace_measurements(
    session: AsyncSession,
    dataset_id: int,
    player: int,
    rows: list[tuple[int, int]],
) -> None:
    """Delete all existing measurements for (dataset, player) and insert the new rows."""
    await session.execute(
        delete(Measurement).where(
            Measurement.dataset_id == dataset_id,
            Measurement.player == player,
        )
    )
    for roll_number, dice_count in rows:
        session.add(Measurement(dataset_id=dataset_id, player=player, roll_number=roll_number, dice_count=dice_count))


async def join_activity(
    session: AsyncSession,
    requester_id: int,
    activity: int,
    personal_code: str,
    mode: str | None,
) -> dict:
    """Join the shared dataset for `activity` identified by another student's personal code.

    Returns either `{"requires_confirmation": True, "own_measurement_count": int,
    "appendable_count": int}` (no mutation yet — the caller must re-invoke with `mode` set),
    or `{"requires_confirmation": False, "dataset_id": int}` once the join has been applied.
    """
    requester = await session.get(Student, requester_id)
    target = await session.scalar(
        select(Student).where(Student.personal_code == personal_code.strip().upper())
    )
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Personal code not found")
    if target.id == requester_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot join your own code")
    if target.classroom_id != requester.classroom_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Student is in a different classroom")

    requester_dataset = await get_or_create_dataset(session, requester_id, activity)
    target_dataset = await get_or_create_dataset(session, target.id, activity)

    if requester_dataset.id == target_dataset.id:
        return {"requires_confirmation": False, "dataset_id": target_dataset.id}

    participant_count = await session.scalar(
        select(func.count())
        .select_from(DatasetParticipant)
        .where(DatasetParticipant.dataset_id == target_dataset.id)
    )
    if (participant_count or 0) >= MAX_ACTIVITY_PARTICIPANTS:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Workspace is full")

    requester_measurements = await get_measurements(session, requester_dataset.id)

    if requester_measurements and mode is None:
        target_measurements = await get_measurements(session, target_dataset.id)
        target_keys = {(m.player, m.roll_number) for m in target_measurements}
        appendable = sum(1 for m in requester_measurements if (m.player, m.roll_number) not in target_keys)
        return {
            "requires_confirmation": True,
            "own_measurement_count": len(requester_measurements),
            "appendable_count": appendable,
        }

    if requester_measurements and mode == "append":
        target_measurements = await get_measurements(session, target_dataset.id)
        target_keys = {(m.player, m.roll_number) for m in target_measurements}
        for m in requester_measurements:
            if (m.player, m.roll_number) not in target_keys:
                session.add(
                    Measurement(
                        dataset_id=target_dataset.id,
                        player=m.player,
                        roll_number=m.roll_number,
                        dice_count=m.dice_count,
                    )
                )

    await session.execute(delete(Measurement).where(Measurement.dataset_id == requester_dataset.id))
    await session.execute(delete(DatasetParticipant).where(DatasetParticipant.dataset_id == requester_dataset.id))
    await session.execute(delete(StudentDataset).where(StudentDataset.id == requester_dataset.id))
    session.add(DatasetParticipant(dataset_id=target_dataset.id, student_id=requester_id))
    await session.flush()

    return {"requires_confirmation": False, "dataset_id": target_dataset.id}
