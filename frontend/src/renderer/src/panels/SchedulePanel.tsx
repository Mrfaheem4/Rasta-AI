import { useEffect, useState } from "react";
import { api, errorMessage, isAbort } from "../api/Client";
import type { Assignment, Parcel, RescheduleProposal, ScheduleResult } from "../api/Types";
import { CalendarIcon } from "../Icons";
import { CardHead, Loading, MetaLine, Notice, RetryNotice, Stat, number } from "../Ui";

interface GridSource {
  horizonSlots: number;
  fleetSize: number;
  parcels: Parcel[];
  assignments: Assignment[];
  late?: number[];
}

const classes: [Parcel["parcelClass"], string][] = [
  ["standard", "Standard"], ["fragile", "Fragile"], ["cold_chain", "Cold chain"], ["hazmat", "Hazmat"],
];

function ScheduleGrid({ schedule }: { schedule: GridSource }) {
  const slots = Array.from({ length: schedule.horizonSlots }, (_, index) => index);
  const vans = Array.from({ length: schedule.fleetSize }, (_, index) => index);
  const parcels = new Map(schedule.parcels.map((parcel) => [parcel.id, parcel]));
  const late = new Set(schedule.late);
  const loads = new Map<string, Parcel[]>();
  for (const assignment of schedule.assignments) {
    const parcel = parcels.get(assignment.parcelId);
    if (!parcel) continue;
    const key = assignment.vehicle + ":" + assignment.slot;
    loads.set(key, [...(loads.get(key) ?? []), parcel]);
  }

  return <>
    <div className="classLegend" aria-label="Parcel classes">
      {classes.map(([value, label]) => <span key={value} className="parcelChip" data-class={value}>{label}</span>)}
      {late.size > 0 && <span className="parcelChip" data-late>Late *</span>}
    </div>
    <div className="scheduleScroll" tabIndex={0} role="region" aria-label="Scrollable fleet schedule">
      <table className="scheduleGrid" aria-label="Parcels by van and slot">
        <thead><tr><th scope="col">Van</th>{slots.map((slot) => <th scope="col" key={slot}>Slot {slot}</th>)}</tr></thead>
        <tbody>{vans.map((van) => (
          <tr key={van}>
            <th scope="row">V{van}</th>
            {slots.map((slot) => (
              <td key={slot}>
                {(loads.get(van + ":" + slot) ?? []).map((parcel) => (
                  <span key={parcel.id} className="parcelChip" data-class={parcel.parcelClass} data-late={late.has(parcel.id) || undefined}
                    title={parcel.parcelClass.replaceAll("_", " ") + " · cell " + parcel.cell.join(", ") + " · window " + parcel.windowStart + "–" + parcel.windowEnd + (late.has(parcel.id) ? " · planned late" : "")}>
                    P{parcel.id}{late.has(parcel.id) && " *"}
                  </span>
                ))}
              </td>
            ))}
          </tr>
        ))}</tbody>
      </table>
    </div>
  </>;
}

const statusText: Record<ScheduleResult["status"], string> = {
  feasible: "Feasible",
  limit: "Search limit",
  infeasible: "Infeasible",
};

function planLabel(data: ScheduleResult): string {
  if (data.status !== "feasible" || (!data.late.length && !data.deferred.length)) return statusText[data.status];
  return ["Planned", data.late.length > 0 && data.late.length + " late", data.deferred.length > 0 && data.deferred.length + " deferred"]
    .filter(Boolean).join(", ");
}

export function SchedulePanel({ active = true, proposal, clearProposal, onParcels }: {
  active?: boolean;
  proposal: RescheduleProposal | null;
  clearProposal: () => void;
  onParcels: (parcels: Parcel[] | undefined) => void;
}) {
  const [data, setData] = useState<ScheduleResult | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [opened, setOpened] = useState(active);

  useEffect(() => { if (active) setOpened(true); }, [active]);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    api.schedule(controller.signal).then(setData).catch((problem: unknown) => {
      if (!isAbort(problem)) setError(errorMessage(problem));
    });
    return () => controller.abort();
  }, [attempt, opened]);

  const shownParcels = proposal ? proposal.parcels : data?.parcels;
  useEffect(() => { onParcels(shownParcels); }, [onParcels, shownParcels]);

  if (proposal) {
    return <>
      <CardHead icon={<CalendarIcon size={22} />} title="Schedule repair proposal">
        <MetaLine live items={["Confirmed by operator", proposal.event.replaceAll("_", " ") + " at slot " + proposal.slot]} />
      </CardHead>
      <dl className="statRow">
        <Stat label="Proposed">{proposal.assignments.length}</Stat>
        <Stat label="Deferred">{proposal.deferred.length}</Stat>
        <Stat label="Fixed">{proposal.fixedAssignments}</Stat>
        <Stat label="Slot cost">{number.format(proposal.slotCost)}</Stat>
        <Stat label="Tried">{proposal.assignmentsTried.toLocaleString()}</Stat>
      </dl>
      <ScheduleGrid schedule={proposal} />
      {proposal.deferred.length > 0 && <details className="disclosure">
        <summary>{proposal.deferred.length} parcels deferred</summary>
        <p>{proposal.deferred.map((id) => "P" + id).join(", ")}</p>
      </details>}
      <button type="button" className="button" onClick={clearProposal}>View nominal schedule</button>
    </>;
  }

  return <>
    <CardHead icon={<CalendarIcon size={22} />} title="Fleet schedule">
      <MetaLine live={data?.status === "feasible" && !data.late.length && !data.deferred.length} items={data
        ? [planLabel(data), data.parcels.length + " parcels", data.fleetSize + " vans", data.horizonSlots + " slots"]
        : ["Checking feasibility"]} />
    </CardHead>
    {error && <RetryNotice message={error} onRetry={() => { setError(""); setAttempt(attempt + 1); }} />}
    {!data && !error && <Loading label="Checking schedule feasibility" lines={4} />}
    {data && <>
      <dl className="statRow">
        <Stat label="Parcels">{data.parcels.length}</Stat>
        <Stat label="Late">{data.late.length}</Stat>
        <Stat label="Deferred">{data.deferred.length}</Stat>
        <Stat label="Slot cost">{number.format(data.slotCost)}</Stat>
        <Stat label="Tried">{data.assignmentsTried.toLocaleString()}</Stat>
      </dl>
      {data.status === "feasible" && data.strictStatus !== "feasible" && <Notice tone="warn">
        {data.strictStatus === "infeasible" ? "No schedule can deliver every parcel on time." : "The search found no schedule with every parcel on time."}
        {" "}This plan covers {data.assignments?.length ?? 0} of {data.parcels.length} parcels: {data.late.length} arrive after their window and {data.deferred.length} move to the next day.
      </Notice>}
      {data.status === "feasible" && data.assignments && <ScheduleGrid schedule={{ ...data, assignments: data.assignments }} />}
      {data.status === "limit" && <Notice tone="warn">The search reached its assignment limit before finding a schedule.</Notice>}
      {data.status === "infeasible" && <Notice tone="warn">
        No schedule satisfies the current constraints. The {number.format(data.slotCost)}-unit slot budget leaves some parcels with no legal van and slot.
      </Notice>}
      {data.late.length > 0 && <details className="disclosure">
        <summary>{data.late.length} parcels planned late</summary>
        <p>{data.late.map((id) => "P" + id).join(", ")}</p>
      </details>}
      {data.deferred.length > 0 && <details className="disclosure">
        <summary>{data.deferred.length} parcels deferred</summary>
        <p>{data.deferred.map((id) => "P" + id).join(", ")}</p>
      </details>}
      {data.emptyDomains.length > 0 && <details className="disclosure">
        <summary>{data.emptyDomains.length} parcels have no on-time van and slot</summary>
        <p>{data.emptyDomains.map((id) => "P" + id).join(", ")}</p>
      </details>}
      <p className="hint">Solved with backtracking, MRV, degree tie-breaking, LCV and forward checking in {number.format(data.runtime * 1000)} ms.</p>
    </>}
  </>;
}
