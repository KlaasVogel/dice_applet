import pytest
from httpx import AsyncClient
from sqlalchemy import select

from dice_applet.db.base import get_session
from dice_applet.db.models import Classroom, StudentDataset
from dice_applet.main import app


async def _get_session():
    gen = app.dependency_overrides[get_session]()
    session = await gen.__anext__()
    return session, gen


async def _close_session(gen) -> None:
    try:
        await gen.__anext__()
    except StopAsyncIteration:
        pass


async def _make_classroom(join_code: str) -> None:
    session, gen = await _get_session()
    session.add(Classroom(name=f"Class {join_code}", join_code=join_code, is_active=True))
    await session.commit()
    await _close_session(gen)


async def _join_student(client: AsyncClient, join_code: str) -> dict:
    resp = await client.post("/student/join", json={"classroom_code": join_code})
    assert resp.status_code == 200
    body = resp.json()
    return {
        "token": resp.cookies.get("student_session"),
        "personal_code": body["personal_code"],
        "animal_name": body["animal_name"],
    }


def _act_as(client: AsyncClient, student: dict) -> None:
    client.cookies.set("student_session", student["token"])


@pytest.mark.asyncio
async def test_join_links_two_students_to_shared_dataset(client: AsyncClient) -> None:
    await _make_classroom("AAAAA")
    a = await _join_student(client, "AAAAA")
    b = await _join_student(client, "AAAAA")

    _act_as(client, b)
    resp = await client.post("/student/activities/1/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 200
    body = resp.json()
    assert body["requires_confirmation"] is False
    names = {p["animal_name"] for p in body["dataset"]["participants"]}
    assert names == {a["animal_name"], b["animal_name"]}

    _act_as(client, a)
    resp = await client.put(
        "/student/activities/1/measurements",
        json={"player": 1, "rows": [{"roll_number": 1, "dice_count": 90}]},
    )
    assert resp.status_code == 200
    dataset_id = resp.json()["dataset_id"]

    _act_as(client, b)
    resp = await client.get("/student/activities/1")
    assert resp.status_code == 200
    data = resp.json()
    assert data["dataset_id"] == dataset_id
    assert data["measurements"] == [{"id": data["measurements"][0]["id"], "player": 1, "roll_number": 1, "dice_count": 90}]


@pytest.mark.asyncio
async def test_join_works_for_activities_one_and_two(client: AsyncClient) -> None:
    await _make_classroom("BBBBB")
    a = await _join_student(client, "BBBBB")
    b = await _join_student(client, "BBBBB")

    _act_as(client, b)
    resp = await client.post("/student/activities/2/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 200
    assert resp.json()["requires_confirmation"] is False


@pytest.mark.asyncio
async def test_join_cap_of_three_participants(client: AsyncClient) -> None:
    await _make_classroom("CCCCC")
    a = await _join_student(client, "CCCCC")
    b = await _join_student(client, "CCCCC")
    c = await _join_student(client, "CCCCC")
    d = await _join_student(client, "CCCCC")

    _act_as(client, b)
    resp = await client.post("/student/activities/2/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 200

    _act_as(client, c)
    resp = await client.post("/student/activities/2/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 200
    assert len(resp.json()["dataset"]["participants"]) == 3

    _act_as(client, d)
    resp = await client.post("/student/activities/2/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 409


@pytest.mark.asyncio
async def test_join_requires_confirmation_with_correct_counts(client: AsyncClient) -> None:
    await _make_classroom("DDDDD")
    a = await _join_student(client, "DDDDD")
    b = await _join_student(client, "DDDDD")

    _act_as(client, a)
    await client.put(
        "/student/activities/4/measurements",
        json={"player": 1, "rows": [{"roll_number": 1, "dice_count": 100}, {"roll_number": 2, "dice_count": 90}]},
    )

    _act_as(client, b)
    await client.put(
        "/student/activities/4/measurements",
        json={
            "player": 1,
            "rows": [
                {"roll_number": 1, "dice_count": 100},
                {"roll_number": 2, "dice_count": 85},
                {"roll_number": 3, "dice_count": 70},
            ],
        },
    )

    resp = await client.post("/student/activities/4/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 200
    body = resp.json()
    assert body["requires_confirmation"] is True
    assert body["own_measurement_count"] == 3
    assert body["appendable_count"] == 1


@pytest.mark.asyncio
async def test_join_append_mode_keeps_only_non_conflicting_rows(client: AsyncClient) -> None:
    await _make_classroom("EEEEE")
    a = await _join_student(client, "EEEEE")
    b = await _join_student(client, "EEEEE")

    _act_as(client, a)
    await client.put(
        "/student/activities/4/measurements",
        json={"player": 1, "rows": [{"roll_number": 1, "dice_count": 100}, {"roll_number": 2, "dice_count": 90}]},
    )

    _act_as(client, b)
    await client.put(
        "/student/activities/4/measurements",
        json={
            "player": 1,
            "rows": [
                {"roll_number": 1, "dice_count": 100},
                {"roll_number": 2, "dice_count": 85},
                {"roll_number": 3, "dice_count": 70},
            ],
        },
    )

    resp = await client.post(
        "/student/activities/4/join", json={"personal_code": a["personal_code"], "mode": "append"}
    )
    assert resp.status_code == 200
    dataset = resp.json()["dataset"]
    measurements = {(m["roll_number"]): m["dice_count"] for m in dataset["measurements"]}
    assert measurements == {1: 100, 2: 90, 3: 70}
    assert len(dataset["participants"]) == 2


@pytest.mark.asyncio
async def test_join_discard_mode_drops_requester_own_rows(client: AsyncClient) -> None:
    await _make_classroom("FFFFF")
    a = await _join_student(client, "FFFFF")
    b = await _join_student(client, "FFFFF")

    _act_as(client, a)
    await client.put(
        "/student/activities/3/measurements",
        json={"player": 1, "rows": [{"roll_number": 1, "dice_count": 100}]},
    )

    _act_as(client, b)
    await client.put(
        "/student/activities/3/measurements",
        json={"player": 1, "rows": [{"roll_number": 1, "dice_count": 42}, {"roll_number": 2, "dice_count": 30}]},
    )

    resp = await client.post(
        "/student/activities/3/join", json={"personal_code": a["personal_code"], "mode": "discard"}
    )
    assert resp.status_code == 200
    dataset = resp.json()["dataset"]
    measurements = {(m["roll_number"]): m["dice_count"] for m in dataset["measurements"]}
    assert measurements == {1: 100}


@pytest.mark.asyncio
async def test_join_own_code_rejected(client: AsyncClient) -> None:
    await _make_classroom("GGGGG")
    a = await _join_student(client, "GGGGG")

    _act_as(client, a)
    resp = await client.post("/student/activities/1/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_join_across_classrooms_rejected(client: AsyncClient) -> None:
    await _make_classroom("HHHHH")
    await _make_classroom("JJJJJ")
    a = await _join_student(client, "HHHHH")
    b = await _join_student(client, "JJJJJ")

    _act_as(client, b)
    resp = await client.post("/student/activities/1/join", json={"personal_code": a["personal_code"]})
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_request_unlock_works_for_joined_participant(client: AsyncClient) -> None:
    await _make_classroom("KKKKK")
    a = await _join_student(client, "KKKKK")
    b = await _join_student(client, "KKKKK")

    _act_as(client, b)
    await client.post("/student/activities/1/join", json={"personal_code": a["personal_code"]})

    session, gen = await _get_session()
    dataset = await session.scalar(select(StudentDataset).where(StudentDataset.activity == 1))
    dataset.is_locked = True
    await session.commit()
    await _close_session(gen)

    _act_as(client, b)
    resp = await client.post("/student/activities/1/request-unlock")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}
