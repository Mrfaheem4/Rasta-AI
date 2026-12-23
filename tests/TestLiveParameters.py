from threading import Lock

import pytest

import RunAll
from api.DispatchRoutes import ConfirmRequest, DispatchRequest, dispatchRouter
from api.Session import Session
from core.Instance import Instance
from llm.Dispatcher import executeProjectAction
from llm.Tools import planRoute, tunnelShortcut, useInstance
from world.Disruptions import Disruptions

roadCost = {"road": 4, "grass": 6, "mud": 7, "ford": 9}


def dispatcher(session):
    routes = dispatchRouter(lambda: session.instance, Lock()).routes
    return {route.path: route.endpoint for route in routes}


def ask(session, tool, **args):
    send = dispatcher(session)["/dispatch"]
    return send(DispatchRequest(text="test", directAction={"tool": tool, "args": args}))


def testDispatcherFollowsLiveParameters():
    session = Session()
    assert ask(session, "plan_route")["result"]["cost"] == 463
    session.update({"terrainCost": roadCost})
    assert ask(session, "plan_route")["result"]["cost"] == 517
    session.reset()
    assert ask(session, "plan_route")["result"]["cost"] == 463


def testToolsReturnToOfficialInstance():
    official = tunnelShortcut(1, 2)["costWithoutTunnels"]
    with useInstance(Instance.load(terrainCost=roadCost)):
        assert tunnelShortcut(1, 2)["costWithoutTunnels"] > official
    assert tunnelShortcut(1, 2)["costWithoutTunnels"] == official
    assert planRoute()["cost"] == 463


def testValidationUsesLiveFleet():
    action = {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}
    assert executeProjectAction("reschedule", action)["status"] == "needsConfirmation"
    with useInstance(Instance.load(fleetSize=4)):
        assert executeProjectAction("reschedule", action)["status"] == "validationFailed"


def testParameterChangeCancelsPendingApproval():
    session = Session()
    routes = dispatcher(session)
    action = {"tool": "reschedule", "args": {"event": "vehicle_breakdown", "slot": 7, "vehicle": 4}}
    pending = routes["/dispatch"](DispatchRequest(text="test", directAction=action))
    assert pending["status"] == "pending"
    session.update({"riskLambda": 0})
    confirmed = routes["/dispatch/confirm"](ConfirmRequest(token=pending["token"]))
    assert confirmed["status"] == "expired" and "parameters changed" in confirmed["validation"]["reason"]


def testProjectFieldsAreAdjustable():
    session = Session()
    changes = {
        "fleetSize": 4,
        "vehicleCapacity": 6,
        "chargingBays": 1,
        "parcelsPerDay": 30,
        "disruptions": [[4, "vehicle_breakdown", 1]],
    }
    session.update(changes)
    project = session.instance.project
    assert (project.fleetSize, project.vehicleCapacity, project.chargingBays) == (4, 6, 1)
    assert project.parcelsPerDay == 30 and project.disruptions == ((4, "vehicle_breakdown", 1),)


@pytest.mark.parametrize(
    "change",
    [
        {"fleetSize": 6},
        {"fleetSize": 0},
        {"vehicleCapacity": 0},
        {"chargingBays": 1.5},
        {"disruptions": [[4, "flood", 1]]},
        {"disruptions": [[99, "depot_outage", 1]]},
        {"riskLambda": -1},
        {"horizonSlots": 5},
    ],
)
def testInvalidParametersLeaveTheSessionAlone(change):
    session = Session()
    before = session.instance
    with pytest.raises(ValueError):
        session.update(change)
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
