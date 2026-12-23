import { useEffect, useState } from "react";
import { api, errorMessage, isAbort } from "../api/Client";
import type { Assignment, Parcel, RescheduleProposal, ScheduleResult } from "../api/Types";
import { CalendarIcon } from "../Icons";
import { CardHead, Concept, MetaLine, Notice, RetryNotice, Stat, TimedLoading, number } from "../Ui";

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
      {late.size > 0 && <span className="parcelChip" data-late>Late</span>}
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
                    title={parcel.parcelClass.replaceAll("_", " ") + " · cell " + parcel.cell.join(", ") + " · window " + parcel.windowStart + "–" + parcel.windowEnd + (late.has(parcel.id) ? " · late" : "")}>
                    P{parcel.id}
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

/** The day's result in words: the on-time answer first, then what the plan gives up. */
function statusText(data: ScheduleResult): string {
  if (data.status === "limit") return "Search limit";
  if (data.status === "infeasible") return "No plan found";
  return data.late.length + data.deferred.length > 0 ? "Plan with late parcels" : "All parcels on time";
}

const strictText: Record<ScheduleResult["strictStatus"], string> = {
  feasible: "Every parcel can be on time.",
  infeasible: "No plan gets every parcel there on time: the search tried every option under its cautious arrival rule.",
  limit: "The search stopped at its limit before it could tell whether every parcel can be on time.",
  unresolved: "Local search found no plan with every parcel on time. That is not a proof that none exists.",
};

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
      <Concept>After a disruption, delivered and loaded parcels stay fixed. The CSP solver plans the rest again.</Concept>
      <dl className="statRow">
        <Stat label="Proposed">{proposal.assignments.length}</Stat>
        <Stat label="Deferred">{proposal.deferred.length}</Stat>
        <Stat label="Fixed">{proposal.fixedAssignments}</Stat>
        <Stat label="Slot length">{number.format(proposal.slotCost)}</Stat>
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
      <MetaLine live={data?.status === "feasible" && data.late.length === 0} items={data
        ? [statusText(data), data.parcels.length + " parcels", data.fleetSize + " vans", data.horizonSlots + " slots"]
        : ["Solving"]} />
    </CardHead>
    <Concept>Each parcel is a variable and each (van, slot) pair is a value. Backtracking looks for a plan that breaks no rule.</Concept>
    {error && <RetryNotice message={error} onRetry={() => { setError(""); setAttempt(attempt + 1); }} />}
    {!data && !error && <TimedLoading label="Solving the day (usually under a minute)" />}
    {data && <>
      <dl className="statRow">
        <Stat label="Planned">{data.assignments?.length ?? 0} / {data.parcels.length}</Stat>
        <Stat label="Late">{data.late.length}</Stat>
        <Stat label="Deferred">{data.deferred.length}</Stat>
        <Stat label="Slot length">{number.format(data.slotCost)}</Stat>
        <Stat label="Tried">{data.assignmentsTried.toLocaleString()}</Stat>
      </dl>
      <Notice tone={data.strictStatus === "feasible" ? "ok" : "warn"}>
        {strictText[data.strictStatus]}
        {data.late.length > 0 && " This plan lets " + data.late.length + " of " + data.parcels.length + " parcels arrive late."}
      </Notice>
      {data.status === "feasible" && data.assignments && <ScheduleGrid schedule={{ ...data, assignments: data.assignments }} />}
      {data.status === "limit" && <Notice tone="warn">The search reached its assignment limit before finding a schedule.</Notice>}
      {data.status === "infeasible" && <Notice tone="warn">
        No schedule satisfies the current constraints. The {number.format(data.slotCost)}-unit slot budget leaves some parcels with no legal van and slot.
      </Notice>}
      {data.emptyDomains.length > 0 && <details className="disclosure">
        <summary>{data.emptyDomains.length} parcels have no legal assignment</summary>
        <p>{data.emptyDomains.map((id) => "P" + id).join(", ")}</p>
      </details>}
      <p className="hint">Backtracking with MRV, degree, LCV and forward checking. When a fully on-time plan is impossible, deadlines are relaxed and then restored one by one. Took {number.format(data.runtime)} s.</p>
    </>}
  </>;
}
