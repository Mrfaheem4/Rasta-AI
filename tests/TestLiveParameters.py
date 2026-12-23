import pytest
from fastapi.testclient import TestClient

import RunAll
from api.Server import app, session
from core.Instance import Instance
from world.Disruptions import Disruptions

client = TestClient(app)


@pytest.fixture(autouse=True)
def cleanInstance():
    yield
    session.reset()


def edit(**overrides):
    return client.post("/params", json={"overrides": overrides})


def testParameterChangeCancelsPendingApproval():
    action = {"tool": "reschedule", "args": {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}}
    pending = client.post("/dispatch", json={"text": "test", "directAction": action}).json()
    assert pending["status"] == "pending"
    assert edit(riskLambda=0).status_code == 200
    confirmed = client.post("/dispatch/confirm", json={"token": pending["token"]}).json()
    assert confirmed["status"] == "expired" and "parameters changed" in confirmed["validation"]["reason"]


def testProjectFieldsCanBeEdited():
    breakdown = [4, "vehicle_breakdown", 1]
    response = edit(vehicleCapacity=6, chargingBays=1, parcelsPerDay=30, disruptions=[breakdown])
    assert response.status_code == 200
    project = session.instance.project
    assert (project.vehicleCapacity, project.chargingBays, project.parcelsPerDay) == (6, 1, 30)
    assert project.disruptions == (tuple(breakdown),)


@pytest.mark.parametrize(
    "overrides",
    [
        {"vehicleCapacity": 0},
        {"chargingBays": 1.5},
        {"disruptions": 3},
        {"disruptions": [[4, "flood", 1]]},
        {"disruptions": [[99, "depot_outage", 1]]},
        {"horizonSlots": 5},
    ],
)
def testInvalidProjectFieldsAreRejected(overrides):
    before = session.instance
    assert edit(**overrides).status_code == 400
    assert session.instance is before


def testBreakdownOfRemovedVanIsSkipped():
    kinds = [kind for _, kind, _ in Disruptions(Instance.load(fleetSize=4)).events]
    assert kinds == ["rush_parcel", "depot_outage"]


def testOnlyAddsTheModulesItNeeds():
    assert RunAll.selectModules([]) == RunAll.modules
    assert RunAll.selectModules(["config"]) == [
        "experiments.RiskExperiments",
        "experiments.ConfigExperiments",
    ]
    assert RunAll.selectModules(["plots", "world"]) == [
        "experiments.WorldExperiments",
        "experiments.RouteExperiments",
        "experiments.Plots",
    ]
