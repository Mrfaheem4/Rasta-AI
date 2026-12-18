import React, { useEffect, useState } from "react";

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
    <div className="scheduleScroll" tabIndex={0} role="region" aria-label="Scrollable fleet schedule">
      <table className="scheduleGrid" aria-label="Parcels by van and slot">
        <thead><tr><th scope="col">Van</th>{slots.map((slot) => <th scope="col" key={slot}>{slot}</th>)}</tr></thead>
        <tbody>{vans.map((van) => (
          <tr key={van}>
            <th scope="row">V{van}</th>
            {slots.map((slot) => (
              <td key={slot}>
                {(loads.get(van + ":" + slot) ?? []).map((parcel) => (
                  <span key={parcel.id} className="parcelChip" data-class={parcel.parcelClass}
                    title={parcel.parcelClass.replaceAll("_", " ") + " · " + parcel.cell.join(", ")}>
                    P{parcel.id}
                  </span>
                ))}
              </td>
            ))}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function SchedulePanel({ request, proposal, clearProposal }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request("/schedule", undefined, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((problem) => {
      if (!controller.signal.aborted) setError(problem.message);
    });
    return () => controller.abort();
  }, [request, attempt]);

  return (
    <section className="panel">
      {proposal ? <>
        <h3>Schedule repair proposal</h3>
        <p>{proposal.assignments.length} proposed assignments · {proposal.deferred.length} deferred</p>
        <ScheduleGrid schedule={proposal} />
        <button type="button" onClick={clearProposal}>View nominal schedule</button>
      </> : <><h3>Fleet schedule</h3>
      {error && <p role="alert">{error} <button type="button" onClick={() => {
        setError("");
        setAttempt(attempt + 1);
      }}>Retry</button></p>}
      {!data && !error && <p role="status">Checking schedule feasibility…</p>}
      {data && <>
        <p>{data.parcels.length} parcels · {data.fleetSize} vans · {data.slotCost} cost units per slot</p>
        {data.status === "feasible" && <ScheduleGrid schedule={data} />}
        {data.status === "limit" && <p>The search reached its assignment limit before finding a schedule.</p>}
        {data.status === "infeasible" && <p>No schedule satisfies the current constraints.</p>}
        {data.emptyDomains.length > 0 && <details className="scheduleDetails">
          <summary>{data.emptyDomains.length} parcels have no legal assignment</summary>
          <p>{data.emptyDomains.map((id) => "P" + id).join(", ")}</p>
        </details>}
      </>}
      </>}
    </section>
  );
}
