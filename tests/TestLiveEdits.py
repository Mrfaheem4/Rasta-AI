import numpy as np
import pytest
from fastapi.testclient import TestClient

from algo import aStar
from api.Server import app, session
from api.SimSession import SimSession
from game.Episode import judge
from llm.Tools import planRoute, simulate
from world import DeliveryProblem
from world.Heuristics import tunnelMst

client = TestClient(app)


@pytest.fixture(autouse=True)
def cleanInstance():
    yield
    session.reset()


def edit(**overrides):
    return client.post("/params", json={"overrides": overrides})


def testDispatcherFollowsParameterEdits():
    assert planRoute()["cost"] == 463
    assert edit(terrainCost={"road": 4}).status_code == 200
    planned = client.post("/plan", json={"algorithm": "astar"}).json()["cost"]
    assert planned == planRoute()["cost"] == 517
    client.post("/params/reset")
    assert planRoute()["cost"] == 463


@pytest.mark.parametrize(
    "overrides",
    [
        {"slipProbability": 5},
        {"slipProbability": "abc"},
        {"terrainCost": {"road": 0}},
        {"terrainCost": {"lava": 1}},
        {"terrainCost": 4},
        {"adversaryDepth": 0},
        {"fleetSize": 9},
        {"riskLambda": -1},
    ],
)
def testImpossibleParametersAreRejected(overrides):
    assert edit(**overrides).status_code == 400
    assert session.instance.slipProbability == 0.25


def testFleetSizeCanBeEdited():
    assert edit(fleetSize=4).status_code == 200
    assert session.instance.project.fleetSize == 4


def testOutcomeUsesTheOfficialLimit():
    assert [judge(True, 300, 600), judge(True, 301, 600)] == ["win", "draw"]
    assert [judge(False, 600, 600), judge(False, 60, 600)] == ["loss", "unfinished"]
    assert simulate(steps=5)["outcome"] == "unfinished"


def testReplayReportsOnlyRealRivalMoves():
    planned = len(aStar(DeliveryProblem(session.world), tunnelMst(session.distances)).actions)
    sim = SimSession(session.world, session.distances, planned, seed=0, maxSteps=30)
    before = np.array(sim.sim.state.rival)
    for _ in range(30):
        frame = sim.step()
        moved = np.any(np.array(frame["rival"]) != before)
        assert moved == (frame["rivalAction"] not in ("stay", None))
        before = np.array(frame["rival"])
    assert frame["outcome"] == "unfinished"
