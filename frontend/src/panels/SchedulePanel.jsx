import React, { useEffect, useState } from "react";

function ParcelLegend() {
  return (
    <div className="parcelLegend" aria-label="Parcel classes">
      <span><span className="parcelChip">Std</span> Standard</span>
      <span><span className="parcelChip" data-class="fragile">Frg</span> Fragile</span>
      <span><span className="parcelChip" data-class="cold_chain">Cld</span> Cold chain</span>
    </div>
  );
}

function ScheduleGrid({ schedule }) {
  const slots = Array.from({ length: schedule.horizonSlots }, (_, index) => index);
  const vans = Array.from({ length: schedule.fleetSize }, (_, index) => index);
  const parcels = new Map(schedule.parcels.map((parcel) => [parcel.id, parcel]));
  const loads = new Map();
  for (const assignment of schedule.assignments) {
    const key = assignment.vehicle + ":" + assignment.slot;
    if (!loads.has(key)) loads.set(key, []);
    loads.get(key).push(parcels.get(assignment.parcelId));
  }

  return (
    <>
      <ParcelLegend />
      <div className="scheduleScroll" tabIndex={0} role="region" aria-label="Scrollable fleet schedule">
        <table className="scheduleGrid" aria-label="Parcels by van and slot">
          <thead>
            <tr><th scope="col">Van</th>{slots.map((slot) => <th scope="col" key={slot}>S{slot}</th>)}</tr>
          </thead>
          <tbody>
            {vans.map((van) => (
              <tr key={van}>
                <th scope="row">V{van}</th>
                {slots.map((slot) => (
                  <td key={slot}>
                    {(loads.get(van + ":" + slot) ?? []).map((parcel) => (
                      <span key={parcel.id} className="parcelChip" data-class={parcel.parcelClass}
                        title={parcel.parcelClass.replaceAll("_", " ") + " · cell (" + parcel.cell.join(", ") + ")"}>
                        P{parcel.id}
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SchedulePanel({ active = true, request, proposal, clearProposal }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [opened, setOpened] = useState(active);

  useEffect(() => { if (active) setOpened(true); }, [active]);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    request("/schedule", undefined, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((problem) => {
      if (!controller.signal.aborted) setError(problem.message);
    });
    return () => controller.abort();
  }, [opened, request, attempt]);

  if (proposal) {
    return (
      <section className="panel">
        <div className="statusBanner ok">
          <h3>Schedule repair proposal</h3>
          <span className="badge ok">Proposed</span>
        </div>
        <dl className="replayStats">
          <div><dt>Assigned</dt><dd>{proposal.assignments.length}</dd></div>
          <div><dt>Deferred</dt><dd>{proposal.deferred.length}</dd></div>
          <div><dt>Vans</dt><dd>{proposal.fleetSize}</dd></div>
        </dl>
        <ScheduleGrid schedule={proposal} />
        {proposal.deferred.length > 0 && (
          <details className="scheduleDetails">
            <summary>{proposal.deferred.length} deferred parcels</summary>
            <div className="chipWrap">
              {proposal.deferred.map((id) => <span key={id} className="parcelChip">P{id}</span>)}
            </div>
          </details>
        )}
        <button type="button" onClick={clearProposal}>View nominal schedule</button>
      </section>
    );
  }

  const badgeClass = data?.status === "feasible" ? "ok" : data?.status === "limit" ? "warn" : "bad";
  const badgeText = data?.status === "feasible" ? "Feasible" : data?.status === "limit" ? "Search limit" : "Infeasible";

  return (
    <section className="panel">
      <h3>Fleet schedule</h3>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button type="button" style={{ marginTop: "0.45rem" }} onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry</button>
        </div>
      )}
      {!data && !error && <p role="status" className="muted">Checking schedule feasibility…</p>}
      {data && (
        <>
          <div className={"statusBanner " + badgeClass}>
            <span className="muted">CSP solver status</span>
            <span className={"badge " + badgeClass}>{badgeText}</span>
          </div>
          <dl className="replayStats">
            <div><dt>Parcels</dt><dd>{data.parcels.length}</dd></div>
            <div><dt>Vans</dt><dd>{data.fleetSize}</dd></div>
            <div><dt>Slot budget</dt><dd>{data.slotCost}</dd></div>
          </dl>
          {data.status === "feasible" && <ScheduleGrid schedule={data} />}
          {data.status === "limit" && <p className="hint">The solver reached its assignment limit before finding a valid schedule.</p>}
          {data.status === "infeasible" && (
            <p className="hint">
              No schedule satisfies the strict {data.slotCost}-unit slot budget. Use Dispatcher to test a repair proposal.
            </p>
          )}
          {data.emptyDomains.length > 0 && (
            <details className="scheduleDetails">
              <summary>{data.emptyDomains.length} parcels have no legal assignment</summary>
              <div className="chipWrap">
                {data.emptyDomains.map((id) => <span key={id} className="parcelChip">P{id}</span>)}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
